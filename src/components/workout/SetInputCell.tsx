// src/components/workout/SetInputCell.tsx
// Ячейка «вес» или «повторы» в сетке подходов. Вынесена из SetsGrid без изменений
// (SET-TECH К1): её же рисует таблица ступеней приёма, а дублировать настройки
// коммита в втором месте нельзя — вся хрупкость ввода (responder, blur, debounce)
// сосредоточена здесь.
//
// Ключевые свойства, унаследованные от уроков SG-2 / FX-2 / EDGE-12:
//  • коммит идемпотентен (сравнение с последним отправленным), поэтому безопасен
//    из blur, unmount и debounce-таймера одновременно;
//  • коммит по debounce 350 мс — защита от залипшего blur при детаче нативных
//    вью и при пересборке строк;
//  • размонтирование без blur дописывает набранное (строки сетки пересобираются
//    при изменении числа подходов);
//  • «82,5» с русской клавиатуры не режется по запятой.
import { memo, useState, useRef, useEffect, useCallback } from 'react';
import { View, TextInput } from 'react-native';
import { sanitizeNumericInput } from '../../utils/numericInput';
import { createCardStyles } from '../../styles/components/card';
import { perfMark, perfPaint } from '../../utils/perf';

export interface SetInputProps {
  value: string;
  placeholder: string;
  keyboardType: 'decimal-pad' | 'number-pad';
  // UX-16 F2: per-cell green — зелёный фон только когда в этой конкретной
  // ячейке есть введённое значение (а не когда сет «завершён» целиком).
  hasValue: boolean;
  onChangeText: (v: string) => void;
  colors: any;
  cardStyles: ReturnType<typeof createCardStyles>;
}

export const SetInput = memo(function SetInput({
  value,
  placeholder,
  keyboardType,
  hasValue,
  onChangeText,
  colors,
  cardStyles,
}: SetInputProps) {
  const [local, setLocal] = useState(value);
  const focusedRef = useRef(false);
  const lastSentRef = useRef(value);
  const localRef = useRef(local);
  localRef.current = local;
  const commitRef = useRef(onChangeText);
  commitRef.current = onChangeText;
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Коммит только при расхождении с последним отправленным — идемпотентен,
  // безопасен из blur, unmount и debounce-таймера.
  const commitNow = useCallback(() => {
    if (debounceRef.current) {
      clearTimeout(debounceRef.current);
      debounceRef.current = null;
    }
    if (localRef.current !== lastSentRef.current) {
      lastSentRef.current = localRef.current;
      // PERF-8 baseline (dev-only): «коммит значения ячейки → кадр» — стоимость
      // ре-рендера сетов. Замер не включает debounce 350мс и сетевой flush.
      perfMark('set:commit');
      commitRef.current(localRef.current);
      perfPaint('set:commit', 'Сет: коммит → кадр');
    }
  }, []);

  // Долгие нажатия без blur (переход между полями, свайп карточки, reflow
  // строк при addSet): коммитим через 350 мс после последнего keystroke.
  // Раньше коммит был ТОЛЬКО в onBlur — при залипании blur (детач нативного
  // вью) набранный текст терялся, а focusedRef=true навечно глушил sync ниже.
  const scheduleCommit = useCallback(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(commitNow, 350);
  }, [commitNow]);

  useEffect(() => {
    if (focusedRef.current) return;
    if (value !== lastSentRef.current) {
      setLocal(value);
      localRef.current = value;
      lastSentRef.current = value;
    }
  }, [value]);

  // Финальный шанс: размонтирование без blur (строки пересобираются при
  // изменении числа подходов) — не даём набитому тексту пропасть.
  useEffect(() => commitNow, [commitNow]);

  // UX-16 F2: зелёный фон только когда значение введено в ЭТОЙ ячейке.
  // Пустая ячейка — нейтральный surfaceSecondary (визуально «не введено»).
  // Prefill из прошлой сессии (previousWeight) — не считается «введённым»;
  // set.weight становится не-пустым только когда пользователь вводит значение
  // в текущей сессии (flushPendingLogs). Именно это делает ячейку зелёной.
  return (
    <View
      style={[
        cardStyles.setInputContainer,
        {
          backgroundColor: hasValue ? colors.successLight : colors.surfaceSecondary,
        },
      ]}
    >
      <TextInput
        style={[cardStyles.setInput, { color: colors.textPrimary }]}
        placeholder={placeholder}
        value={local}
        onChangeText={(v) => {
          const clean = sanitizeNumericInput(v, keyboardType);
          setLocal(clean);
          localRef.current = clean;
          scheduleCommit();
        }}
        onFocus={() => {
          focusedRef.current = true;
        }}
        onBlur={() => {
          focusedRef.current = false;
          commitNow();
        }}
        keyboardType={keyboardType}
        placeholderTextColor={colors.textTertiary}
        blurOnSubmit={false}
      />
    </View>
  );
});
