import { useState } from 'react';
import { View, Text, TextInput } from 'react-native';
import { PressableScale } from '../../ui/PressableScale';
import { Plus, Minus, TrendingUp, TrendingDown, Target } from 'lucide-react-native';
import { ProgramExercise } from '../../../services/programsService';
import { FONT_FAMILIES } from '../../../constants/fonts';
import { ProgressionPolicy } from '../../../types/workout';
import { SPACING, BORDER_RADIUS, withAlpha } from '../../../constants/theme';
import { typography } from '../../../styles/typography';
import {
  APPROACH_LABELS,
  MAX_STEPS,
  approachToChoice,
  choiceToApproach,
  nextApproachOption,
  type ApproachOption,
} from '../../../engine/setChain';

/** Строка списка «Приёмы по подходам»: тип одного подхода плана + число ступеней. */
interface ApproachRow {
  option: ApproachOption;
  steps: number;
}

/** Список по текущему числу подходов: новые — «без приёма», лишние отсекаются. */
const buildRows = (exercise: ProgramExercise | null, count: number): ApproachRow[] => {
  const saved = exercise?.approaches ?? [];
  const superset = !!exercise?.block_label;
  return Array.from({ length: count }, (_, i) => {
    const choice = saved[i] ?? { kind: null, steps: 2 };
    return {
      option: choiceToApproach(choice, superset && i === 0),
      steps: choice.steps ?? 2,
    };
  });
};

interface ExerciseSettingsSheetProps {
  exercise: ProgramExercise | null;
  colors: any;
  buttonStyles: any;
  onSave: (params: any) => void;
  onClose: () => void;
}

export function ExerciseSettingsSheet({
  exercise,
  colors,
  buttonStyles,
  onSave,
  onClose: _onClose,
}: ExerciseSettingsSheetProps) {
  const [sets, setSets] = useState(exercise?.sets || 3);
  const [rows, setRows] = useState<ApproachRow[]>(() => buildRows(exercise, exercise?.sets || 3));
  const [repsRange, setRepsRange] = useState(exercise?.reps_range || '8-12');
  const [targetRpe, setTargetRpe] = useState<number | null>(exercise?.target_rpe || null);
  const [restSeconds, setRestSeconds] = useState(exercise?.rest_seconds || 90);
  const [intensity, setIntensity] = useState<'high' | 'medium' | 'low'>(
    (exercise?.intensity as 'high' | 'medium' | 'low') || 'medium'
  );
  const [progressionPolicy, setProgressionPolicy] = useState<ProgressionPolicy>(
    (exercise?.progression_policy as ProgressionPolicy) || 'linear'
  );

  const policies: { value: ProgressionPolicy; label: string; description: string }[] = [
    { value: 'linear', label: 'Линейная', description: 'Достиг повторов → повысил вес' },
    { value: 'double_progression', label: 'Двойная', description: 'Сначала повторы, потом вес' },
    { value: 'greyskull', label: 'Greyskull', description: '2 рабочих + 1 на максимум' },
    { value: 'time_based', label: 'Время', description: 'Прогрессия за счёт времени' },
  ];

  const intensities = [
    { value: 'low' as const, label: 'Низкая', color: colors.success, icon: TrendingDown },
    { value: 'medium' as const, label: 'Средняя', color: colors.warning, icon: Minus },
    { value: 'high' as const, label: 'Высокая', color: colors.error, icon: TrendingUp },
  ];

  /** Число подходов и список приёмов живут вместе: рост добавляет «без приёма», срез убирает хвост. */
  const changeSets = (next: number) => {
    const clamped = Math.max(1, Math.min(10, next));
    setSets(clamped);
    setRows((prev) => {
      if (prev.length === clamped) return prev;
      const resized = prev.slice(0, clamped);
      while (resized.length < clamped) resized.push({ option: 'normal', steps: 2 });
      return resized;
    });
  };

  const cycleRow = (index: number) =>
    setRows((prev) =>
      prev.map((row, i) => (i === index ? { ...row, option: nextApproachOption(row.option) } : row))
    );

  const changeSteps = (index: number, delta: number) =>
    setRows((prev) =>
      prev.map((row, i) =>
        i === index ? { ...row, steps: Math.min(Math.max(row.steps + delta, 2), MAX_STEPS) } : row
      )
    );

  return (
    <>
      {/* Подходы */}
      <View style={{ marginBottom: SPACING.lg }}>
        <Text style={[typography.label, { color: colors.textSecondary, marginBottom: SPACING.md }]}>
          Подходы
        </Text>
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'center',
            gap: SPACING.lg,
          }}
        >
          <PressableScale
            onPress={() => changeSets(sets - 1)}
            accessibilityRole="button"
            accessibilityLabel="Уменьшить количество подходов"
            style={{
              width: 44,
              height: 44,
              borderRadius: 22,
              backgroundColor: colors.surfaceSecondary,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Minus size={20} color={colors.textPrimary} strokeWidth={2} />
          </PressableScale>
          <Text
            style={[
              typography.h3,
              { color: colors.textPrimary, minWidth: 40, textAlign: 'center' },
            ]}
          >
            {sets}
          </Text>
          <PressableScale
            onPress={() => changeSets(sets + 1)}
            accessibilityRole="button"
            accessibilityLabel="Увеличить количество подходов"
            style={{
              width: 44,
              height: 44,
              borderRadius: 22,
              backgroundColor: colors.surfaceSecondary,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Plus size={20} color={colors.textPrimary} strokeWidth={2} />
          </PressableScale>
        </View>
      </View>

      {/* Приёмы по подходам (SET-TECH, вердикты 03.11): тип задаётся для каждого
          подхода плана, число ступеней — 2..4. «Суперсет» в этом круге — только
          метка связки на упражнении, сама связка (К3) придёт позже. */}
      <View style={{ marginBottom: SPACING.lg }}>
        <Text style={[typography.label, { color: colors.textSecondary, marginBottom: SPACING.sm }]}>
          Приёмы по подходам
        </Text>
        <Text
          style={[
            typography.captionSmall,
            { color: colors.textTertiary, marginBottom: SPACING.md, lineHeight: 17 },
          ]}
        >
          По умолчанию подход обычный. «Дроп-сет» и «Лестница» показывают в дне кнопку со ступенями,
          «Суперсет» — метка связки.
        </Text>
        <View style={{ gap: SPACING.sm }}>
          {rows.map((row, index) => {
            const on = row.option !== 'normal';
            const hasSteps = row.option === 'drop' || row.option === 'ladder';
            return (
              <View
                key={`approach-${index}`}
                style={{ flexDirection: 'row', alignItems: 'center', gap: SPACING.sm }}
              >
                <Text style={[typography.labelBold, { color: colors.textPrimary, width: 62 }]}>
                  Подход {index + 1}
                </Text>
                <PressableScale
                  onPress={() => cycleRow(index)}
                  accessibilityRole="button"
                  accessibilityLabel={`Тип подхода ${index + 1}: ${APPROACH_LABELS[row.option]}`}
                  accessibilityHint="Нажмите, чтобы сменить тип"
                  style={{
                    flex: 1,
                    minHeight: 44,
                    borderRadius: BORDER_RADIUS.md,
                    borderWidth: 1,
                    borderColor: on ? colors.primary : colors.border,
                    backgroundColor: on ? withAlpha(colors.primary, 0.082) : colors.surface,
                    alignItems: 'center',
                    justifyContent: 'center',
                    paddingHorizontal: SPACING.sm,
                  }}
                >
                  <Text
                    style={[
                      typography.labelBold,
                      { color: on ? colors.primary : colors.textSecondary },
                    ]}
                  >
                    {APPROACH_LABELS[row.option]}
                  </Text>
                </PressableScale>
                {hasSteps ? (
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: SPACING.xs }}>
                    <PressableScale
                      onPress={() => changeSteps(index, -1)}
                      disabled={row.steps <= 2}
                      accessibilityRole="button"
                      accessibilityLabel={`Убрать ступень: ${row.steps}`}
                      style={{
                        width: 32,
                        height: 32,
                        borderRadius: 16,
                        alignItems: 'center',
                        justifyContent: 'center',
                        backgroundColor: row.steps <= 2 ? colors.surface : colors.surfaceSecondary,
                        opacity: row.steps <= 2 ? 0.4 : 1,
                      }}
                    >
                      <Minus size={16} color={colors.textPrimary} strokeWidth={2} />
                    </PressableScale>
                    <Text
                      style={[
                        typography.labelBold,
                        { color: colors.textPrimary, width: 16, textAlign: 'center' },
                      ]}
                      accessibilityLabel={`Ступеней: ${row.steps}`}
                    >
                      {row.steps}
                    </Text>
                    <PressableScale
                      onPress={() => changeSteps(index, 1)}
                      disabled={row.steps >= MAX_STEPS}
                      accessibilityRole="button"
                      accessibilityLabel={`Добавить ступень: ${row.steps}`}
                      style={{
                        width: 32,
                        height: 32,
                        borderRadius: 16,
                        alignItems: 'center',
                        justifyContent: 'center',
                        backgroundColor:
                          row.steps >= MAX_STEPS ? colors.surface : colors.surfaceSecondary,
                        opacity: row.steps >= MAX_STEPS ? 0.4 : 1,
                      }}
                    >
                      <Plus size={16} color={colors.textPrimary} strokeWidth={2} />
                    </PressableScale>
                  </View>
                ) : null}
              </View>
            );
          })}
        </View>
      </View>

      {/* Повторения */}
      <View style={{ marginBottom: SPACING.lg }}>
        <Text style={[typography.label, { color: colors.textSecondary, marginBottom: SPACING.md }]}>
          Повторения
        </Text>
        <TextInput
          style={{
            borderWidth: 1,
            borderColor: colors.border,
            borderRadius: BORDER_RADIUS.md,
            padding: SPACING.md,
            fontSize: 16,
            fontFamily: FONT_FAMILIES.textMedium,
            color: colors.textPrimary,
            backgroundColor: colors.surface,
          }}
          value={repsRange}
          onChangeText={setRepsRange}
          placeholder="например: 8-12"
          placeholderTextColor={colors.textTertiary}
        />
      </View>

      {/* Целевой RPE (Фича 2) */}
      <View style={{ marginBottom: SPACING.lg }}>
        <Text style={[typography.label, { color: colors.textSecondary, marginBottom: SPACING.md }]}>
          Целевой RPE (опционально)
        </Text>
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'center',
            gap: SPACING.lg,
          }}
        >
          <PressableScale
            onPress={() => setTargetRpe((prev) => (prev != null && prev > 1 ? prev - 1 : null))}
            accessibilityRole="button"
            accessibilityLabel="Снизить целевой RPE или сбросить"
            style={{
              width: 44,
              height: 44,
              borderRadius: 22,
              backgroundColor: colors.surfaceSecondary,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Minus size={20} color={colors.textPrimary} strokeWidth={2} />
          </PressableScale>
          <Text
            style={[
              typography.h3,
              {
                color: targetRpe != null ? colors.primary : colors.textTertiary,
                minWidth: 40,
                textAlign: 'center',
              },
            ]}
          >
            {targetRpe != null ? targetRpe : '—'}
          </Text>
          <PressableScale
            onPress={() => setTargetRpe((prev) => (prev != null && prev < 10 ? prev + 1 : 1))}
            accessibilityRole="button"
            accessibilityLabel="Увеличить целевой RPE"
            style={{
              width: 44,
              height: 44,
              borderRadius: 22,
              backgroundColor: colors.surfaceSecondary,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Plus size={20} color={colors.textPrimary} strokeWidth={2} />
          </PressableScale>
        </View>
        <Text
          style={[
            typography.captionSmall,
            { color: colors.textTertiary, marginTop: SPACING.xs, textAlign: 'center' },
          ]}
        >
          {targetRpe != null
            ? `Движок предложит прогресс, если RPE будет ≤ ${targetRpe - 2}`
            : 'Без RPE прогрессия считается только по повторениям'}
        </Text>
      </View>

      {/* Отдых */}
      <View style={{ marginBottom: SPACING.lg }}>
        <Text style={[typography.label, { color: colors.textSecondary, marginBottom: SPACING.md }]}>
          Отдых (секунды)
        </Text>
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'center',
            gap: SPACING.lg,
          }}
        >
          <PressableScale
            onPress={() => setRestSeconds(Math.max(30, restSeconds - 15))}
            accessibilityRole="button"
            accessibilityLabel="Уменьшить время отдыха на 15 секунд"
            style={{
              width: 44,
              height: 44,
              borderRadius: 22,
              backgroundColor: colors.surfaceSecondary,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Minus size={20} color={colors.textPrimary} strokeWidth={2} />
          </PressableScale>
          <Text
            style={[
              typography.h3,
              { color: colors.textPrimary, minWidth: 60, textAlign: 'center' },
            ]}
          >
            {restSeconds}с
          </Text>
          <PressableScale
            onPress={() => setRestSeconds(Math.min(300, restSeconds + 15))}
            accessibilityRole="button"
            accessibilityLabel="Увеличить время отдыха на 15 секунд"
            style={{
              width: 44,
              height: 44,
              borderRadius: 22,
              backgroundColor: colors.surfaceSecondary,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Plus size={20} color={colors.textPrimary} strokeWidth={2} />
          </PressableScale>
        </View>
      </View>

      {/* Политика прогрессии (P1.1) */}
      <View style={{ marginBottom: SPACING.lg }}>
        <Text style={[typography.label, { color: colors.textSecondary, marginBottom: SPACING.md }]}>
          Политика прогрессии
        </Text>
        <View style={{ gap: SPACING.sm }}>
          {policies.map((item) => (
            <PressableScale
              key={item.value}
              onPress={() => setProgressionPolicy(item.value)}
              accessibilityRole="button"
              accessibilityLabel={`Политика прогрессии: ${item.label}${progressionPolicy === item.value ? ', выбрано' : ''}`}
              accessibilityState={{ selected: progressionPolicy === item.value }}
              style={{
                padding: SPACING.md,
                borderRadius: BORDER_RADIUS.md,
                borderWidth: 2,
                borderColor: progressionPolicy === item.value ? colors.primary : colors.border,
                backgroundColor:
                  progressionPolicy === item.value
                    ? withAlpha(colors.primary, 0.082)
                    : colors.surface,
              }}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: SPACING.sm }}>
                <Target
                  size={16}
                  color={progressionPolicy === item.value ? colors.primary : colors.textSecondary}
                  strokeWidth={2}
                />
                <Text
                  style={[
                    typography.labelBold,
                    {
                      color:
                        progressionPolicy === item.value ? colors.primary : colors.textSecondary,
                    },
                  ]}
                >
                  {item.label}
                </Text>
              </View>
              <Text
                style={[
                  typography.captionSmall,
                  { color: colors.textTertiary, marginTop: SPACING.xs },
                ]}
              >
                {item.description}
              </Text>
            </PressableScale>
          ))}
        </View>
      </View>

      {/* Интенсивность */}
      <View style={{ marginBottom: SPACING.lg }}>
        <Text style={[typography.label, { color: colors.textSecondary, marginBottom: SPACING.md }]}>
          Интенсивность
        </Text>
        <View style={{ flexDirection: 'row', gap: SPACING.sm }}>
          {intensities.map((item) => (
            <PressableScale
              key={item.value}
              onPress={() => setIntensity(item.value)}
              accessibilityRole="button"
              accessibilityLabel={`Интенсивность: ${item.label}${intensity === item.value ? ', выбрано' : ''}`}
              accessibilityState={{ selected: intensity === item.value }}
              style={{
                flex: 1,
                padding: SPACING.md,
                borderRadius: BORDER_RADIUS.md,
                borderWidth: 2,
                borderColor: intensity === item.value ? item.color : colors.border,
                backgroundColor:
                  intensity === item.value ? withAlpha(item.color, 0.082) : colors.surface,
                alignItems: 'center',
              }}
            >
              <item.icon
                size={20}
                color={intensity === item.value ? item.color : colors.textSecondary}
                strokeWidth={2}
              />
              <Text
                style={[
                  typography.labelBold,
                  {
                    color: intensity === item.value ? item.color : colors.textSecondary,
                    marginTop: SPACING.xs,
                  },
                ]}
              >
                {item.label}
              </Text>
            </PressableScale>
          ))}
        </View>
      </View>

      {/* Сохранить */}
      <PressableScale
        onPress={() =>
          onSave({
            sets,
            reps_range: repsRange,
            target_rpe: targetRpe,
            rest_seconds: restSeconds,
            intensity,
            progression_policy: progressionPolicy,
            // SET-TECH: приёмы по подходам плана и признак связки (метку считает
            // экран — он видит соседние упражнения дня).
            approaches: rows.map((row) => approachToChoice(row.option, row.steps)),
            superset: rows.some((row) => row.option === 'superset'),
          })
        }
        accessibilityRole="button"
        accessibilityLabel="Сохранить настройки упражнения"
        style={[buttonStyles.primary, { backgroundColor: colors.primary }]}
      >
        <Text style={buttonStyles.textPrimary}>Сохранить</Text>
      </PressableScale>
    </>
  );
}
