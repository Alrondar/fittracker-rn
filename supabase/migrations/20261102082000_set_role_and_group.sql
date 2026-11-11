-- ============================================================================
-- SET-TECH К1 (02.11.2026): у строки подхода появляются роль и группа.
--
-- Задача. Подход перестаёт быть атомом: внутри него возможны ступени — сброс
-- веса (12 → 8 → 5 без отдыха) и подводка весом вверх. Правила, термины и круги
-- приёмки — `spark-output/specs/SET-TECH-set-techniques.md` (§2 термины, §5.2
-- хранение, §11 учёт). Здесь только DDL/DML-часть круга К1.
--
-- Что выбираем и почему. Строка лога ОСТАЁТСЯ одной ступенью: `set_number`
-- продолжает быть уникальным порядковым номером строки. Вариант «общий номер
-- подхода + индекс ступени» столкнул бы два разных подхода в один ключ и
-- разорвал три места, которые живут по этому ключу: сборку сетки
-- (`useWorkoutSession.mapper.ts`: `index = set_number - 1`), число слотов
-- (`max(target_sets, maxSavedSet)`) и историю «прошлого раза» по паре
-- (упражнение, номер). Поэтому принадлежность подходу вынесена в отдельную
-- колонку `set_group`, а признак приёма — в `set_role`.
--
-- Следствие для учёта (спека §11, реализуется следующим коммитом): тоннаж
-- складывает все ступени с ролью working/top/drop; рекорд и база рекомендации
-- берутся только с верхней; разминочные и подводящие — ни туда ни туда.
--
-- Что делает файл. (1) Две колонки на `workout_logs` со значениями по умолчанию,
-- которые ничего не меняют в существующих данных. (2) CHECK на пять ролей.
-- (3) Индекс для группировки строк одного упражнения. (4) Разовое заполнение
-- `set_role` из унаследованного флага: строки с `is_warmup = true` получают
-- 'warmup'. (5) `upsert_workout_logs` принимает `set_role` и `set_group` внутри
-- payload — THIRD аргумент не добавляется, сигнатура не меняется, поэтому
-- CREATE OR REPLACE заменяет функцию, а не создаёт вторую перегрузку (урок
-- 17.10: с другим числом аргументов PostgREST стал резолвить неоднозначно —
-- см. 20261017143000, строки про DROP выше тела).
--
-- Совместимость. Старый клиент (установленный release-APK) payload с новыми
-- ключами не присылает: `set_role` выводятся из `is_warmup`, `set_group`
-- остаётся NULL — поведение ровно сегодняшнее. Новый клиент может прислать
-- только `set_role` без `is_warmup`: тогда `is_warmup` дописывается из роли,
-- чтобы читатели, которые фильтруют по флагу (объём недели, рекомендации,
-- графики), не разошлись с новой колонкой. Оба признака живут в одной строке
-- до конца трека; удаление `is_warmup` — отдельное решение, не здесь.
--
-- Границы. Трогаются только `workout_logs` (две новые колонки + заполнение
-- `set_role` там, где `is_warmup = true`) и тело одной функции. Схемы других
-- таблиц, `workout_exercises`, `program_exercises` и снимки занятий не
-- затрагиваются: приём из плана — круг К2. Исторические значения веса,
-- повторов, RPE и `set_number` не меняются совсем.
--
-- Счётчики (заполнить замером ПЕРЕД выкладкой и ПРОТИВ замера ПОСЛЕ; в файле
-- их не было — это не числа, а место под них):
--   строк в workout_logs:               до ___ / после ___ (ожидание: без изменений)
--   строк с is_warmup = true:           до ___ / после ___ (ожидание: без изменений)
--   строк с set_role = 'warmup':        до —   / после ___ (ожидание = предыдущее число)
--   строк с set_role = 'working':       до —   / после ___ (ожидание: всё остальное)
--   distinct workout_exercise_id:       до ___ / после ___ (ожидание: без изменений)
--   контрольная сумма weight_kg/reps:   до ___ / после ___ (ожидание: совпадает)
--
-- ОТКАТ:
--   drop function public.upsert_workout_logs(uuid, jsonb[], integer);
--   — и применить каноническое тело из 20261017143000_upsert_workout_logs_scoped_range.sql;
--   alter table workout_logs drop column if exists set_group;
--   alter table workout_logs drop constraint if exists workout_logs_set_role_check;
--   alter table workout_logs drop column if exists set_role;
--   drop index if exists idx_workout_logs_group;
--   `is_warmup` не восстанавливается: файл его не правил.
--
-- Файл лежит в git, на прод НЕ ВЫЛОЖЕН. Выкладка — только по отдельному слову
-- владельца, через apply_migration, с проверкой тела по pg_get_functiondef.
-- ============================================================================

-- 1. Роли ступеней и номер логического подхода.
ALTER TABLE workout_logs
  ADD COLUMN IF NOT EXISTS set_role text NOT NULL DEFAULT 'working';

ALTER TABLE workout_logs
  ADD COLUMN IF NOT EXISTS set_group integer;

ALTER TABLE workout_logs
  DROP CONSTRAINT IF EXISTS workout_logs_set_role_check;

ALTER TABLE workout_logs
  ADD CONSTRAINT workout_logs_set_role_check
  CHECK (set_role IN ('working', 'warmup', 'top', 'drop', 'rise'));

COMMENT ON COLUMN workout_logs.set_role IS
  'SET-TECH: роль ступени подхода — working/warmup/top/drop/rise. Правила учёта — src/engine/setChain.ts';
COMMENT ON COLUMN workout_logs.set_group IS
  'SET-TECH: номер логического подхода. NULL = строка сама является подходом; одинаковые номера в пределах упражнения = ступени одного приёма';

-- 2. Группировка строк одного упражнения по подходам.
CREATE INDEX IF NOT EXISTS idx_workout_logs_group
  ON workout_logs(workout_exercise_id, set_group);

-- 3. Разовое заполнение из унаследованного флага. Строки с is_warmup = true
--    получают 'warmup'; всё остальное уже лежит в DEFAULT 'working'.
UPDATE workout_logs
   SET set_role = 'warmup'
 WHERE is_warmup = true
   AND set_role = 'working';

-- 4. Функция записи: те же три аргумента, два новых ключа в payload.
CREATE OR REPLACE FUNCTION public.upsert_workout_logs(
  p_workout_exercise_id uuid,
  p_logs jsonb[],
  p_total_sets integer DEFAULT NULL
)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE
  log_record jsonb;
  v_workout_id uuid;
  v_role text;
BEGIN
  -- RLS check: проверяем, что workout_exercise принадлежит текущему пользователю
  SELECT w.id INTO v_workout_id
  FROM workout_exercises we
  JOIN workouts w ON w.id = we.workout_id
  WHERE we.id = p_workout_exercise_id
    AND w.user_id = auth.uid();

  IF v_workout_id IS NULL THEN
    RAISE EXCEPTION 'workout_exercise not found or access denied';
  END IF;

  -- [F5] заменяется только диапазон, который экран показывает.
  -- SET-TECH: граница считается по НОМЕРУ ПОДХОДА, а не по номеру строки:
  -- coalesce(set_group, set_number). Для легаси-строк (group = null) выражение
  -- совпадает с прежним, поэтому защита F5 от усечённого снимка работает как
  -- раньше. При ступенях это ещё и единственный способ убрать хвост: человек снял
  -- приём из трёх ступеней → в payload одна строка этого слота, а в базе от
  -- цепочки остались строки с номерами выше числа слотов — по set_number они бы
  -- не попали в диапазон и воскресли бы при следующем открытии дня.
  DELETE FROM workout_logs wl
  WHERE wl.workout_exercise_id = p_workout_exercise_id
    AND coalesce(wl.set_group, wl.set_number) <= coalesce(
      p_total_sets,
      (select coalesce(max(coalesce((l ->> 'set_group')::int, (l ->> 'set_number')::int)), 0)
         from unnest(p_logs) as l)
    );

  FOREACH log_record IN ARRAY p_logs LOOP
    -- Роль: явная из payload, иначе из унаследованного флага. Пустой/неизвестный
    -- payload-роль не роняет запись: fallback на 'working'/'warmup'.
    v_role := coalesce(
      nullif(log_record ->> 'set_role', ''),
      case when coalesce((log_record ->> 'is_warmup')::boolean, false) then 'warmup' else 'working' end
    );

    INSERT INTO workout_logs (
      workout_exercise_id, workout_id, set_number,
      weight_kg, reps, reps_left, reps_right, completed_at, rpe, rir, difficulty,
      is_warmup, is_estimated_reps, set_role, set_group
    ) VALUES (
      p_workout_exercise_id,
      v_workout_id,
      (log_record->>'set_number')::int,
      NULLIF(log_record->>'weight_kg', '')::numeric,
      NULLIF(log_record->>'reps', '')::int,
      NULLIF(log_record->>'reps_left', '')::int,
      NULLIF(log_record->>'reps_right', '')::int,
      COALESCE(NULLIF(log_record->>'completed_at', '')::timestamptz, NOW()),
      NULLIF(log_record->>'rpe', '')::smallint,
      NULLIF(log_record->>'rir', '')::smallint,
      NULLIF(log_record->>'difficulty', ''),
      -- флаг остаётся зеркалом роли: читатели, которые его фильтруют, не должны
      -- разойтись с новой колонкой, пока обе живут в таблице
      (v_role = 'warmup') OR coalesce((log_record->>'is_warmup')::boolean, false),
      COALESCE((log_record->>'is_estimated_reps')::boolean, false),
      v_role,
      NULLIF(log_record->>'set_group', '')::int
    );
  END LOOP;
END;
$function$
;
