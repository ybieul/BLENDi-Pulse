// CP-R1 (ajuste 3) — ⓘ do hero da Home: o que o card mostra, a conta das
// calorias que faltam, de onde vem a meta do dia e como as barras de macro
// são calculadas (textos em info.homeDay.*).
import { InfoButton } from '../ui/InfoButton';
import { useAppTranslation } from '../../hooks/useAppTranslation';

const STEPS = ['info.homeDay.step1', 'info.homeDay.step2', 'info.homeDay.step3'] as const;

export function HomeDayInfoButton({ color }: { color: string }) {
  const { t } = useAppTranslation();
  return (
    <InfoButton
      testID="info-homeDay"
      topic={t('info.homeDay.topic')}
      title={t('info.homeDay.title')}
      color={color}
      guide={{ what: t('info.homeDay.what'), steps: STEPS.map(step => t(step)), note: t('info.homeDay.note') }}
    />
  );
}
