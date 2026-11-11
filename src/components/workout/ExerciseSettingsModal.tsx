import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Modal, Pressable, ScrollView, View, Text } from 'react-native';
import { feedback } from '../../lib/feedback';
import { PressableScale } from '../ui/PressableScale';
import { X, Minus, Plus } from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { SPACING } from '../../constants/theme';
import { createCardStyles } from '../../styles/components/card';
import {
  APPROACH_LABELS,
  MAX_STEPS,
  approachToChoice,
  choiceToApproach,
  nextApproachOption,
  techniquesOfSets,
  type TechniqueChoice,
} from '../../engine/setChain';
import { SetData } from '../../types/workout';

/**
 * Мишень модалки: какую карточку упражнения редактируем + снапшот её текущих
 * подходов. Снапшот нужен, чтобы при уменьшении числа подходов честно проверить,
 * не удаляются ли заполненные (weight/reps) — и спросить подтверждение.
 * Снапшот снимается в момент открытия (ref-зеркалом в [id].tsx), поэтому модалка
 * самодостаточна и не дёргает данные экрана во время работы.
 */
export interface ExerciseSettingsTarget {
  exerciseIndex: number;
  setsCount: number;
  restSeconds: number;
  currentSets: SetData[];
}

interface ExerciseSettingsModalProps {
  target: ExerciseSettingsTarget | null;
  onClose: () => void;
  /** `techniques[i]` — приём i-го подхода (вердикт 02.11: включать только здесь
   * или в редакторе программы, по умолчанию подходам не назначен никакой приём). */
  onSave: (
    exerciseIndex: number,
    setsCount: number,
    restSeconds: number,
    techniques: TechniqueChoice[]
  ) => void;
  colors: any;
  cardStyles: ReturnType<typeof createCardStyles>;
}

/**
 * Надписи и порядок перебора — из движка (`APPROACH_LABELS`): те же слова, что на
 * кнопке в карточке («Дроп-сет 1», «Лестница 2»). На экране дня «Суперсет» не
 * предлагается: связку включают только в редакторе программы (вердикт 03.11).
 */

/**
 * ✅ ВОЛНА 3: одна модалка настроек на весь экран вместо N невидимых нативных
 *    <Modal> внутри каждой основной ExerciseCard. Раньше при 5 видимых карточках
 *    в дереве висело 5 невидимых модалок, и каждый рендер списка их обходил.
 *    Теперь карточка только сигнализирует onOpenSettings(...) — а тяжёлый узел
 *    модалки существует в единственном экземпляре здесь.
 */
export function ExerciseSettingsModal({
  target,
  onClose,
  onSave,
  colors,
  cardStyles,
}: ExerciseSettingsModalProps) {
  const insets = useSafeAreaInsets();
  const [localSets, setLocalSets] = useState(0);
  const [localRest, setLocalRest] = useState(0);
  const [techniques, setTechniques] = useState<TechniqueChoice[]>([]);

  // Синхронизация счётчиков с мишенью при открытии / смене карточки.
  useEffect(() => {
    if (target) {
      setLocalSets(target.setsCount);
      setLocalRest(target.restSeconds);
      setTechniques(techniquesOfSets(target.currentSets));
    }
  }, [target]);

  // Список приёмов живёт длиной ровно столько, сколько подходов: рост добавляет
  // «без приёма», срез убирает последние (те же, что удаляются из сетки).
  useEffect(() => {
    setTechniques((prev) => {
      if (prev.length === localSets) return prev;
      const next = prev.slice(0, localSets);
      while (next.length < localSets) next.push({ kind: null, steps: 2 });
      return next;
    });
  }, [localSets]);

  const changeSets = useCallback((d: number) => {
    setLocalSets((prev) => {
      const v = Math.max(1, Math.min(10, prev + d));
      if (v !== prev) Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      return v;
    });
  }, []);

  const changeRest = useCallback((d: number) => {
    setLocalRest((prev) => {
      const v = Math.max(30, Math.min(300, prev + d));
      if (v !== prev) Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      return v;
    });
  }, []);

  const cycleTechnique = useCallback((index: number) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setTechniques((prev) =>
      prev.map((choice, i) =>
        i === index
          ? approachToChoice(nextApproachOption(choiceToApproach(choice), false), choice.steps ?? 2)
          : choice
      )
    );
  }, []);

  const changeSteps = useCallback((index: number, d: number) => {
    setTechniques((prev) =>
      prev.map((choice, i) => {
        if (i !== index || !choice.kind) return choice;
        const v = Math.min(Math.max((choice.steps ?? 2) + d, 2), MAX_STEPS);
        return v === choice.steps ? choice : { ...choice, steps: v };
      })
    );
  }, []);

  const commit = useCallback(() => {
    if (!target) return;
    onSave(target.exerciseIndex, localSets, localRest, techniques);
  }, [target, localSets, localRest, techniques, onSave]);

  const handleSave = useCallback(() => {
    if (!target) return;
    // Уменьшаем подходы — проверяем, не пропадут ли заполненные данные.
    if (localSets < target.currentSets.length) {
      const removed = target.currentSets.slice(localSets);
      if (removed.some((s) => s.weight !== '' || s.reps !== '')) {
        feedback.alert(
          'Удалить подходы?',
          `Будут удалены подходы ${localSets + 1}-${target.currentSets.length} с данными.`,
          [
            { text: 'Отмена', style: 'cancel' },
            {
              text: 'Удалить',
              onPress: () => {
                Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
                commit();
              },
            },
          ]
        );
        return;
      }
    }
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    commit();
  }, [target, localSets, commit]);

  const visible = target !== null;

  // Guard от протекающего тапа (как CLOSE_GUARD_MS в SheetShell, 24.09): релиз
  // нажатия, открывшего модалку, доставался примонтированному бэкдропу → модалка
  // закрывалась мгновенно. Здесь свой бэкдроп (не SheetShell), поэтому тот же
  // тайминг-guard локально.
  const openedAtRef = useRef(Date.now()); // safety-by-default: до эффекта открытия guard активен
  useEffect(() => {
    if (visible) openedAtRef.current = Date.now();
  }, [visible]);
  const handleBackdropPress = useCallback(() => {
    if (Date.now() - openedAtRef.current < 600) return;
    onClose();
  }, [onClose]);

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable
        style={{ flex: 1, backgroundColor: colors.overlay, justifyContent: 'flex-end' }}
        onPress={handleBackdropPress}
      >
        <Pressable
          style={[
            cardStyles.settingsSheetContainer,
            {
              backgroundColor: colors.surface,
              // NAV-INSET (16.10): reserve под системные кнопки — лист прижат к
              // физическому низу, и «Сохранить» уходил под нав-бар.
              paddingBottom: SPACING.lg + insets.bottom,
            },
          ]}
          onPress={(e) => e.stopPropagation()}
        >
          <View style={cardStyles.settingsSheetHeader}>
            <Text style={[cardStyles.settingsSheetTitle, { color: colors.textPrimary }]}>
              Настройки упражнения
            </Text>
            <PressableScale onPress={onClose}>
              <X size={20} color={colors.textSecondary} strokeWidth={2} />
            </PressableScale>
          </View>

          <ScrollView
            style={{ flexShrink: 1 }}
            contentContainerStyle={{ paddingBottom: SPACING.md }}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            <View style={cardStyles.settingsSheetField}>
              <Text style={[cardStyles.settingsSheetLabel, { color: colors.textSecondary }]}>
                Количество подходов
              </Text>
              <View style={cardStyles.settingsSheetCounter}>
                <PressableScale
                  onPress={() => changeSets(-1)}
                  disabled={localSets <= 1}
                  style={[
                    cardStyles.settingsSheetCounterButton,
                    {
                      backgroundColor:
                        localSets <= 1 ? colors.surfaceSecondary : colors.primaryLight,
                      opacity: localSets <= 1 ? 0.5 : 1,
                    },
                  ]}
                  haptic="none"
                >
                  <Minus
                    size={20}
                    color={localSets <= 1 ? colors.textTertiary : colors.primary}
                    strokeWidth={2}
                  />
                </PressableScale>
                <Text style={[cardStyles.settingsSheetCounterText, { color: colors.textPrimary }]}>
                  {localSets}
                </Text>
                <PressableScale
                  onPress={() => changeSets(1)}
                  disabled={localSets >= 10}
                  style={[
                    cardStyles.settingsSheetCounterButton,
                    {
                      backgroundColor:
                        localSets >= 10 ? colors.surfaceSecondary : colors.primaryLight,
                      opacity: localSets >= 10 ? 0.5 : 1,
                    },
                  ]}
                  haptic="none"
                >
                  <Plus
                    size={20}
                    color={localSets >= 10 ? colors.textTertiary : colors.primary}
                    strokeWidth={2}
                  />
                </PressableScale>
              </View>
            </View>

            <View style={cardStyles.settingsSheetField}>
              <Text style={[cardStyles.settingsSheetLabel, { color: colors.textSecondary }]}>
                Отдых между подходами
              </Text>
              <View style={cardStyles.settingsSheetCounter}>
                <PressableScale
                  onPress={() => changeRest(-15)}
                  disabled={localRest <= 30}
                  style={[
                    cardStyles.settingsSheetCounterButton,
                    {
                      backgroundColor:
                        localRest <= 30 ? colors.surfaceSecondary : colors.primaryLight,
                      opacity: localRest <= 30 ? 0.5 : 1,
                    },
                  ]}
                  haptic="none"
                >
                  <Minus
                    size={20}
                    color={localRest <= 30 ? colors.textTertiary : colors.primary}
                    strokeWidth={2}
                  />
                </PressableScale>
                <Text
                  style={[
                    cardStyles.settingsSheetCounterText,
                    { color: colors.textPrimary, minWidth: 80 },
                  ]}
                >
                  {localRest}с
                </Text>
                <PressableScale
                  onPress={() => changeRest(15)}
                  disabled={localRest >= 300}
                  style={[
                    cardStyles.settingsSheetCounterButton,
                    {
                      backgroundColor:
                        localRest >= 300 ? colors.surfaceSecondary : colors.primaryLight,
                      opacity: localRest >= 300 ? 0.5 : 1,
                    },
                  ]}
                  haptic="none"
                >
                  <Plus
                    size={20}
                    color={localRest >= 300 ? colors.textTertiary : colors.primary}
                    strokeWidth={2}
                  />
                </PressableScale>
              </View>
            </View>

            <View style={cardStyles.settingsSheetField}>
              <Text style={[cardStyles.settingsSheetLabel, { color: colors.textSecondary }]}>
                Приёмы по подходам
              </Text>
              <Text style={[cardStyles.settingsSheetHint, { color: colors.textTertiary }]}>
                По умолчанию подход обычный: вес и повторы. Приём добавляет в карточку кнопку — в
                ней вписываются ступени.
              </Text>
              {techniques.map((choice, index) => {
                const on = choice.kind !== null;
                const steps = choice.steps ?? 2;
                const label = APPROACH_LABELS[choiceToApproach(choice)];
                return (
                  <View key={`technique-${index}`} style={cardStyles.settingsSheetTechniqueRow}>
                    <Text
                      style={[
                        cardStyles.settingsSheetTechniqueIndex,
                        { color: colors.textPrimary },
                      ]}
                    >
                      Подход {index + 1}
                    </Text>
                    <PressableScale
                      onPress={() => cycleTechnique(index)}
                      haptic="none"
                      accessibilityLabel={`Приём для подхода ${index + 1}: ${label}`}
                      accessibilityHint="Нажмите, чтобы сменить приём"
                      style={[
                        cardStyles.settingsSheetTechniqueOption,
                        {
                          backgroundColor: on ? colors.primaryLight : colors.surfaceSecondary,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          cardStyles.settingsSheetTechniqueOptionText,
                          { color: on ? colors.primary : colors.textSecondary },
                        ]}
                      >
                        {label}
                      </Text>
                    </PressableScale>
                    {on ? (
                      <View style={cardStyles.settingsSheetTechniqueSteps}>
                        <PressableScale
                          onPress={() => changeSteps(index, -1)}
                          disabled={steps <= 2}
                          haptic="none"
                          accessibilityLabel={`Убрать ступень: ${steps}`}
                          style={[
                            cardStyles.settingsSheetTechniqueStepButton,
                            {
                              backgroundColor:
                                steps <= 2 ? colors.surfaceSecondary : colors.primaryLight,
                              opacity: steps <= 2 ? 0.5 : 1,
                            },
                          ]}
                        >
                          <Minus
                            size={16}
                            color={steps <= 2 ? colors.textTertiary : colors.primary}
                            strokeWidth={2}
                          />
                        </PressableScale>
                        <Text
                          style={[
                            cardStyles.settingsSheetTechniqueStepText,
                            { color: colors.textPrimary },
                          ]}
                          accessibilityLabel={`Ступеней: ${steps}`}
                        >
                          {steps}
                        </Text>
                        <PressableScale
                          onPress={() => changeSteps(index, 1)}
                          disabled={steps >= MAX_STEPS}
                          haptic="none"
                          accessibilityLabel={`Добавить ступень: ${steps}`}
                          style={[
                            cardStyles.settingsSheetTechniqueStepButton,
                            {
                              backgroundColor:
                                steps >= MAX_STEPS ? colors.surfaceSecondary : colors.primaryLight,
                              opacity: steps >= MAX_STEPS ? 0.5 : 1,
                            },
                          ]}
                        >
                          <Plus
                            size={16}
                            color={steps >= MAX_STEPS ? colors.textTertiary : colors.primary}
                            strokeWidth={2}
                          />
                        </PressableScale>
                      </View>
                    ) : null}
                  </View>
                );
              })}
            </View>
          </ScrollView>

          <PressableScale
            onPress={handleSave}
            style={[cardStyles.settingsSheetSaveButton, { backgroundColor: colors.primary }]}
            haptic="none"
          >
            <Text style={cardStyles.settingsSheetSaveButtonText}>Сохранить</Text>
          </PressableScale>
        </Pressable>
      </Pressable>
    </Modal>
  );
}
