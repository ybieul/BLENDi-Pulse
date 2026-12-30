// CP-R2 — Ícone de cada conquista pelo mapa único do kit (APP_ICONS). O dado
// da conquista (badges.utils) ainda guarda o nome antigo do Ionicons em
// `icon`; o desenho do redesign lê só o id daqui.
//
// CP-R2 (ajustes): toda conquista de BADGE_DEFINITIONS tem ícone escolhido de
// propósito (badgeIcons.cpR2.test.ts falha quando falta). O fallback só cobre
// um id que o servidor mande antes de o app conhecê-lo.
import type { AppIconName } from '../../components/surface';
import type { UserBadge } from '../../utils/badges.utils';

export const BADGE_ICONS: Readonly<Record<string, AppIconName>> = {
  blend_journey: 'badgeBlend',
  streak_master: 'badgeStreak',
  early_adopter: 'badgeEarly',
  blendi_model_burst: 'badgeModelBurst',
  blendi_model_proplus: 'badgeModelProPlus',
  blendi_model_steel: 'badgeModelSteel',
  blendi_model_lite: 'badgeModelLite',
};

export const BADGE_FALLBACK_ICON: AppIconName = 'badgeFallback';

export function badgeIconOf(badge: Pick<UserBadge, 'id'>): AppIconName {
  return BADGE_ICONS[badge.id] ?? BADGE_FALLBACK_ICON;
}
