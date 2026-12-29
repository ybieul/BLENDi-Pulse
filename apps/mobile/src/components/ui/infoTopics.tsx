// CP-N3.5 (Tarefa 6) — Onde fica cada ⓘ e de onde vem o texto: uma lista só.
// Cada tema tem topic (leitor de tela: "Saiba mais sobre …"), título e texto
// no i18n (info.<tema>.*). Um teste confere en/pt-BR e as regras de texto.
import type { TranslationKey } from '../../locales/i18n';
import { useAppTranslation } from '../../hooks/useAppTranslation';
import { InfoButton } from './InfoButton';

export const INFO_TOPICS = {
  // Minha dieta, estado vazio: "Só metas diárias" × "Montar refeições".
  dietFormats: { topic: 'info.dietFormats.topic', title: 'info.dietFormats.title', body: 'info.dietFormats.body' },
  // Minha dieta: tipos de dia (Pro).
  dayTypes: { topic: 'info.dayTypes.topic', title: 'info.dayTypes.title', body: 'info.dayTypes.body' },
  // Minha dieta: total do dia × metas declaradas.
  declaredTargets: { topic: 'info.declaredTargets.topic', title: 'info.declaredTargets.title', body: 'info.declaredTargets.body' },
  // Editor da refeição: horário, opções A/B/C + estrela, totais × alimentos.
  mealTime: { topic: 'info.mealTime.topic', title: 'info.mealTime.title', body: 'info.mealTime.body' },
  mealOptions: { topic: 'info.mealOptions.topic', title: 'info.mealOptions.title', body: 'info.mealOptions.body' },
  mealMode: { topic: 'info.mealMode.topic', title: 'info.mealMode.title', body: 'info.mealMode.body' },
  // Novo alimento: base (100 g / 100 ml / unidade) e porções + densidade.
  userFoodBase: { topic: 'info.userFoodBase.topic', title: 'info.userFoodBase.title', body: 'info.userFoodBase.body' },
  userFoodServings: { topic: 'info.userFoodServings.topic', title: 'info.userFoodServings.title', body: 'info.userFoodServings.body' },
  // Metas: piso de calorias (seção do modo) e nutricionista × soma calculada.
  calorieFloor: { topic: 'info.calorieFloor.topic', title: 'info.calorieFloor.title', body: 'info.calorieFloor.body' },
  targetsBasis: { topic: 'info.targetsBasis.topic', title: 'info.targetsBasis.title', body: 'info.targetsBasis.body' },
} as const satisfies Record<string, { topic: TranslationKey; title: TranslationKey; body: TranslationKey }>;

export type InfoTopicName = keyof typeof INFO_TOPICS;

/** O ⓘ de um tema da lista (testID info-<tema>). CP-R1: `color` para o ⓘ sobre o hero. */
export function InfoTopicButton({ name, color }: { name: InfoTopicName; color?: string }) {
  const { t } = useAppTranslation();
  const keys = INFO_TOPICS[name];
  return <InfoButton topic={t(keys.topic)} title={t(keys.title)} body={t(keys.body)} testID={`info-${name}`} color={color} />;
}
