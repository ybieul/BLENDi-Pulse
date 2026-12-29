// CP-N4.4 — Os ⓘ do relatório semanal: "O que mostra", "Como é calculado" em
// passos e a ressalva. Os números dos textos vêm das MESMAS constantes da
// conta (shared): mudar uma regra muda a explicação.
import {
  BEST_DAY_GOALS,
  DAYS_PER_WEEK,
  MEAL_ON_TIME_WINDOW_MINUTES,
  WEEKLY_REPORT_REGENERATE_ON_READ_WEEKS,
} from '@blendi/shared';

import { InfoButton } from '../../components/ui/InfoButton';
import { useAppTranslation } from '../../hooks/useAppTranslation';
import type { TranslationKey } from '../../locales/i18n';

export const WEEKLY_REPORT_INFO = {
  weeklyCover: {
    steps: ['info.weeklyCover.step1', 'info.weeklyCover.step2', 'info.weeklyCover.step3', 'info.weeklyCover.step4'],
    values: { days: DAYS_PER_WEEK, weeks: WEEKLY_REPORT_REGENERATE_ON_READ_WEEKS },
  },
  weeklyNutrition: {
    steps: ['info.weeklyNutrition.step1', 'info.weeklyNutrition.step2', 'info.weeklyNutrition.step3'],
    values: {},
  },
  weeklyDietMap: {
    steps: ['info.weeklyDietMap.step1', 'info.weeklyDietMap.step2', 'info.weeklyDietMap.step3'],
    values: { minutes: MEAL_ON_TIME_WINDOW_MINUTES },
  },
  weeklyBestDay: {
    steps: ['info.weeklyBestDay.step1', 'info.weeklyBestDay.step2', 'info.weeklyBestDay.step3'],
    values: { goals: BEST_DAY_GOALS.length },
  },
  weeklyWater: {
    steps: ['info.weeklyWater.step1', 'info.weeklyWater.step2'],
    values: {},
  },
  weeklySupplements: {
    steps: ['info.weeklySupplements.step1', 'info.weeklySupplements.step2'],
    values: {},
  },
  weeklyGamification: {
    steps: ['info.weeklyGamification.step1', 'info.weeklyGamification.step2'],
    values: {},
  },
} as const satisfies Record<string, { steps: readonly TranslationKey[]; values: Record<string, number> }>;

export type WeeklyReportInfoName = keyof typeof WEEKLY_REPORT_INFO;

export function WeeklyReportInfoButton({ name, color }: { name: WeeklyReportInfoName; color?: string }) {
  const { t } = useAppTranslation();
  const { steps, values } = WEEKLY_REPORT_INFO[name];
  return (
    <InfoButton
      testID={`info-${name}`}
      color={color}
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
