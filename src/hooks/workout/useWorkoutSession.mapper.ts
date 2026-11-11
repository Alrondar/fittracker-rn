// src/hooks/workout/useWorkoutSession.mapper.ts
// Чистые функции маппинга для useWorkoutSession
import {
  ExerciseData,
  ExercisePainState,
  ProgressionPolicy,
  SetData,
  SetRole,
  SetStep,
} from '../../types/workout';
import { PainEvent } from '../../services/painService';
import {
  ChainStep,
  emptyStepsForTechnique,
  effortStep,
  groupSteps,
  roleFromLegacy,
  techniqueLabels,
  topStep,
} from '../../engine/setChain';
import { SessionWERow, SessionExerciseRow, RecentLog } from './useWorkoutSession.types';

interface ReferenceDataMap {
  [exerciseId: string]: {
    equipment: string[];
    injuries: string[];
    alternativeIds: string[];
  };
}

interface LogRow {
  set_number: number;
  weight_kg: number | null;
  reps: number | null;
  reps_left: number | null;
  reps_right: number | null;
  rpe: number | null;
  rir: number | null;
  difficulty: string | null;
  /** ENG-13: флаг разминочного сета */
  is_warmup?: boolean;
  /** ENG-13: оценка повторов для незавершённого сета */
  is_estimated_reps?: boolean;
  /** SET-TECH: роль ступени и номер логического подхода (миграция 20261102082000) */
  set_role?: string | null;
  set_group?: number | null;
}

/**
 * SET-TECH: строка плана ступени, как её отдаёт вложенный select снимка
 * (`workout_exercise_sets`). `kind` — текст из базы, приводится к роли ниже.
 */
interface PlannedStepLight {
  set_number: number;
  step_index: number;
  kind: string;
  target_weight_kg?: number | string | null;
  target_reps?: number | null;
}

const PLAN_ROLES: SetRole[] = ['working', 'warmup', 'top', 'drop', 'rise'];

const roleOf = (kind: string): SetRole =>
  (PLAN_ROLES as string[]).includes(kind) ? (kind as SetRole) : 'working';

/**
 * SET-TECH: строка лога → ступень для чистых функций движка. Числовые поля
 * остаются числами: строки — только для экрана.
 */
function toChainStep(log: LogRow): ChainStep {
  return {
    setNumber: log.set_number,
    setGroup: log.set_group ?? null,
    role: (log.set_role as SetRole) ?? roleFromLegacy(log.is_warmup),
    weightKg: log.weight_kg,
    reps: log.reps,
    repsLeft: log.reps_left,
    repsRight: log.reps_right,
    rpe: log.rpe,
  };
}

const str = (value: number | null | undefined): string => (value != null ? String(value) : '');
/**
 * Строит ExerciseData[] из workout_exercises + exercises + logs + referenceData.
 * PR6: painStateByExerciseId опционально — содержит per-exercise pain state.
 */
export function buildExercisesData(
  workoutExercises: SessionWERow[],
  exercisesById: Map<string, SessionExerciseRow>,
  logsByWorkoutExercise: Record<string, LogRow[]>,
  referenceData: ReferenceDataMap,
  painStateByExerciseId: Map<string, ExercisePainState> = new Map()
): ExerciseData[] {
  // ADD-BELOW (16.10): порядок экрана = order_index строк workout_exercises.
  // Сортировка стабильная, поэтому пока у всех строк order_index null (старые
  // тренировки), ничего не меняется: остаётся прежний порядок отдачи Postgres.
  // Равные order_index (перестановка в программе: синхронизация обновляла
  // position, но не order_index) дописываем по position, иначе их порядок
  // зависит от того, в каком порядке строки вернул Postgres.
  const ordered = [...workoutExercises].sort((a, b) => {
    const ai = a.order_index ?? Number.MAX_SAFE_INTEGER;
    const bi = b.order_index ?? Number.MAX_SAFE_INTEGER;
    if (ai !== bi) return ai - bi;
    const ap = a.position ?? Number.MAX_SAFE_INTEGER;
    const bp = b.position ?? Number.MAX_SAFE_INTEGER;
    if (ap !== bp) return ap - bp;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });

  return ordered
    .map((we): ExerciseData | null => {
      const exercise = exercisesById.get(we.exercise_id);
      if (!exercise) {
        console.warn('[useWorkoutSession] Exercise not found:', we.exercise_id);
        return null;
      }

      const targetSets = we.target_sets ?? 3;
      const savedLogs = logsByWorkoutExercise[we.id] || [];

      // SET-TECH (02.11): строки группируются в логические подходы по set_group.
      // Слот ставится по НОМЕРУ группы, а не по порядковому индексу группы в
      // списке: раньше строка с set_number 4 занимала слот 4 даже при дырке в
      // середине, и это сохраняем — иначе пропущенный подход уехал бы вверх, а
      // подсказка «прошлого раза» начала бы врать.
      // F2 (17.10): сетка не может быть уже того, что уже сохранено, — считаём
      // уже логические подходы, а не строки.
      const byNumber = new Map(savedLogs.map((log) => [log.set_number, log] as const));
      const logical = groupSteps(savedLogs.map(toChainStep));
      // SET-TECH К2: план ступеней (строка = ступень). Без него слот обычный.
      const plannedBySet = new Map<number, PlannedStepLight[]>();
      (we.workout_exercise_sets ?? []).forEach((row) => {
        const bucket = plannedBySet.get(row.set_number);
        if (bucket) bucket.push(row);
        else plannedBySet.set(row.set_number, [row]);
      });
      const maxPlannedGroup = plannedBySet.size ? Math.max(...Array.from(plannedBySet.keys())) : 0;
      const maxSavedGroup = logical.reduce((max, set) => Math.max(max, set.group), 0);
      const renderedSets = Math.max(targetSets, maxSavedGroup, maxPlannedGroup);

      const sets: SetData[] = [];
      for (let i = 0; i < renderedSets; i++) {
        // reps_left/right инициализируются пустыми строками: без ключей
        // isSetCompleted (set.reps_left !== '') считает пустой сет завершённым
        sets.push({ weight: '', reps: '', reps_left: '', reps_right: '' });
      }

      logical.forEach((set) => {
        const index = set.group - 1;
        if (index < 0 || index >= renderedSets) return;

        // Верхняя ступень — лицо подхода на экране и в движке; усилие держится
        // на последней заполненной ступени (вердикт 02.11: отметка одна на приём).
        const top = topStep(set) ?? set.steps[set.steps.length - 1];
        const effort = effortStep(set) ?? top;
        const topRow = byNumber.get(top.setNumber);
        const effortRow = byNumber.get(effort.setNumber);
        if (!topRow) return;

        const isChain = set.steps.length > 1;
        // Разминочным слот считается, когда в нём нет ни одной учётной ступени:
        // одиночная разминочная строка и приём целиком из подводок — один случай.
        const warmupOnly = set.steps.every((s) => s.role === 'warmup');

        const steps: SetStep[] | undefined = isChain
          ? set.steps.map((s) => {
              const row = byNumber.get(s.setNumber);
              return {
                weight: str(row?.weight_kg),
                reps: str(row?.reps),
                reps_left: str(row?.reps_left),
                reps_right: str(row?.reps_right),
                role: s.role,
              };
            })
          : undefined;

        sets[index] = {
          ...sets[index],
          weight: str(topRow.weight_kg),
          reps: str(topRow.reps),
          reps_left: str(topRow.reps_left),
          reps_right: str(topRow.reps_right),
          rpe: effortRow?.rpe ?? null,
          rir: effortRow?.rir ?? null,
          difficulty: (effortRow?.difficulty as SetData['difficulty']) ?? null,
          // ENG-13: warmup + estimated reps
          isWarmup: warmupOnly,
          estimatedReps:
            effortRow?.is_estimated_reps && typeof effortRow.reps === 'number'
              ? effortRow.reps
              : null,
          // SET-TECH: приём целиком из унаследованных строк не собрать — здесь
          // только то, что приехало с новыми колонками.
          setRole: top.role,
          setGroup: isChain ? set.group : null,
          steps,
        };
      });

      // SET-TECH: приём у слота либо из плана (`planned_steps` — включён
      // настройками), либо из записанной цепочки. Тип определяется по ролям
      // ступеней: есть сброс — «Дроп-сет», есть подъём — «Лестница».
      const kindFromSteps = (list: SetStep[] | undefined) => {
        if (!list) return null;
        if (list.some((s) => s.role === 'drop')) return 'drop' as const;
        if (list.some((s) => s.role === 'rise')) return 'ladder' as const;
        return null;
      };
      const kindFromPlan = (rows: PlannedStepLight[] | undefined) => {
        if (!rows || rows.length < 2) return null;
        if (rows.some((r) => r.kind === 'drop')) return 'drop' as const;
        if (rows.some((r) => r.kind === 'rise')) return 'ladder' as const;
        return null;
      };
      const targetsOf = (rows: PlannedStepLight[]): SetStep[] =>
        rows.map((row) => ({
          weight: row.target_weight_kg != null ? String(row.target_weight_kg) : '',
          reps: row.target_reps != null ? String(row.target_reps) : '',
          role: roleOf(row.kind),
        }));

      for (let i = 0; i < sets.length; i++) {
        const slot = sets[i];
        const planned = plannedBySet.get(i + 1);
        const kind = slot.techniqueKind ?? kindFromSteps(slot.steps) ?? kindFromPlan(planned);
        if (!kind) continue;
        const steps =
          slot.steps && slot.steps.length > 1
            ? slot.steps
            : emptyStepsForTechnique(kind, planned?.length ?? 2);
        sets[i] = {
          ...slot,
          techniqueKind: kind,
          steps,
          targets: planned ? targetsOf(planned) : slot.targets,
        };
      }

      // Подписи кнопок: счёт в каждом упражнении начинается заново и идёт
      // отдельно по типу приёма (вердикт 02.11) — «Дроп-сет 1», «Лестница 1»,
      // «Дроп-сет 2» …
      const labels = techniqueLabels(sets.map((slot) => slot.techniqueKind ?? null));
      for (let i = 0; i < sets.length; i++) {
        if (sets[i].techniqueKind && labels[i]) {
          sets[i] = { ...sets[i], techniqueLabel: labels[i] };
        }
      }

      const refs = referenceData[exercise.id] ?? {
        equipment: [],
        injuries: [],
        alternativeIds: [],
      };

      return {
        workout_exercise_id: we.id,
        id: exercise.id,
        name: exercise.name,
        primary_muscles: exercise.primary_muscles || [],
        secondary_muscles: exercise.secondary_muscles || [],
        technique: exercise.technique || '',
        equipment: refs.equipment,
        settings: exercise.settings || '',
        benefits: exercise.benefits || '',
        risks: exercise.risks || '',
        injuries: refs.injuries,
        alternatives: refs.alternativeIds,
        media_url: exercise.media_url ?? null,
        target_sets: targetSets,
        rest_seconds: we.rest_seconds ?? 90,
        intensity: we.intensity || 'medium',
        sets,
        reps_range: we.target_reps_range || undefined,
        target_rpe: we.target_rpe,
        // FD-4: политика доехала до движка (была всегда undefined → linear)
        progression_policy: (we.progression_policy as ProgressionPolicy | null) ?? 'linear',
        // PR6: pain state из pain_events для этого упражнения (если есть)
        painState: painStateByExerciseId.get(exercise.id) ?? null,
      };
    })
    .filter((exercise): exercise is ExerciseData => exercise !== null);
}

/**
 * Строит Map предыдущих логов по exercise_id → номер логического подхода.
 * FEAT-1.1 v2: данные из последней завершённой тренировки.
 * SET-TECH (02.11): ключом стал номер группы, а не номер строки. Для всей
 * existing истории (set_group = null) группа = set_number, то есть ключ
 * не меняется; для приёма из трёх ступеней три строки дают ОДНО значение —
 * верхнюю ступень. Без этого подсказка «прошлого раза» сравнивала бы вес 12 кг
 * с хвостом сброса 5 кг и утаскивала рекомендацию вниз.
 */
export function buildPrevLogsByExerciseId(
  recentLogs: RecentLog[]
): Map<string, Map<number, { weight_kg: number | null; reps: number | null; rpe: number | null }>> {
  const prevLogsByExerciseId = new Map<
    string,
    Map<number, { weight_kg: number | null; reps: number | null; rpe: number | null }>
  >();
  // Маркер «последнего занятия» по упражнению: запрос отсортирован по created_at
  // DESC, поэтому первая встреченная строка и есть самая свежая тренировка.
  const sessionByExercise = new Map<string, string | null>();
  const rowsByExercise = new Map<string, Map<number, ChainStep[]>>();

  const chainStepOf = (log: RecentLog): ChainStep => ({
    setNumber: log.set_number as number,
    setGroup: log.set_group ?? null,
    role: (log.set_role as SetRole) ?? 'working',
    weightKg: log.weight_kg,
    reps: log.reps,
    repsLeft: log.reps_left ?? null,
    repsRight: log.reps_right ?? null,
    rpe: log.rpe,
  });

  recentLogs.forEach((log) => {
    const we = log.workout_exercises;
    const exId = Array.isArray(we) ? we[0]?.exercise_id : we?.exercise_id;
    if (!exId || log.set_number == null) return;
    const workoutId = (Array.isArray(we) ? we[0]?.workout_id : we?.workout_id) ?? null;

    const marker = sessionByExercise.get(exId);
    if (marker === undefined) sessionByExercise.set(exId, workoutId);
    // Чужие занятия тому же упражнению не нужны: у них номера групп совпадают
    // по построению, и цепочка склеилась бы из двух тренировок.
    else if (marker !== workoutId) return;

    const group = log.set_group ?? log.set_number;
    let byGroup = rowsByExercise.get(exId);
    if (!byGroup) {
      byGroup = new Map();
      rowsByExercise.set(exId, byGroup);
    }
    const bucket = byGroup.get(group);
    if (!bucket) {
      byGroup.set(group, [chainStepOf(log)]);
    } else if (workoutId != null) {
      // Маркер сессии есть → достраиваем цепочку этого занятия.
      bucket.push(chainStepOf(log));
    }
    // Маркера нет (легаси-строки без привязки к занятию) → берём только первую
    // строку группы: ровно то поведение, что было до трека.
  });

  rowsByExercise.forEach((byGroup, exId) => {
    if (!prevLogsByExerciseId.has(exId)) prevLogsByExerciseId.set(exId, new Map());
    const target = prevLogsByExerciseId.get(exId)!;

    byGroup.forEach((steps, group) => {
      const logical = { group, steps };
      const top = topStep(logical) ?? steps[steps.length - 1];
      const effort = effortStep(logical) ?? top;
      // VF-2: повторы unilateral — сумма по сторонам, как в utils/reps
      const eff = top.reps ?? (top.repsLeft ?? 0) + (top.repsRight ?? 0);
      target.set(group, {
        weight_kg: top.weightKg,
        reps: eff > 0 ? eff : null,
        rpe: effort?.rpe ?? null,
      });
    });
  });

  return prevLogsByExerciseId;
}

/**
 * Внедряет previous* в каждый сет по его номеру
 */ export function injectPreviousData(
  exercisesData: ExerciseData[],
  prevLogsByExerciseId: Map<
    string,
    Map<number, { weight_kg: number | null; reps: number | null; rpe: number | null }>
  >
): ExerciseData[] {
  return exercisesData.map((ex) => {
    const bySet = prevLogsByExerciseId.get(ex.id);
    return {
      ...ex,
      sets: ex.sets.map((set, i) => {
        const prev = bySet?.get(i + 1);
        return {
          ...set,
          previousWeight: prev?.weight_kg ?? null,
          previousReps: prev?.reps ?? null,
          previousRpe: prev?.rpe ?? null,
        };
      }),
    };
  });
}
/**
 * PR6: строит Map exercise_id → ExercisePainState из PainEvent[].
 * Берёт первый (самый свежий) event для каждого exercise_id —
 * getPainEventsForWorkout сортирует по occurred_at DESC,
 * поэтому первый найденный для exercise_id = актуальный.
 */
export function buildPainStateMap(painEvents: PainEvent[]): Map<string, ExercisePainState> {
  const map = new Map<string, ExercisePainState>();
  for (const event of painEvents) {
    if (!event.exercise_id) continue;
    if (map.has(event.exercise_id)) continue; // берём первый (самый свежий)
    map.set(event.exercise_id, {
      painLevel: event.pain_level,
      painType: event.pain_type,
      bodyPart: event.body_part,
      stopExercise: event.stop_exercise,
      notes: event.notes,
    });
  }
  return map;
}
