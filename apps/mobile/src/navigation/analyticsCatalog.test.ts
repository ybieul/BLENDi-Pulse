// CP-N0.4 — O app só envia eventos do catálogo fechado do shared. Aqui: toda
// tela que o App.tsx rastreia (screen_viewed) existe no catálogo — senão o
// filtro do trackEvent descartaria o evento em silêncio.
import { readFileSync } from 'fs';
import { join } from 'path';

import { ANALYTICS_SCREEN_NAMES, isAnalyticsScreenName } from '@blendi/shared';

import { buildScreenViewedProperties } from './screenViewTracking';

function trackedScreenNames(): string[] {
  const source = readFileSync(join(__dirname, '..', '..', 'App.tsx'), 'utf8');
  const block = /const TRACKED_SCREEN_NAMES = new Set\(\[([^\]]*)\]\)/.exec(source)?.[1] ?? '';
  return [...block.matchAll(/'([^']+)'/g)].map(match => match[1]);
}

describe('CP-N0.4 — catálogo de eventos no app', () => {
  it('toda tela de TRACKED_SCREEN_NAMES está em ANALYTICS_SCREEN_NAMES (e vice-versa)', () => {
    const tracked = trackedScreenNames();
    expect(tracked.length).toBeGreaterThan(0);
    expect([...tracked].sort()).toEqual([...ANALYTICS_SCREEN_NAMES].sort());
    for (const name of tracked) expect(isAnalyticsScreenName(name)).toBe(true);
  });

  it('screen_viewed: tela fora do catálogo não monta propriedades', () => {
    expect(buildScreenViewedProperties({ name: 'Home' })).toBeNull();
    expect(buildScreenViewedProperties({ name: 'Blend' })).toEqual({ screen_name: 'Blend' });
  });
});
