// apps/mobile/src/features/diet/marking/dietMarkLabels.ts
// CP-N3.3 — Rótulos das porções da marcação (¼ ½ ¾ Inteira). O tipo obriga
// uma entrada para CADA valor de DIET_PORTION_FRACTIONS (shared): porção nova
// no shared sem rótulo aqui é erro de tipo.

import type { DietPortionFraction } from '@blendi/shared';

import type { TranslationKey } from '../../../locales/i18n';

export const DIET_PORTION_LABELS: Record<DietPortionFraction, { label: TranslationKey; a11y: TranslationKey }> = {
  0.25: { label: 'dietMark.portion.quarter', a11y: 'dietMark.portion.quarterA11y' },
  0.5: { label: 'dietMark.portion.half', a11y: 'dietMark.portion.halfA11y' },
  0.75: { label: 'dietMark.portion.threeQuarters', a11y: 'dietMark.portion.threeQuartersA11y' },
  1: { label: 'dietMark.portion.full', a11y: 'dietMark.portion.fullA11y' },
};
