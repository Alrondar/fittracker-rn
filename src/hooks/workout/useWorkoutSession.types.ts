// src/hooks/workout/useWorkoutSession.types.ts
// Внутренние типы join-структур для useWorkoutSession (ARCH-6)

export interface SessionExerciseRow {
  id: string;
  name: string;
  primary_muscles: string[] | null;
  secondary_muscles: string[] | null;
  technique: string | null;
  settings: string | null;
  benefits: string | null;
  risks: string | null;
  media_url: string | null;
}

export interface SessionWERow {
  id: string;
  exercise_id: string;
  target_sets: number | null;
  rest_seconds: number | null;
  intensity: string | null;
  target_reps_range: string | null;
  /** Фича 2: Целевой RPE для упражнения (1-10). */
  target_rpe: number | null;
  /** FD-4: политика прогрессии из снапшота (миграция 20260925161000). */
  progression_policy?: string | null;
  /**
   * ADD-BELOW (16.10): порядок строк экрана. Раньше он не выбирался вовсе —
   * список жил в том порядке, в который их вернул Postgres (то есть порядок
   * вставки), и вставка упражнения «под» конкретным не переживала перезаход.
   */
  order_index?: number | null;
  /**
   * SET-TECH К2: план ступеней упражнения (строка = ступень), вложенный select
   * `workout_exercise_sets`. Пусто/undefined — приёма нет, слоты обычные.
   */
  workout_exercise_sets?:
    | {
        set_number: number;
        step_index: number;
        kind: string;
        target_weight_kg?: number | string | null;
        target_reps?: number | null;
      }[]
    | null;
  position?: number | null;
}

export interface SessionWorkoutRow {
  name: string;
  program_id: string | null;
  started_at: string | null;
  finished_at: string | null;
  /** Позиция 7-6: пропущенное занятие можно открыть и пройти; отметка снимается
   *  с первым сохранённым подходом. В офлайн-снимке колонки может не быть. */
  skipped_at?: string | null;
  duration_seconds: number | null;
  workout_exercises: SessionWERow[] | null;
}

// FEAT-1.1: тип для вложенного select последних логов
export interface RecentLog {
  weight_kg: number | null;
  reps: number | null;
  /** VF-2: unilateral-повторы для effectiveReps(previous) */
  reps_left?: number | null;
  reps_right?: number | null;
  rpe: number | null;
  set_number: number | null;
  /**
   * SET-TECH: принадлежность строки логическому подходу и её роль. До миграции
   * (и во всей истории) = null; тогда группа = set_number, а роль выводится из
   * флага «разминочный» — поведение прежнее.
   */
  set_group?: number | null;
  set_role?: string | null;
  /** Позиция 5: время подхода нужно, чтобы восстановить порядок занятий в серии. */
  created_at?: string | null;
  workout_exercises:
    | { exercise_id: string; workout_id?: string | null }
    | { exercise_id: string; workout_id?: string | null }[]
    | null;
}
