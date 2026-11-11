// src/components/workout/ChainCell.tsx
// SET-TECH: слот с приёмом вместо ячеек «вес» и «повторы». Карточка в покое не
// растёт (вердикт владельца 02.11): подход занимает те же две строки, что и
// обычный, но половины склеены в одну ячейку — сверху подпись приёма и веса
// ступеней, снизу повторы, между ними линия (вердикт 03.11). Тап по любой
// половине открывает таблицу ступеней.
//
// Вынесено из SetsGrid, который и так стоит в очереди на нарезку (CTR-3):
// носитель не должен расти из-за нового приёма.
import { memo, ReactNode } from 'react';
import { Text, TextStyle, View } from 'react-native';
import { PressableScale } from '../ui/PressableScale';
import { withAlpha } from '../../constants/theme';
import { createCardStyles } from '../../styles/components/card';
import { SetData } from '../../types/workout';

type Styles = ReturnType<typeof createCardStyles>;

export const isChainSlot = (set: SetData): boolean => !!set.steps && set.steps.length > 1;

export const chainHasValues = (set: SetData): boolean =>
  (set.steps ?? []).some(
    (s) =>
      s.weight !== '' || s.reps !== '' || (s.reps_left ?? '') !== '' || (s.reps_right ?? '') !== ''
  );

const joinChain = (values: string[]): string => values.map((v) => (v === '' ? '—' : v)).join('·');

/** Веса ступеней: `10·6·3`, пустая ступень — прочерк. Значения лежат в кг, наружу их отдаёт `toDisplay`. */
export const chainWeightsText = (set: SetData, toDisplay: (raw: string) => string): string =>
  joinChain((set.steps ?? []).map((s) => (s.weight === '' ? '' : toDisplay(s.weight))));

/** Повторы ступеней: `10·10·10`, у односторонних — `10+10 · 8+8` (вердикт 03.11). */
export const chainReps = (set: SetData, isUnilateral: boolean): string =>
  joinChain(
    (set.steps ?? []).map((s) =>
      isUnilateral
        ? s.reps_left || s.reps_right
          ? `${s.reps_left || '—'}+${s.reps_right || '—'}`
          : ''
        : s.reps
    )
  );

const halfBox = (cardStyles: Styles, colors: any, filled: boolean, half: 'top' | 'bottom') => [
  cardStyles.setInputContainer,
  cardStyles.chainCellHalf,
  half === 'top' ? cardStyles.chainCellTop : cardStyles.chainCellBottom,
  {
    backgroundColor: filled ? withAlpha(colors.info, 0.14) : colors.surfaceSecondary,
    borderColor: filled ? withAlpha(colors.info, 0.45) : colors.border,
  },
];

const valueText = (cardStyles: Styles, colors: any, filled: boolean): TextStyle[] => [
  cardStyles.setInput,
  { color: filled ? colors.textPrimary : colors.textTertiary, fontWeight: '700' },
];

const Press = ({
  onPress,
  label,
  children,
}: {
  onPress: () => void;
  label: string;
  children: ReactNode;
}) => (
  <PressableScale
    onPress={onPress}
    accessibilityRole="button"
    accessibilityLabel={label}
    haptic="none"
    style={{ flex: 1, minWidth: 0 }}
  >
    {children}
  </PressableScale>
);

/** Верхняя половина ячейки: подпись приёма («Дроп-сет 1») и веса ступеней. */
export const ChainWeightsCell = memo(function ChainWeightsCell({
  caption,
  text,
  onPress,
  filled,
  label,
  colors,
  cardStyles,
}: {
  caption: string;
  text: string;
  onPress: () => void;
  filled: boolean;
  label: string;
  colors: any;
  cardStyles: Styles;
}) {
  return (
    <Press onPress={onPress} label={label}>
      <View style={halfBox(cardStyles, colors, filled, 'top')}>
        <Text
          style={[cardStyles.chainCellCaption, { color: colors.textSecondary }]}
          numberOfLines={1}
        >
          {caption}
        </Text>
        <Text style={valueText(cardStyles, colors, filled)} numberOfLines={1}>
          {text}
        </Text>
      </View>
    </Press>
  );
});

/** Нижняя половина ячейки: повторы ступеней под линией-разделителем. */
export const ChainRepsCell = memo(function ChainRepsCell({
  text,
  onPress,
  filled,
  label,
  colors,
  cardStyles,
}: {
  text: string;
  onPress: () => void;
  filled: boolean;
  label: string;
  colors: any;
  cardStyles: Styles;
}) {
  return (
    <Press onPress={onPress} label={label}>
      <View style={halfBox(cardStyles, colors, filled, 'bottom')}>
        <Text style={valueText(cardStyles, colors, filled)} numberOfLines={1}>
          {text}
        </Text>
      </View>
    </Press>
  );
});
