// src/engine/setChain.ts
// SET-TECH: подход перестаёт быть атомом — внутри него появляются ступени
// (сброс весом вниз — «Дроп-сет», подъём весом вверх — «Лестница»). Чистые
// функции, без React и Supabase, как остальное в src/engine/.
//
// Правила взяты из спеки `spark-output/specs/SET-TECH-set-techniques.md`:
//   §11 — что входит в объём, что даёт рекорд, что считает счётчик;
//   §5.2 — плоское хранение: одна строка = одна ступень, `set_number` остаётся
//          уникальным порядковым номером строки, а принадлежность подходу задаёт
//          `set_group`. Поэтому ключ нигде не коллизируется и история
//          «прошлого раза» продолжает работать по номеру строки.
//   §4.10 — предел 4 ступени в подходе.
//
// Термины (§2 спеки): подход — логическая единица плана; ступень — одна запись
// «вес × повторы» внутри него; приём — подход из нескольких ступеней.
import type { SetData, SetRole, SetStep, TechniqueKind, PlannedStepRow } from '../types/workout';
import { snapToLoadable, stepLoadable } from './loadables';

/** Вердикт владельца 02.11: больше четырёх ступеней в подходе не заводим. */
export const MAX_STEPS = 4;

/**
 * Роли ступеней по типу приёма. У «Дроп-сета» верх — первая (самая тяжёлая)
 * ступень, дальше сброс; у «Лестницы» верх — последняя, подъёмные ступени идут
 * до неё. Порядок важен: он же определяет, что попадёт в рекорд (см. topStep).
 */
export function rolesForTechnique(kind: TechniqueKind, steps: number): SetRole[] {
  const count = Math.min(Math.max(steps, 2), MAX_STEPS);
  if (kind === 'ladder') {
    return Array.from({ length: count }, (_, i) => (i === count - 1 ? 'top' : 'rise'));
  }
  return Array.from({ length: count }, (_, i) => (i === 0 ? 'top' : 'drop'));
}

/** Пустые ступени приёма для слота (вес и повторы впишет человек). */
export function emptyStepsForTechnique(kind: TechniqueKind, steps: number): SetStep[] {
  return rolesForTechnique(kind, steps).map((role) => ({
    weight: '',
    reps: '',
    reps_left: '',
    reps_right: '',
    role,
  }));
}

/** Строки плана ступеней — то, что пишется в `*_exercise_sets`. */
export function plannedRowsForTechnique(
  setNumber: number,
  kind: TechniqueKind,
  steps: number,
  targets?: SetStep[]
): PlannedStepRow[] {
  return rolesForTechnique(kind, steps).map((role, i) => ({
    set_number: setNumber,
    step_index: i + 1,
    kind: role,
    target_weight_kg: toNum(targets?.[i]?.weight),
    target_reps: toNum(targets?.[i]?.reps),
  }));
}

const toNum = (value: string | undefined): number | null => {
  if (value == null || value === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
};

const round2 = (n: number): number => Math.round((n + Number.EPSILON) * 100) / 100;

/**
 * Вердикт владельца 03.11: закономерность приёма по умолчанию — 30 % на ступень
 * (у «Дроп-сета» вниз, у «Лестницы» вверх). Константа круга: поле «шаг ступени»
 * в редакторе появится позже.
 */
export const TECHNIQUE_STEP_RATIO = 0.3;

/**
 * Следующая ступень после given веса: ×0,7 для «Дроп-сета», ×1,3 для «Лестницы»,
 * округление до номинала, который реально повесить (`loadables`: гантели 1–10 с
 * шагом 1, 10–50 с шагом 2, дальше 2,5; штанга 2,5; гиря 4; блок 5). Если
 * округление съело изменение (блок 5 кг × 0,7 = 3,5 → снова 5), берём соседний
 * доступный вес: «сброс», который не снижает, хуже отсутствия подсказки.
 * null — дальше подсказывать некуда (упёрлись в минимальный номинал).
 */
export function nextStepWeight(
  kind: TechniqueKind,
  fromWeightKg: number,
  equipment?: (string | null)[] | string | null,
  barWeightKg = 0
): number | null {
  if (!Number.isFinite(fromWeightKg) || fromWeightKg <= 0) return null;
  const direction = kind === 'ladder' ? 1 : -1;
  const raw = fromWeightKg * (1 + direction * TECHNIQUE_STEP_RATIO);
  const snapped = snapToLoadable(raw, equipment, barWeightKg);
  const value =
    snapped === null || snapped === fromWeightKg
      ? stepLoadable(fromWeightKg, direction > 0 ? 'up' : 'down', equipment, barWeightKg)
      : snapped;
  if (!Number.isFinite(value) || value <= 0 || value === fromWeightKg) return null;
  return round2(value);
}

/**
 * Цепочка весов от первой ступени: каждая следующая считается **от предыдущей**
 * (10 → 7 → 5 → 3, а не 10 → 7 → 4,9 → 3,4). Нулевой элемент — введённый вес
 * как есть. Подсказка касается только веса: повторы человек вписывает сам.
 */
export function suggestStepWeights(
  kind: TechniqueKind,
  firstWeightKg: number,
  steps: number,
  equipment?: (string | null)[] | string | null,
  barWeightKg = 0
): number[] {
  const count = Math.min(Math.max(steps, 2), MAX_STEPS);
  if (!Number.isFinite(firstWeightKg) || firstWeightKg <= 0) return [];
  const out: number[] = [round2(firstWeightKg)];
  for (let i = 1; i < count; i++) {
    const next = nextStepWeight(kind, out[i - 1], equipment, barWeightKg);
    if (next === null) break;
    out.push(next);
  }
  return out;
}

/**
 * Подставить подсказку весов в таблицу ступеней. Заполняются пустые ячейки и
 * те, что подставила прежняя подсказка (`suggested`) — иначе печать «20»
 * через промежуточное «2» оставила бы вторую ступень прилипшей к 1 кг. Ячейки
 * с вписанным руками весом не трогаются и сами становятся отправной точкой
 * цепочки. Если менять нечего — массив возвращается тем же объектом.
 */
export function fillSuggestedWeights(
  steps: SetStep[],
  kind: TechniqueKind,
  equipment?: (string | null)[] | string | null,
  barWeightKg = 0
): SetStep[] {
  if (steps.length < 2) return steps;
  const first = toNum(steps[0]?.weight);
  if (first === null) return steps;
  let cursor = first;
  let changed = false;
  const next = steps.map((step, i) => {
    if (i === 0) return step;
    const entered = toNum(step.weight);
    if (entered !== null && !step.suggested) {
      cursor = entered;
      return step;
    }
    const suggested = nextStepWeight(kind, cursor, equipment, barWeightKg);
    if (suggested === null) {
      if (entered !== null) cursor = entered;
      return step;
    }
    cursor = suggested;
    changed = true;
    return { ...step, weight: String(suggested), suggested: true };
  });
  return changed ? next : steps;
}

/**
 * Подписи кнопок по всему упражнению: счёт ведётся **в каждом упражнении заново**
 * и отдельно для каждого приёма (вердикт 02.11) — «Дроп-сет 1», «Лестница 1»,
 * следующий дроп в том же упражнении = «Дроп-сет 2».
 */
export function techniqueLabels(
  kinds: (TechniqueKind | null | undefined)[]
): (string | undefined)[] {
  const counters: Record<TechniqueKind, number> = { drop: 0, ladder: 0 };
  const names: Record<TechniqueKind, string> = { drop: 'Дроп-сет', ladder: 'Лестница' };
  return kinds.map((kind) => {
    if (!kind) return undefined;
    counters[kind] += 1;
    return `${names[kind]} ${counters[kind]}`;
  });
}

// ---------------------------------------------------------------------------
// Приём на слоте экрана (SetData). Вердикт владельца 02.11: приём НЕ включается
// тапом по карточке — его включают настройками упражнения (шестерёнка на экране
// тренировки и редактор программы), поэтому здесь только сборка и снятие слотов
// по списку настроек, а вход в таблицу — кнопка, которая появляется у включённого
// слота.
// ---------------------------------------------------------------------------

/** Выбор приёма для одного подхода: `kind = null` — без приёма. */
export interface TechniqueChoice {
  kind: TechniqueKind | null;
  /** Число ступеней (2..MAX_STEPS), по умолчанию 2. */
  steps?: number;
}

/**
 * Тип подхода в списке настроек (вердикт 03.11): обычный, связка (в этом круге —
 * заглушка: метка пишется в черновик программы, на день не влияет), сброс и
 * подъём. Порядок перебора — тот же, что в списке.
 */
export const APPROACH_OPTIONS = ['normal', 'superset', 'drop', 'ladder'] as const;
export type ApproachOption = (typeof APPROACH_OPTIONS)[number];

/** Надписи списка: те же слова, что на кнопке в карточке (§2 спеки). */
export const APPROACH_LABELS: Record<ApproachOption, string> = {
  normal: 'без приёма',
  superset: 'Суперсет',
  drop: 'Дроп-сет',
  ladder: 'Лестница',
};

/** Цикл по тапу. `withSuperset` — false на экране тренировки: там связку включают только из программы. */
export function nextApproachOption(current: ApproachOption, withSuperset = true): ApproachOption {
  const list: readonly ApproachOption[] = withSuperset
    ? APPROACH_OPTIONS
    : ['normal', 'drop', 'ladder'];
  const index = list.indexOf(current);
  return list[(index + 1) % list.length];
}

/** Тип подхода → приём слота. «Суперсет» — не приём: подходов он не имеет. */
export function approachToChoice(option: ApproachOption, steps = 2): TechniqueChoice {
  return { kind: option === 'drop' || option === 'ladder' ? option : null, steps };
}

/** Приём слота → тип подхода в списке. */
export function choiceToApproach(choice: TechniqueChoice, superset = false): ApproachOption {
  if (choice.kind) return choice.kind;
  return superset ? 'superset' : 'normal';
}

/** Метка круга связки по счёту в дне: A1, A2, … (заглушка К3). */
export function supersetLabel(ordinal: number): string {
  return `A${Math.max(1, ordinal)}`;
}

/**
 * Зеркало верхней ступени в поля слота. Движок, чипы, подсказка «прошлого раза»
 * и рекорд читают `SetData.weight/reps`, поэтому для приёма там обязан лежать
 * верх цепочки, а не пустота (спека §11: рекорд и база рекомендации — по верхней
 * ступени). На экране слота приёма эти поля не рисуются: вместо них кнопка.
 */
export function mirrorTopStep(set: SetData): SetData {
  const steps = set.steps;
  if (!steps || steps.length === 0) return set;
  const top = steps.find((s) => s.role === 'top') ?? steps[0];
  return {
    ...set,
    weight: top.weight,
    reps: top.reps,
    reps_left: top.reps_left ?? '',
    reps_right: top.reps_right ?? '',
  };
}

/** Снять приём: вписанное не выбрасываем — верх цепочки становится значением слота. */
function withoutTechnique(slot: SetData): SetData {
  const top = slot.steps?.find((s) => s.role === 'top') ?? slot.steps?.[0];
  return {
    ...slot,
    steps: undefined,
    targets: undefined,
    techniqueKind: null,
    techniqueLabel: undefined,
    setGroup: null,
    weight: top?.weight ?? slot.weight,
    reps: top?.reps ?? slot.reps,
    reps_left: top?.reps_left ?? slot.reps_left,
    reps_right: top?.reps_right ?? slot.reps_right,
  };
}

/**
 * Включить приём у слота. Смена типа приёма не стирает уже вбитые цифры: ступень
 * на своём месте сохраняет вес и повторы, роль берётся из нового типа.
 */
function withTechnique(slot: SetData, kind: TechniqueKind, steps: number): SetData {
  const count = Math.min(Math.max(steps, 2), MAX_STEPS);
  const fresh = emptyStepsForTechnique(kind, count);
  const previous = slot.steps && slot.steps.length > 0 ? slot.steps : null;
  const merged = fresh.map((step, i) => {
    const old = previous?.[i];
    if (!old) return step;
    return {
      ...step,
      weight: old.weight,
      reps: old.reps,
      reps_left: old.reps_left,
      reps_right: old.reps_right,
    };
  });
  return mirrorTopStep({ ...slot, techniqueKind: kind, steps: merged });
}

/**
 * Пересобрать слоты упражнения по списку настроек (по одному выбору на подход).
 * Подписи кнопок пересчитываются здесь же — счёт в каждом упражнении заново.
 */
export function applyTechniquesToSets(sets: SetData[], choices: TechniqueChoice[]): SetData[] {
  const next = sets.map((slot, i) => {
    const choice = choices[i];
    if (!choice?.kind) return withoutTechnique(slot);
    return withTechnique(slot, choice.kind, choice.steps ?? 2);
  });
  const labels = techniqueLabels(next.map((slot) => slot.techniqueKind ?? null));
  return next.map((slot, i) =>
    slot.techniqueKind && labels[i] ? { ...slot, techniqueLabel: labels[i] } : slot
  );
}

/** Текущие приёмы слотов — тем же списком, который ждёт `applyTechniquesToSets`. */
export function techniquesOfSets(sets: SetData[]): TechniqueChoice[] {
  return sets.map((slot) => ({
    kind: slot.techniqueKind ?? null,
    steps: slot.steps?.length ?? 2,
  }));
}

/**
 * Отличается ли выбор от того, что уже включено. Нужен потому, что шторка
 * сохраняет список всегда: без проверки каждый тап по «Сохранить» (даже ради
 * одного отдыха) пересылал бы ступени в журнал и перезаписывал план дня.
 */
export function techniquesChanged(before: TechniqueChoice[], after: TechniqueChoice[]): boolean {
  if (before.length !== after.length) return true;
  return after.some(
    (choice, i) =>
      (choice.kind ?? null) !== (before[i]?.kind ?? null) ||
      (choice.steps ?? 2) !== (before[i]?.steps ?? 2)
  );
}

/** Строки плана ступеней для всего упражнения (пустой массив — приём выключен). */
export function plannedRowsForSets(sets: SetData[]): PlannedStepRow[] {
  return sets.flatMap((slot, i) =>
    slot.techniqueKind
      ? plannedRowsForTechnique(i + 1, slot.techniqueKind, slot.steps?.length ?? 2, slot.targets)
      : []
  );
}

/**
 * Роль ступени.
 *  • `working` — обычный одиночный подход (значение по умолчанию в базе);
 *  • `warmup` — разминочная/подводящая: ни в объём, ни в рекорд;
 *  • `top` — верхняя ступень приёма: и в объём, и в рекорд, и в рекомендацию;
 *  • `drop` — ступень сброса (вес вниз) в «Дроп-сете»: в объём, мимо рекорда;
 *  • `rise` — ступень подъёма (вес вверх) в «Лестнице»: в объём, мимо рекорда.
 * У «Лестницы» верхняя ступень — последняя по весу, поэтому `top` ищётся по весу,
 * а не по порядку строки (см. topStep).
 */
const VOLUME_ROLES: SetRole[] = ['working', 'top', 'drop', 'rise'];
const PROGRESSION_ROLES: SetRole[] = ['working', 'top'];

export interface ChainStep {
  /** Порядковый номер строки лога. Уникален в пределах упражнения. */
  setNumber: number;
  /** Номер логического подхода. null = строка сама является подходом. */
  setGroup: number | null;
  role: SetRole;
  weightKg: number | null;
  reps: number | null;
  repsLeft: number | null;
  repsRight: number | null;
  rpe: number | null;
}

export interface LogicalSet {
  /** Номер группы; для одиночных строк = их собственный set_number. */
  group: number;
  steps: ChainStep[];
}

export function isTechnique(set: LogicalSet): boolean {
  return set.steps.length > 1;
}

/**
 * Группирует плоские строки в логические подходы. Строка без группы — отдельный
 * подход; строки с одной группой — один подход, ступени внутри идут по номеру
 * строки, подходы — по первой строке. Ничего не выбрасывает и не сортирует
 * агрессивно: порядок строк определяет порядок на экране.
 */
export function groupSteps(rows: ChainStep[]): LogicalSet[] {
  const byGroup = new Map<number, ChainStep[]>();
  const order: number[] = [];

  for (const row of [...rows].sort((a, b) => a.setNumber - b.setNumber)) {
    const key = row.setGroup ?? row.setNumber;
    const bucket = byGroup.get(key);
    if (!bucket) {
      byGroup.set(key, [row]);
      order.push(key);
      continue;
    }
    bucket.push(row);
  }

  return order
    .map((key) => ({ group: key, steps: byGroup.get(key)! }))
    .sort((a, b) => firstNumber(a) - firstNumber(b));
}

function firstNumber(set: LogicalSet): number {
  return set.steps.length > 0 ? set.steps[0].setNumber : Number.MAX_SAFE_INTEGER;
}

export function effectiveRepsOf(step: ChainStep): number {
  if (step.reps != null) return step.reps;
  return (step.repsLeft ?? 0) + (step.repsRight ?? 0);
}

/** Ступень заполнена, если в ней есть вес ИЛИ повтор — то же, что на сетке. */
export function isStepFilled(step: ChainStep): boolean {
  return step.weightKg != null || effectiveRepsOf(step) > 0;
}

/**
 * Приём закрыт, когда заполнены ВСЕ его ступени. Формулировка спеки — «пока не
 * закрыта последняя ступень»; здесь чуть строже, потому что человек вправе
 * добавить ступень в середине цепочки, и «последняя» тогда расходится с планом.
 */
export function isSetDone(set: LogicalSet): boolean {
  return set.steps.length > 0 && set.steps.every(isStepFilled);
}

export function topStep(set: LogicalSet): ChainStep | null {
  const explicit = set.steps.find((s) => s.role === 'top');
  if (explicit) return explicit;
  const progression = set.steps.filter((s) => PROGRESSION_ROLES.includes(s.role));
  const candidates =
    progression.length > 0 ? progression : set.steps.filter((s) => VOLUME_ROLES.includes(s.role));
  // Кандидаты — и рабочие, и ступени подъёма: у «Лестницы» верх по определению
  // самый тяжёлый, даже если план не пометил его ролью `top`.
  if (candidates.length === 0) return null;
  return candidates.reduce((best, s) => ((s.weightKg ?? -1) > (best.weightKg ?? -1) ? s : best));
}

/**
 * Ступень, на которой держится отметка усилия: последняя заполненная в приёме —
 * там человек упёрся в отказ. Вердикт владельца 02.11: усилие одно на весь приём.
 */
export function effortStep(set: LogicalSet): ChainStep | null {
  const filled = set.steps.filter(isStepFilled);
  if (filled.length === 0) return null;
  return filled[filled.length - 1];
}

/** Один шаг прогрессии на логический подход: вес и повторы с верха, усилие с отказной ступени. */
export interface ProgressionRow {
  weightKg: number | null;
  reps: number | null;
  rpe: number | null;
}

export function progressionRows(sets: LogicalSet[]): ProgressionRow[] {
  return sets
    .map((set) => {
      const top = topStep(set);
      if (!top) return null;
      const effort = effortStep(set);
      return {
        weightKg: top.weightKg,
        reps: effectiveRepsOf(top) || null,
        rpe: effort?.rpe ?? null,
      };
    })
    .filter((row): row is ProgressionRow => row !== null);
}

/**
 * Тоннаж: все рабочие ступени, включая сбросы (спека §11 — лёгкий сброс честно
 * добавляет объём). Разминочные и подводящие — мимо.
 */
export function volumeKg(sets: LogicalSet[]): number {
  let total = 0;
  for (const set of sets) {
    for (const step of set.steps) {
      if (!VOLUME_ROLES.includes(step.role)) continue;
      total += (step.weightKg ?? 0) * effectiveRepsOf(step);
    }
  }
  return total;
}

/** Рекорд: только верхние ступени (спека §11). Иначе рекордом станет любой сброс. */
export function bestWorkingWeight(sets: LogicalSet[]): number | null {
  let best: number | null = null;
  for (const set of sets) {
    const top = topStep(set);
    const w = top?.weightKg ?? null;
    if (w != null && (best === null || w > best)) best = w;
  }
  return best;
}

/**
 * Счётчик «Подходы N/M» по логическим подходам: строки приёма не раздувают
 * ни числитель, ни знаменатель. Подход целиком из разминочных и подводящих
 * ступеней в знаменатель не входит — как и одиночный разминочный слот сегодня.
 */
export function countSets(sets: LogicalSet[]): { done: number; total: number; warmup: number } {
  let done = 0;
  let total = 0;
  let warmup = 0;
  for (const set of sets) {
    const counts = set.steps.some((s) => VOLUME_ROLES.includes(s.role));
    if (!counts) {
      warmup += 1;
      continue;
    }
    total += 1;
    if (isSetDone(set)) done += 1;
  }
  return { done, total, warmup };
}

/** Вес ступеней для подписи слота: «12 · 8 · 5» или «12 → 8 → 5» на усмотрение UI. */
export function chainWeights(set: LogicalSet): (number | null)[] {
  return set.steps.map((s) => s.weightKg);
}

/**
 * Предел ступеней (§4.10). Принимает и строки лога, и ступени экрана: важен
 * только размер — иначе UI тянул бы числовые типы движка в свои строковые поля.
 */
export function canAddStep(steps: readonly unknown[]): boolean {
  return steps.length < MAX_STEPS;
}

/**
 * Мостик от унаследованного флага: до миграции роль есть только в `is_warmup`,
 * поэтому одиночная строка становится `warmup` или `working`. Собрать приём из
 * унаследованных строк нельзя — здесь только про одну строку.
 */
export function roleFromLegacy(isWarmup: boolean | null | undefined): SetRole {
  return isWarmup ? 'warmup' : 'working';
}
