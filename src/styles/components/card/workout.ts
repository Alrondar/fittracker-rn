import { StyleSheet, ViewStyle, TextStyle } from 'react-native';
import { SPACING, BORDER_RADIUS, SHADOWS } from '../../../constants/theme';

// PERF-5: «замороженная» ширина карточки УДАЛЕНА из фабрики.
// Раньше здесь было:
//   const { width: SCREEN_WIDTH } = Dimensions.get('window');
//   const CARD_WIDTH = SCREEN_WIDTH - 32;
//   workoutExerciseCard: { width: CARD_WIDTH, ... }
// Это читало ширину один раз при загрузке модуля и не реагировало на
// поворот / iPad Split View / ресайз окна. Теперь ширина карточки задаётся
// РЕАКТИВНО внешним контейнером в ExerciseSlider (useWindowDimensions →
// <View style={{ width: cardWidth }}>), а корневой View карточки в
// ExerciseCard растягивается на него по умолчанию RN (stretch у flex-колонки).
// Безопасно: ExerciseCard рендерится ТОЛЬКО внутри этого контейнера
// (единственный потребитель — ExerciseSlider), поэтому в портрете ширина
// идентична прежней (экран − 32), а в Split View становится живой.

export const createWorkoutCardStyles = (colors: any) =>
  StyleSheet.create({
    // ===== КАРТОЧКА УПРАЖНЕНИЯ =====
    // UX-16 F1: marginBottom обнуляем — вертикальный ритм задаётся
    // внешним ExerciseSlider (marginTop: SPACING.md). Раньше card
    // имел marginBottom: SPACING.md (из base.container), что давало
    // суммарный gap ~24pt между упражнениями (слишком разряженно).
    workoutExerciseCard: {
      marginHorizontal: 0,
      marginBottom: 0,
    } as ViewStyle,
    workoutExerciseHeader: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'flex-start',
      marginBottom: SPACING.md,
    } as ViewStyle,
    workoutExerciseName: {
      fontSize: 18,
      fontWeight: 'bold',
      flex: 1,
      marginRight: SPACING.sm,
      lineHeight: 24,
    } as TextStyle,
    workoutSwipeIcon: {
      paddingHorizontal: 6,
      paddingVertical: 4,
      borderRadius: BORDER_RADIUS.sm,
    } as ViewStyle,
    workoutSettingsButton: {
      padding: 6,
      borderRadius: BORDER_RADIUS.sm,
    } as ViewStyle,
    workoutIntensityBadge: {
      paddingHorizontal: SPACING.sm,
      paddingVertical: 4,
      borderRadius: BORDER_RADIUS.sm,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
    } as ViewStyle,
    workoutIntensityText: {
      fontSize: 11,
      fontWeight: '600',
    } as TextStyle,
    // ===== СЕКЦИЯ ПОДХОДОВ =====
    // UX-16 F1: внутренний ритм карточки — SPACING.md (12) вместо lg (16)
    setsContainer: {
      marginTop: SPACING.md,
      borderWidth: 1.5,
      borderRadius: BORDER_RADIUS.md,
      overflow: 'hidden',
    } as ViewStyle,
    setsHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: SPACING.sm,
      padding: SPACING.md,
    } as ViewStyle,
    setsHeaderText: {
      fontSize: 14,
      fontWeight: '600',
    } as TextStyle,
    setsContent: {
      padding: SPACING.md,
    } as ViewStyle,
    setRow: {
      marginBottom: SPACING.md,
    } as ViewStyle,
    setNumbersRow: {
      flexDirection: 'row',
      gap: 8,
    } as ViewStyle,
    setNumber: {
      flex: 1,
      minWidth: 0,
      alignItems: 'center',
    } as ViewStyle,
    setNumberText: {
      fontSize: 14,
      fontWeight: 'bold',
    } as TextStyle,
    setInputsRow: {
      flexDirection: 'row',
      gap: 8,
      marginTop: 8,
    } as ViewStyle,
    setInputContainer: {
      flex: 1,
      minWidth: 0,
      // SG-PLATE: рамка добавляет 2 px к высоте, поэтому вертикальный отступ
      // уменьшен на ширину кромки — внешняя геометрия строки остаётся прежней
      // (было 32 px, должно остаться 32 px).
      paddingHorizontal: 8,
      paddingVertical: 7,
      borderRadius: BORDER_RADIUS.md,
      // SG-PLATE: подложка пустой ячейки (`surfaceSecondary`) отличается от
      // карточки в 1,04–1,41 раза — глазами это «рамка пропала». Во всех тёмных
      // палитрах `border` буквально равен `surfaceSecondary`, поэтому единственная
      // гарантированно видимая кромка — `textTertiary` (тот же токен, что у
      // плейсхолдера, заложен под 4.6:1). WCAG 1.4.11 требует ≥3:1 для границы
      // поля ввода.
      borderWidth: 1,
      borderColor: colors.textTertiary,
      alignItems: 'center',
    } as ViewStyle,
    setInput: {
      fontSize: 12,
      textAlign: 'center',
      width: '100%',
    } as TextStyle,
    // SET-TECH (вердикт 03.11): ячейка приёма склеена из двух половин — веса
    // ступеней сверху, повторы снизу, между ними линия. Половина живёт в своей
    // строке сетки, поэтому верхняя подтянута ровно на отступ второй строки.
    chainCellHalf: {
      paddingVertical: 5,
      justifyContent: 'center',
      gap: 2,
    } as ViewStyle,
    chainCellTop: {
      borderBottomLeftRadius: 0,
      borderBottomRightRadius: 0,
      borderBottomWidth: 0,
      marginBottom: -8,
    } as ViewStyle,
    chainCellBottom: {
      borderTopLeftRadius: 0,
      borderTopRightRadius: 0,
      minHeight: 32,
    } as ViewStyle,
    chainCellCaption: {
      fontSize: 10,
      fontWeight: '600',
      textAlign: 'center',
    } as TextStyle,
    // ===== КНОПКА ОТДЫХА =====
    restButton: {
      marginTop: SPACING.md,
      paddingVertical: 14,
      borderRadius: BORDER_RADIUS.lg,
      alignItems: 'center',
      flexDirection: 'row',
      justifyContent: 'center',
      gap: SPACING.sm,
    } as ViewStyle,
    restButtonText: {
      color: colors.textInverse,
      fontWeight: 'bold',
      fontSize: 15,
    } as TextStyle,
    // ===== КНОПКА ЗАМЕНЫ =====
    replaceButton: {
      marginTop: SPACING.lg,
      paddingVertical: 12,
      borderRadius: BORDER_RADIUS.lg,
      alignItems: 'center',
      flexDirection: 'row',
      justifyContent: 'center',
      gap: SPACING.sm,
      borderWidth: 1.5,
    } as ViewStyle,
    replaceButtonText: {
      fontWeight: '600',
      fontSize: 14,
    } as TextStyle,
    // ===== BOTTOM SHEET НАСТРОЕК =====
    settingsSheetContainer: {
      borderTopLeftRadius: 20,
      borderTopRightRadius: 20,
      padding: SPACING.lg,
      maxHeight: '70%',
      ...SHADOWS.lg,
    } as ViewStyle,
    settingsSheetHeader: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      marginBottom: SPACING.lg,
    } as ViewStyle,
    settingsSheetTitle: {
      fontSize: 18,
      fontWeight: 'bold',
    } as TextStyle,
    settingsSheetField: {
      marginBottom: SPACING.lg,
    } as ViewStyle,
    settingsSheetLabel: {
      fontSize: 14,
      fontWeight: '600',
      marginBottom: SPACING.md,
    } as TextStyle,
    settingsSheetCounter: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: SPACING.lg,
    } as ViewStyle,
    settingsSheetCounterButton: {
      width: 44,
      height: 44,
      borderRadius: 22,
      alignItems: 'center',
      justifyContent: 'center',
    } as ViewStyle,
    settingsSheetCounterText: {
      fontSize: 24,
      fontWeight: 'bold',
      minWidth: 40,
      textAlign: 'center',
    } as TextStyle,
    // SET-TECH (02.11): строка приёма в шторке настроек — подход + переключатель
    // + число ступеней. Приём включается только здесь или в редакторе программы.
    settingsSheetTechniqueRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: SPACING.sm,
      marginBottom: SPACING.sm,
    } as ViewStyle,
    settingsSheetTechniqueIndex: {
      fontSize: 14,
      fontWeight: '600',
      width: 64,
    } as TextStyle,
    settingsSheetTechniqueOption: {
      flex: 1,
      minHeight: 44,
      borderRadius: BORDER_RADIUS.md,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: SPACING.sm,
    } as ViewStyle,
    settingsSheetTechniqueOptionText: {
      fontSize: 14,
      fontWeight: '600',
    } as TextStyle,
    settingsSheetTechniqueSteps: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: SPACING.xs,
    } as ViewStyle,
    settingsSheetTechniqueStepButton: {
      width: 32,
      height: 32,
      borderRadius: 16,
      alignItems: 'center',
      justifyContent: 'center',
    } as ViewStyle,
    settingsSheetTechniqueStepText: {
      fontSize: 14,
      fontWeight: '700',
      width: 16,
      textAlign: 'center',
    } as TextStyle,
    settingsSheetHint: {
      fontSize: 13,
      lineHeight: 18,
      marginBottom: SPACING.md,
    } as TextStyle,
    settingsSheetSaveButton: {
      paddingVertical: 14,
      borderRadius: BORDER_RADIUS.lg,
      alignItems: 'center',
    } as ViewStyle,
    settingsSheetSaveButtonText: {
      color: colors.textInverse,
      fontWeight: 'bold',
      fontSize: 16,
    } as TextStyle,
    // ===== БЕЙДЖ "ЗАМЕНЕНО" =====
    replacedBadgeContainer: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      paddingHorizontal: SPACING.lg,
      paddingVertical: SPACING.sm,
      borderRadius: BORDER_RADIUS.md,
      marginBottom: SPACING.sm,
    } as ViewStyle,
    replacedBadgeText: {
      fontWeight: 'bold',
      fontSize: 14,
    } as TextStyle,
    replacedResetText: {
      fontSize: 14,
      textDecorationLine: 'underline',
    } as TextStyle,
  });

export type WorkoutCardStyleKey = keyof ReturnType<typeof createWorkoutCardStyles>;
