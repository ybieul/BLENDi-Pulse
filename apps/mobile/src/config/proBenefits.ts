// CP-R9 (decisão 3) — A lista única de vantagens do Pulse Pro.
// • O paywall (UpgradeScreen) mostra as 6, na ordem do mockup.
// • O card de upgrade do Perfil (UpgradeHero) mostra as PROFILE_CARD_COUNT
//   primeiras: cabem no desenho atual sem mudar o card.
// Antes o Perfil tinha 3 textos próprios (me.upgrade.benefit1-3) que
// prometiam outra coisa. Ressalvas de cada vantagem (o que o servidor ainda
// não confere): docs/fixes/cp-r3-redesign-rodada-3.md.
import type { TranslationKey } from '../locales/i18n';

export const PRO_BENEFIT_KEYS = [
  'me.upgradeScreen.benefitMealOptions',
  'me.upgradeScreen.benefitDayTypes',
  'me.upgradeScreen.benefitHistory',
  'me.upgradeScreen.benefitReport',
  'me.upgradeScreen.benefitAiPantry',
  'me.upgradeScreen.benefitCopyDays',
] as const satisfies readonly TranslationKey[];

/** Quantas vantagens o card do Perfil mostra (as primeiras da lista). */
export const PROFILE_CARD_BENEFIT_COUNT = 3;

export const PROFILE_CARD_BENEFIT_KEYS = PRO_BENEFIT_KEYS.slice(0, PROFILE_CARD_BENEFIT_COUNT);
