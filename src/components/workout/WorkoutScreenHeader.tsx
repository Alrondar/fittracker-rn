// src/components/workout/WorkoutScreenHeader.tsx
// PR8: nav header workout screen — back button, program context, workout name,
// UnitToggle, единая кнопка сессии + таймер-панель (WorkoutTimer.tsx).
// Должен рендериться внутри WorkoutTimerProvider (Pill/Panel используют контекст).
// FX-1 (26.09): confirm-лист убран отсюда в корень экрана (FinishWorkoutSheet) —
// SheetShell вне Modal позиционируется absolute от носителя.
// UX-T3 (26.09): отдельная кнопка «Завершить» удалена — её роль играет
// морфинг-кнопка (Начать → Завершить/Продолжить) в WorkoutTimerPill.
import React, { memo, useEffect } from 'react';
import { View, Text } from 'react-native';
import Animated, { useSharedValue, useAnimatedStyle, withTiming } from 'react-native-reanimated';
import { PressableScale } from '../ui/PressableScale';
import { useRouter } from 'expo-router';
import { AlertTriangle, Check, ChevronLeft, CloudOff, RefreshCw } from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import { SPACING, BORDER_RADIUS, withAlpha } from '../../constants/theme';
import { commonStyles } from '../../styles/common';
import { typography } from '../../styles/typography';
import { UnitToggle } from './UnitToggle';
import { WorkoutTimerPill, WorkoutTimerPanel } from './WorkoutTimer';
import { WeightUnit } from '../../hooks/useUnitPreferences';

/** Высота строки подписи (`captionSmall.lineHeight`) — полоса, на которую ложится плашка. */
const CAPTION_BAND = 14;

export interface SaveStatusSpec {
  tone: 'saved' | 'unsaved' | 'offline';
  text: string;
  actionLabel?: string;
  onAction?: () => void;
}

interface WorkoutScreenHeaderProps {
  workoutName: string;
  programName?: string;
  phaseName?: string;
  unit: WeightUnit;
  onUnitChange: (unit: WeightUnit) => void;
  colors: any;
  saving: boolean;
  /** FX-1: тап по «Завершить» — экран открывает confirm-лист в своём корне. */
  onRequestFinish: () => void;
  /** RESET-T: тап по ↺ в панели — экран/хук решают, спрашивать ли подтверждение. */
  onRequestReset?: () => void;
  /** Состояние записи (CONN-1). `null` — показывать нечего, плашки нет. */
  saveStatus?: SaveStatusSpec | null;
}

/**
 * Плашка состояния записи — слой над строкой подписи шапки, а не элемент потока
 * (06.12). Раньше под неё всегда стоял слот фиксированной высоты: 64 dp мёртвого
 * места над вкладками, когда показывать нечего. Здесь высота не резервируется:
 * плашка абсолютная, появляется и гаснет, а вкладки и список карточек не
 * сдвигаются ни на пиксель. Закрывает она только имя программы — на 2 секунды
 * для «Записано» и пока есть незаписанное.
 */
const SaveStatusPill = memo(function SaveStatusPill({
  status,
  colors,
}: {
  status: SaveStatusSpec | null;
  colors: any;
}) {
  const visible = status != null;
  const progress = useSharedValue(0);

  useEffect(() => {
    progress.value = withTiming(visible ? 1 : 0, { duration: 140 });
  }, [visible, progress]);

  const wrapStyle = useAnimatedStyle(() => ({
    opacity: progress.value,
    transform: [{ translateY: (1 - progress.value) * -6 }],
  }));

  const tone = status?.tone ?? 'saved';
  const accent = tone === 'saved' ? colors.success : colors.warning;
  const Icon = tone === 'saved' ? Check : tone === 'offline' ? CloudOff : AlertTriangle;
  const actionable = tone !== 'saved' && typeof status?.onAction === 'function';

  const box = {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: SPACING.xs,
    paddingHorizontal: SPACING.sm,
    paddingVertical: 2,
    borderRadius: BORDER_RADIUS.full,
    borderWidth: 1,
    borderColor: withAlpha(accent, 0.35),
    backgroundColor: colors.surfaceSecondary,
  };

  const content = (
    <>
      <Icon size={12} color={accent} strokeWidth={2.4} />
      <Text
        style={[typography.captionSmall, { color: colors.textPrimary, flexShrink: 1 }]}
        numberOfLines={1}
      >
        {status?.text ?? ''}
      </Text>
      {actionable && (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 2 }}>
          <RefreshCw size={11} color={colors.primary} strokeWidth={2.4} />
          <Text style={[typography.captionSmall, { color: colors.primary, fontWeight: '700' }]}>
            {status?.actionLabel}
          </Text>
        </View>
      )}
    </>
  );

  return (
    <Animated.View
      pointerEvents={visible && actionable ? 'auto' : 'none'}
      accessibilityElementsHidden={!visible}
      accessibilityLiveRegion="polite"
      style={[{ position: 'absolute', top: -3, left: 0, maxWidth: '100%' }, wrapStyle]}
    >
      {actionable ? (
        <PressableScale
          onPress={() => {
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
            status?.onAction?.();
          }}
          accessibilityRole="button"
          accessibilityLabel={`${status?.text ?? ''}. ${status?.actionLabel ?? ''}`}
          // Плашка тоньше строки подписи; без зазора тапать пришлось бы по 20 dp.
          hitSlop={{ top: 6, bottom: 12, left: 4, right: 4 }}
          style={box}
          haptic="none"
        >
          {content}
        </PressableScale>
      ) : (
        <View accessibilityRole="text" style={box}>
          {content}
        </View>
      )}
    </Animated.View>
  );
});

export const WorkoutScreenHeader = memo(function WorkoutScreenHeader({
  workoutName,
  programName,
  phaseName,
  unit,
  onUnitChange,
  colors,
  saving,
  onRequestFinish,
  onRequestReset,
  saveStatus = null,
}: WorkoutScreenHeaderProps) {
  const router = useRouter();

  return (
    <>
      <View
        style={[
          commonStyles.navHeader,
          { backgroundColor: colors.surface, borderBottomColor: colors.border },
        ]}
      >
        <PressableScale
          onPress={() => {
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
            router.back();
          }}
          style={commonStyles.backButton}
          haptic="none"
        >
          <ChevronLeft size={24} color={colors.primary} strokeWidth={2} />
        </PressableScale>
        <View style={{ flex: 1 }}>
          {programName ? (
            <>
              <Text
                style={[typography.captionSmall, { color: colors.textSecondary }]}
                numberOfLines={1}
              >
                {programName}
                {phaseName ? ` · ${phaseName}` : ''}
              </Text>
              <Text style={[typography.h5, { color: colors.textPrimary }]} numberOfLines={1}>
                {workoutName}
              </Text>
            </>
          ) : (
            <>
              {/* Полоса под плашку: без программы верхней подписи нет, и
                  абсолютная плашка легла бы на название дня. */}
              <View style={{ height: CAPTION_BAND }} />
              <Text style={[typography.h4, { color: colors.textPrimary }]} numberOfLines={1}>
                {workoutName}
              </Text>
            </>
          )}
          <SaveStatusPill status={saveStatus} colors={colors} />
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: SPACING.sm }}>
          {/* UX-T3 (26.09, вариант C): единая морфинг-кнопка сессии — «Начать»
              превращается в «Завершить»/«Продолжить» в том же слоте. Отдельная
              кнопка «Завершить» из шапки убрана — слот больше не разрастается
              вторым контроллом. Пауза/таймер — долгий тап (панель). */}
          <UnitToggle unit={unit} onChange={onUnitChange} />
          <WorkoutTimerPill colors={colors} onRequestFinish={onRequestFinish} saving={saving} />
        </View>
      </View>
      <WorkoutTimerPanel
        colors={colors}
        onRequestFinish={onRequestFinish}
        onRequestReset={onRequestReset}
        saving={saving}
      />
    </>
  );
});
