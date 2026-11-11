export type Difficulty = 'easy' | 'moderate' | 'hard' | 'max';

// P1.1: Политики прогрессии
export type ProgressionPolicy = 'linear' | 'double_progression' | 'greyskull' | 'time_based';

export type SetFeedbackPatch = Partial<
  Pick<SetData, 'rpe' | 'rir' | 'difficulty' | 'isWarmup' | 'estimatedReps'>
>;

/**
 * SET-TECH (02.11): роль строки подхода. Строка лога = одна ступень, поэтому роль
 * живёт на строке: `top` — верхняя ступень приёма (с неё берутся рекорд и
 * рекомендация), `drop` — ступень сброса веса вниз, `rise` — ступень подъёма веса
 * вверх (приём «Лестница»; в объёме состоит, в рекорд не идёт), `warmup` —
 * разминочная/подводящая (наследник флага «разминочный»), `working` — обычный
 * одиночный подход. Правила учёта по ролям — src/engine/setChain.ts и спека
 * SET-TECH §11.
 */
export type SetRole = 'working' | 'warmup' | 'top' | 'drop' | 'rise';

/**
 * Ступень приёма в терминах экрана: поля строковые, их вводит человек. Усилие (RPE)
 * здесь не хранится — отметка одна на весь подход (вердикт 02.11): она живёт на
 * SetData.rpe, а запись кладёт значение в последнюю ступень цепочки.
 */
export interface SetStep {
  weight: string;
  reps: string;
  reps_left?: string;
  reps_right?: string;
  role: SetRole;
  /**
   * Вес подставлен подсказкой приёма, а не вписан руками (вердикт 4.20). Такая
   * ячейка перезаписывается следующей подсказкой: человек печатает «20», и после
   * промежуточного «2» подставленная ступень должна пересчитаться, а не
   * застревать на месте. Ручная правка флаг снимает.
   */
  suggested?: boolean;
}

/**
 * SET-TECH: какой приём включён у подхода. `drop` — «Дроп-сет» (вес падает),
 * `ladder` — «Лестница» (вес растёт). Включается только человеком в настройках
 * упражнения, по умолчанию приёма нет (вердикт владельца 02.11).
 */
export type TechniqueKind = 'drop' | 'ladder';

/** Плоская строка плана ступеней, как она лежит в *_exercise_sets. */
export interface PlannedStepRow {
  set_number: number;
  step_index: number;
  kind: SetRole;
  target_weight_kg?: number | null;
  target_reps?: number | null;
}

export interface SetData {
  weight: string;
  reps: string;
  reps_left?: string; // P0.2: для unilateral-упражнений
  reps_right?: string; // P0.2: для unilateral-упражнений
  rpe?: number | null;
  rir?: number | null;
  difficulty?: Difficulty | null;
  /**
   * ENG-13: флаг разминочного подхода. Разминочные сеты исключаются из расчёта
   * прогрессии (не влияют на оценку усталости и базовый вес рекомендации).
   * При toggle on на последнем сете — автоматически добавляется новый рабочий сет.
   */
  isWarmup?: boolean;
  /**
   * SET-TECH: ступени приёма. Пусто или одна ступень = обычный подход; больше —
   * подход-приём, и тогда weight/reps этого слота на экране не рисуются: вместо
   * них кнопка, открывающая таблицу ступеней (спека §6.1–6.3).
   */
  steps?: SetStep[];
  /** SET-TECH: роль строки для подходов без цепочки (наследник isWarmup). */
  setRole?: SetRole;
  /** SET-TECH: номер логического подхода; null = строка сама является подходом. */
  setGroup?: number | null;
  /** SET-TECH: включённый приём слота (`drop` / `ladder`), null — приёма нет.
   * Не путать с `ExerciseData.technique` — там текст описания техники. */
  techniqueKind?: TechniqueKind | null;
  /** Готовая подпись кнопки для сетки: «Дроп-сет 1», «Лестница 2» … */
  techniqueLabel?: string;
  /** Цели ступеней из плана (тот же формат, что `steps`) — подсказка на экране. */
  targets?: SetStep[];
  // FEAT-1.1: данные из последней тренировки для подсказки прогрессии
  previousWeight?: number | null;
  previousReps?: number | null;
  previousRpe?: number | null;
  /** ENG-13: Estimated reps for incomplete set (user estimate or projected) */
  estimatedReps?: number | null;
}

// PR6: per-exercise pain state из pain_events (для prefill в PainSheet + visual affordance).
export interface ExercisePainState {
  painLevel: number; // 0–3
  painType: string | null; // PainType как string (чтобы не зависеть от painService)
  bodyPart: string | null;
  stopExercise: boolean;
  notes: string | null;
}

export interface ExerciseData {
  id: string;
  workout_exercise_id: string;
  name: string;
  primary_muscles: string[];
  secondary_muscles: string[];
  technique: string;
  equipment: string[];
  settings: string;
  benefits: string;
  risks: string;
  injuries: string[];
  alternatives: string[];
  media_url: string | null;
  target_sets: number;
  rest_seconds: number;
  intensity: string;
  sets: SetData[];
  reps_range?: string;
  /** Фича 2: Целевой RPE для упражнения (1-10). Если задан, прогрессия учитывает не только повторы, но и субъективную сложность. */
  target_rpe?: number | null;
  // PR6: pain state из pain_events (null = не отмечено в этой тренировке)
  painState?: ExercisePainState | null;
  /** UX-3a (I-5): all-time max вес (кг) по упражнению — для живого PR-момента.
   *  null/undefined = данные ещё не догружены (PR не триггерится). */
  personalBest?: number | null;
  /** P1.1: Политика прогрессии (linear, double_progression, greyskull, time_based) */
  progression_policy?: ProgressionPolicy;
  /**
   * ADD-BELOW (16.10): блок добавлен человеком из поиска в этой сессии, а не
   * пришёл из плана. Только локальный флаг: у строки есть workout_exercise_id,
   * по нему и удаляем. Даёт карточке кнопку «Убрать».
   */
  isAddedHere?: boolean;
}

export interface AlternativeExercise {
  id: string;
  name: string;
  primary_muscles: string[];
  secondary_muscles: string[];
  technique: string;
  equipment: string[];
  settings: string;
  benefits: string;
  risks: string;
  injuries: string[];
  media_url: string | null;
  reps_range?: string;
  /** ENG-5: тип связи для бейджа (↗ прогрессия / ↘ упрощение / вариант). */
  relation_type?: 'variation' | 'alternative' | 'regression' | 'progression' | null;
  /**
   * Позиция 9-2: до трёх коротких причин, почему движок поставил эту замену
   * выше остальных. Пусто, когда объяснять нечем (например, связи не совпали).
   */
  reasons?: string[];
  /**
   * ADD-BELOW: id связанных упражнений из каталога. Нужны, чтобы блок,
   * добавленный из поиска, сразу умел показывать свои замены, а не получал их
   * только после перезахода на экран.
   */
  alternatives?: string[];
}
// Display mode для карточек упражнений в тренировке
export type WorkoutCardDisplayMode = 'training' | 'balanced' | 'learn';
