// CP-N4.1 — Os ⓘ do Progresso: "O que mostra", "Como é calculado" em passos e
// a ressalva. Os números dos textos vêm das MESMAS constantes da conta: mudar
// uma regra no shared muda a explicação.
import {
  CALORIE_BAND_MAX_RATIO,
  CALORIE_BAND_MIN_RATIO,
  COMPLETE_DAY_PROTEIN_RATIO,
  CONSTANCY_WEEKS,
  MEAL_RHYTHM_MIN_SAMPLE,
  WEIGHT_LOSS_CALORIE_GOAL_XP_MAX_RATIO,
  WEIGHT_LOSS_CALORIE_GOAL_XP_MIN_RATIO,
} from '@blendi/shared';

import { InfoButton } from '../../components/ui/InfoButton';
import { useAppTranslation } from '../../hooks/useAppTranslation';
import type { TranslationKey } from '../../locales/i18n';
import { toPercent } from './useProgressFormat';

const BAND = { min: toPercent(CALORIE_BAND_MIN_RATIO), max: toPercent(CALORIE_BAND_MAX_RATIO) };

export const PROGRESS_INFO = {
  progressSummary: {
    steps: ['info.progressSummary.step1', 'info.progressSummary.step2', 'info.progressSummary.step3', 'info.progressSummary.step4'],
    values: {
      ...BAND,
      lossMin: toPercent(WEIGHT_LOSS_CALORIE_GOAL_XP_MIN_RATIO),
      lossMax: toPercent(WEIGHT_LOSS_CALORIE_GOAL_XP_MAX_RATIO),
      full: toPercent(1),
      protein: toPercent(COMPLETE_DAY_PROTEIN_RATIO),
    },
  },
  progressCalories: {
    steps: ['info.progressCalories.step1', 'info.progressCalories.step2', 'info.progressCalories.step3'],
    values: BAND,
  },
  progressMacros: {
    steps: ['info.progressMacros.step1', 'info.progressMacros.step2', 'info.progressMacros.step3'],
    values: {},
  },
  progressConstancy: {
    steps: ['info.progressConstancy.step1', 'info.progressConstancy.step2', 'info.progressConstancy.step3'],
    values: { weeks: CONSTANCY_WEEKS, protein: toPercent(COMPLETE_DAY_PROTEIN_RATIO) },
  },
  progressRhythm: {
    steps: ['info.progressRhythm.step1', 'info.progressRhythm.step2', 'info.progressRhythm.step3', 'info.progressRhythm.step4'],
    values: { count: MEAL_RHYTHM_MIN_SAMPLE },
  },
} as const satisfies Record<string, { steps: readonly TranslationKey[]; values: Record<string, number> }>;

export type ProgressInfoName = keyof typeof PROGRESS_INFO;

export function ProgressInfoButton({ name }: { name: ProgressInfoName }) {
  const { t } = useAppTranslation();
  const { steps, values } = PROGRESS_INFO[name];
  return (
    <InfoButton
      testID={`info-${name}`}
      topic={t(`info.${name}.topic`)}
      title={t(`info.${name}.title`)}
      guide={{
        what: t(`info.${name}.what`, values),
        steps: steps.map(step => t(step, values)),
        note: t(`info.${name}.note`),
      }}
    />
  );
}
