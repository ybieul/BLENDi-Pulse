// CP-R2 (ajustes) — Conquistas × ícones: toda conquista de BADGE_DEFINITIONS
// tem ícone escolhido de propósito no mapa (nunca o fallback), e o mapa não
// guarda conquista que não existe mais. Conquista nova sem entrada falha aqui.
import { APP_ICONS } from '../../components/surface';
import { BADGE_DEFINITIONS } from '../../utils/badges.utils';
import { BADGE_FALLBACK_ICON, BADGE_ICONS, badgeIconOf } from './badgeIcons';

const definedIds = BADGE_DEFINITIONS.map((badge) => badge.id);

describe('CP-R2 — ícone de cada conquista', () => {
  it.each(definedIds)('%s tem ícone escolhido no mapa (não cai no fallback)', (id) => {
    expect(Object.prototype.hasOwnProperty.call(BADGE_ICONS, id)).toBe(true);
    expect(badgeIconOf({ id })).not.toBe(BADGE_FALLBACK_ICON);
    expect(APP_ICONS[badgeIconOf({ id })]).toBeTruthy();
  });

  it('o mapa só tem conquistas que existem', () => {
    expect(Object.keys(BADGE_ICONS).sort()).toEqual([...definedIds].sort());
  });

  it('cada conquista tem um desenho diferente (os modelos não repetem ícone)', () => {
    const icons = definedIds.map((id) => APP_ICONS[badgeIconOf({ id })]);
    expect(new Set(icons).size).toBe(icons.length);
  });

  it('id desconhecido (vindo do servidor antes do app) usa o fallback, que nenhuma conquista usa', () => {
    expect(badgeIconOf({ id: 'conquista_que_ainda_nao_existe' })).toBe(BADGE_FALLBACK_ICON);
    const fallbackGlyph = APP_ICONS[BADGE_FALLBACK_ICON];
    for (const id of definedIds) expect(APP_ICONS[badgeIconOf({ id })]).not.toBe(fallbackGlyph);
  });
});
