// src/components/workout/StepsEditor.tsx
// SET-TECH: таблица ступеней приёма. Разворачивается НА МЕСТЕ сетки подходов тем
// же морфом, что и шкала усилия (SetsGrid, `editorKind = 'steps'`). Возврат —
// крестиком в шапке и явной кнопкой «Сохранить» внизу (вердикт 03.11: выход из
// таблицы должен быть виден, а не спрятан в надписи про усилие).
//
// Высота — естественная (контент в flow), как у RpeEditor: родитель ставит
// wrapper absolute без `bottom` и меряет onLayout для морфинга высоты.
//
// Почему ячейки не рисуются в слоте: у приёма нет «своего» веса — верхняя
// ступень задаётся здесь (вердикт 02.11), поэтому единственный источник правды —
// эта таблица.
import { memo } from 'react';
import { View, Text } from 'react-native';
import { Plus, X } from 'lucide-react-native';
import { PressableScale } from '../ui/PressableScale';
import { SetInput } from './SetInputCell';
import { createCardStyles } from '../../styles/components/card';
import { SPACING, BORDER_RADIUS } from '../../constants/theme';
import { typography } from '../../styles/typography';
import { SetRole, SetStep } from '../../types/workout';
import { WeightUnit } from '../../hooks/useUnitPreferences';
import { MAX_STEPS } from '../../engine/setChain';

const ROLE_LABELS: Record<SetRole, string> = {
  working: 'рабочий',
  warmup: 'разминочный',
  top: 'верхняя',
  drop: 'сброс',
  rise: 'подъём',
};

export interface StepsEditorProps {
  /** Номер подхода в сетке — для подписи ступеней («ступень 2 из 3»). */
  setNumber: number;
  steps: SetStep[];
  isUnilateral: boolean;
  unit: WeightUnit;
  toDisplay: (raw: string) => string;
  fromDisplay: (display: string) => string;
  /** Цели ступеней из плана (тот же формат, что `steps`) — подсказка под вводом. */
  targets?: SetStep[];
  /** «Сохранить» — выход из таблицы к сетке подходов (вердикт 03.11). Отметка
   * усилия живёт в чипе строки сетки, в таблице её больше нет. */
  onSave: () => void;
  colors: any;
  cardStyles: ReturnType<typeof createCardStyles>;
  onChangeStep: (
    stepIndex: number,
    field: 'weight' | 'reps' | 'reps_left' | 'reps_right',
    value: string
  ) => void;
  onAddStep: () => void;
  onRemoveStep: (stepIndex: number) => void;
}

export const StepsEditor = memo(function StepsEditor({
  setNumber,
  steps,
  isUnilateral,
  unit,
  toDisplay,
  fromDisplay,
  targets,
  onSave,
  colors,
  cardStyles,
  onChangeStep,
  onAddStep,
  onRemoveStep,
}: StepsEditorProps) {
  const canAdd = steps.length < MAX_STEPS;

  return (
    <View>
      <Text style={[typography.captionSmall, { color: colors.textSecondary, marginBottom: 8 }]}>
        Подход {setNumber} · {steps.length} {steps.length === 1 ? 'ступень' : 'ступени'} · отдых
        начнётся после последней
      </Text>

      {steps.map((step, index) => (
        <View
          key={`step-${index}`}
          style={{ flexDirection: 'row', alignItems: 'center', gap: SPACING.xs, marginBottom: 6 }}
        >
          {/* Бабли ролей — той же высоты, что ячейки ряда (вердикт 03.11): не
              фиксированные 26 px, а растяжка по строке. */}
          <View
            style={{
              width: 64,
              minHeight: 32,
              alignSelf: 'stretch',
              borderRadius: BORDER_RADIUS.sm,
              backgroundColor: colors.surfaceSecondary,
              borderWidth: 1,
              borderColor: colors.border,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Text
              style={[typography.captionSmall, { color: colors.textSecondary, fontWeight: '700' }]}
            >
              {ROLE_LABELS[step.role]}
            </Text>
          </View>

          <View style={{ flex: 1, minWidth: 0 }}>
            <SetInput
              key={`step-w-${index}-${unit}`}
              value={toDisplay(step.weight)}
              placeholder={unit === 'kg' ? 'вес (кг)' : 'вес (lbs)'}
              keyboardType="decimal-pad"
              hasValue={!!step.weight}
              onChangeText={(v) => onChangeStep(index, 'weight', fromDisplay(v))}
              colors={colors}
              cardStyles={cardStyles}
            />
          </View>

          {isUnilateral ? (
            <View style={{ flex: 1, flexDirection: 'row', gap: 4 }}>
              <SetInput
                value={step.reps_left ?? ''}
                placeholder="L"
                keyboardType="number-pad"
                hasValue={!!step.reps_left}
                onChangeText={(v) => onChangeStep(index, 'reps_left', v)}
                colors={colors}
                cardStyles={cardStyles}
              />
              <SetInput
                value={step.reps_right ?? ''}
                placeholder="R"
                keyboardType="number-pad"
                hasValue={!!step.reps_right}
                onChangeText={(v) => onChangeStep(index, 'reps_right', v)}
                colors={colors}
                cardStyles={cardStyles}
              />
            </View>
          ) : (
            <View style={{ flex: 1, minWidth: 0 }}>
              <SetInput
                value={step.reps}
                placeholder="повт."
                keyboardType="number-pad"
                hasValue={!!step.reps}
                onChangeText={(v) => onChangeStep(index, 'reps', v)}
                colors={colors}
                cardStyles={cardStyles}
              />
            </View>
          )}

          {/* Снять ступень можно, пока в приёме остаётся минимум две: с одной
              ступенью это уже не приём. Полный отказ от приёма — в настройках
              упражнения (шестерёнка), здесь приём только правится. */}
          <PressableScale
            onPress={() => onRemoveStep(index)}
            disabled={steps.length <= 2}
            accessibilityRole="button"
            accessibilityLabel={`Убрать ступень ${index + 1}`}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            style={{
              width: 26,
              height: 26,
              borderRadius: BORDER_RADIUS.full,
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: colors.surfaceSecondary,
              borderWidth: 1,
              borderColor: colors.border,
              opacity: steps.length <= 2 ? 0.35 : 1,
            }}
            haptic="none"
          >
            <X size={14} color={colors.textSecondary} strokeWidth={2} />
          </PressableScale>
        </View>
      ))}

      <View style={{ flexDirection: 'row', alignItems: 'center', gap: SPACING.sm, marginTop: 4 }}>
        <PressableScale
          onPress={onAddStep}
          disabled={!canAdd}
          accessibilityRole="button"
          accessibilityLabel="Добавить ступень"
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: 6,
            paddingVertical: SPACING.sm,
            paddingHorizontal: SPACING.md,
            borderRadius: BORDER_RADIUS.md,
            borderWidth: 1,
            borderColor: canAdd ? colors.info : colors.border,
            backgroundColor: canAdd ? `${colors.info}22` : 'transparent',
            minHeight: 40,
            opacity: canAdd ? 1 : 0.45,
          }}
          haptic="none"
        >
          <Plus size={15} color={canAdd ? colors.info : colors.textTertiary} strokeWidth={2} />
          <Text
            style={[
              typography.bodySmall,
              { color: canAdd ? colors.info : colors.textTertiary, fontWeight: '600' },
            ]}
          >
            {canAdd ? 'Ещё ступень' : `Максимум ${MAX_STEPS} ступени`}
          </Text>
        </PressableScale>

        {/* Выход из таблицы — явная кнопка (вердикт 03.11): надпись про усилие
            выходом не была. Отметка усилия остаётся в чипе строки сетки. */}
        <PressableScale
          onPress={onSave}
          accessibilityRole="button"
          accessibilityLabel="Сохранить ступени и вернуться к подходам"
          style={{
            marginLeft: 'auto',
            paddingVertical: SPACING.sm,
            paddingHorizontal: SPACING.lg,
            borderRadius: BORDER_RADIUS.md,
            backgroundColor: colors.primary,
            alignItems: 'center',
            justifyContent: 'center',
            minHeight: 40,
          }}
          haptic="none"
        >
          <Text style={[typography.bodySmall, { color: colors.textInverse, fontWeight: '700' }]}>
            Сохранить
          </Text>
        </PressableScale>
      </View>

      {/* Приём здесь только правится: включается и выключается он в настройках
          упражнения (вердикт владельца 02.11), поэтому кнопки «без ступеней»
          в этой таблице нет. */}
      {targets && targets.length > 0 && (
        <Text style={[typography.captionSmall, { color: colors.textTertiary, marginTop: 4 }]}>
          {`план: ${targets
            .map((t) => (t.weight || t.reps ? `${t.weight || '—'}×${t.reps || '—'}` : null))
            .filter(Boolean)
            .join(' → ')}`}
        </Text>
      )}
    </View>
  );
});
