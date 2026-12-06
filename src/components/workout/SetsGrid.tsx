// src/components/workout/SetsGrid.tsx
// Сетка подходов + чипы RPE + прогрессия (FEAT-1.1) + автостарт отдыха (FEAT-1.2).
// 05.08.2026: инлайн-дубли чипа/ползунка удалены — используются SetFeedbackChip
// из SetFeedbackControl.tsx и редактор шкалы (FEAT-7 v2 / UX-16, тапабельная
// шкала; с 26.09 — RpeEditor).
// 06.08.2026 (FEAT-1.1 v2): хинт показывает прошлые данные АКТИВНОГО сета (первого
// незавершённого) и переключается по мере заполнения; прогрессия — чипами
// +2.5/+5/+10/+15/+20 в активный сет; custom-ввод удалён.
// 06.08.2026: чипы в текущих единицах (кг → кг-шаги, lb → реальные lb-номиналы);
// возвращена ручная кнопка «Отдых N с» как фолбэк автостарта (FEAT-1.2).
// UX-RPE-1 (26.09): RpeOverlay (тёмная карточка поверх таблицы, авто-коммит
// 700 мс) заменён инлайн-морфингом: шапка + строки таблицы схлопываются по
// высоте, на их место разворачивается RpeEditor (двойной тап: выбор →
// подтверждение). Высота анимируется Reanimated; таблица не перемонтируется.
import { useState, useRef, useMemo, memo, useCallback, useEffect } from 'react';
import { View, Text } from 'react-native';
import { PressableScale } from '../ui/PressableScale';
import { TrendingUp, X, Lightbulb, Gauge, Trophy, Flame } from 'lucide-react-native';
import Animated, {
  Easing,
  interpolate,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import * as Haptics from 'expo-haptics';
import { SPACING, BORDER_RADIUS, withAlpha } from '../../constants/theme';
import { FONT_FAMILIES } from '../../constants/fonts';
import { clampNumericValue, MAX_WEIGHT_KG, MAX_REPS } from '../../utils/numericInput';
import { typography } from '../../styles/typography';
import { createCardStyles } from '../../styles/components/card';
import { SetInput } from './SetInputCell';
import {
  ChainRepsCell,
  ChainWeightsCell,
  chainHasValues,
  chainReps,
  chainWeightsText,
  isChainSlot,
} from './ChainCell';
import { StepsEditor } from './StepsEditor';
import { canAddStep, fillSuggestedWeights, rolesForTechnique } from '../../engine/setChain';
import {
  SetData,
  SetFeedbackPatch,
  SetStep,
  ProgressionPolicy,
  ExercisePainState,
} from '../../types/workout';
import { useTimerSettings } from '../../hooks/useTimerSettings';
import { useRpeSettings } from '../../hooks/useRpeSettings';
import { useRecommendationFeedback } from '../../hooks/useRecommendationFeedback';
import { detectManualWeightChange } from '../../utils/recommendationOutcome';
import { useBarbellSettings } from '../../hooks/useBarbellSettings';

import {
  WeightUnit,
  weightToDisplay,
  weightFromDisplay,
  weightPlaceholder,
  lbToKg,
} from '../../hooks/useUnitPreferences';
import { SetFeedbackChip } from './SetFeedbackControl';
import { RpeEditor } from './RpeEditor';
import { PainMorphEditor } from './PainMorphEditor';
import { Reveal } from '../ui/Reveal';
import { PlateMathRow, plateMathVisible } from './PlateMathRow';
import {
  calculateProgression,
  explainProgression,
  applySafetyPrecedence,
  applyReadinessContext,
  ProgressionResult,
  ExplanationItem,
  SafetyContext,
  SafetyOverride,
  ReadinessContext,
  ReadinessOverride,
} from '../../engine/progression';
import type { ProgressionContext } from '../../engine/progression';
import type { RecentLog } from '../../hooks/workout/useWorkoutSession.types';
import { countConsecutiveHolds } from '../../utils/plateauStreak';
import { planRampUp } from '../../engine/warmupRamp';
import { RecommendationCard } from './RecommendationCard';

// ENG-13: подписью «Р» помечается разминочный слот — он не входит в нумерацию
// рабочих подходов, но остаётся в workout_logs под своим позиционным set_number.
const WARMUP_LABEL = 'Р';

// Чистая функция вне компонента — не зависит от props/state.
// `twoPerRow`: у односторонних упражнений в колонке два поля (L и R), и при
// трёх-четырёх колонках значения перестают влезать целиком — такой ряд режем по
// два подхода. То же делаем для упражнения с приёмом (вердикт 03.11): ячейка
// приёма несёт подписи и веса ступеней, в ряду помещаются только две.
// Обычная раскладка не меняется.
const getSetRowsConfig = (total: number, twoPerRow: boolean): number[] => {
  if (twoPerRow) {
    const rows: number[] = [];
    for (let left = total; left > 0; left -= 2) rows.push(Math.min(2, left));
    return rows;
  }
  if (total <= 4) return [total];
  if (total === 5) return [3, 2];
  if (total === 6) return [3, 3];
  if (total === 7) return [4, 3];
  if (total === 8) return [4, 4];
  if (total === 9) return [3, 3, 3];
  if (total === 10) return [4, 3, 3];
  if (total === 11) return [4, 4, 3];
  if (total === 12) return [4, 4, 4];
  return [3];
};

// ============================================================================
// PR-MOMENT (UX-3a / I-5): scale-pop числа — transform-only, без частиц
// ============================================================================
const PrPop = memo(function PrPop({ label, colors }: { label: string; colors: any }) {
  const s = useSharedValue(0.6);
  useEffect(() => {
    s.value = withSequence(
      withTiming(1.12, { duration: 160, easing: Easing.out(Easing.cubic) }),
      withTiming(1, { duration: 140 })
    );
  }, [s]);
  const st = useAnimatedStyle(() => ({ transform: [{ scale: s.value }] }));
  return (
    <Animated.View style={st}>
      <Text
        style={{
          fontFamily: FONT_FAMILIES.displaySemiBold,
          fontSize: 18,
          color: colors.primary,
          fontVariant: ['tabular-nums'],
        }}
      >
        {label}
      </Text>
    </Animated.View>
  );
});

// ============================================================================
// SET ROW (вынесен в memo для предотвращения ре-рендеров)
// ============================================================================
interface SetRowProps {
  rowSets: SetData[];
  startIndex: number;
  rowIndex: number;
  /**
   * Последний ряд ряда подходов. Хвостовой отступ `setRow` разделяет ряды
   * между собой; у последнего он складывался с нижней отбивкой блока и
   * отступом кнопок — 36 dp пустоты перед «Таймер»/«Info» (06.12).
   */
  isLast: boolean;
  /** ENG-13: подписи подходов для всего упражнения (рабочие — 1..K, разминочные — «Р»). */
  labels: string[];
  exerciseIndex: number;
  updateSet: (
    exIndex: number,
    setIndex: number,
    field: 'weight' | 'reps' | 'reps_left' | 'reps_right',
    value: string
  ) => void;
  unit: WeightUnit;
  toDisplay: (kg: string) => string;
  fromDisplay: (disp: string) => string;
  colors: any;
  cardStyles: ReturnType<typeof createCardStyles>;
  onOpenFeedback: (setIndex: number) => void;
  // SET-TECH К1: открыть таблицу ступеней приёма (слот с приёмом вместо ячеек
  // рисует кнопку — она ведёт сюда же).
  onOpenSteps: (setIndex: number) => void;
  // ENG-13: toggle warmup flag for a set
  onToggleWarmup: (setIndex: number) => void;
  // UX-7: predicate для показа чипа RPE (already-filled всегда показываются)
  shouldShowRpeChip: (set: SetData, setIndex: number) => boolean;
  // P0.2: односторонние упражнения
  isUnilateral: boolean;
}

const SetRow = memo(
  function SetRow({
    rowSets,
    startIndex,
    rowIndex,
    isLast,
    labels,
    exerciseIndex,
    updateSet,
    unit,
    toDisplay,
    fromDisplay,
    colors,
    cardStyles,
    onOpenFeedback,
    onOpenSteps,
    onToggleWarmup,
    shouldShowRpeChip,
    isUnilateral,
  }: SetRowProps) {
    return (
      <View key={rowIndex} style={[cardStyles.setRow, isLast && { marginBottom: 0 }]}>
        <View style={cardStyles.setNumbersRow}>
          {rowSets.map((set, si) => {
            const label = labels[startIndex + si];
            // SET-TECH: по умолчанию приём НИГДЕ не предлагается — слот выглядит
            // ровно как обычный. Кнопка вместо ячеек появляется только у того
            // подхода, которому приём включили в настройках упражнения (шестерёнка
            // на экране тренировки или редактор программы).
            return (
              <View key={si} style={cardStyles.setNumber}>
                <Text
                  style={[
                    cardStyles.setNumberText,
                    { color: label === WARMUP_LABEL ? colors.textTertiary : colors.textPrimary },
                  ]}
                >
                  {label}
                </Text>
              </View>
            );
          })}
        </View>

        <View style={cardStyles.setInputsRow}>
          {rowSets.map((set, si) =>
            isChainSlot(set) ? (
              <ChainWeightsCell
                key={`w-chain-${startIndex + si}`}
                caption={set.techniqueLabel ?? 'ступени'}
                text={chainWeightsText(set, toDisplay)}
                filled={chainHasValues(set)}
                label={`Открыть ступени: ${set.techniqueLabel ?? 'приём'}, подход ${startIndex + si + 1}`}
                onPress={() => onOpenSteps(startIndex + si)}
                colors={colors}
                cardStyles={cardStyles}
              />
            ) : (
              <SetInput
                key={`w-${startIndex + si}-${unit}`}
                value={toDisplay(set.weight)}
                placeholder={weightPlaceholder(unit)}
                keyboardType="decimal-pad"
                hasValue={!!set.weight}
                onChangeText={(v) =>
                  updateSet(
                    exerciseIndex,
                    startIndex + si,
                    'weight',
                    clampNumericValue(fromDisplay(v), MAX_WEIGHT_KG)
                  )
                }
                colors={colors}
                cardStyles={cardStyles}
              />
            )
          )}
        </View>
        <View style={cardStyles.setInputsRow}>
          {rowSets.map((set, si) =>
            isChainSlot(set) ? (
              <ChainRepsCell
                key={`r-chain-${startIndex + si}`}
                text={chainReps(set, isUnilateral)}
                filled={chainHasValues(set)}
                label={`Ступенчатые повторы, подход ${startIndex + si + 1}`}
                onPress={() => onOpenSteps(startIndex + si)}
                colors={colors}
                cardStyles={cardStyles}
              />
            ) : isUnilateral ? (
              <View
                key={`r-${startIndex + si}-${unit}`}
                style={{ flexDirection: 'row', gap: 4, flex: 1 }}
              >
                <SetInput
                  value={set.reps_left ?? ''}
                  placeholder="L"
                  keyboardType="number-pad"
                  hasValue={!!set.reps_left}
                  onChangeText={(v) =>
                    updateSet(
                      exerciseIndex,
                      startIndex + si,
                      'reps_left',
                      clampNumericValue(v, MAX_REPS)
                    )
                  }
                  colors={colors}
                  cardStyles={cardStyles}
                />
                <SetInput
                  value={set.reps_right ?? ''}
                  placeholder="R"
                  keyboardType="number-pad"
                  hasValue={!!set.reps_right}
                  onChangeText={(v) =>
                    updateSet(
                      exerciseIndex,
                      startIndex + si,
                      'reps_right',
                      clampNumericValue(v, MAX_REPS)
                    )
                  }
                  colors={colors}
                  cardStyles={cardStyles}
                />
              </View>
            ) : (
              <SetInput
                key={`r-${startIndex + si}-${unit}`}
                value={set.reps}
                placeholder="повт."
                keyboardType="number-pad"
                hasValue={!!set.reps}
                onChangeText={(v) =>
                  updateSet(exerciseIndex, startIndex + si, 'reps', clampNumericValue(v, MAX_REPS))
                }
                colors={colors}
                cardStyles={cardStyles}
              />
            )
          )}
        </View>
        <View style={cardStyles.setInputsRow}>
          {rowSets.map((set, si) => (
            <View key={`fb-${startIndex + si}`} style={{ flex: 1, minWidth: 0, gap: 4 }}>
              {shouldShowRpeChip(set, startIndex + si) && (
                <SetFeedbackChip
                  rpe={set.rpe ?? null}
                  onPress={() => onOpenFeedback(startIndex + si)}
                  colors={colors}
                />
              )}
              {/* ENG-13: Warmup chip — toggle per-set warmup flag */}
              <PressableScale
                onPress={() => onToggleWarmup(startIndex + si)}
                style={{
                  flex: 1,
                  alignItems: 'center',
                  justifyContent: 'center',
                  paddingHorizontal: SPACING.xs,
                  paddingVertical: 4,
                  borderRadius: BORDER_RADIUS.sm,
                  backgroundColor: set.isWarmup ? colors.primary : colors.surfaceSecondary,
                  borderWidth: 1,
                  borderColor: set.isWarmup ? colors.primary : colors.border,
                }}
              >
                <Text
                  style={[
                    typography.captionSmall,
                    {
                      color: set.isWarmup ? colors.textInverse : colors.textSecondary,
                      fontWeight: '600',
                    },
                  ]}
                >
                  Разминка
                </Text>
              </PressableScale>
            </View>
          ))}
        </View>
      </View>
    );
  },
  // FZ-2 (аудит 28.09): компаратор строк. rowSets — срез общего массива (новый
  // ref каждый рендер), но SetData иммутабельны: изменённый сет даёт новый
  // объект, остальные сохраняют ссылки → поэлементное сравнение пропускает
  // ре-рендер строк, где ничего не поменялось. Остальные props сверяются по
  // === (их идентичность стабилизирована useCallback/ref).
  function setRowPropsEqual(a: SetRowProps, b: SetRowProps) {
    if (a.rowSets !== b.rowSets) {
      if (a.rowSets.length !== b.rowSets.length) return false;
      for (let i = 0; i < a.rowSets.length; i++) {
        if (a.rowSets[i] !== b.rowSets[i]) return false;
      }
    }
    return (
      a.startIndex === b.startIndex &&
      a.exerciseIndex === b.exerciseIndex &&
      a.updateSet === b.updateSet &&
      a.unit === b.unit &&
      a.toDisplay === b.toDisplay &&
      a.fromDisplay === b.fromDisplay &&
      a.colors === b.colors &&
      a.cardStyles === b.cardStyles &&
      a.onOpenFeedback === b.onOpenFeedback &&
      a.onOpenSteps === b.onOpenSteps &&
      a.onToggleWarmup === b.onToggleWarmup &&
      a.shouldShowRpeChip === b.shouldShowRpeChip &&
      a.isUnilateral === b.isUnilateral
    );
  }
);

// ============================================================================
// SETS GRID (основной компонент)
// ============================================================================
interface SetsGridProps {
  exerciseIndex: number;
  sets: SetData[];
  restSeconds: number;
  /** ENG-1: диапазон повторов для прогрессии. null = no target (fallback to RPE only). */
  repsRange?: string | null;
  /** Фича 2: целевой RPE для упражнения (1-10). Если задан, прогрессия учитывает не только повторы, но и субъективную сложность. */
  targetRpe?: number | null;
  /** ENG-4: safety context (pain/injury). Engine применяет precedence к рекомендации. */
  safetyContext?: SafetyContext | null;
  /** ENG-3: readiness context (optional signal). Применяется после safety. */
  readinessContext?: ReadinessContext | null;
  /** FD-1: контекст прогрессии (фаза программы / восстановление / цикл). */
  progressionContext?: ProgressionContext | null;
  /** Позиция 5: история рабочих подходов прошлых занятий — из неё считается серия
   * удержаний для ветки разгрузки после плато. Приходит в том же ответе, что и
   * данные занятия, отдельного запроса нет. */
  recentLogs?: RecentLog[];
  unit: WeightUnit;
  /** FEAT-1.5: тип оборудования для расчёта блинов */
  equipment?: string | string[];
  /** P0.2: односторонние упражнения */
  isUnilateral: boolean;
  /** P1.1: политика прогрессии. */
  policy?: ProgressionPolicy;
  updateSet: (
    exIndex: number,
    setIndex: number,
    field: 'weight' | 'reps' | 'reps_left' | 'reps_right',
    value: string
  ) => void;
  updateSetFeedback: (exIndex: number, setIndex: number, patch: SetFeedbackPatch) => void;
  /** ENG-13: добавить новый сет (для warmup toggle auto-add) */
  addSet: (exerciseIndex: number, count?: number) => void;
  /**
   * WARMUP-3d (ENG-12): разминочная лесенка. Показывается у каждого тяжёлого
   * движения (вердикт владельца 23.10; до этого — только у первого упражнения
   * дня) и только когда есть от чего считать верх — рекомендация движка или вес
   * «прошлого раза».
   */
  addWarmupRamp?: (exerciseIndex: number, steps: { weightKg: number; reps: number }[]) => void;
  /**
   * SET-TECH: пересобрать ступени слота (правка ячейки, прибавление и уборка
   * ступени). Приём включается и снимается настройками упражнения, не здесь.
   */
  setSlotSteps?: (exerciseIndex: number, setIndex: number, steps: SetStep[]) => void;
  /** WARMUP-3d: показывать плашку разминочной лесенки. */
  showWarmupRamp?: boolean;
  /**
   * WARMUP-3d: плашка скрыта крестиком. Состояние держит экран, а не карточка:
   * FlatList размонтирует строки вне окна, и локальный useState возвращал
   * плашку при прокрутке дня. Скрытие живёт до выхода из дня.
   */
  rampHidden?: boolean;
  onHideRamp?: (exerciseIndex: number) => void;
  /** Интенсивность упражнения: high|medium → compound-лесенка, low → blood-flow. */
  intensity?: string | null;
  // FEAT-1.1 v2: прогрессия пер-сет через updateSet; applyProgression оставлен
  // в сигнатуре опционально для совместимости с ExerciseCard (не вызывается).
  applyProgression?: (exerciseIndex: number, newWeight: number) => void;
  isSetCompleted: (set: SetData) => boolean;
  startRestTimer: (seconds: number, ownerIndex?: number | null) => void;
  colors: any;
  cardStyles: ReturnType<typeof createCardStyles>;
  // COACH-3: идентификаторы для записи feedback (пробрасываются из ExerciseCard).
  workoutId: string;
  exerciseId: string;
  /** UX-3a (I-5): all-time max (кг) — PR-момент при превышении; null = ещё не загружено. */
  personalBest?: number | null;
  // MORF-PAIN: управляемое открытие инлайн-редактора боли (чип «Боль» живёт
  // в header карточки, морф — здесь; флаг поднимается/сбрасывается ExerciseCard).
  painMorphOpen?: boolean;
  onPainMorphClose?: () => void;
  painState?: ExercisePainState | null;
  /** Часть тела для быстрой записи (prefill по мышцам упражнения). */
  defaultBodyPart?: string | null;
  onSavePainQuick?: (ps: ExercisePainState) => void;
  onClearPainQuick?: () => void;
  /** «Подробнее…» — открыть PainSheet (тип/заметка/stop), морф закрывается. */
  onOpenPainDetail?: () => void;
}

export const SetsGrid = memo(function SetsGrid({
  exerciseIndex,
  sets,
  restSeconds,
  repsRange,
  targetRpe,
  safetyContext,
  readinessContext,
  progressionContext,
  recentLogs = [],
  unit,
  equipment,
  isUnilateral,
  policy,
  updateSet,
  updateSetFeedback,
  addSet,
  addWarmupRamp,
  setSlotSteps,
  showWarmupRamp,
  rampHidden,
  onHideRamp,
  intensity,
  isSetCompleted,
  startRestTimer,
  colors,
  cardStyles,
  workoutId,
  exerciseId,
  personalBest = null,
  painMorphOpen,
  onPainMorphClose,
  painState = null,
  defaultBodyPart = null,
  onSavePainQuick,
  onClearPainQuick,
  onOpenPainDetail,
}: SetsGridProps) {
  // FZ-2 (аудит 28.09): ref-зеркало sets для колбэков — set-объекты иммутабельны
  // (updateSet заменяет только изменённый объект), поэтому строки можно мемоить
  // поэлементно; сами колбэки не должны пересоздаваться на каждый коммит.
  const setsRef = useRef(sets);
  setsRef.current = sets;
  // FEAT-1.5: Plate Math UI
  const { getBarWeight } = useBarbellSettings();
  const barWeight = getBarWeight(equipment, unit);
  // PLATE-SNAP: стабильный ключ снаряжения для мемо рекомендации (массив пропсов
  // пересоздаётся на каждый рендер).
  const equipmentKey = Array.isArray(equipment) ? equipment.join('|') : String(equipment ?? '');
  // COACH-3: fire-and-forget запись feedback (ошибки глотаются тихо).
  const { submitFeedback } = useRecommendationFeedback();
  // COACH-3 (27.10): «изменено» — пользователь поставил свой вес вместо
  // предложенного. Целевой подход и предложение читаются из ref, а не из замыкания:
  // рекомендация считается ниже по телу, а колбэк коммита должен оставаться
  // стабильным, иначе мемо(SetRow) разваливается на каждый ввод (FZ-2).
  const outcomeRef = useRef<{
    targetSetIndex: number | null;
    suggestion: {
      action: string;
      reasonCode: string;
      suggestedWeight: number | null;
      suggestedReps: number | null;
    } | null;
  }>({ targetSetIndex: null, suggestion: null });
  const noteWeightCommit = useCallback(
    (setIndex: number, committedValue: string) => {
      const payload = detectManualWeightChange({
        field: 'weight',
        editedSetIndex: setIndex,
        targetSetIndex: outcomeRef.current.targetSetIndex,
        committedValue,
        suggestion: outcomeRef.current.suggestion,
      });
      if (!payload) return;
      submitFeedback({
        workoutId,
        exerciseId,
        setNumber: setIndex + 1,
        userReasonCode: null,
        ...payload,
      });
    },
    [submitFeedback, workoutId, exerciseId]
  );
  // Единая точка коммита ячейки: обычное обновление подходов + запись несогласия.
  const commitSetField = useCallback<SetsGridProps['updateSet']>(
    (exIndex, setIndex, field, value) => {
      updateSet(exIndex, setIndex, field, value);
      if (field === 'weight') noteWeightCommit(setIndex, value);
    },
    [updateSet, noteWeightCommit]
  );
  // UX-7: настройка частоты запроса RPE
  const { settings: rpeSettings } = useRpeSettings();

  // UX-7: predicate для показа чипа RPE.
  // Уже введённое значение (rpe != null) — показываем всегда (filled style).
  // Новый запрос (rpe == null) — зависит от prompt:
  //   always   — во всех completed сетах
  //   last-set — только в последнем сете
  //   off      — не показывать (уже введённые остаются)
  const shouldShowRpeChip = useCallback(
    (set: SetData, setIndex: number): boolean => {
      if (set.rpe != null) return true;
      if (!isSetCompleted(set)) return false;
      const prompt = rpeSettings.prompt;
      if (prompt === 'off') return false;
      if (prompt === 'always') return true;
      // FZ-2 (аудит 28.09): длина через ref — колбэк не меняет идентичность
      // при addSet и не ломает memo(SetRow) лишними ре-рендерами строк.
      if (prompt === 'last-set') return setIndex === setsRef.current.length - 1;
      return true;
    },
    [rpeSettings.prompt, isSetCompleted]
  );

  const [feedbackSetIndex, setFeedbackSetIndex] = useState<number | null>(null);
  // SET-TECH (вердикт 03.11): приём в любом подходе — и весь список этого
  // упражнения идёт по два подхода в ряду.
  const hasTechnique = useMemo(() => sets.some((slot) => isChainSlot(slot)), [sets]);
  const setRowsConfig = useMemo(
    () => getSetRowsConfig(sets.length, isUnilateral || hasTechnique),
    [sets.length, isUnilateral, hasTechnique]
  );

  // ============================================================================
  // UX-RPE-1: морфинг «таблица ⇄ RPE-редактор»
  // morph: 0 = таблица, 1 = редактор. Таблица НЕ перемонтируется (TextInput-
  // строки остаются в дереве, только pointerEvents none + opacity) — уроки
  // SG-2/FX-2: не трогаем нативный responder. Высота контейнера анимируется
  // между измеренными tableH/editorH; редактор лежит absolute (top/left/right,
  // БЕЗ bottom) — его onLayout даёт естественную высоту.
  // ============================================================================
  const morph = useSharedValue(0);
  const tableHSV = useSharedValue(0);
  const editorHSV = useSharedValue(0);
  const widthHSV = useSharedValue(0);
  const editingIdxSV = useSharedValue(-1);
  const totalSetsSV = useSharedValue(0);
  const [editorMounted, setEditorMounted] = useState(false);
  const [editorReady, setEditorReady] = useState(false);
  // Индекс сета РЕДАКТОРА: feedbackSetIndex гаснет сразу при закрытии, а
  // editorSetIndex живёт до конца анимации — иначе key поменялся бы на
  // null-маунт, редактор ре-смонтировался и его onLayout повторно открыл
  // морфинг (закрытие отменялось на полпути).
  const [editorSetIndex, setEditorSetIndex] = useState(0);
  const editingActive = feedbackSetIndex !== null;
  // Зеркало «редактор логически открыт» — нужно worklet-колбэку ниже. Смонтирован
  // редактор только на время собственного раскрытия/закрытия, а не «пока анимация
  // закрытия честно дошла до конца»: отменённая анимация оставляла контейнеру
  // явную высоту и overflow hidden, и последние подходы уезжали за обрезку.
  const editorOpenSV = useSharedValue(false);
  useEffect(() => {
    editorOpenSV.value = editingActive || !!painMorphOpen;
  }, [editingActive, painMorphOpen, editorOpenSV]);

  useEffect(() => {
    // editorOpenSV обязана быть в условии: layout-замер редактора может придти
    // уже во время анимации закрытия (подтверждение дорисовывает строку сброса),
    // и без неё морф снова развернулся бы открытым при закрытом редакторе.
    if (editorMounted && editorReady && editorOpenSV.value) {
      morph.value = withTiming(1, { duration: 220, easing: Easing.out(Easing.cubic) });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editorMounted, editorReady]);

  const closeRpeEditor = useCallback(() => {
    setFeedbackSetIndex(null);
    morph.value = withTiming(0, { duration: 200, easing: Easing.in(Easing.cubic) }, () => {
      'worklet';
      runOnJS(setEditorMounted)(editorOpenSV.value);
    });
    // morph/setEditorMounted/editorOpenSV — стабильные ref (Reanimated/useState),
    // .value намеренно не депенденси (паттерн SheetShell).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleTableLayout = useCallback(
    (e: { nativeEvent: { layout: { width: number; height: number } } }) => {
      tableHSV.value = e.nativeEvent.layout.height;
      widthHSV.value = e.nativeEvent.layout.width;
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  const handleEditorLayout = useCallback(
    (e: { nativeEvent: { layout: { height: number } } }) => {
      editorHSV.value = e.nativeEvent.layout.height;
      setEditorReady(true);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  const morphStyle = useAnimatedStyle(() => {
    // tableHSV — высота табличного блока БЕЗ паддингов setsContent (padding
    // md сверху/снизу добавляем); editorHSV — высота самого редактора (его
    // wrapper несёт собственный padding md, absolute-координаты в RN не
    // учитывают padding родителя).
    // Ниже высоты таблички контейнер не опускается никогда: шкала RPE короче
    // списка подходов, и укороченная ячейка (1) пересчитывает прокрутку списка —
    // карточка уезжает ровно в момент тапа, (2) вместе с overflow hidden режет
    // нижние подходы. Редактор выше таблички (ступени, боль) — разворот вниз,
    // он ничего не прячет.
    // В покое (морф доехал до нуля) явной высоты нет вовсе (06.12): tableHSV —
    // замер, и он отстаёт, когда таблица меняется, пока редактор смонтирован
    // (ряд чипов «RPE» появляется сразу после записи усилия, строки — сразу
    // после смены числа подходов). Держать замеренную высоту поверх свежего
    // содержимого значило либо отрезанный нижний ряд, либо пустую полосу до
    // кнопок. В полёте высота нужна — без неё анимировать нечего.
    const tableBox = tableHSV.value + SPACING.md * 2;
    const height =
      morph.value === 0
        ? undefined
        : interpolate(morph.value, [0, 1], [tableBox, Math.max(editorHSV.value, tableBox)]);
    return { height };
  });

  const tableFadeStyle = useAnimatedStyle(() => ({
    opacity: 1 - morph.value,
  }));

  const editorFadeStyle = useAnimatedStyle(() => ({
    opacity: morph.value,
  }));

  // F3-наследие: разворот шкалы с origin из тапнутой колонки.
  const editorWrapStyle = useAnimatedStyle(() => {
    const s = 0.94 + morph.value * 0.06;
    let tx = 0;
    if (editingIdxSV.value >= 0 && totalSetsSV.value > 0 && widthHSV.value > 0) {
      const originX = ((editingIdxSV.value + 0.5) / totalSetsSV.value - 0.5) * widthHSV.value;
      tx = originX * (1 - s);
    }
    // morphStyle держит контейнер на высоте таблички, поэтому редактор, который
    // короче списка подходов, висял бы у самого верха, а под ним — пустая полоса.
    // Ставим его по центру этих же границ; когда редактор выше (ступени, боль)
    // отступ нуляевой, и ничего не уезжает за обрезку.
    const tableBox = tableHSV.value + SPACING.md * 2;
    const centered = editorHSV.value > 0 ? Math.max(0, (tableBox - editorHSV.value) / 2) : 0;
    return {
      opacity: morph.value,
      transform: [{ translateX: tx }, { translateY: centered * morph.value }, { scale: s }],
    };
  });

  // MORF-PAIN: тот же morph-слот, второй редактор. kind решает, что
  // разворачивается под шапкой «RPE · подход N» / «Боль · упражнение».
  const [editorKind, setEditorKind] = useState<'rpe' | 'pain' | 'steps'>('rpe');
  const painOpenPrev = useRef(false);
  useEffect(() => {
    if (painMorphOpen && !painOpenPrev.current) {
      editingIdxSV.value = -1; // боль — не колонка, origin по центру
      totalSetsSV.value = 0;
      setEditorKind('pain');
      setEditorReady(false);
      setEditorMounted(true);
    }
    painOpenPrev.current = !!painMorphOpen;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [painMorphOpen]);

  // Закрытие морфа боли обязано сбросить флаг у владельца (ExerciseCard),
  // иначе повторный тап по чипу не «откроет» его снова (prop не менялся).
  const closePainMorph = useCallback(() => {
    closeRpeEditor();
    onPainMorphClose?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [closeRpeEditor, onPainMorphClose]);

  const handlePainConfirm = useCallback(
    (ps: ExercisePainState) => {
      onSavePainQuick?.(ps);
      closePainMorph();
    },
    [onSavePainQuick, closePainMorph]
  );

  const handlePainClear = useCallback(() => {
    onClearPainQuick?.();
    closePainMorph();
  }, [onClearPainQuick, closePainMorph]);

  const handlePainDetail = useCallback(() => {
    closePainMorph();
    onOpenPainDetail?.();
  }, [closePainMorph, onOpenPainDetail]);

  // ✅ Мемоизация вычислений
  const completedSets = useMemo(
    () => sets.filter((s) => isSetCompleted(s)).length,
    [sets, isSetCompleted]
  );
  const allSetsDone = sets.length > 0 && completedSets === sets.length;

  // ENG-13: номер над подходом — порядковый номер РАБОЧЕГО подхода, разминочный
  // слот показывается как «Р». Нумерация в workout_logs остаётся позиционной
  // (set_number = индекс + 1, mapper восстанавливает слот по set_number - 1),
  // меняется только то, что видит человек.
  const setLabels = useMemo(() => {
    let working = 0;
    return sets.map((s) => (s.isWarmup ? WARMUP_LABEL : String(++working)));
  }, [sets]);
  const warmupSetCount = useMemo(() => sets.filter((s) => s.isWarmup).length, [sets]);
  const workingSetCount = sets.length - warmupSetCount;
  const completedWorkingSets = useMemo(
    () => sets.filter((s) => !s.isWarmup && isSetCompleted(s)).length,
    [sets, isSetCompleted]
  );
  const allWorkingSetsDone = workingSetCount > 0 && completedWorkingSets === workingSetCount;

  // ============================================================================
  // UX-3a (I-5): PR-момент — glow-баннер + scale-pop + success-хаптика при
  // превышении all-time max рабочим подходом. bestRef стартует с null: пока
  // карта personalBest не догружена (async после загрузки сессии), PR не
  // триггерится. Правило то же, что на сервере: только рабочие сеты, вес > 0.
  // ============================================================================
  const bestRef = useRef<number | null>(null);
  const seenCompletedRef = useRef(-1);
  const prTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [prMoment, setPrMoment] = useState<number | null>(null);

  useEffect(() => {
    if (personalBest == null) return;
    bestRef.current = Math.max(bestRef.current ?? 0, personalBest);
  }, [personalBest]);

  useEffect(() => {
    if (completedSets === seenCompletedRef.current) return;
    const prev = seenCompletedRef.current;
    seenCompletedRef.current = completedSets;
    // первый рендер (гидратация восстановленной сессии) — не «PR»
    if (prev === -1 || bestRef.current == null || completedSets <= prev) return;
    let best = bestRef.current;
    let record: number | null = null;
    for (const s of sets) {
      if (s.isWarmup || !isSetCompleted(s)) continue;
      const w = parseFloat(s.weight || '');
      if (!Number.isNaN(w) && w > best) {
        best = w;
        record = w;
      }
    }
    bestRef.current = best;
    if (record != null) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setPrMoment(record);
      if (prTimerRef.current) clearTimeout(prTimerRef.current);
      prTimerRef.current = setTimeout(() => setPrMoment(null), 2200);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [completedSets]);
  useEffect(
    () => () => {
      if (prTimerRef.current) clearTimeout(prTimerRef.current);
    },
    []
  );

  // FEAT-1.2: автостарт таймера отдыха
  const { settings: timerSettings } = useTimerSettings();
  const restStartedRef = useRef<number>(-1);

  useEffect(() => {
    // Сброс флага при смене упражнения
    restStartedRef.current = -1;
  }, [exerciseIndex]);

  useEffect(() => {
    const shouldStart =
      timerSettings.autoStartAfterEverySet || (timerSettings.autoStartRest && allSetsDone);

    // SET-TECH К1-7: отдых не запускаем, пока открыта ТАБЛИЦА СТУПЕНЕЙ — внутри
    // приёма отдыха нет (спека §11), а последняя ступень заполняется ровно тогда,
    // когда человек ещё смотрит в таблицу. Для шкалы усилия и боли поведение не
    // менялось: там автоотдых работал и раньше, сужать его под этот пакет не
    // просили.
    if (
      shouldStart &&
      !(editingActive && editorKind === 'steps') &&
      completedSets > 0 &&
      completedSets !== restStartedRef.current &&
      restSeconds > 0
    ) {
      restStartedRef.current = completedSets;
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      // MORF-REST: автоотдых принадлежит ЭТОЙ карточке — inline-строка
      // таймера развернётся в её ActionsRow.
      startRestTimer(restSeconds, exerciseIndex);
    }
  }, [
    completedSets,
    editingActive,
    editorKind,
    timerSettings.autoStartAfterEverySet,
    timerSettings.autoStartRest,
    allSetsDone,
    restSeconds,
    startRestTimer,
    exerciseIndex,
  ]);

  // ✅ Стабильные функции конвертации
  const toDisplay = useCallback((kgStr: string) => weightToDisplay(kgStr, unit), [unit]);
  const fromDisplay = useCallback((disp: string) => weightFromDisplay(disp, unit), [unit]);

  // FEAT-1.1 v2: активный сет = первый незавершённый; хинт показывает ЕГО прошлые
  // данные и переключается по мере заполнения сетов.
  const progressionSetIndex = useMemo(() => {
    const idx = sets.findIndex((s) => !isSetCompleted(s));
    return idx === -1 ? null : idx;
  }, [sets, isSetCompleted]);

  const progressionSet = progressionSetIndex !== null ? sets[progressionSetIndex] : null;
  const prevWeight = progressionSet?.previousWeight ?? null;
  const prevReps = progressionSet?.previousReps ?? null;
  const prevRpe = progressionSet?.previousRpe ?? null;

  // Позиция 5: верхний рабочий вес СЕГОДНЯ (из уже вбитых рабочих подходов). Пока
  // ничего не вбито — null, и серия удержаний считается только по прошлым занятиям.
  const todayTopWeight = useMemo<number | null>(() => {
    let top: number | null = null;
    for (const s of sets) {
      if (s.isWarmup) continue;
      const kg = Number.parseFloat(s.weight);
      if (!Number.isFinite(kg) || kg <= 0) continue;
      top = top === null ? kg : Math.max(top, kg);
    }
    return top;
  }, [sets]);

  // FEAT-1.1 v2: шаги в текущих единицах — в lb показываем реальные lb-номиналы
  // (конверсия кг-шагов, округлённая до стандартных блинов: 5/10/25/35/45)
  const PROGRESSION_STEPS = unit === 'kg' ? [2.5, 5, 10, 15, 20] : [5, 10, 25, 35, 45];

  // ✅ Чип прогрессии применяется к АКТИВНОМУ сету (пер-сет, а не ко всем)
  const handleProgressionStep = useCallback(
    (step: number) => {
      if (progressionSetIndex === null || prevWeight === null) return;
      const stepKg = parseFloat(fromDisplay(String(step))); // шаг в текущих единицах → кг
      const newKg = Math.round((prevWeight + stepKg) * 100) / 100;
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
      // Шаг от прошлого веса — тоже отклонение от предложения, поэтому идёт
      // через общую точку коммита.
      commitSetField(exerciseIndex, progressionSetIndex, 'weight', String(newKg));
    },
    [progressionSetIndex, prevWeight, fromDisplay, commitSetField, exerciseIndex]
  );

  // ============================================================================
  // ENG-1: детерминированная рекомендация прогрессии
  // ENG-4: safety precedence (pain/injury > recommendation)
  // ENG-13: targetSetIndex для per-set recommendation + warmup filtering
  // ============================================================================
  const recommendation = useMemo<
    | (ProgressionResult & {
        safetyOverride?: SafetyOverride | null;
        readinessOverride?: ReadinessOverride | null;
      })
    | null
  >(() => {
    if (sets.length === 0) return null;
    const base = calculateProgression({
      sets,
      repsRange: repsRange ?? null,
      targetSetIndex: progressionSetIndex ?? undefined,
      targetRpe,
      policy,
      // PLATE-SNAP: движок возвращает «что повесить», а не абстрактное число —
      // без снаряжения и веса грифа наружу уходило «12,72 кг». Список передаётся
      // из стабильного ключа, чтобы мемо не пересчитывалось на каждый рендер.
      equipment: equipmentKey ? equipmentKey.split('|') : undefined,
      barWeightKg: unit === 'kg' ? barWeight : lbToKg(barWeight),
      ...(progressionContext ?? {}),
      // Позиция 5 (28.10): движок умеет предлагать разгрузку −10 % после трёх
      // удержаний подряд, но до сих пор этот вход не передавал никто — ветка была
      // физически недостижима. Считается по истории, которая уже пришла с занятием.
      consecutiveHolds: countConsecutiveHolds({
        logs: recentLogs,
        exerciseId,
        currentWeightKg: todayTopWeight,
      }),
    });
    const afterSafety = applySafetyPrecedence(base, safetyContext ?? null);
    // ENG-3: readiness — после safety (PRODUCT.md §8: боль > усталость)
    return applyReadinessContext(afterSafety, readinessContext ?? null);
  }, [
    sets,
    repsRange,
    targetRpe,
    safetyContext,
    readinessContext,
    progressionSetIndex,
    policy,
    progressionContext,
    // PLATE-SNAP: список снаряжения приходит из пропсов новым массивом на
    // каждый рендер родителя, поэтому в зависимости — стабильный ключ, а не сам
    // массив (иначе мемо пересчитывался бы на каждый ре-рендер карточки).
    equipmentKey,
    unit,
    barWeight,
    recentLogs,
    exerciseId,
    todayTopWeight,
  ]);

  // WARMUP-3d (ENG-12): разминочная лесенка к первому упражнению дня.
  // Верх = рекомендация движка (то же число, что показывает чип), фолбэк —
  // previousWeight последнего подхода; если ни того ни другого — лесенки нет.
  // Уже добавленные ступени (разминочный подход с весом) прячут чип, чтобы
  // повторное нажатие не удваивало лесенку.
  const rampPlan = useMemo(() => {
    if (!showWarmupRamp || !addWarmupRamp) return null;
    if (sets.some((s) => s.isWarmup && s.weight !== '')) return null;
    const lastPrevious = [...sets].reverse().find((s) => s.previousWeight != null)?.previousWeight;
    return planRampUp({
      topWeightKg: recommendation?.suggestedWeight ?? lastPrevious ?? null,
      intensity,
      equipment: equipmentKey ? equipmentKey.split('|') : undefined,
      barWeightKg: unit === 'kg' ? barWeight : lbToKg(barWeight),
    });
  }, [
    showWarmupRamp,
    addWarmupRamp,
    sets,
    recommendation,
    intensity,
    equipmentKey,
    unit,
    barWeight,
  ]);

  // COACH-3: зеркало для noteWeightCommit — присваивается на каждом рендере,
  // читается только при коммите ячейки (после завершения рендера).
  outcomeRef.current = {
    targetSetIndex: progressionSetIndex,
    suggestion: recommendation
      ? {
          action: recommendation.action,
          reasonCode: recommendation.reason.code,
          suggestedWeight: recommendation.suggestedWeight ?? null,
          suggestedReps: recommendation.suggestedReps ?? null,
        }
      : null,
  };

  // Подсветка smallest chip (+2.5 кг / +5 lb) при action=increase,
  // но НЕ при safety override (ENG-4: не предлагаем +2.5 при боли/травме)
  const highlightedChip: number | null =
    recommendation?.action === 'increase' && !recommendation?.safetyOverride
      ? unit === 'kg'
        ? 2.5
        : 5
      : null;

  // Иконка + цвет рекомендации
  // ENG-4: при safety override (downgrade increase → hold) используем warning color,
  // чтобы визуально отделить от обычного hold (CONSOLIDATE/HIGH_RPE_HOLD).
  // Suppressed (no_data) — не рендерится.
  // ENG-3/ENG-4: любой системный override (safety ИЛИ readiness) использует warning color
  const isSystemDowngrade = !!(recommendation?.safetyOverride || recommendation?.readinessOverride);
  // (удалено — иконку действия рендерит RecommendationCard)
  const recommendationColor = isSystemDowngrade
    ? colors.warning
    : recommendation?.action === 'increase'
      ? colors.success
      : recommendation?.action === 'decrease'
        ? colors.warning
        : colors.primary;

  // ============================================================================
  // ENG-2 + COACH-1: recommendation UX — expand / dismiss / chips-open state
  // ============================================================================
  const [expanded, setExpanded] = useState(false);
  // UX-16 D5: collapsed state for RecommendationCard (controlled by 💡 button)
  const [recommendationCollapsed, setRecommendationCollapsed] = useState(true);
  // dismissed — скрывает recommendation на сессию (не persist — COACH-3 territory)
  const [dismissed, setDismissed] = useState(false);
  // COACH-1: chips are hidden by default and revealed by the "Изменить" button
  // inside the RecommendationCard. Reduces L1 noise (PRODUCT.md §3.3).
  const [chipsOpen, setChipsOpen] = useState(false);

  // Reset expand/dismiss/chipsOpen state when exercise changes
  useEffect(() => {
    setExpanded(false);
    setDismissed(false);
    setChipsOpen(false);
  }, [exerciseIndex]);

  const explanationItems = useMemo<ExplanationItem[]>(() => {
    if (!recommendation || recommendation.action === 'no_data') return [];
    return explainProgression(recommendation, unit);
  }, [recommendation, unit]);

  const toggleExpanded = useCallback(() => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setExpanded((v) => !v);
  }, []);

  // UX-16 D5: toggle RecommendationCard via 💡 button
  const toggleRecommendation = useCallback(() => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setRecommendationCollapsed((v) => !v);
  }, []);

  // COACH-3 (27.10): «Скрыть» = отказ. Причина больше не спрашивается: за два месяца
  // на вопрос не ответили ни разу, а сам вопрос появлялся только после отказа,
  // которого почти не бывает. Записываем факт отказа сразу и тихо.
  const handleDismiss = useCallback(() => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setDismissed(true);
    setExpanded(false);
    setChipsOpen(false);
    if (progressionSetIndex !== null && recommendation && recommendation.action !== 'no_data') {
      submitFeedback({
        workoutId,
        exerciseId,
        setNumber: progressionSetIndex + 1,
        decision: 'rejected',
        userReasonCode: null,
        engineAction: recommendation.action,
        engineReasonCode: recommendation.reason.code,
        suggestedWeight: recommendation.suggestedWeight ?? null,
        suggestedReps: recommendation.suggestedReps ?? null,
        appliedWeight: null,
      });
    }
  }, [progressionSetIndex, recommendation, submitFeedback, workoutId, exerciseId]);

  // COACH-1: «Изменить» toggles visibility of progression chips (they are the
  // manual weight-adjustment tool). Chips hidden by default — lower L1 noise.
  const handleChipsToggle = useCallback(() => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setChipsOpen((v) => !v);
  }, []);

  // COACH-1: «Принять» writes suggestedWeight (+ suggestedReps if provided)
  // into the first incomplete set (progressionSetIndex). Uses the existing
  // updateSet mutation + scheduleFlush chain — no new server call,
  // no new prop drilling. After the set fills, the recommendation naturally
  // recomputes for the next incomplete set (per-set progression, FEAT-1.1 v2).
  // COACH-3: тихая запись accepted feedback (fire-and-forget).
  const handleAccept = useCallback(() => {
    if (
      progressionSetIndex === null ||
      !recommendation ||
      recommendation.action === 'no_data' ||
      recommendation.suggestedWeight == null
    ) {
      return;
    }
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    // Weight: engine returns kg (storage unit) → write directly to set.weight
    // (set.weight stores kg regardless of display unit; flushPendingLogs
    // parses it as weight_kg).
    updateSet(exerciseIndex, progressionSetIndex, 'weight', String(recommendation.suggestedWeight));
    if (recommendation.suggestedReps != null) {
      updateSet(exerciseIndex, progressionSetIndex, 'reps', String(recommendation.suggestedReps));
    }
    // Close chips to reduce noise after acceptance; MORF-REC: карточка
    // схлопывается обратно в 💡 — следующая рекомендация пересчитается для
    // нового незавершённого сета, пользователь раскроет её лампочкой.
    setChipsOpen(false);
    setRecommendationCollapsed(true);

    // COACH-3: fire-and-forget запись accepted feedback.
    // appliedWeight = вес, который только что записали в сет.
    submitFeedback({
      workoutId,
      exerciseId,
      setNumber: progressionSetIndex + 1,
      decision: 'accepted',
      userReasonCode: null,
      engineAction: recommendation.action,
      engineReasonCode: recommendation.reason.code,
      suggestedWeight: recommendation.suggestedWeight,
      suggestedReps: recommendation.suggestedReps ?? null,
      appliedWeight: recommendation.suggestedWeight,
    });
  }, [
    progressionSetIndex,
    recommendation,
    exerciseIndex,
    updateSet,
    workoutId,
    exerciseId,
    submitFeedback,
  ]);

  // UX-RPE-1: тап по чипу открывает инлайн-редактор (гейт как раньше — только
  // завершённый сет; незавершённым RPE не заводим).
  // FZ-2: sets читается из ref — идентичность колбэка стабильна, memo(SetRow) работает.
  const handleOpenFeedback = useCallback(
    (setIndex: number) => {
      const set = setsRef.current[setIndex];
      if (!set || !isSetCompleted(set)) return;
      editingIdxSV.value = setIndex;
      totalSetsSV.value = setsRef.current.length;
      setEditorKind('rpe');
      setEditorSetIndex(setIndex);
      setEditorReady(false);
      setEditorMounted(true);
      setFeedbackSetIndex(setIndex);
    },
    [isSetCompleted, editingIdxSV, totalSetsSV]
  );

  /**
   * SET-TECH: открыть таблицу ступеней. Приём НЕ создаётся отсюда — его включает
   * человек в настройках упражнения (шестерёнка на экране тренировки или редактор
   * программы), и пока он не включён, слот остаётся обычным (вердикт владельца
   * 02.11: «все упражнения по умолчанию без этого функционала»).
   */
  const handleOpenSteps = useCallback(
    (setIndex: number) => {
      const set = setsRef.current[setIndex];
      if (!set || !isChainSlot(set)) return;
      editingIdxSV.value = setIndex;
      totalSetsSV.value = setsRef.current.length;
      setEditorKind('steps');
      setEditorSetIndex(setIndex);
      setEditorReady(false);
      setEditorMounted(true);
      setFeedbackSetIndex(setIndex);
    },
    [editingIdxSV, totalSetsSV]
  );

  /**
   * Правка ступени: тот же кламп, что у ячеек сетки (вес — по максимуму кг).
   * Если только что ввели вес ПЕРВОЙ ступени, остальные пустые ячейки
   * заполняются подсказкой (−30 % на ступень для «Дроп-сета», +30 % для
   * «Лестницы», округление до реального номинала снаряда). Ручной ввод не
   * перетирается, повторы не подсказываются (вердикты 03.11).
   */
  const handleStepChange = useCallback(
    (stepIndex: number, field: 'weight' | 'reps' | 'reps_left' | 'reps_right', value: string) => {
      if (!setSlotSteps || feedbackSetIndex === null) return;
      const slot = setsRef.current[feedbackSetIndex];
      const steps = slot?.steps;
      if (!slot || !steps || !steps[stepIndex]) return;
      const clamped =
        field === 'weight'
          ? clampNumericValue(value, MAX_WEIGHT_KG)
          : clampNumericValue(value, MAX_REPS);

      const next = [...steps];
      const edited: SetStep = { ...next[stepIndex], [field]: clamped };
      // Ручной вес перестаёт быть подсказанным — следующая подсказка его не тронет.
      if (field === 'weight') edited.suggested = false;
      next[stepIndex] = edited;
      if (field === 'weight' && stepIndex === 0 && slot.techniqueKind) {
        const filled = fillSuggestedWeights(
          next,
          slot.techniqueKind,
          equipmentKey ? equipmentKey.split('|') : undefined,
          unit === 'kg' ? barWeight : lbToKg(barWeight)
        );
        setSlotSteps(exerciseIndex, feedbackSetIndex, filled);
        return;
      }
      setSlotSteps(exerciseIndex, feedbackSetIndex, next);
    },
    [setSlotSteps, feedbackSetIndex, exerciseIndex, equipmentKey, unit, barWeight]
  );

  /**
   * Новая ступень. Роли пересобираются по типу приёма, а не дописываются
   * наугад: у «Лестницы» прибавляется верх (прежний верх становится подъёмом),
   * у «Дроп-сета» — ещё один сброс вниз.
   */
  const handleStepAdd = useCallback(() => {
    if (!setSlotSteps || feedbackSetIndex === null) return;
    const slot = setsRef.current[feedbackSetIndex];
    const steps = slot?.steps ?? [];
    if (!slot?.techniqueKind || !canAddStep(steps)) return;
    const kind = slot.techniqueKind;
    const next = rolesForTechnique(kind, steps.length + 1).map((role, i) => {
      const old = steps[i];
      return old ? { ...old, role } : { weight: '', reps: '', reps_left: '', reps_right: '', role };
    });
    setSlotSteps(exerciseIndex, feedbackSetIndex, next);
  }, [setSlotSteps, feedbackSetIndex, exerciseIndex]);

  const handleStepRemove = useCallback(
    (stepIndex: number) => {
      if (!setSlotSteps || feedbackSetIndex === null) return;
      const slot = setsRef.current[feedbackSetIndex];
      const steps = slot?.steps ?? [];
      if (!slot?.techniqueKind || steps.length <= 2) return; // с одной ступенью это уже не приём
      const kept = steps.filter((_, i) => i !== stepIndex);
      const kind = slot.techniqueKind;
      setSlotSteps(
        exerciseIndex,
        feedbackSetIndex,
        rolesForTechnique(kind, kept.length).map((role, i) => ({ ...kept[i], role }))
      );
    },
    [setSlotSteps, feedbackSetIndex, exerciseIndex]
  );

  // Подтверждение вторым тапом: запись патча + морфинг таблицы обратно.
  const handleRpeConfirm = useCallback(
    (patch: SetFeedbackPatch) => {
      if (feedbackSetIndex === null) return;
      updateSetFeedback(exerciseIndex, feedbackSetIndex, patch);
      closeRpeEditor();
    },
    [feedbackSetIndex, exerciseIndex, updateSetFeedback, closeRpeEditor]
  );

  const handleRpeReset = useCallback(() => {
    if (feedbackSetIndex === null) return;
    updateSetFeedback(exerciseIndex, feedbackSetIndex, {
      rpe: null,
      rir: null,
      difficulty: null,
    });
    closeRpeEditor();
  }, [feedbackSetIndex, exerciseIndex, updateSetFeedback, closeRpeEditor]);

  // ENG-13: toggle warmup flag for a set
  // Рабочих подходов после переключения должно оставаться столько же, поэтому
  // включение добирает РОВНО один пустой слот в конец. Раньше формула была
  // «targetSets + число разминочных», и она же ломалась со второго нажатия:
  // addSet поднимает target_sets до длины сетки, поэтому база переставала быть
  // числом рабочих подходов и второй toggle добавлял два слота вместо одного.
  // Снятие флага убирает слот внутри updateSetFeedback — там же, где живёт
  // target_sets дня.
  const handleToggleWarmup = useCallback(
    (setIndex: number) => {
      const sets = setsRef.current; // FZ-2: ref вместо deps — стабильная идентичность
      const set = sets[setIndex];
      const newIsWarmup = !set.isWarmup;

      updateSetFeedback(exerciseIndex, setIndex, { isWarmup: newIsWarmup });
      if (newIsWarmup) addSet(exerciseIndex, 1);
    },
    [exerciseIndex, updateSetFeedback, addSet]
  );

  // Фикс «пустой рамки»: обёртка подсказки рендерится только если хотя бы один
  // ребёнок видим (прошлые данные / карточка рекомендации / prompt причин /
  // чипы / строка блинов). Раньше при свёрнутой 💡 карточке и отсутствии
  // истории оставалась пустая тонированная рамка под «Подходы».
  // FD12-1: progressionSet.weight хранится в кг, а PlateMathRow/barWeight/номиналы
  // работают в единицах пользователя — без toDisplay lb-пользователь получал
  // сборку «гриф 45 lb + …» от килограммового числа (машта из других деталей)
  const plateWeight = progressionSet?.weight ? parseFloat(toDisplay(progressionSet.weight)) : null;
  const hintVisible =
    prevWeight !== null ||
    (recommendation !== null &&
      recommendation.action !== 'no_data' &&
      !recommendationCollapsed &&
      !dismissed) ||
    (chipsOpen && prevWeight !== null) ||
    plateMathVisible(plateWeight, equipment, barWeight, unit);

  return (
    <View
      style={[
        cardStyles.setsContainer,
        { backgroundColor: colors.surfaceSecondary, borderWidth: 0 },
      ]}
    >
      {/* UX-RPE-1: шапка морфится «Подходы N/M» ⇄ «RPE · подход N» + ✕.
          Обе стопки лежат в дереве (редактор — absolute, высота шапки =
          табличная), кроссфейд по morph. */}
      <View style={{ position: 'relative' }}>
        <Animated.View
          style={[cardStyles.setsHeader, { backgroundColor: 'transparent' }, tableFadeStyle]}
          pointerEvents={editingActive ? 'none' : 'auto'}
        >
          <TrendingUp size={16} color={colors.primary} strokeWidth={2} />
          <Text style={[cardStyles.setsHeaderText, { color: colors.textPrimary }]}>Подходы</Text>
          <Text
            style={[
              typography.captionSmall,
              {
                color: allWorkingSetsDone ? colors.success : colors.textTertiary,
                fontWeight: '700',
                marginLeft: 'auto',
              },
            ]}
          >
            {allWorkingSetsDone ? '✓ ' : ''}
            {completedWorkingSets}/{workingSetCount}
            {warmupSetCount > 0 ? ` · разм ${warmupSetCount}` : ''}
          </Text>
          {/* UX-16 D5: 💡 button для раскрытия RecommendationCard */}
          {recommendation && recommendation.action !== 'no_data' && (
            <PressableScale
              onPress={toggleRecommendation}
              accessibilityRole="button"
              accessibilityLabel={
                recommendationCollapsed ? 'Показать рекомендацию' : 'Скрыть рекомендацию'
              }
              style={{
                marginLeft: SPACING.sm,
                padding: SPACING.xs,
                borderRadius: BORDER_RADIUS.sm,
                backgroundColor: recommendationCollapsed
                  ? withAlpha(colors.primary, 0.082)
                  : withAlpha(colors.primary, 0.188),
                borderWidth: 1,
                borderColor: recommendationCollapsed
                  ? withAlpha(colors.primary, 0.251)
                  : withAlpha(colors.primary, 0.376),
              }}
              haptic="none"
            >
              <Lightbulb size={16} color={colors.primary} strokeWidth={2} />
            </PressableScale>
          )}
        </Animated.View>

        {editorMounted && (
          <Animated.View
            style={[
              cardStyles.setsHeader,
              {
                position: 'absolute',
                top: 0,
                left: 0,
                right: 0,
                backgroundColor: colors.surface,
              },
              editorFadeStyle,
            ]}
            pointerEvents={editingActive || painMorphOpen ? 'auto' : 'none'}
          >
            <Gauge size={16} color={colors.primary} strokeWidth={2} />
            <Text style={[cardStyles.setsHeaderText, { color: colors.textPrimary }]}>
              {editorKind === 'pain'
                ? 'Боль · упражнение'
                : editorKind === 'steps'
                  ? `Ступени · подход ${editorSetIndex + 1}`
                  : `RPE · подход ${editorSetIndex + 1}`}
            </Text>
            <PressableScale
              onPress={editorKind === 'pain' ? closePainMorph : closeRpeEditor}
              accessibilityRole="button"
              accessibilityLabel={
                editorKind === 'steps' ? 'Вернуться к сетке подходов' : 'Отменить ввод RPE'
              }
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              style={{
                marginLeft: 'auto',
                width: 32,
                height: 32,
                borderRadius: BORDER_RADIUS.full,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: colors.surfaceSecondary,
                borderWidth: 1,
                borderColor: colors.border,
              }}
            >
              <X size={16} color={colors.textSecondary} strokeWidth={2} />
            </PressableScale>
          </Animated.View>
        )}
      </View>

      {/* UX-3a: PR-баннер — Reveal-разворот + scale-pop числа; контейнер
          сетов на это время подсвечивается primary (glow без частиц). */}
      {prMoment != null && (
        <Reveal origin="top-center">
          <View
            style={{
              alignItems: 'center',
              paddingVertical: SPACING.sm,
              backgroundColor: withAlpha(colors.primary, 0.102),
              borderBottomWidth: 1,
              borderBottomColor: withAlpha(colors.primary, 0.251),
            }}
            accessibilityLiveRegion="polite"
          >
            {/* UX-6 (29.09): явная надпись «Новый рекорд» над строкой PR —
                «PR · 77 кг» не читалось как рекорд, а на длинных весах
                обрезалось. */}
            <Text
              style={[
                typography.captionSmall,
                {
                  color: colors.primary,
                  fontWeight: '700',
                  letterSpacing: 0.6,
                  textTransform: 'uppercase',
                  marginBottom: 2,
                },
              ]}
            >
              Новый рекорд
            </Text>
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'center',
                gap: SPACING.sm,
              }}
            >
              <Trophy size={18} color={colors.primary} strokeWidth={2.2} />
              <PrPop
                label={`PR · ${toDisplay(String(prMoment))} ${unit === 'kg' ? 'кг' : 'lb'}`}
                colors={colors}
              />
            </View>
          </View>
        </Reveal>
      )}

      <Animated.View
        style={[
          cardStyles.setsContent,
          {
            backgroundColor: prMoment != null ? withAlpha(colors.primary, 0.031) : colors.surface,
          },
          editorMounted ? morphStyle : undefined,
          editorMounted ? { overflow: 'hidden' } : undefined,
        ]}
      >
        <Animated.View
          style={tableFadeStyle}
          pointerEvents={editingActive ? 'none' : 'auto'}
          onLayout={handleTableLayout}
        >
          {/* FEAT-1.1 v2: хинт активного сета + рекомендации + калькулятор блинов.
              Структура разделена: предыдущие данные — опциональны,
              RecommendationCard и PlateMathRow — всегда видимы при наличии данных. */}
          {progressionSetIndex !== null && hintVisible && (
            <View
              style={{
                marginBottom: SPACING.sm,
                padding: SPACING.sm,
                backgroundColor: withAlpha(colors.primary, 0.031),
                borderRadius: BORDER_RADIUS.sm,
                borderWidth: 1,
                borderColor: withAlpha(colors.primary, 0.125),
              }}
            >
              {/* Previous session data — only when available */}
              {prevWeight !== null && (
                <View
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    flexWrap: 'wrap',
                    gap: SPACING.sm,
                    marginBottom: SPACING.sm,
                  }}
                >
                  <TrendingUp size={14} color={colors.primary} strokeWidth={2} />
                  <Text style={[typography.captionSmall, { color: colors.textSecondary }]}>
                    Подход {progressionSetIndex + 1} · прошлый раз:{' '}
                    <Text style={{ color: colors.textPrimary, fontWeight: '700' }}>
                      {toDisplay(String(prevWeight))} {unit}
                    </Text>
                    {prevReps != null && (
                      <>
                        {' × '}
                        <Text style={{ color: colors.textPrimary, fontWeight: '700' }}>
                          {prevReps}
                        </Text>
                      </>
                    )}
                    {prevRpe != null && (
                      <>
                        {' · RPE '}
                        <Text style={{ color: colors.textPrimary, fontWeight: '700' }}>
                          {prevRpe}
                        </Text>
                      </>
                    )}
                  </Text>
                </View>
              )}
              {/* COACH-1: Recommendation Card — показывается только при 💡 тапе (UX-16 D5) */}
              {recommendation &&
                recommendation.action !== 'no_data' &&
                !recommendationCollapsed &&
                !dismissed && (
                  // MORF-REC: разворот из-под 💡 (правый верх шапки «Подходы»).
                  <Reveal origin="top-right">
                    <RecommendationCard
                      recommendation={recommendation}
                      explanationItems={explanationItems}
                      accentColor={recommendationColor}
                      colors={colors}
                      toDisplay={toDisplay}
                      unit={unit}
                      expanded={expanded}
                      onToggleExpand={toggleExpanded}
                      onAccept={handleAccept}
                      onChange={handleChipsToggle}
                      onDismiss={handleDismiss}
                      acceptDisabled={progressionSetIndex === null}
                      chipsOpen={chipsOpen}
                      policy={policy}
                    />
                  </Reveal>
                )}
              {/* COACH-1: Progression chips — hidden by default, revealed by "Изменить".
                Only shown when there's previous weight to add steps to. */}
              {chipsOpen && prevWeight !== null && (
                <View
                  style={{
                    flexDirection: 'row',
                    flexWrap: 'wrap',
                    gap: SPACING.xs,
                    marginTop: SPACING.sm,
                  }}
                >
                  {PROGRESSION_STEPS.map((step) => {
                    const isHighlighted = step === highlightedChip;
                    return (
                      <PressableScale
                        key={step}
                        onPress={() => handleProgressionStep(step)}
                        style={{
                          paddingHorizontal: SPACING.sm,
                          paddingVertical: 4,
                          borderRadius: BORDER_RADIUS.sm,
                          backgroundColor: isHighlighted ? colors.success : colors.primary,
                          borderWidth: isHighlighted ? 1 : 0,
                          borderColor: isHighlighted ? colors.success : 'transparent',
                        }}
                        haptic="none"
                      >
                        <Text
                          style={[
                            typography.captionSmall,
                            { color: colors.textInverse, fontWeight: '700' },
                          ]}
                        >
                          +{step} {unit}
                        </Text>
                      </PressableScale>
                    );
                  })}
                </View>
              )}
              {/* FEAT-1.5: Plate Math Row — показывается при любом весе в текущем сете,
                не зависит от наличия предыдущих данных. */}
              <PlateMathRow
                weight={plateWeight}
                equipment={equipment}
                barWeight={barWeight}
                unit={unit}
                colors={colors}
              />
            </View>
          )}

          {/* WARMUP-3d: разминочная лесенка (только первое упражнение дня).
              Подпись обязана отвечать на три вопроса разом: сколько подходов,
              какие веса и что будет после — «50%×5 · 70%×3 · 85%×1» не отвечало
              ни на один: база процента нигде не названа, а «·» читалось как
              «один на выбор» (вердикт владельца 22.10). */}
          {rampPlan && !rampHidden && (
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                alignSelf: 'stretch',
                gap: 6,
                paddingLeft: SPACING.sm,
                paddingRight: 2,
                paddingVertical: 4,
                marginBottom: SPACING.xs,
                borderRadius: BORDER_RADIUS.full,
                backgroundColor: withAlpha(colors.warning, 0.12),
              }}
            >
              {/* Плашка на всю ширину, но нажимаемые зоны разделены: вся строка
                  кроме крестика — «добавить лесенку», крестик — «скрыть». Оба
                  внутри одного фона, чтобы визуально это была одна таблетка. */}
              <PressableScale
                onPress={() => addWarmupRamp!(exerciseIndex, rampPlan.steps)}
                accessibilityRole="button"
                accessibilityLabel={`Добавить ${
                  rampPlan.steps.length
                } разминочных подхода перед рабочими: ${rampPlan.steps
                  .map((s) => `${toDisplay(String(s.weightKg))} ${unit} на ${s.reps}`)
                  .join(', ')}. Затем рабочий ${toDisplay(String(rampPlan.topWeightKg))} ${unit}`}
                style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6, padding: 4 }}
              >
                <Flame size={13} color={colors.warning} />
                <View style={{ gap: 1, flex: 1 }}>
                  <Text
                    style={[typography.captionSmall, { color: colors.warning, fontWeight: '700' }]}
                  >
                    Разминка:{' '}
                    {rampPlan.steps
                      .map((s) => `${toDisplay(String(s.weightKg))}×${s.reps}`)
                      .join(' → ')}
                  </Text>
                  <Text style={[typography.captionSmall, { color: colors.textTertiary }]}>
                    {rampPlan.steps.length} подряд, затем рабочий{' '}
                    {toDisplay(String(rampPlan.topWeightKg))} {unit}
                  </Text>
                </View>
              </PressableScale>
              <PressableScale
                onPress={() => onHideRamp?.(exerciseIndex)}
                accessibilityRole="button"
                accessibilityLabel="Скрыть лесенку разминки"
                hitSlop={8}
                style={{ padding: 8 }}
              >
                <X size={14} color={colors.textTertiary} strokeWidth={2.5} />
              </PressableScale>
            </View>
          )}

          {/* Ряды подходов через вынесенный memo SetRow */}
          {setRowsConfig.map((rowSize, rowIndex) => {
            const startIndex = setRowsConfig.slice(0, rowIndex).reduce((s, n) => s + n, 0);
            const rowSets = sets.slice(startIndex, startIndex + rowSize);
            return (
              <SetRow
                key={rowIndex}
                rowSets={rowSets}
                startIndex={startIndex}
                rowIndex={rowIndex}
                isLast={rowIndex === setRowsConfig.length - 1}
                labels={setLabels}
                exerciseIndex={exerciseIndex}
                updateSet={commitSetField}
                unit={unit}
                toDisplay={toDisplay}
                fromDisplay={fromDisplay}
                colors={colors}
                cardStyles={cardStyles}
                onOpenFeedback={handleOpenFeedback}
                onOpenSteps={handleOpenSteps}
                onToggleWarmup={handleToggleWarmup}
                shouldShowRpeChip={shouldShowRpeChip}
                isUnilateral={isUnilateral}
              />
            );
          })}

          {/* UX-16 D6: кнопка отдыха перенесена в ActionsRow (ExerciseCard) */}
        </Animated.View>

        {editorMounted && (editorKind === 'pain' || sets[editorSetIndex]) && (
          <Animated.View
            style={[
              {
                position: 'absolute',
                top: 0,
                left: 0,
                right: 0,
                padding: SPACING.md,
                backgroundColor: colors.surface,
              },
              editorWrapStyle,
            ]}
            pointerEvents={editingActive || painMorphOpen ? 'auto' : 'none'}
            onLayout={handleEditorLayout}
          >
            {editorKind === 'pain' ? (
              <PainMorphEditor
                key="pain-morph"
                painState={painState}
                defaultBodyPart={defaultBodyPart}
                onConfirm={handlePainConfirm}
                onClear={handlePainClear}
                onOpenDetail={handlePainDetail}
                colors={colors}
              />
            ) : editorKind === 'steps' ? (
              <StepsEditor
                key={`steps-${editorSetIndex}`}
                setNumber={editorSetIndex + 1}
                steps={sets[editorSetIndex].steps ?? []}
                isUnilateral={isUnilateral}
                unit={unit}
                toDisplay={toDisplay}
                fromDisplay={fromDisplay}
                targets={sets[editorSetIndex].targets}
                colors={colors}
                cardStyles={cardStyles}
                onChangeStep={handleStepChange}
                onAddStep={handleStepAdd}
                onRemoveStep={handleStepRemove}
                onSave={closeRpeEditor}
              />
            ) : (
              <RpeEditor
                key={`rpe-${editorSetIndex}`}
                rpe={sets[editorSetIndex].rpe ?? null}
                weight={toDisplay(sets[editorSetIndex].weight)}
                unit={unit}
                reps={
                  isUnilateral
                    ? `${sets[editorSetIndex].reps_left ?? '?'}/${sets[editorSetIndex].reps_right ?? '?'}`
                    : sets[editorSetIndex].reps
                }
                onConfirm={handleRpeConfirm}
                onReset={handleRpeReset}
                colors={colors}
              />
            )}
          </Animated.View>
        )}
      </Animated.View>
    </View>
  );
});
