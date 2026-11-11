// src/hooks/workout/setRowExpansion.ts
// SET-TECH К1: развёртка слотов экрана в плоские строки логов.
// Чистая функция без тяги на сервисы — поэтому она в отдельном файле и её
// видно офлайн-харнесом (scripts/check-set-chain.ts).
import { SetData, SetRole, SetStep } from '../../types/workout';

/**
 * Строка, которая уходит в `upsert_workout_logs`. Одна строка = одна ступень;
 * `set_group` = номер слота (логического подхода), поэтому слот после
 * перезахода встанет на своё место даже при дырке в нумерации.
 */
export interface OutboundLogRow {
  set_number: number;
  set_group: number;
  set_role: SetRole;
  weight_kg: number | null;
  reps: number | null;
  reps_left: number | null;
  reps_right: number | null;
  completed_at: string;
  rpe: number | null;
  rir: number | null;
  difficulty: string | null;
  is_warmup: boolean;
  is_estimated_reps: boolean;
}

const toNumber = (
  value: string | undefined | null,
  parse: (raw: string) => number
): number | null => {
  if (value == null || value === '') return null;
  const parsed = parse(value);
  return Number.isFinite(parsed) ? parsed : null;
};

const isFilledStep = (step: SetStep): boolean =>
  [step.weight, step.reps, step.reps_left, step.reps_right].some((v) => v != null && v !== '');

/**
 * Правила (спека SET-TECH §5.2 и §11):
 *  • обычный слот → одна строка, как сегодня; роль выводится из флага
 *    «разминочный», если роль не задана явно;
 *  • приём → по одной строке на ступень, у всех общий `set_group`;
 *  • усилие (RPE/RIR/сложность) и оценка повторов пишутся только на последнюю
 *    заполненную ступень: отметка одна на весь приём (вердикт 02.11), а
 *    продублированная на каждую ступень она удвоила бы учёт усталости;
 *  • пустые строки вырезаются (наследие F3: подход без веса и без обратной
 *    связи в базу не уходит), а `set_number` проставляется СКВОЗНО по уже
 *    отфильтрованным строкам — он обязан оставаться уникальным номером строки,
 *    на него опираются история «прошлого раза» и порядок строк на экране.
 */
export function buildLogRows(sets: SetData[], completedAt: string): OutboundLogRow[] {
  const draft: Omit<OutboundLogRow, 'set_number'>[] = [];

  sets.forEach((slot, index) => {
    const group = index + 1;
    const steps = slot.steps;
    const isChain = !!steps && steps.length > 1;
    const warmup = !!slot.isWarmup;

    if (!isChain) {
      draft.push({
        set_group: group,
        set_role: slot.setRole ?? (warmup ? 'warmup' : 'working'),
        weight_kg: toNumber(slot.weight, parseFloat),
        reps: toNumber(slot.reps, parseInt) ?? slot.estimatedReps ?? null,
        reps_left: toNumber(slot.reps_left, parseInt),
        reps_right: toNumber(slot.reps_right, parseInt),
        completed_at: completedAt,
        rpe: slot.rpe ?? null,
        rir: slot.rir ?? null,
        difficulty: slot.difficulty ?? null,
        is_warmup: slot.setRole === 'warmup' || warmup,
        is_estimated_reps: slot.reps === '' && slot.estimatedReps != null,
      });
      return;
    }

    const chain = steps as SetStep[];
    const effortIndex = chain.reduce((last, step, si) => (isFilledStep(step) ? si : last), -1);

    chain.forEach((step, si) => {
      const carriesEffort = si === effortIndex;
      draft.push({
        set_group: group,
        set_role: step.role,
        weight_kg: toNumber(step.weight, parseFloat),
        reps: toNumber(step.reps, parseInt),
        reps_left: toNumber(step.reps_left, parseInt),
        reps_right: toNumber(step.reps_right, parseInt),
        completed_at: completedAt,
        rpe: carriesEffort ? (slot.rpe ?? null) : null,
        rir: carriesEffort ? (slot.rir ?? null) : null,
        difficulty: carriesEffort ? (slot.difficulty ?? null) : null,
        is_warmup: step.role === 'warmup',
        is_estimated_reps: carriesEffort && slot.reps === '' && slot.estimatedReps != null,
      });
    });
  });

  const meaningful = draft.filter(
    (row) =>
      row.weight_kg !== null ||
      row.reps !== null ||
      row.reps_left !== null ||
      row.reps_right !== null ||
      row.rpe !== null ||
      row.rir !== null ||
      row.difficulty !== null
  );

  return meaningful.map((row, position) => ({ ...row, set_number: position + 1 }));
}
