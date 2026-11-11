// SET-TECH К1: офлайн-проверка правил ступеней подхода на реальных модулях
// (jest в проекте нет). Запуск из корня: npx tsx scripts/check-set-chain.ts
// Покрывает критерии G1–G4 и правила §11 спеки SET-TECH.
import {
  groupSteps,
  isTechnique,
  isSetDone,
  countSets,
  volumeKg,
  bestWorkingWeight,
  topStep,
  effortStep,
  progressionRows,
  canAddStep,
  chainWeights,
  roleFromLegacy,
  MAX_STEPS,
  applyTechniquesToSets,
  techniquesOfSets,
  techniquesChanged,
  plannedRowsForSets,
  rolesForTechnique,
  emptyStepsForTechnique,
  suggestStepWeights,
  fillSuggestedWeights,
  APPROACH_LABELS,
  approachToChoice,
  choiceToApproach,
  nextApproachOption,
  supersetLabel,
  type ApproachOption,
  mirrorTopStep,
  ChainStep,
  TechniqueChoice,
} from '../src/engine/setChain';
import { buildLogRows } from '../src/hooks/workout/setRowExpansion';
import { SetData, SetStep, TechniqueKind } from '../src/types/workout';

let fail = 0;
let ran = 0;
function check(name: string, cond: boolean, detail = '') {
  ran++;
  if (!cond) fail++;
  console.log(`${cond ? 'ок  ' : 'ВАЛ '} ${name}${detail ? ' — ' + detail : ''}`);
}

const step = (
  setNumber: number,
  weightKg: number | null,
  reps: number | null,
  role: ChainStep['role'] = 'working',
  setGroup: number | null = null,
  extra: Partial<ChainStep> = {}
): ChainStep => ({
  setNumber,
  setGroup,
  role,
  weightKg,
  reps,
  repsLeft: null,
  repsRight: null,
  rpe: null,
  ...extra,
});

// 1. Одиночные строки без группы = отдельные подходы, поведение как сегодня.
const plain = groupSteps([step(1, 12, 12), step(2, 12, 11), step(3, 12, 10)]);
check('одиночные: три строки → три подхода', plain.length === 3, `${plain.length}`);
check('одиночные: приёмом не считаются', !isTechnique(plain[0]));
check('одиночные: счётчик 3/3 после заполнения', countSets(plain).done === 3);

// 2. Разминочный слот не входит в знаменатель (наследие флага «разминочный»).
const withWarmup = groupSteps([
  step(1, 7.5, 12, roleFromLegacy(true)),
  step(2, 12, 12),
  step(3, 12, 11),
  step(4, 12, 10),
]);
const cw = countSets(withWarmup);
check('разминочный: total=3, warmup=1', cw.total === 3 && cw.warmup === 1, JSON.stringify(cw));

// 3. Приём = одна группа из трёх строк → ОДИН логический подход (G1, G2).
const chain = [
  step(4, 12, 10, 'top', 4),
  step(5, 8, 12, 'drop', 4),
  // усилия на весь приём держатся на отказной ступени
  step(6, 5, 14, 'drop', 4, { rpe: 9 }),
];
const mixed = groupSteps([step(1, 7.5, 12, 'warmup'), step(2, 12, 12), step(3, 12, 11), ...chain]);
check('приём: 6 строк → 4 подхода плана', mixed.length === 4, `${mixed.length}`);
check('приём: слот один и он приём', isTechnique(mixed[3]) && mixed[3].steps.length === 3);
const cm = countSets(mixed);
check(
  'приём: счётчик 3/3 (разминочный — отдельно), знаменатель не раздут',
  cm.total === 3 && cm.done === 3 && cm.warmup === 1,
  JSON.stringify(cm)
);
check(
  'приём: подпись ступеней 12·8·5',
  chainWeights(mixed[3]).join(',') === '12,8,5',
  chainWeights(mixed[3]).join(',')
);

// 4. Объём складывает ВСЕ рабочие ступени, разминочная — мимо (§11).
const expectedVolume = 12 * 12 + 12 * 11 + (12 * 10 + 8 * 12 + 5 * 14);
check(
  'объём: ступени приёма учтены',
  Math.round(volumeKg(mixed)) === expectedVolume,
  `${volumeKg(mixed)} vs ${expectedVolume}`
);

// 5. Рекорд и база рекомендации — только верхняя ступень (G3).
check('рекорд: 12, а не 5 из хвоста сброса', bestWorkingWeight(mixed) === 12);
check('верхняя ступень найдена по роли', topStep(mixed[3])?.setNumber === 4);
check('носитель усилия — последняя заполненная ступень', effortStep(mixed[3])?.setNumber === 6);
const rows = progressionRows(mixed);
check('прогрессия: 3 строки (разминочный исключён)', rows.length === 3, JSON.stringify(rows));
check(
  'прогрессия: подход с приёмом даёт 12×10 с усилием 9',
  JSON.stringify(rows[2]) === JSON.stringify({ weightKg: 12, reps: 10, rpe: 9 }),
  JSON.stringify(rows[2])
);

// 6. Незакрытый приём: последняя ступень пуста → подход не сделан (G1, §11).
const openChain = groupSteps([
  step(1, 12, 10, 'top', 1),
  step(2, 8, 12, 'drop', 1),
  step(3, null, null, 'drop', 1),
]);
check(
  'открытый приём: не засчитан как сделанный',
  !isSetDone(openChain[0]) && countSets(openChain).done === 0
);

// 7. Разминочная (подводящая) ступень внутри приёма: в объёме и в рекорде её нет.
const ramped = groupSteps([
  step(1, 60, 8, 'warmup', 1),
  step(2, 100, 5, 'top', 1),
  step(3, 80, 8, 'drop', 1),
]);
check('подводка: объём без неё', volumeKg(ramped) === 100 * 5 + 80 * 8, `${volumeKg(ramped)}`);
check('подводка: рекорд по верхней', bestWorkingWeight(ramped) === 100);

// 8. Одностороннее упражнение: повторы суммируются по сторонам.
const unilateral = groupSteps([
  step(1, 12, null, 'top', 1, { repsLeft: 10, repsRight: 12 }),
  step(2, 8, null, 'drop', 1, { repsLeft: 10, repsRight: 10 }),
]);
check(
  'односторонний: объём = вес × (лево+право)',
  volumeKg(unilateral) === 12 * 22 + 8 * 20,
  `${volumeKg(unilateral)}`
);
check(
  'односторонний: в прогрессию идут сумма повторов',
  progressionRows(unilateral)[0].reps === 22
);

// 9. Предел ступеней = 4 (§4.10).
check('предел: можно добавлять до четвёртой', canAddStep([step(1, 10, 10)]) && MAX_STEPS === 4);
check(
  'предел: на четвёртой добавление запрещено',
  !canAddStep([step(1, 1, 1), step(2, 2, 2), step(3, 3, 3), step(4, 4, 4)])
);

// 10. Порядок строк в массиве не должен врать: группируем по номеру строки.
const shuffled = groupSteps([
  step(6, 5, 14, 'drop', 4),
  step(4, 12, 10, 'top', 4),
  step(5, 8, 12, 'drop', 4),
  step(2, 12, 12),
  step(1, 7.5, 12, 'warmup'),
  step(3, 12, 11),
]);
check(
  'перемешанные строки: подходы восстановлены по номерам',
  shuffled.map((s) => s.group).join(',') === '1,2,3,4'
);
check(
  'перемешанные строки: ступени приёма идут 12→8→5',
  chainWeights(shuffled[3]).join(',') === '12,8,5'
);

// 11. Развёртка слотов в строки: обычный день уходит в базу ровно как сегодня.
const ISO = '2026-11-02T00:00:00.000Z';
const slot = (over: Partial<SetData> = {}): SetData => ({
  weight: '',
  reps: '',
  reps_left: '',
  reps_right: '',
  ...over,
});
const plainRows = buildLogRows(
  [
    slot({ isWarmup: true, weight: '7.5', reps: '12' }),
    slot({ weight: '12', reps: '12', rpe: 8 }),
    slot(),
  ],
  ISO
);
check('развёртка: пустой слот не уходит в базу', plainRows.length === 2, `${plainRows.length}`);
check(
  'развёртка: роли и зеркало флага',
  plainRows.map((r) => r.set_role).join(',') === 'warmup,working' &&
    plainRows[0].is_warmup === true &&
    plainRows[1].is_warmup === false,
  plainRows.map((r) => r.set_role).join(',')
);
check('развёртка: группа = номер слота', plainRows.map((r) => r.set_group).join(',') === '1,2');

// 12. Приём: по строке на заполненную ступень, общий номер подхода, усилие — на последней.
const chainSlot = slot({
  rpe: 9,
  steps: [
    { weight: '12', reps: '10', role: 'top' },
    { weight: '8', reps: '12', role: 'drop' },
    { weight: '', reps: '', role: 'drop' },
  ],
});
const chainRows = buildLogRows([slot({ weight: '12', reps: '11' }), chainSlot], ISO);
check('приём: пустая ступень вырезана', chainRows.length === 3, `${chainRows.length}`);
check(
  'приём: ступени делят один номер подхода',
  chainRows.slice(1).every((r) => r.set_group === 2)
);
check(
  'приём: роли идут top, drop',
  chainRows
    .slice(1)
    .map((r) => r.set_role)
    .join(',') === 'top,drop'
);
check(
  'приём: усилие только на последней заполненной ступени',
  chainRows[0].rpe === null && chainRows[1].rpe === null && chainRows[2].rpe === 9,
  chainRows.map((r) => r.rpe).join(',')
);
check(
  'приём: номера строк сквозные и уникальные',
  chainRows.map((r) => r.set_number).join(',') === '1,2,3'
);

// 13. Обратный ход: строки, которые мы записали, собираются в те же подходы.
const back = groupSteps(
  chainRows.map((r) => ({
    setNumber: r.set_number,
    setGroup: r.set_group,
    role: r.set_role as ChainStep['role'],
    weightKg: r.weight_kg,
    reps: r.reps,
    repsLeft: r.reps_left,
    repsRight: r.reps_right,
    rpe: r.rpe,
  }))
);
check('круг: 4 строки экрана → 2 подхода на экране', back.length === 2, `${back.length}`);
check(
  'круг: объём и рекорд после записи не изменились',
  volumeKg(back) === 12 * 11 + 12 * 10 + 8 * 12 && bestWorkingWeight(back) === 12
);

// 14. Снятие приёма: слот остаётся, строк меньше, номер группы не выходит за число слотов —
//     поэтому граница coalesce(set_group, set_number) <= слоты зачищает прежний хвост.
const afterRemove = buildLogRows(
  [slot({ weight: '12', reps: '11' }), slot({ weight: '12', reps: '10' })],
  ISO
);
check(
  'снятие: одна строка вместо цепочки',
  afterRemove.length === 2 && afterRemove.every((r) => r.set_role === 'working')
);
check(
  'снятие: номер группы в пределах числа слотов',
  afterRemove.every((r) => r.set_group <= 2)
);

// 15. «Лестница»: вес растёт, верхняя ступень — последняя. В объёме все ступени,
//     в рекорде и рекомендации — только верх.
const ladder = groupSteps([
  step(1, 5, 10, 'rise', 1),
  step(2, 8, 8, 'rise', 1),
  step(3, 12, 5, 'top', 1, { rpe: 9 }),
]);
check(
  'лестница: один подход из трёх ступеней',
  ladder.length === 1 && countSets(ladder).total === 1
);
check(
  'лестница: верхняя — самая тяжёлая, а не последняя по счёту',
  topStep(ladder[0])?.weightKg === 12
);
check(
  'лестница: объём = все ступени',
  volumeKg(ladder) === 5 * 10 + 8 * 8 + 12 * 5,
  `${volumeKg(ladder)}`
);
check('лестница: рекорд = 12', bestWorkingWeight(ladder) === 12);
check(
  'лестница: в прогрессию идёт 12×5 с усилием 9',
  JSON.stringify(progressionRows(ladder)[0]) === JSON.stringify({ weightKg: 12, reps: 5, rpe: 9 }),
  JSON.stringify(progressionRows(ladder)[0])
);
// Лестница без явной верхней ступени (план не пометил `top`) — верх всё равно самый тяжёлый.
const ladderNoTop = groupSteps([step(1, 6, 10, 'rise', 1), step(2, 10, 6, 'rise', 1)]);
check('лестница без верха: берётся максимальный вес', topStep(ladderNoTop[0])?.weightKg === 10);

// 16. Включение приёма настройками (шестерёнка / редактор программы). По умолчанию
//     у подходов приёма нет: `applyTechniquesToSets` рисует кнопку только там, где
//     выбор ненулевой, и снимает цепочку обратно без потери вписанного.
const seeded = [slot({ weight: '12', reps: '10' }), slot({ weight: '12', reps: '9' }), slot()];
const choices: TechniqueChoice[] = [
  { kind: null },
  { kind: 'drop', steps: 3 },
  { kind: 'ladder', steps: 2 },
];
const enabled = applyTechniquesToSets(seeded, choices);
check('шестерёнка: первый подход остался обычным', !enabled[0].techniqueKind && !enabled[0].steps);
check(
  'шестерёнка: роли второй ступени идут top, drop, drop',
  enabled[1].steps?.map((s) => s.role).join(',') === 'top,drop,drop',
  enabled[1].steps?.map((s) => s.role).join(',')
);
check(
  'шестерёнка: у лестницы верх — последняя ступень',
  enabled[2].steps?.map((s) => s.role).join(',') === 'rise,top'
);
check(
  'шестерёнка: подписи кнопок в каждом упражнении заново — Дроп-сет 1, Лестница 1',
  enabled.map((s) => s.techniqueLabel ?? '—').join(',') === '—,Дроп-сет 1,Лестница 1',
  enabled.map((s) => s.techniqueLabel ?? '—').join(',')
);
check(
  'шестерёнка: значения обычного слота не тронуты',
  enabled[0].weight === '12' && enabled[0].reps === '10'
);

// 17. Снятие приёма: вписанное не выбрасываем — верх цепочки становится значением слота.
const typed = applyTechniquesToSets(
  [
    slot({
      steps: [
        { weight: '60', reps: '8', role: 'top' },
        { weight: '40', reps: '12', role: 'drop' },
      ],
    }),
  ],
  [{ kind: null }]
);
check('снятие: верх ступени уехал в слот', typed[0].weight === '60' && typed[0].reps === '8');
check('снятие: цепочка и подпись исчезли', !typed[0].steps && !typed[0].techniqueLabel);

// 18. Смена типа приёма не стирает цифры: ступень на своём месте меняет только роль.
const retyped = applyTechniquesToSets(
  [
    slot({
      steps: emptyStepsForTechnique('drop', 3).map((s, i) => ({
        ...s,
        weight: `${10 + i}`,
        reps: `${8 - i}`,
      })),
    }),
  ],
  [{ kind: 'ladder', steps: 3 }]
);
check(
  'смена типа: цифры сохранены по позициям',
  retyped[0].steps?.map((s) => `${s.weight}x${s.reps}`).join(' ') === '10x8 11x7 12x6',
  retyped[0].steps?.map((s) => `${s.weight}x${s.reps}`).join(' ')
);
check(
  'смена типа: роли пересобраны под лестницу',
  retyped[0].steps?.map((s) => s.role).join(',') === 'rise,rise,top'
);
check(
  'смена типа: зеркало слота = верх новой цепочки (12x6)',
  retyped[0].weight === '12' && retyped[0].reps === '6'
);

// 19. Предел ступеней: больше MAX_STEPS настройки не делают, меньше двух — не уменьшают.
const clamped = applyTechniquesToSets([slot()], [{ kind: 'drop', steps: MAX_STEPS + 3 }]);
check('предел: настройки длиннее MAX_STEPS обрезаются', clamped[0].steps?.length === MAX_STEPS);
const clampedLow = applyTechniquesToSets([slot()], [{ kind: 'ladder', steps: 1 }]);
check('предел: одна ступень невозможна — минимум две', clampedLow[0].steps?.length === 2);

// 20. Обратный ход в шторку: то, что уже включено, читается тем же списком выборов.
check(
  'шторка: повторное открытие показывает те же приёмы',
  JSON.stringify(techniquesOfSets(enabled)) ===
    JSON.stringify([
      { kind: null, steps: 2 },
      { kind: 'drop', steps: 3 },
      { kind: 'ladder', steps: 2 },
    ]),
  JSON.stringify(techniquesOfSets(enabled))
);

// 20б. Шторка сохраняет список приёмов всегда — «изменилось ли» проверяется
//      отдельно, иначе каждый тап «Сохранить» (даже ради одного отдыха)
//      пересылал бы ступени в журнал и перезаписывал план дня.
check(
  'изменение: тот же список — ничего не пересылается',
  techniquesChanged(techniquesOfSets(enabled), choices) === false
);
check(
  'изменение: только число ступеней — уже изменение',
  techniquesChanged(techniquesOfSets(enabled), [
    { kind: null },
    { kind: 'drop', steps: 4 },
    { kind: 'ladder', steps: 2 },
  ]) === true
);
check(
  'изменение: срез подходов меняет длину списка',
  techniquesChanged(techniquesOfSets(enabled), choices.slice(0, 2)) === true
);
check(
  'изменение: отсутствующее число ступеней равно 2',
  techniquesChanged([{ kind: 'drop', steps: 2 }], [{ kind: 'drop' }]) === false
);

// 21. План ступеней снимка: строки только у включённых подходов, step_index сквозной,
//     цели ступеней берутся из `targets` (вердикт 02.11: в плане задаются и цели).
const withTargets = applyTechniquesToSets(
  [
    slot({
      targets: [
        { weight: '50', reps: '10', role: 'top' },
        { weight: '30', reps: '12', role: 'drop' },
      ],
    }),
  ],
  [{ kind: 'drop', steps: 2 }]
);
const planned = plannedRowsForSets(withTargets);
check(
  'план: у выключенных подходов строк нет',
  planned.length === 2 && planned.every((r) => r.set_number === 1),
  `${planned.length}`
);
check(
  'план: step_index идёт 1..N, цели доезжают',
  planned.map((r) => r.step_index).join(',') === '1,2' &&
    planned[0].target_weight_kg === 50 &&
    planned[1].target_reps === 12,
  planned.map((r) => `${r.step_index}:${r.target_weight_kg}x${r.target_reps}`).join(' ')
);
check(
  'план: без целей строки всё равно есть (приём включён, веса впишет человек)',
  plannedRowsForSets(applyTechniquesToSets([slot()], [{ kind: 'ladder', steps: 2 }])).every(
    (r) => r.target_weight_kg === null
  )
);

// 22. Роли при прибавлении ступени в таблице: у лестницы прибавляется верх, прежний
//     верх становится подъёмом (SetsGrid пересобирает список именно так).
check(
  'лестница +1 ступень: rise,rise,top',
  rolesForTechnique('ladder', 3).join(',') === 'rise,rise,top'
);
check('дроп +1 ступень: top,drop,drop', rolesForTechnique('drop', 3).join(',') === 'top,drop,drop');
check(
  'зеркало верха: пустая цепочка не затирает слот',
  (() => {
    const s = mirrorTopStep(slot({ weight: '20', reps: '5' }));
    return s.weight === '20' && s.reps === '5';
  })()
);

// 23. Подсказка весов по ступеням (вердикты 03.11): 30 % на ступень, считается
//     последовательно от предыдущей, округляется до номинала снаряда.
const DB = ['Гантели'];
const STACK = ['Тренажер (блоковой)'];
const BAR = ['Штанга'];
const weightChain = (
  kind: TechniqueKind,
  first: number,
  steps: number,
  equipment: string[],
  bar = 0
): string => suggestStepWeights(kind, first, steps, equipment, bar).join('·');
check(
  'дроп, гантели 10 → 7 → 5',
  weightChain('drop', 10, 3, DB) === '10·7·5',
  weightChain('drop', 10, 3, DB)
);
check(
  'дроп, гантели 20: 14 (шаг 2) и 9,8 → 10',
  weightChain('drop', 20, 3, DB) === '20·14·10',
  weightChain('drop', 20, 3, DB)
);
check(
  'лестница, гантели 10: 13 → чётный 14, дальше 18',
  weightChain('ladder', 10, 3, DB) === '10·14·18',
  weightChain('ladder', 10, 3, DB)
);
check(
  'дроп, блок 40: 28 → кратно 5',
  weightChain('drop', 40, 2, STACK) === '40·30',
  weightChain('drop', 40, 2, STACK)
);
check(
  'лестница, блок 5: округление съедает шаг → берётся соседний номинал',
  weightChain('ladder', 5, 2, STACK) === '5·10',
  weightChain('ladder', 5, 2, STACK)
);
check(
  'дроп, блок 5: ниже минимального номинала подсказки нет',
  weightChain('drop', 5, 3, STACK) === '5',
  weightChain('drop', 5, 3, STACK)
);
check(
  'дроп, штанга 100: сборка из блинов (шаг 2,5)',
  weightChain('drop', 100, 4, BAR) === '100·70·50·35',
  weightChain('drop', 100, 4, BAR)
);
check('нулевой вес: подсказки нет', suggestStepWeights('drop', 0, 3, DB).length === 0);

// 24. Подстановка в таблицу: заполняются только пустые ячейки веса, повторы и
//     ручной ввод не трогаются; если вписывать нечего — массив не подменяется.
const stepsForFill = (weights: string[]): SetStep[] =>
  emptyStepsForTechnique('drop', weights.length).map((s, i) => ({ ...s, weight: weights[i] }));
const filled = fillSuggestedWeights(stepsForFill(['10', '', '']), 'drop', DB);
check(
  'подстановка: пустые ступени получили подсказку',
  filled.map((s) => s.weight).join('·') === '10·7·5',
  filled.map((s) => s.weight).join('·')
);
const kept = fillSuggestedWeights(stepsForFill(['10', '9', '']), 'drop', DB);
check(
  'подстановка: вписанное руками не перетёрто и цепочка считается от него',
  kept.map((s) => s.weight).join('·') === '10·9·6',
  kept.map((s) => s.weight).join('·')
);
const untouched = stepsForFill(['10', '7', '5']);
check(
  'подстановка: всё заполнено — тот же объект (лишней записи нет)',
  fillSuggestedWeights(untouched, 'drop', DB) === untouched
);
const noFirst = stepsForFill(['', '', '']);
check(
  'подстановка: без первой ступени ничего не происходит',
  fillSuggestedWeights(noFirst, 'drop', DB) === noFirst
);
check(
  'подстановка: повторы остаются пустыми',
  fillSuggestedWeights(stepsForFill(['10', '', '']), 'drop', DB).every((s) => s.reps === '')
);

// 24б. Промежуточные цифры при наборе: напечатать «20» нельзя без «2» по дороге,
//      поэтому подставленный вес помечен и пересчитывается, а вписанный руками — нет.
const auto = fillSuggestedWeights(stepsForFill(['2', '', '']), 'drop', DB);
check(
  'подстановка: авто-ступень помечена',
  auto[1].weight === '1' && auto[1].suggested === true,
  auto.map((s) => s.weight).join('·')
);
const grew = fillSuggestedWeights(
  auto.map((s, i) => (i === 0 ? { ...s, weight: '20' } : s)),
  'drop',
  DB
);
check(
  'подстановка: «2» выросло в «20» — авто-ступени пересчитаны',
  grew.map((s) => s.weight).join('·') === '20·14·10',
  grew.map((s) => s.weight).join('·')
);
const handAndAuto = fillSuggestedWeights(
  [{ weight: '20', reps: '', role: 'top' }, { weight: '7', reps: '', role: 'drop' }, auto[2]],
  'drop',
  DB
);
check(
  'подстановка: вписанное руками осталось, дальше пересчитано от него',
  handAndAuto.map((s) => s.weight).join('·') === '20·7·5',
  handAndAuto.map((s) => s.weight).join('·')
);

// 25. Список типов в настройках (редактор программы и шестерёнка дня): порядок
//     перебора, надписи и переход «тип ↔ выбор слота».
const fullWalk = (() => {
  let option = 'normal' as ApproachOption;
  const walk: ApproachOption[] = [];
  for (let i = 0; i < 4; i++) {
    option = nextApproachOption(option);
    walk.push(option);
  }
  return walk.join(',');
})();
check(
  'цикл полный: связка → сброс → подъём → обычный',
  fullWalk === 'superset,drop,ladder,normal',
  fullWalk
);
check(
  'цикл дня: без «Суперсета» — обычный → сброс → подъём → обычный',
  (() => {
    let option = 'normal' as ApproachOption;
    const walk: ApproachOption[] = [];
    for (let i = 0; i < 3; i++) {
      option = nextApproachOption(option, false);
      walk.push(option);
    }
    return walk.join(',');
  })() === 'drop,ladder,normal'
);
check('надпись списка: «Суперсет»', APPROACH_LABELS.superset === 'Суперсет');
check(
  'тип → выбор слота: связка и обычный не имеют приёма',
  approachToChoice('superset').kind === null && approachToChoice('drop', 3).kind === 'drop'
);
check(
  'выбор слота → тип: включённый приём читается обратно',
  choiceToApproach({ kind: 'ladder', steps: 4 }) === 'ladder' &&
    choiceToApproach({ kind: null, steps: 2 }) === 'normal' &&
    choiceToApproach({ kind: null, steps: 2 }, true) === 'superset'
);
check(
  'метка круга — по счёту в дне',
  [1, 2, 3].map((n) => supersetLabel(n)).join(',') === 'A1,A2,A3'
);

console.log(`\n${ran - fail}/${ran} ок, провалов: ${fail}`);
if (fail > 0) process.exit(1);
