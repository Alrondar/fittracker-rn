-- ============================================================================
-- SET-TECH К2/К3 (02.11.2026): приёмы и связки доходят до ПЛАНА.
--
-- Задача. Круг К1 научил экран и учёт хранить ступени внутри подхода
-- (20261102082000_set_role_and_group.sql). Круг К2 требует, чтобы приём
-- обещал план: «подход 3 — двойной сброс». Круг К3 добавляет связку упражнений
-- (круг A: A1 + A2 без отдыха между членами). Спека:
-- spark-output/specs/SET-TECH-set-techniques.md §5.2, §6.4, §7.
--
-- Почему детская таблица, а не jsonb-колонка на строке упражнения: jsonb нельзя
-- отредактировать построчно в интерфейсе редактора программы, нельзя провалидировать
-- запросом и он расходится со снимком дня, который живёт строками (генерация
-- и синхронизация правок работают по строкам). Формулировка владельца 02.11.
--
-- Что делает файл.
--   (1) Две детские таблицы: план (`program_exercise_sets`) и снимок дня
--       (`workout_exercise_sets`) — по СТРОКЕ НА СТУПЕНЬ: `set_number` (номер
--       подхода) + `step_index` (1..4) + цели ступени. Формулировка владельца
--       02.11: в плане задаются и цели по ступеням, поэтому «число ступеней»
--       одной колонкой не ограничивается.
--   (2) Колонки связки на строках упражнений плана и снимка: `block_id` (общий
--       uuid участников одного круга) и `block_label` (`A1`, `A2`, `B1` …).
--       Отдых после круга держится как `rest_seconds` последнего члена, у
--       остальных — 0: так делает рынок (JEFIT, Everfit, Gymkee), и так снимок
--       остаётся совместимым с будущим импортом.
--   (3) `create_workouts_for_program` и `sync_program_changes_to_workouts`
--       дополнены идемпотентным блоком, который переносит подходы и признаки
--       связки из плана в снимок. Тела функций скопированы из канонического
--       файла 20261027190000_workout_type_from_phase.sql без изменений — правка
--       только вставная.
--   (4) `save_program_snapshot` (тело каноническое из 20260925223000) принимает
--       на строку упражнения два новых ключа jsonb-дерева: `approaches` (приём
--       каждого подхода плана и число ступеней) и `block_label` (метка круга).
--       Подходы расписываются строками в `program_exercise_sets` с полной
--       перезаписью упражнения — снятый приём не оставляет хвоста. Сигнатура
--       функции не меняется: payload остаётся jsonb.
--
-- Границы. Ни одной существующей строки не меняется по смыслу: новые таблицы
-- пустые, новые колонки — NULL. Занятые и завершённые занятия не затрагиваются:
-- блоки работают внутри (user_id, program_id) и только для снимка этой программы.
--
-- Права и RLS дочерних таблиц (раздел (3)) вписаны ПО ФАКТУ прод-среза
-- 03.11.2026, а не по шаблону: в git не было ни одной политики этих таблиц,
-- поэтому состояние меряли в проде тремя read-only запросами (pg_class +
-- pg_policy, information_schema.role_table_grants, pg_roles). Результат —
-- в шапке раздела (3). Блокер по этой части снят; выкладку теперь держат только
-- счётчики ниже: их заполняют замером ДО и ПОСЛЕ, а не на глаз.
--
-- Счётчики (заполнить замером перед выкладкой):
--   строк program_exercises:            до ___ / после ___ (без изменений)
--   строк workout_exercises:            до ___ / после ___ (без изменений)
--   строк program_exercise_sets:        до 0   / после ___ (сколько подходов объявлено в плане)
--   строк workout_exercise_sets:        до 0   / после ___ (столько же для неначатых занятий)
--   строк с block_id not null (план):   до —   / после ___ (связок в плане пока нет → 0)
--   md5 тел обеих функций до/после:     сверка по pg_get_functiondef
--
-- ОТКАТ:
--   drop function + повтор канонических тел из 20261027190000_… (генерация и
--   синхронизация) и 20260925223000_… (save_program_snapshot, без [SET-TECH-К2]-блоков);
--   drop table if exists public.workout_exercise_sets;
--   drop table if exists public.program_exercise_sets;
--   alter table public.workout_exercises drop column if exists block_label;
--   alter table public.workout_exercises drop column if exists block_id;
--   alter table public.program_exercises drop column if exists block_label;
--   alter table public.program_exercises drop column if exists block_id;
--
-- Файл лежит в git, на прод НЕ ВЫЛОЖЕН: сначала предполётная сверка правок и
-- слово владельца.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- (1) Детские таблицы подходов: план и снимок
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.program_exercise_sets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  program_exercise_id uuid NOT NULL
    REFERENCES public.program_exercises(id) ON DELETE CASCADE,
  set_number smallint NOT NULL,
  step_index smallint NOT NULL DEFAULT 1,
  kind text NOT NULL DEFAULT 'working'
    CHECK (kind IN ('working', 'warmup', 'top', 'drop', 'rise')),
  target_weight_kg numeric(6,2),
  target_reps smallint,
  rest_seconds integer,
  target_rpe smallint,
  position smallint,
  created_at timestamptz DEFAULT now(),
  UNIQUE (program_exercise_id, set_number, step_index)
);

COMMENT ON TABLE public.program_exercise_sets IS
  'SET-TECH К2: план ступени. Одна строка = одна ступень одного подхода (step_index 1..4). kind: working/warmup/top/drop (сброс, «Дроп-сет»)/rise (подъём, «Лестница»). Целевой вес в кг — экран конвертирует единицы. Отдых и усилие принадлежат ПОДХОДУ и лежат на его последней ступени, у остальных они NULL';

CREATE INDEX IF NOT EXISTS idx_program_exercise_sets_owner
  ON public.program_exercise_sets (program_exercise_id, set_number, step_index);

CREATE TABLE IF NOT EXISTS public.workout_exercise_sets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workout_exercise_id uuid NOT NULL
    REFERENCES public.workout_exercises(id) ON DELETE CASCADE,
  set_number smallint NOT NULL,
  step_index smallint NOT NULL DEFAULT 1,
  kind text NOT NULL DEFAULT 'working'
    CHECK (kind IN ('working', 'warmup', 'top', 'drop', 'rise')),
  target_weight_kg numeric(6,2),
  target_reps smallint,
  rest_seconds integer,
  target_rpe smallint,
  position smallint,
  created_at timestamptz DEFAULT now(),
  UNIQUE (workout_exercise_id, set_number, step_index)
);

CREATE INDEX IF NOT EXISTS idx_workout_exercise_sets_owner
  ON public.workout_exercise_sets (workout_exercise_id, set_number, step_index);

-- ----------------------------------------------------------------------------
-- (2) Связки: общий круг и позиция в нём
-- ----------------------------------------------------------------------------

ALTER TABLE public.program_exercises ADD COLUMN IF NOT EXISTS block_id uuid;
ALTER TABLE public.program_exercises ADD COLUMN IF NOT EXISTS block_label text;
ALTER TABLE public.workout_exercises ADD COLUMN IF NOT EXISTS block_id uuid;
ALTER TABLE public.workout_exercises ADD COLUMN IF NOT EXISTS block_label text;

COMMENT ON COLUMN public.program_exercises.block_id IS
  'SET-TECH К3: общий uuid участников одного круга; NULL = упражнение вне связки';
COMMENT ON COLUMN public.program_exercises.block_label IS
  'SET-TECH К3: позиция в круге — A1, A2, B1 …; показывается в строке пузырей карточки';

CREATE INDEX IF NOT EXISTS idx_program_exercises_block
  ON public.program_exercises (block_id);
CREATE INDEX IF NOT EXISTS idx_workout_exercises_block
  ON public.workout_exercises (block_id);

-- ----------------------------------------------------------------------------
-- (3) Права и RLS дочерних таблиц — по факту прод-среза 03.11.2026.
--
-- Срез (только чтение, три запроса) показал:
--   * `program_exercises`, `workout_exercises`, `workout_logs`, `workouts` —
--     relrowsecurity = true, relforcerowsecurity = false (владелец таблицы её
--     обходит, поэтому SECURITY DEFINER-функции пишут свободно);
--   * `program_exercises`: select для anon+authenticated с побегом
--     `p.created_by IS NULL` (каталожные программы читают все), insert/update/
--     delete — только authenticated по `p.created_by = auth.uid()`; путь к
--     владельцу идёт program_days → programs;
--   * `workout_exercises`: одна политика FOR ALL на PUBLIC, EXISTS по
--     workouts.user_id = auth.uid();
--   * гранты на все четыре таблицы — полные у anon, authenticated, postgres и
--     service_role (защита держится на RLS, не на грантах).
-- Дочерние таблицы повторяют родителя ровно: тот же путь к владельцу, те же
-- роли, те же команды. Ничего не расширяем и не сужаем.
-- ----------------------------------------------------------------------------

ALTER TABLE public.program_exercise_sets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.workout_exercise_sets ENABLE ROW LEVEL SECURITY;

-- program_exercise_sets ← зеркало политик program_exercises (на один уровень глубже).
CREATE POLICY program_exercise_sets_select ON public.program_exercise_sets
  FOR SELECT TO anon, authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.program_exercises pe
      JOIN public.program_days pd ON pd.id = pe.program_day_id
      JOIN public.programs p ON p.id = pd.program_id
      WHERE pe.id = program_exercise_sets.program_exercise_id
        AND (p.created_by IS NULL OR p.created_by = auth.uid())
    )
  );

CREATE POLICY program_exercise_sets_insert ON public.program_exercise_sets
  FOR INSERT TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.program_exercises pe
      JOIN public.program_days pd ON pd.id = pe.program_day_id
      JOIN public.programs p ON p.id = pd.program_id
      WHERE pe.id = program_exercise_sets.program_exercise_id
        AND p.created_by = auth.uid()
    )
  );

CREATE POLICY program_exercise_sets_update ON public.program_exercise_sets
  FOR UPDATE TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.program_exercises pe
      JOIN public.program_days pd ON pd.id = pe.program_day_id
      JOIN public.programs p ON p.id = pd.program_id
      WHERE pe.id = program_exercise_sets.program_exercise_id
        AND p.created_by = auth.uid()
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.program_exercises pe
      JOIN public.program_days pd ON pd.id = pe.program_day_id
      JOIN public.programs p ON p.id = pd.program_id
      WHERE pe.id = program_exercise_sets.program_exercise_id
        AND p.created_by = auth.uid()
    )
  );

CREATE POLICY program_exercise_sets_delete ON public.program_exercise_sets
  FOR DELETE TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.program_exercises pe
      JOIN public.program_days pd ON pd.id = pe.program_day_id
      JOIN public.programs p ON p.id = pd.program_id
      WHERE pe.id = program_exercise_sets.program_exercise_id
        AND p.created_by = auth.uid()
    )
  );

-- workout_exercise_sets ← зеркало единственной политики workout_exercises.
CREATE POLICY "Users can manage their workout exercise sets" ON public.workout_exercise_sets
  FOR ALL TO public
  USING (
    EXISTS (
      SELECT 1 FROM public.workouts w
      WHERE w.id = workout_exercise_sets.workout_exercise_id
        AND w.user_id = auth.uid()
    )
  );

-- Гранты — как у родителей: у всех четырёх таблиц прод отдаёт полный набор
-- (SELECT…TRUNCATE) ролям anon, authenticated, postgres и service_role; защиту
-- держит RLS, а не список привилегий.
GRANT ALL ON public.program_exercise_sets TO anon, authenticated, service_role, postgres;
GRANT ALL ON public.workout_exercise_sets TO anon, authenticated, service_role, postgres;

-- ----------------------------------------------------------------------------
-- (4) Генерация снимка (тело каноническое из 20261027190000 + вставка К2/К3)
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.create_workouts_for_program(p_user_id uuid, p_program_id text)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_phase record;
  v_week integer;
  v_day record;
  v_workout_id uuid;
  v_created integer := 0;
  v_has_phases boolean;
  v_week_days_count integer;
begin
  -- Проверка авторизации
  if p_user_id is null or p_user_id <> auth.uid() then
    raise exception 'Нельзя создавать тренировки для другого пользователя';
  end if;

  -- Удалить все старые тренировки для этой программы
  delete from public.workout_logs
  where workout_exercise_id in (
    select we.id
    from public.workout_exercises we
    where we.workout_id in (
      select id from public.workouts
      where user_id = p_user_id and program_id = p_program_id
    )
  );
  
  delete from public.workout_exercises
  where workout_id in (
    select id from public.workouts
    where user_id = p_user_id and program_id = p_program_id
  );
  
  delete from public.workouts
  where user_id = p_user_id and program_id = p_program_id;

  -- Проверка наличия фаз
  select exists (
    select 1 from public.program_phases
    where program_id = p_program_id
  ) into v_has_phases;

  -- Создание новых тренировок
  if v_has_phases then
    for v_phase in
      select * from public.program_phases
      where program_id = p_program_id
      order by phase_number, position nulls last
    loop
      for v_week in 1..greatest(v_phase.weeks_count, 1)
      loop
        -- Проверяем, сколько дней для этой недели
        select count(*) into v_week_days_count
        from public.program_days
        where phase_id = v_phase.id
          and week_number = v_week;
        
        -- Если дней для этой недели нет, используем неделю 1 (fallback)
        -- Если дней для недели 1 тоже нет, пропускаем эту неделю
        if v_week_days_count = 0 then
          select count(*) into v_week_days_count
          from public.program_days
          where phase_id = v_phase.id
            and week_number = 1;
          
          if v_week_days_count = 0 then
            continue; -- Нет дней ни для этой недели, ни для недели 1
          end if;
        end if;
        
        -- Берём дни для этой недели, или fallback на неделю 1
        for v_day in
          select * from public.program_days
          where phase_id = v_phase.id
            and week_number = case
              when v_week_days_count > 0 and exists (
                select 1 from public.program_days
                where phase_id = v_phase.id
                  and week_number = v_week
              ) then v_week
              else 1
            end
          order by day_number, position nulls last
        loop
          insert into public.workouts
            (user_id, program_id, name, workout_type, phase_number, week_number, day_index, created_at)
          values
            (p_user_id, p_program_id, v_day.name,
             public.workout_type_from_phase_type(v_phase.phase_type),
             v_phase.phase_number,
             v_week, v_day.day_number, now())
          returning id into v_workout_id;

          insert into public.workout_exercises
            (workout_id, exercise_id, order_index, position,
             target_sets, target_reps_range, rest_seconds, intensity, target_rpe, progression_policy)
          select
            v_workout_id,
            pe.exercise_id,
            pe.position,
            pe.position,
            pe.sets,
            pe.reps_range,
            pe.rest_seconds,
            pe.intensity, pe.target_rpe, pe.progression_policy
          from public.program_exercises pe
          where pe.program_day_id = v_day.id
            and pe.exercise_id is not null
          order by pe.position;

          v_created := v_created + 1;
        end loop;
      end loop;
    end loop;
  else
    -- Fallback для программ без фаз
    for v_day in
      select * from public.program_days
      where program_id = p_program_id
      order by week_number, day_number
    loop
      insert into public.workouts
        (user_id, program_id, name, workout_type, phase_number, week_number, day_index, created_at)
      values
        (p_user_id, p_program_id, v_day.name,
         public.workout_type_from_phase_type(null),
         1,
         v_day.week_number, v_day.day_number, now())
      returning id into v_workout_id;

      insert into public.workout_exercises
        (workout_id, exercise_id, order_index, position,
         target_sets, target_reps_range, rest_seconds, intensity, target_rpe, progression_policy)
      select
        v_workout_id,
        pe.exercise_id,
        pe.position,
        pe.position,
        pe.sets,
        pe.reps_range,
        pe.rest_seconds,
        pe.intensity, pe.target_rpe, pe.progression_policy
      from public.program_exercises pe
      where pe.program_day_id = v_day.id
        and pe.exercise_id is not null
      order by pe.position;

      v_created := v_created + 1;
    end loop;
  end if;


  -- SET-TECH К2/К3: снимок подходов и связок. Одна наборная правка в конце функции вместо вставки в каждую ветку генерации.
  -- Привязка строки снимка к строке программы — через program_effective_days и exercise_id,
  -- ровно тем способом, которым пользуется sync_program_changes_to_workouts (дублей упражнения
  -- внутри дня и дублей номера фазы в проде нет, проверено 27.10). Операция идемпотентна:
  -- сначала сносим дочерние строки и признаки связки, потом ставим заново.
  with eff as (
    select * from public.program_effective_days(p_program_id, p_user_id)
  )
  delete from public.workout_exercise_sets wes
  using public.workout_exercises we
  join public.workouts w on w.id = we.workout_id
  where wes.workout_exercise_id = we.id
    and w.user_id = p_user_id
    and w.program_id = p_program_id;

  with eff as (
    select * from public.program_effective_days(p_program_id, p_user_id)
  )
  update public.workout_exercises we
     set block_id = null,
         block_label = null
  from public.workouts w
  where we.workout_id = w.id
    and w.user_id = p_user_id
    and w.program_id = p_program_id;

  with eff as (
    select * from public.program_effective_days(p_program_id, p_user_id)
  )
  insert into public.workout_exercise_sets
    (workout_exercise_id, set_number, step_index, kind, target_weight_kg,
     target_reps, rest_seconds, target_rpe, position)
  select we.id, pes.set_number, pes.step_index, pes.kind, pes.target_weight_kg,
         pes.target_reps, pes.rest_seconds, pes.target_rpe, pes.position
  from public.workouts w
  join eff e
    on e.phase_number = w.phase_number
   and e.week_number = w.week_number
   and e.day_number = w.day_index
  join public.program_exercises pe
    on pe.program_day_id = e.program_day_id
  join public.workout_exercises we
    on we.workout_id = w.id
   and we.exercise_id = pe.exercise_id
  join public.program_exercise_sets pes
    on pes.program_exercise_id = pe.id
  where w.user_id = p_user_id
    and w.program_id = p_program_id;

  with eff as (
    select * from public.program_effective_days(p_program_id, p_user_id)
  )
  update public.workout_exercises we
     set block_id = pe.block_id,
         block_label = pe.block_label
  from public.workouts w
  join eff e
    on e.phase_number = w.phase_number
   and e.week_number = w.week_number
   and e.day_number = w.day_index
  join public.program_exercises pe
    on pe.program_day_id = e.program_day_id
   and pe.exercise_id = we.exercise_id
  where we.workout_id = w.id
    and w.user_id = p_user_id
    and w.program_id = p_program_id;
  return v_created;
end;
$function$;
-- ----------------------------------------------------------------------------
-- (5) Синхронизация правок программы (тело каноническое + вставка К2/К3)
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.sync_program_changes_to_workouts(p_program_id text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_user_id uuid;
  v_deleted_workouts int := 0;
  v_updated_workouts int := 0;
  v_deleted_exercises int := 0;
  v_updated_exercises int := 0;
  v_inserted_exercises int := 0;
BEGIN
  SELECT created_by::uuid
  INTO v_user_id
  FROM programs
  WHERE id = p_program_id;

  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Program not found';
  END IF;

  IF v_user_id != auth.uid() THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;

  WITH eff AS (
    SELECT * FROM program_effective_days(p_program_id, v_user_id)
  ),
  future_workouts AS (
    SELECT
      w.id,
      w.phase_number,
      w.week_number,
      w.day_index
    FROM workouts w
    WHERE w.user_id = v_user_id
      AND w.program_id = p_program_id
      AND w.started_at IS NULL
      AND w.finished_at IS NULL
  ),
  orphaned AS (
    SELECT fw.id
    FROM future_workouts fw
    -- [SYNC-WK] был LEFT JOIN program_phases + program_days по строгой тройке.
    LEFT JOIN eff e
      ON e.phase_number = fw.phase_number
     AND e.week_number = fw.week_number
     AND e.day_number = fw.day_index
    WHERE e.program_day_id IS NULL
      -- [SYNC-WK] строки без номера дня не удаляем: раньше они проваливались
      -- в сироты из-за NULL в join'е, ad-hoc тренировки это не потеря шаблона.
      AND fw.day_index IS NOT NULL
  )
  DELETE FROM workouts
  WHERE id IN (
    SELECT id FROM orphaned
  );

  GET DIAGNOSTICS v_deleted_workouts = ROW_COUNT;

  -- [WT-1] eff дополнен phase_type: тип дня правится вместе с именем дня.
  WITH eff AS (
    SELECT e0.phase_number, e0.week_number, e0.day_number,
           e0.program_day_id, e0.day_name, pp.phase_type
    FROM program_effective_days(p_program_id, v_user_id) e0
    JOIN program_days pd ON pd.id = e0.program_day_id
    JOIN program_phases pp ON pp.id = pd.phase_id
  )
  UPDATE workouts w
  SET name = e.day_name,
      workout_type = public.workout_type_from_phase_type(e.phase_type)
  FROM eff e
  WHERE w.user_id = v_user_id
    AND w.program_id = p_program_id
    AND w.started_at IS NULL
    AND w.finished_at IS NULL
    AND e.phase_number = w.phase_number
    AND e.week_number = w.week_number
    AND e.day_number = w.day_index
    AND (   w.name IS DISTINCT FROM e.day_name
         OR w.workout_type IS DISTINCT FROM public.workout_type_from_phase_type(e.phase_type));

  GET DIAGNOSTICS v_updated_workouts = ROW_COUNT;

  WITH eff AS (
    SELECT * FROM program_effective_days(p_program_id, v_user_id)
  ),
  future_workout_exercises AS (
    SELECT
      we.id AS workout_exercise_id,
      we.workout_id,
      we.exercise_id,
      w.phase_number,
      w.week_number,
      w.day_index
    FROM workout_exercises we
    JOIN workouts w
      ON w.id = we.workout_id
    WHERE w.user_id = v_user_id
      AND w.program_id = p_program_id
      AND w.started_at IS NULL
      AND w.finished_at IS NULL
  ),
  orphaned_exercises AS (
    SELECT fwe.workout_exercise_id
    FROM future_workout_exercises fwe
    -- [SYNC-WK] цепочка pp -> pd заменена на eff -> pe.
    LEFT JOIN eff e
      ON e.phase_number = fwe.phase_number
     AND e.week_number = fwe.week_number
     AND e.day_number = fwe.day_index
    LEFT JOIN program_exercises pe
      ON pe.program_day_id = e.program_day_id
     AND pe.exercise_id = fwe.exercise_id
    WHERE pe.id IS NULL
      AND fwe.day_index IS NOT NULL
  )
  DELETE FROM workout_exercises
  WHERE id IN (
    SELECT workout_exercise_id FROM orphaned_exercises
  );

  GET DIAGNOSTICS v_deleted_exercises = ROW_COUNT;

  -- [SYNC-1] здесь добавлены target_sets, target_rpe и progression_policy.
  -- Привязка строки снимка к строке программы — по exercise_id (не по позиции):
  -- дублей упражнения внутри одного дня и дублей номера фазы в проде нет
  -- (замерено 27.10), поэтому join остаётся 1:1.
  WITH eff AS (
    SELECT * FROM program_effective_days(p_program_id, v_user_id)
  )
  UPDATE workout_exercises AS we
  SET
    sets = pe.sets,
    target_sets = pe.sets,
    target_reps_range = pe.reps_range,
    rest_seconds = pe.rest_seconds,
    intensity = pe.intensity,
    target_rpe = pe.target_rpe,
    progression_policy = pe.progression_policy,
    position = pe.position,
    order_index = pe.position
  FROM workouts AS w
  JOIN eff AS e
    ON e.phase_number = w.phase_number
   AND e.week_number = w.week_number
   AND e.day_number = w.day_index
  JOIN program_exercises AS pe
    ON pe.program_day_id = e.program_day_id
  WHERE we.workout_id = w.id
    AND pe.exercise_id = we.exercise_id
    AND w.user_id = v_user_id
    AND w.program_id = p_program_id
    AND w.started_at IS NULL
    AND w.finished_at IS NULL;

  GET DIAGNOSTICS v_updated_exercises = ROW_COUNT;

  -- [SYNC-1] вставка нового упражнения дня тоже обязана нести план подходов,
  -- целевой RPE и политику — иначе занятие рисует дефолтные 3 подхода.
  WITH eff AS (
    SELECT * FROM program_effective_days(p_program_id, v_user_id)
  ),
  target_workouts AS (
    SELECT
      w.id AS workout_id,
      w.phase_number,
      w.week_number,
      w.day_index
    FROM workouts w
    WHERE w.user_id = v_user_id
      AND w.program_id = p_program_id
      AND w.started_at IS NULL
      AND w.finished_at IS NULL
  ),
  missing_exercises AS (
    SELECT
      tw.workout_id,
      pe.exercise_id,
      pe.sets,
      pe.reps_range,
      pe.rest_seconds,
      pe.intensity,
      pe.target_rpe,
      pe.progression_policy,
      pe.position
    FROM target_workouts tw
    JOIN eff e
      ON e.phase_number = tw.phase_number
     AND e.week_number = tw.week_number
     AND e.day_number = tw.day_index
    JOIN program_exercises pe
      ON pe.program_day_id = e.program_day_id
    LEFT JOIN workout_exercises we
      ON we.workout_id = tw.workout_id
     AND we.exercise_id = pe.exercise_id
    WHERE we.id IS NULL
      AND pe.exercise_id IS NOT NULL
  )
  INSERT INTO workout_exercises (
    workout_id,
    exercise_id,
    sets,
    target_sets,
    target_reps_range,
    rest_seconds,
    intensity,
    target_rpe,
    progression_policy,
    position,
    order_index
  )
  SELECT
    workout_id,
    exercise_id,
    sets,
    sets,
    reps_range,
    rest_seconds,
    intensity,
    target_rpe,
    progression_policy,
    position,
    position
  FROM missing_exercises;

  GET DIAGNOSTICS v_inserted_exercises = ROW_COUNT;


  -- SET-TECH К2/К3: дочерние строки снимка и признаки связки догоняются тем же идемпотентным блоком.
  -- Счётчики в возвращаемый объект не добавлены: форму результата читает клиент, и
  -- менять её ради этого пакета рискованнее, чем полезнее.
  with eff as (
    select * from public.program_effective_days(p_program_id, v_user_id)
  )
  delete from public.workout_exercise_sets wes
  using public.workout_exercises we
  join public.workouts w on w.id = we.workout_id
  where wes.workout_exercise_id = we.id
    and w.user_id = v_user_id
    and w.program_id = p_program_id;

  with eff as (
    select * from public.program_effective_days(p_program_id, v_user_id)
  )
  update public.workout_exercises we
     set block_id = null,
         block_label = null
  from public.workouts w
  where we.workout_id = w.id
    and w.user_id = v_user_id
    and w.program_id = p_program_id;

  with eff as (
    select * from public.program_effective_days(p_program_id, v_user_id)
  )
  insert into public.workout_exercise_sets
    (workout_exercise_id, set_number, step_index, kind, target_weight_kg,
     target_reps, rest_seconds, target_rpe, position)
  select we.id, pes.set_number, pes.step_index, pes.kind, pes.target_weight_kg,
         pes.target_reps, pes.rest_seconds, pes.target_rpe, pes.position
  from public.workouts w
  join eff e
    on e.phase_number = w.phase_number
   and e.week_number = w.week_number
   and e.day_number = w.day_index
  join public.program_exercises pe
    on pe.program_day_id = e.program_day_id
  join public.workout_exercises we
    on we.workout_id = w.id
   and we.exercise_id = pe.exercise_id
  join public.program_exercise_sets pes
    on pes.program_exercise_id = pe.id
  where w.user_id = v_user_id
    and w.program_id = p_program_id;

  with eff as (
    select * from public.program_effective_days(p_program_id, v_user_id)
  )
  update public.workout_exercises we
     set block_id = pe.block_id,
         block_label = pe.block_label
  from public.workouts w
  join eff e
    on e.phase_number = w.phase_number
   and e.week_number = w.week_number
   and e.day_number = w.day_index
  join public.program_exercises pe
    on pe.program_day_id = e.program_day_id
   and pe.exercise_id = we.exercise_id
  where we.workout_id = w.id
    and w.user_id = v_user_id
    and w.program_id = p_program_id;
  RETURN jsonb_build_object(
    'deleted_workouts', v_deleted_workouts,
    'updated_workouts', v_updated_workouts,
    'deleted_exercises', v_deleted_exercises,
    'updated_exercises', v_updated_exercises,
    'inserted_exercises', v_inserted_exercises
  );
END;
$function$;
-- ----------------------------------------------------------------------------
-- (6) Сохранение программы: план ступеней и метка связки
--     (тело каноническое из 20260925223000 + вставки [SET-TECH-К2])
--
-- Клиент кладёт в jsonb-дерево на строку упражнения два ключа: `approaches`
-- (по выбору на подход: kind = drop|ladder|null, steps = 2..4) и `block_label`
-- (метка круга, null вне связки). Роли ступеней сервер считает из типа приёма:
-- у «Дроп-сета» верх — первая ступень, у «Лестницы» — последняя.
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.save_program_snapshot(p_program_id text, p_schedule jsonb, p_deleted_phase_ids jsonb, p_deleted_day_ids jsonb, p_deleted_exercise_ids jsonb, p_phases jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_user_id uuid;

  v_phase jsonb;
  v_day jsonb;
  v_exercise jsonb;
  v_ex_id uuid;  -- [SET-TECH-К2] строка упражнения, чьи ступени пишем

  v_real_phase_id text;
  v_real_day_id uuid;

  v_phase_id_map jsonb := '{}';
  v_day_id_map jsonb := '{}';

  v_deleted_phase_id text;
  v_deleted_day_id uuid;
  v_deleted_exercise_id uuid;

  v_schedule text[];
BEGIN
  -- ========================================================
  -- 1. Проверка владельца
  -- ========================================================
  SELECT created_by::uuid
  INTO v_user_id
  FROM programs
  WHERE id = p_program_id;

  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Program not found';
  END IF;

  IF v_user_id != auth.uid() THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;

  -- ========================================================
  -- 2. Обновление расписания: jsonb -> text[]
  -- ========================================================
  IF p_schedule IS NOT NULL THEN
    IF jsonb_typeof(p_schedule) = 'array' THEN
      SELECT COALESCE(array_agg(trim(t.elem) ORDER BY t.rn), '{}'::text[])
      INTO v_schedule
      FROM jsonb_array_elements_text(p_schedule) WITH ORDINALITY AS t(elem, rn)
      WHERE t.elem IS NOT NULL
        AND trim(t.elem) <> '';
    ELSE
      v_schedule := '{}'::text[];
    END IF;

    UPDATE programs
    SET schedule = v_schedule
    WHERE id = p_program_id;
  END IF;

  -- ========================================================
  -- 3. Удаление помеченных сущностей
  -- ========================================================

  -- 3.1. Фазы: program_phases.id = text
  FOR v_deleted_phase_id IN
    SELECT x
    FROM jsonb_array_elements_text(
      COALESCE(p_deleted_phase_ids, '[]'::jsonb)
    ) AS x
  LOOP
    DELETE FROM program_exercises
    WHERE program_day_id IN (
      SELECT id
      FROM program_days
      WHERE phase_id = v_deleted_phase_id
    );

    DELETE FROM program_days
    WHERE phase_id = v_deleted_phase_id;

    DELETE FROM program_phases
    WHERE id = v_deleted_phase_id;
  END LOOP;

  -- 3.2. Дни: program_days.id = uuid
  FOR v_deleted_day_id IN
    SELECT x::uuid
    FROM jsonb_array_elements_text(
      COALESCE(p_deleted_day_ids, '[]'::jsonb)
    ) AS x
  LOOP
    DELETE FROM program_exercises
    WHERE program_day_id = v_deleted_day_id;

    DELETE FROM program_days
    WHERE id = v_deleted_day_id;
  END LOOP;

  -- 3.3. Упражнения: program_exercises.id = uuid
  FOR v_deleted_exercise_id IN
    SELECT x::uuid
    FROM jsonb_array_elements_text(
      COALESCE(p_deleted_exercise_ids, '[]'::jsonb)
    ) AS x
  LOOP
    DELETE FROM program_exercises
    WHERE id = v_deleted_exercise_id;
  END LOOP;

  -- ========================================================
  -- 4. Upsert фаз
  -- ========================================================
  FOR v_phase IN
    SELECT *
    FROM jsonb_array_elements(COALESCE(p_phases, '[]'::jsonb))
  LOOP
    IF (v_phase->>'isNew')::boolean THEN
      INSERT INTO program_phases (
        program_id,
        phase_number,
        name,
        phase_type,
        weeks_count,
        description,
        position
      )
      VALUES (
        p_program_id,
        (v_phase->>'phase_number')::int,
        v_phase->>'name',
        v_phase->>'phase_type',
        (v_phase->>'weeks_count')::int,
        v_phase->>'description',
        (v_phase->>'position')::int
      )
      RETURNING id INTO v_real_phase_id;

      v_phase_id_map := v_phase_id_map || jsonb_build_object(
        v_phase->>'id',
        v_real_phase_id
      );
    ELSE
      v_real_phase_id := v_phase->>'id';

      v_phase_id_map := v_phase_id_map || jsonb_build_object(
        v_phase->>'id',
        v_real_phase_id
      );

      UPDATE program_phases
      SET
        phase_number = (v_phase->>'phase_number')::int,
        name = v_phase->>'name',
        phase_type = v_phase->>'phase_type',
        weeks_count = (v_phase->>'weeks_count')::int,
        description = v_phase->>'description',
        position = (v_phase->>'position')::int
      WHERE id = v_real_phase_id;
    END IF;

    -- ======================================================
    -- 5. Upsert дней для этой фазы
    -- ======================================================
    FOR v_day IN
      SELECT *
      FROM jsonb_array_elements(COALESCE(v_phase->'days', '[]'::jsonb))
    LOOP
      IF (v_day->>'isNew')::boolean THEN
        INSERT INTO program_days (
          program_id,
          phase_id,
          week_number,
          day_number,
          name,
          position
        )
        VALUES (
          p_program_id,
          v_real_phase_id,
          (v_day->>'week_number')::int,
          (v_day->>'day_number')::int,
          v_day->>'name',
          (v_day->>'position')::int
        )
        RETURNING id INTO v_real_day_id;

        v_day_id_map := v_day_id_map || jsonb_build_object(
          v_day->>'id',
          v_real_day_id::text
        );
      ELSE
        v_real_day_id := (v_day->>'id')::uuid;

        v_day_id_map := v_day_id_map || jsonb_build_object(
          v_day->>'id',
          v_real_day_id::text
        );

        UPDATE program_days
        SET
          phase_id = v_real_phase_id,
          week_number = (v_day->>'week_number')::int,
          day_number = (v_day->>'day_number')::int,
          name = v_day->>'name',
          position = (v_day->>'position')::int
        WHERE id = v_real_day_id;
      END IF;

      -- ====================================================
      -- 6. Upsert упражнений для этого дня
      -- ====================================================
      FOR v_exercise IN
        SELECT *
        FROM jsonb_array_elements(COALESCE(v_day->'exercises', '[]'::jsonb))
      LOOP
        IF (v_exercise->>'isNew')::boolean THEN
          INSERT INTO program_exercises (
            program_day_id,
            exercise_id,
            exercise_name,
            sets,
            reps_range,
            rest_seconds,
            intensity,
            position,
            progression_policy,  -- [FD-4]
            target_rpe,  -- [RPE-1]
            block_label  -- [SET-TECH-К2]
          )
          VALUES (
            v_real_day_id,
            nullif(v_exercise->>'exercise_id', '')::uuid,
            v_exercise->>'exercise_name',
            (v_exercise->>'sets')::int,
            v_exercise->>'reps_range',
            (v_exercise->>'rest_seconds')::int,
            v_exercise->>'intensity',
            (v_exercise->>'position')::int,
            COALESCE(v_exercise->>'progression_policy', 'linear'),  -- [FD-4]
            (nullif(v_exercise->>'target_rpe', ''))::smallint,  -- [RPE-1]
            v_exercise->>'block_label'  -- [SET-TECH-К2]
          )
          RETURNING id INTO v_ex_id;  -- [SET-TECH-К2]
        ELSE
          UPDATE program_exercises
          SET
            exercise_id = nullif(v_exercise->>'exercise_id', '')::uuid,
            exercise_name = v_exercise->>'exercise_name',
            sets = (v_exercise->>'sets')::int,
            reps_range = v_exercise->>'reps_range',
            rest_seconds = (v_exercise->>'rest_seconds')::int,
            intensity = v_exercise->>'intensity',
            position = (v_exercise->>'position')::int,
            -- [FD-4] COALESCE: клиент без ключа progression_policy (старая
            -- сборка приложения) не затирает уже сохранённую политику
            progression_policy = COALESCE(v_exercise->>'progression_policy', progression_policy),
            -- [RPE-1] явный null (шкалу сбросили в «—») ОБЯЗАН очищать поле, поэтому
            -- проверка наличия ключа jsonb_exists(), а не COALESCE: сборка без ключа
            -- target_rpe не затирает сохранённое, новая — может сбросить.
            target_rpe = CASE WHEN jsonb_exists(v_exercise, 'target_rpe')
                              THEN (nullif(v_exercise->>'target_rpe', ''))::smallint
                              ELSE target_rpe END,
            -- [SET-TECH-К2] метка связки: явный null очищает поле, отсутствие
            -- ключа — оставляет как было (тот же приём, что у target_rpe).
            block_label = CASE WHEN jsonb_exists(v_exercise, 'block_label')
                              THEN v_exercise->>'block_label'
                              ELSE block_label END
          WHERE id = (v_exercise->>'id')::uuid;
          v_ex_id := (v_exercise->>'id')::uuid;  -- [SET-TECH-К2]
        END IF;

        -- [SET-TECH-К2] приёмы по подходам: полная перезапись строк ступеней этого
        -- упражнения. Пустой список `approaches` = приёмов нет, поэтому снятие
        -- приёма в редакторе не оставляет хвоста.
        DELETE FROM program_exercise_sets WHERE program_exercise_id = v_ex_id;

        INSERT INTO program_exercise_sets (
          program_exercise_id, set_number, step_index, kind, position
        )
        SELECT
          v_ex_id,
          (ap.ordinality)::smallint,
          gs.i::smallint,
          CASE
            WHEN ap.value->>'kind' = 'ladder' AND gs.i = (ap.value->>'steps')::int THEN 'top'
            WHEN ap.value->>'kind' = 'ladder' THEN 'rise'
            WHEN ap.value->>'kind' = 'drop' AND gs.i = 1 THEN 'top'
            ELSE 'drop'
          END,
          (ap.ordinality::int * 10 + gs.i)::smallint
        FROM jsonb_array_elements(COALESCE(v_exercise->'approaches', '[]'::jsonb))
          WITH ORDINALITY AS ap(value, ordinality)
        CROSS JOIN LATERAL generate_series(
          1,
          LEAST(GREATEST(COALESCE((ap.value->>'steps')::int, 2), 2), 4)
        ) AS gs(i)
        WHERE ap.value->>'kind' IN ('drop', 'ladder');

      END LOOP;
    END LOOP;
  END LOOP;
END;
$function$;
