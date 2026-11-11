import { Modal } from 'react-native';
import { SheetShell } from '../ui/SheetShell';
import { PhaseSettingsSheet } from './sheets/PhaseSettingsSheet';
import { ExerciseSettingsSheet } from './sheets/ExerciseSettingsSheet';
import { DaySettingsSheet } from './sheets/DaySettingsSheet';
import { ExercisePickerSheet } from './sheets/ExercisePickerSheet';
import { ScheduleEditorSheet } from './sheets/ScheduleEditorSheet';
import { ProgramPhase, ProgramDay, ProgramExercise } from '../../services/programsService';
import { ExerciseListItem } from '../../services/exercisesService';
import { PhaseType } from '../../constants/phaseTypes';
import { createButtonStyles } from '../../styles/components/button';
import { createBadgeStyles } from '../../styles/components/badge';
import type { TechniqueChoice } from '../../engine/setChain';

export interface DaySettingsPayload {
  name: string;
  phase_type: PhaseType;
  weeks_count: number;
  description: string;
}

interface ProgramEditorModalsProps {
  // Настройки фазы
  showPhaseSettings: boolean;
  setShowPhaseSettings: (v: boolean) => void;
  selectedPhase: ProgramPhase | null;
  onSavePhaseSettings: (settings: {
    name: string;
    phase_type: PhaseType;
    weeks_count: number;
  }) => void;
  // Настройки упражнения
  showExerciseSettings: boolean;
  setShowExerciseSettings: (v: boolean) => void;
  selectedExercise: ProgramExercise | null;
  onSaveExerciseParams: (params: {
    sets: number;
    reps_range: string;
    rest_seconds: number;
    intensity: 'low' | 'medium' | 'high';
    /** SET-TECH: приёмы по подходам плана. */
    approaches: TechniqueChoice[];
    /** SET-TECH: «Суперсет» из списка — экран превращает в метку круга. */
    superset: boolean;
  }) => void;
  // Настройки дня
  showDaySettings: boolean;
  setShowDaySettings: (v: boolean) => void;
  selectedDay: ProgramDay | null;
  onSaveDaySettings: (settings: DaySettingsPayload) => void;
  // Пикер упражнений
  showExercisePicker: boolean;
  setShowExercisePicker: (v: boolean) => void;
  onSelectExercise: (exercise: ExerciseListItem) => void;
  // Редактор расписания
  showScheduleEditor: boolean;
  setShowScheduleEditor: (v: boolean) => void;
  schedule: string[];
  onSaveSchedule: (newSchedule: string[]) => void;
  // Стили
  colors: any;
  buttonStyles: ReturnType<typeof createButtonStyles>;
  badgeStyles: ReturnType<typeof createBadgeStyles>;
}

export function ProgramEditorModals({
  showPhaseSettings,
  setShowPhaseSettings,
  selectedPhase,
  onSavePhaseSettings,
  showExerciseSettings,
  setShowExerciseSettings,
  selectedExercise,
  onSaveExerciseParams,
  showDaySettings,
  setShowDaySettings,
  selectedDay,
  onSaveDaySettings,
  showExercisePicker,
  setShowExercisePicker,
  onSelectExercise,
  showScheduleEditor,
  setShowScheduleEditor,
  schedule,
  onSaveSchedule,
  colors,
  buttonStyles,
  badgeStyles,
}: ProgramEditorModalsProps) {
  return (
    <>
      <Modal
        visible={showPhaseSettings}
        transparent
        animationType="slide"
        onRequestClose={() => setShowPhaseSettings(false)}
      >
        <SheetShell isModal title="Настройки фазы" onClose={() => setShowPhaseSettings(false)}>
          <PhaseSettingsSheet
            phase={selectedPhase}
            colors={colors}
            buttonStyles={buttonStyles}
            onSave={onSavePhaseSettings}
            onClose={() => setShowPhaseSettings(false)}
          />
        </SheetShell>
      </Modal>

      <Modal
        visible={showExerciseSettings}
        transparent
        animationType="slide"
        onRequestClose={() => setShowExerciseSettings(false)}
      >
        <SheetShell
          isModal
          title="Настройки упражнения"
          onClose={() => setShowExerciseSettings(false)}
        >
          <ExerciseSettingsSheet
            // Ключ по id упражнения: шторка держит локальные копии полей (подходы,
            // повторения, приёмы по подходам) и обязана перемонтироваться на новом
            // упражнении, иначе список приёмов открылся бы с чужими значениями.
            key={`exercise-settings-${selectedExercise?.id ?? 'none'}`}
            exercise={selectedExercise}
            colors={colors}
            buttonStyles={buttonStyles}
            onSave={onSaveExerciseParams}
            onClose={() => setShowExerciseSettings(false)}
          />
        </SheetShell>
      </Modal>

      <Modal
        visible={showDaySettings}
        transparent
        animationType="slide"
        onRequestClose={() => setShowDaySettings(false)}
      >
        <SheetShell isModal title="Настройки дня" onClose={() => setShowDaySettings(false)}>
          <DaySettingsSheet
            day={selectedDay}
            colors={colors}
            buttonStyles={buttonStyles}
            onSave={onSaveDaySettings}
            onClose={() => setShowDaySettings(false)}
          />
        </SheetShell>
      </Modal>

      <Modal
        visible={showExercisePicker}
        transparent
        animationType="slide"
        onRequestClose={() => setShowExercisePicker(false)}
      >
        <ExercisePickerSheet
          onSelectExercise={onSelectExercise}
          onClose={() => setShowExercisePicker(false)}
          colors={colors}
          badgeStyles={badgeStyles}
        />
      </Modal>

      <Modal
        visible={showScheduleEditor}
        transparent
        animationType="slide"
        onRequestClose={() => setShowScheduleEditor(false)}
      >
        <SheetShell
          isModal
          title="Расписание тренировок"
          onClose={() => setShowScheduleEditor(false)}
        >
          <ScheduleEditorSheet
            schedule={schedule}
            onSave={onSaveSchedule}
            onClose={() => setShowScheduleEditor(false)}
            colors={colors}
            buttonStyles={buttonStyles}
            badgeStyles={badgeStyles}
          />
        </SheetShell>
      </Modal>
    </>
  );
}
