// src/components/workout/ExerciseCard.tsx
// Orchestrator карточки упражнения — рендерит вынесенные секции.
// PR 2: split на секции. PR 3: displayMode. PR 4a: Equipment. PR 4b: Actions.
// PR 4c: видимость по displayMode. PR 4d: defaultExpanded для Learn mode.
// PR6: проброс hasPainRecord в ExerciseCardHeader.
// ENG-1: проброс repsRange в SetsGrid для детерминированной прогрессии.
// ENG-4: safetyContext (pain/injury) для safety precedence в engine.
// UX-16: ActionsRow (rest pill + Info), Info tabs, TagsRow, 💡 в SetsGrid.
import React, { useMemo, memo, useState, useCallback } from 'react';
import { View } from 'react-native';
import { createCardStyles } from '../../styles/components/card';
import { SetsGrid } from './SetsGrid';
import { ExerciseCardHeader } from './sections/ExerciseCardHeader';
import { ExerciseCardTags } from './sections/ExerciseCardTags';
import { ExerciseWarningBanner } from './sections/ExerciseWarningBanner';
import { ExerciseCardActions } from './sections/ExerciseCardActions';
import { ExerciseCardInfo } from './sections/ExerciseCardInfo';
import { RestDial } from './RestDial';
import { useRestState } from './RestTimerContext';
import { withAlpha } from '../../constants/theme';
import {
  ExerciseData,
  AlternativeExercise,
  SetData,
  SetFeedbackPatch,
  SetStep,
  WorkoutCardDisplayMode,
  ExercisePainState,
} from '../../types/workout';
import { WeightUnit } from '../../hooks/useUnitPreferences';
import type { ProgressionContext, ReadinessContext } from '../../engine/progression';
import type { RecentLog } from '../../hooks/workout/useWorkoutSession.types';
import { isUnilateralExercise } from '../../utils/exerciseHelpers';
import { BODY_PARTS, targetsInjuredMuscle, type BodyPart } from '../../constants/injuries';

type RepsRangeHolder = { reps_range?: string };

interface ExerciseCardProps {
  exercise: ExerciseData | AlternativeExercise;
  isMain: boolean;
  isReplaced: boolean;
  exerciseIndex: number;
  alternatives: AlternativeExercise[];
  displayMode: WorkoutCardDisplayMode;
  updateSet: (
    exIndex: number,
    setIndex: number,
    field: 'weight' | 'reps' | 'reps_left' | 'reps_right',
    value: string
  ) => void;
  updateSetFeedback: (exIndex: number, setIndex: number, patch: SetFeedbackPatch) => void;
  /** ENG-13: добавить новый сет (для warmup toggle auto-add) */
  addSet: (exerciseIndex: number, count?: number) => void;
  /** WARMUP-3d (ENG-12): разминочная лесенка, пробрасывается в SetsGrid. */
  addWarmupRamp?: (exerciseIndex: number, steps: { weightKg: number; reps: number }[]) => void;
  /** SET-TECH К1: собрать приём в слоте или снять его; правка ступени. */
  setSlotSteps?: (exerciseIndex: number, setIndex: number, steps: SetStep[]) => void;
  showWarmupRamp?: boolean;
  /** WARMUP-3d: плашка лесенки скрыта (состояние живёт на экране, не в карточке). */
  rampHidden?: boolean;
  onHideRamp?: (exerciseIndex: number) => void;
  applyProgression: (exerciseIndex: number, newWeight: number) => void;
  isSetCompleted: (set: SetData) => boolean;
  startRestTimer: (seconds: number, ownerIndex?: number | null) => void;
  getIntensityInfo: (intensity: string) => {
    label: string;
    color: string;
    bgColor: string;
    icon: React.ReactNode;
  };
  onOpenSettings: (exerciseIndex: number, setsCount: number, restSeconds: number) => void;
  onOpenPain?: (exerciseIndex: number) => void;
  // MORF-PAIN: быстрая запись/удаление боли из инлайн-морфа (экран владеет
  // savePainState/clearPainState — оптимистичный upsert + откат).
  onSavePainQuick?: (exerciseIndex: number, ps: ExercisePainState) => void;
  onClearPainQuick?: (exerciseIndex: number) => void;
  onOpenAlternatives?: (exerciseIndex: number) => void;
  /**
   * ADD-BELOW (16.10): убрать блок, добавленный из поиска в этой сессии.
   * Кнопка появляется только у своих (exercise.isAddedHere) — чужие строки
   * приходят из плана, и удаление их из тренировки выглядело бы как «исчезнет
   * при следующем синке».
   */
  onRemoveAdded?: (exerciseIndex: number) => void;
  colors: any;
  cardStyles: ReturnType<typeof createCardStyles>;
  unit: WeightUnit;
  warning?: { level: 'avoid' | 'caution'; message: string } | null;
  /** ENG-3: today readiness context (optional signal, PRODUCT.md §7). */
  readinessContext?: ReadinessContext | null;
  /** FD-1: контекст прогрессии (фаза/восстановление/цикл). */
  progressionContext?: ProgressionContext | null;
  /** Позиция 5: история рабочих подходов прошлых занятий (для счётчика удержаний). */
  recentLogs?: RecentLog[];
  // COACH-3: идентификаторы для записи feedback (пробрасываются в SetsGrid).
  workoutId: string;
}

export const ExerciseCard = memo(function ExerciseCard({
  exercise,
  isMain,
  isReplaced,
  exerciseIndex,
  alternatives,
  displayMode,
  updateSet,
  updateSetFeedback,
  addSet,
  addWarmupRamp,
  setSlotSteps,
  showWarmupRamp,
  rampHidden,
  onHideRamp,
  applyProgression,
  isSetCompleted,
  startRestTimer,
  getIntensityInfo,
  onOpenSettings,
  onOpenPain,
  onSavePainQuick,
  onClearPainQuick,
  onOpenAlternatives,
  onRemoveAdded,
  colors,
  cardStyles,
  unit,
  warning = null,
  readinessContext = null,
  progressionContext = null,
  recentLogs = [],
  workoutId,
}: ExerciseCardProps) {
  const hasSets = 'sets' in exercise;
  // cleanup: sets через useMemo — условная [] не должна пересоздаваться каждый
  // рендер (от sets зависит borderColor useMemo).
  const sets = useMemo(() => (hasSets ? (exercise as ExerciseData).sets : []), [hasSets, exercise]);
  const restSeconds = hasSets ? (exercise as ExerciseData).rest_seconds : 0;
  const intensity = hasSets ? (exercise as ExerciseData).intensity : 'medium';
  const repsRange = (exercise as RepsRangeHolder).reps_range;
  const targetRpe = (exercise as ExerciseData).target_rpe;
  const intensityInfo = useMemo(() => getIntensityInfo(intensity), [getIntensityInfo, intensity]);
  const mediaUrl = exercise.media_url ?? null;
  const settingsText = exercise.settings || '';
  const equipment = exercise.equipment ?? [];
  const isUnilateral = isUnilateralExercise(exercise);

  // UX-16 D3/D6: state для Info block и ActionsRow
  const [infoOpen, setInfoOpen] = useState(false);
  const handleToggleInfo = useCallback(() => setInfoOpen((v) => !v), []);

  // MORF-REST v2: тап по «Таймер» открывает крутилку (setup) — она заменяет
  // всю карточку. Запуск — кнопкой «Начать» в центре дила; автоотдых из
  // SetsGrid приходит уже running (owner = эта карточка). Контент карточки
  // НЕ размонтируется (height 0 + overflow hidden): SetsGrid-эффект
  // авто-старта при размонтировании зациклил бы отдых (restStartedRef
  // сбрасывался бы на remount).
  const rest = useRestState();
  const restRunningHere = !!rest && rest.total != null && rest.ownerIndex === exerciseIndex;
  const [restSetup, setRestSetup] = useState(false);
  const handleStartRest = useCallback(() => setRestSetup(true), []);
  const restCover = isMain && hasSets && (restRunningHere || restSetup);
  // Anti-jump: запоминаем естественную высоту карточки ДО морфа и держим
  // дил в этой высоте (minHeight) — границы карточки не скачут.
  const [cardNaturalH, setCardNaturalH] = useState(0);

  // MORF-PAIN: чип «Боль» на основной карточке с сетами открывает инлайн-морф
  // блока подходов (двойной тап = быстрый painState), а не шторку. PainSheet
  // остаётся для детального ввода («Подробнее…» внутри морфа) и для карточек
  // без сетов.
  const [painMorphOpen, setPainMorphOpen] = useState(false);
  const closePainMorph = useCallback(() => setPainMorphOpen(false), []);
  const handleOpenPain = useCallback(() => {
    if (hasSets) setPainMorphOpen(true);
    else onOpenPain?.(exerciseIndex);
  }, [hasSets, onOpenPain, exerciseIndex]);

  // ADD-BELOW: стабильная ссылка, иначе memo рядa действий не держится.
  const handleRemoveAdded = useCallback(() => {
    onRemoveAdded?.(exerciseIndex);
  }, [onRemoveAdded, exerciseIndex]);
  // prefill части тела по мышцам упражнения — та же логика, что в PainSheet
  const defaultBodyPart = useMemo(() => {
    if (!hasSets) return null;
    const ex = exercise as ExerciseData;
    if (ex.painState?.bodyPart) return ex.painState.bodyPart;
    return (
      (Object.keys(BODY_PARTS) as BodyPart[]).find((bp) =>
        targetsInjuredMuscle(ex.primary_muscles, ex.secondary_muscles, bp)
      ) ?? null
    );
  }, [hasSets, exercise]);

  // Определяем, есть ли контент для Info блока (с учётом display mode)
  // UX-16 §4.6: в training mode knowledge скрыт, только technique
  const hasTechniqueContent = !!(exercise.technique || mediaUrl || settingsText);
  const hasKnowledgeContent =
    displayMode !== 'training' &&
    isMain &&
    !!(exercise.benefits || exercise.risks || exercise.injuries.length > 0);
  const hasInfoContent = hasTechniqueContent || hasKnowledgeContent;

  // ENG-4: safety context для SetsGrid (pain/injury → recommendation precedence).
  // Стабильная ссылка через useMemo; пересчёт только при смене exercise.painState
  // или warning.level. ExerciseWarningBanner уже показывает причину на L1,
  // поэтому здесь только контекст для engine.
  const safetyContext = useMemo(() => {
    if (!hasSets) return null;
    const painState = (exercise as ExerciseData).painState ?? null;
    return {
      hasPain: painState != null,
      stopExercise: painState?.stopExercise === true,
      warningLevel: (warning?.level ?? null) as 'avoid' | 'caution' | null,
    };
  }, [hasSets, exercise, warning?.level]);

  // PR 4c: в Training mode скрываем мышцы и knowledge для основной карточки,
  // но техника остаётся доступной всегда (safety: правильная техника = безопасность).
  // Для альтернативных карточек (!isMain) все секции видны всегда.
  // Note: hideSecondaryInTraining removed — handled inside ExerciseCardTags/Info.

  // PR6: есть ли запись боли в pain_events для этого упражнения — для visual affordance в header
  const hasPainRecord = !!(exercise as ExerciseData).painState;

  // PERF: единый useMemo вместо пересчёта в рендере
  const { borderColor } = useMemo(() => {
    const completed = sets.filter((s) => isSetCompleted(s)).length;
    const done = hasSets && sets.length > 0 && completed === sets.length;
    const border =
      warning?.level === 'avoid'
        ? colors.error
        : warning?.level === 'caution'
          ? colors.warning
          : isReplaced
            ? colors.primary
            : done
              ? withAlpha(colors.success, 0.376)
              : colors.border;
    return { borderColor: border };
  }, [sets, isSetCompleted, hasSets, isReplaced, warning?.level, colors]);

  return (
    <View
      style={[
        cardStyles.container,
        cardStyles.workoutExerciseCard,
        { borderWidth: 1, borderColor: restCover ? colors.primary : borderColor },
      ]}
      onLayout={(e) => {
        if (!restCover) setCardNaturalH(e.nativeEvent.layout.height);
      }}
    >
      {/* MORF-REST v2: под дил-обложкой контент живёт в height:0 (не
          размонтируется — сохранение restStartedRef/TextInput-резолвера). */}
      <View style={restCover ? { height: 0, overflow: 'hidden' } : undefined}>
        {/* 1. Header: название + Settings + repsRange + intensity */}
        <ExerciseCardHeader
          exerciseName={exercise.name}
          isMain={isMain}
          exerciseIndex={exerciseIndex}
          setsCount={sets.length}
          restSeconds={restSeconds}
          repsRange={repsRange}
          intensityInfo={intensityInfo}
          hasAlternatives={alternatives.length > 0}
          alternativesCount={alternatives.length}
          hasPainRecord={hasPainRecord}
          onOpenSettings={onOpenSettings}
          onOpenPain={handleOpenPain}
          onOpenAlternatives={onOpenAlternatives}
          colors={colors}
          cardStyles={cardStyles}
        />

        {/* 2. TagsRow: equipment + muscles с exclusive toggle (UX-16 D2) */}
        <ExerciseCardTags
          equipment={equipment}
          primaryMuscles={exercise.primary_muscles}
          secondaryMuscles={exercise.secondary_muscles}
          colors={colors}
        />

        {/* 3. Warning banner (только основная карточка) */}
        {warning && isMain && <ExerciseWarningBanner warning={warning} colors={colors} />}

        {/* 5. SetsGrid (только основная карточка с сетами) — ГЛАВНЫЙ РАБОЧИЙ БЛОК.
          ENG-1: проброс repsRange для детерминированной прогрессии.
          Фича 2: проброс targetRpe для RPE-based autoregulation.
          ENG-4: проброс safetyContext (pain/injury) для safety precedence в engine.
          COACH-3: проброс workoutId + exercise.id для записи feedback.
          FEAT-1.5: проброс equipment для Plate Math UI. */}
        {hasSets && sets.length > 0 && (
          <SetsGrid
            exerciseIndex={exerciseIndex}
            sets={sets}
            restSeconds={restSeconds}
            repsRange={repsRange}
            targetRpe={targetRpe}
            safetyContext={safetyContext}
            readinessContext={readinessContext}
            progressionContext={progressionContext}
            recentLogs={recentLogs}
            unit={unit}
            equipment={equipment}
            isUnilateral={isUnilateral}
            policy={(exercise as ExerciseData).progression_policy}
            updateSet={updateSet}
            updateSetFeedback={updateSetFeedback}
            addSet={addSet}
            addWarmupRamp={addWarmupRamp}
            setSlotSteps={setSlotSteps}
            showWarmupRamp={showWarmupRamp}
            rampHidden={rampHidden}
            onHideRamp={onHideRamp}
            intensity={(exercise as ExerciseData).intensity}
            applyProgression={applyProgression}
            isSetCompleted={isSetCompleted}
            startRestTimer={startRestTimer}
            colors={colors}
            cardStyles={cardStyles}
            workoutId={workoutId}
            exerciseId={exercise.id}
            personalBest={(exercise as ExerciseData).personalBest ?? null}
            painMorphOpen={painMorphOpen}
            onPainMorphClose={closePainMorph}
            painState={(exercise as ExerciseData).painState ?? null}
            defaultBodyPart={defaultBodyPart}
            onSavePainQuick={(ps) => onSavePainQuick?.(exerciseIndex, ps)}
            onClearPainQuick={() => onClearPainQuick?.(exerciseIndex)}
            onOpenPainDetail={() => onOpenPain?.(exerciseIndex)}
          />
        )}

        {/* UX-16 D6: ActionsRow — rest pill + Info button */}
        <ExerciseCardActions
          restSeconds={restSeconds}
          onStartRest={handleStartRest}
          onOpenInfo={handleToggleInfo}
          infoVisible={infoOpen}
          hasInfoContent={hasInfoContent}
          removable={isMain && !!(exercise as ExerciseData).isAddedHere}
          onRemoveAdded={handleRemoveAdded}
          colors={colors}
        />

        {/* UX-16 D3: Info tabs (техника + важно знать) */}
        {infoOpen && hasInfoContent && (
          <ExerciseCardInfo
            technique={exercise.technique}
            mediaUrl={mediaUrl}
            settingsText={settingsText}
            benefits={exercise.benefits}
            risks={exercise.risks}
            injuries={exercise.injuries}
            colors={colors}
          />
        )}
      </View>

      {/* MORF-REST v2: крутилка, заменяющая карточку (setup / running / finished) */}
      {restCover && (
        <RestDial
          mode={restSetup ? 'setup' : 'running'}
          initialSeconds={restSeconds}
          total={rest?.total ?? restSeconds}
          exerciseName={exercise.name}
          cardStyles={cardStyles}
          minHeight={cardNaturalH}
          onStart={(sec) => {
            startRestTimer(sec, exerciseIndex);
            setRestSetup(false);
          }}
          onAdjust={(d) => rest?.adjust(d)}
          onCancel={() => {
            if (restSetup) setRestSetup(false);
            else rest?.stop();
          }}
          colors={colors}
        />
      )}
    </View>
  );
});
