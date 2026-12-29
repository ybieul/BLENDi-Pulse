// CP-N4.1 — Contraste e claridade dos tokens de visualização, claro e escuro.
// Rodar com: pnpm --filter @blendi/shared test
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { SEQUENTIAL_STEPS, dataviz } from './datavizTokens';
import { COMPLETENESS_LEVELS } from './progress/progressConstants';
import { darkColors, lightColors } from './tokens';

type Rgb = [number, number, number];

function rgb(hex: string): Rgb {
  return [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)) as Rgb;
}

/** Cor (hex ou rgba) composta sobre um fundo sólido. */
function over(color: string, background: string): string {
  const match = /^rgba\((\d+),(\d+),(\d+),([\d.]+)\)$/.exec(color);
  if (!match) return color;
  const alpha = Number(match[4]);
  const base = rgb(background);
  return `#${[1, 2, 3]
    .map((i, c) => Math.round(Number(match[i]) * alpha + (base[c] ?? 0) * (1 - alpha)).toString(16).padStart(2, '0'))
    .join('')}`;
}

function luminance(hex: string): number {
  const [r, g, b] = rgb(hex).map(c => {
    const v = c / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  }) as Rgb;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

const TEXT_MIN = 4.5;
const MARK_MIN = 3;
/** Diferença mínima de claridade entre duas marcas (sem depender do tom). */
const LIGHTNESS_STEP_MIN = 1.25;

for (const [theme, colors] of [['claro', lightColors], ['escuro', darkColors]] as const) {
  const palette = colors.dataviz;
  const surfaces = [colors.background.primary, palette.card];
  const glow = `rgba(${rgb(palette.heroGlow.color).join(',')},${palette.heroGlow.opacity})`;
  const hero = palette.heroGradient.flatMap(color => [color, over(glow, color), over(palette.tile, color)]);

  describe(`CP-N4.1 — tema ${theme}`, () => {
    it('texto passa 4,5:1 no fundo, no card, no bloco e no card de destaque', () => {
      const tile = over(palette.tile, palette.card);
      for (const tone of ['primary', 'secondary'] as const) {
        for (const surface of [...surfaces, tile, ...hero]) {
          const ratio = contrast(colors.text[tone], surface);
          assert.ok(ratio >= TEXT_MIN, `text.${tone} em ${surface}: ${ratio.toFixed(2)}`);
        }
      }
      for (const key of ['protein', 'carbs', 'fat', 'water'] as const) {
        assert.ok(contrast(palette[key], palette.card) >= TEXT_MIN, key);
      }
      for (const key of ['textInBand', 'textAbove'] as const) {
        for (const surface of hero) assert.ok(contrast(palette[key], surface) >= TEXT_MIN, `${key} em ${surface}`);
      }
      for (const key of ['tooltipText', 'tooltipHint'] as const) assert.ok(contrast(palette[key], palette.tooltip) >= TEXT_MIN, key);
      assert.ok(contrast(palette.pillSelectedText, palette.pillSelected) >= TEXT_MIN);
    });

    it('marcas: 3:1 sobre o card e claridades diferentes entre si', () => {
      const marks = [palette.inBand, palette.above, palette.below];
      for (const mark of marks) assert.ok(contrast(mark, palette.card) >= MARK_MIN, mark);
      marks.forEach((a, i) => marks.slice(i + 1).forEach(b => assert.ok(contrast(a, b) >= LIGHTNESS_STEP_MIN, `${a} × ${b}`)));
    });

    it('escala sequencial: um sentido só, com degraus visíveis', () => {
      assert.equal(palette.sequential.length, SEQUENTIAL_STEPS);
      const direction = theme === 'escuro' ? 1 : -1;
      palette.sequential.slice(1).forEach((color, i) => {
        const previous = palette.sequential[i] as string;
        assert.ok((luminance(color) - luminance(previous)) * direction > 0, `${previous} → ${color}`);
        assert.ok(contrast(color, previous) >= LIGHTNESS_STEP_MIN, `${previous} → ${color}`);
      });
    });
  });
}

describe('CP-N4.1 — medidas dos gráficos', () => {
  it('Constância: um tamanho e um passo por nível, sempre crescentes', () => {
    for (const list of [dataviz.dots.diameters, dataviz.dots.steps, dataviz.legend.sizes]) {
      assert.equal(list.length, COMPLETENESS_LEVELS.length);
      list.slice(1).forEach((value, i) => assert.ok(value > (list[i] as number)));
    }
    assert.equal(dataviz.dots.steps.at(-1), SEQUENTIAL_STEPS - 1);
  });

  it('escuro vai do #46213f ao #fff0fc passando pelo roxo da marca', () => {
    const scale = darkColors.dataviz.sequential;
    assert.equal(scale[0], '#46213f');
    assert.equal(scale.at(-1), '#fff0fc');
    assert.ok(scale.includes(darkColors.brand.pulse));
  });
});

// ─── CP-N4.2 — rosca, cápsulas, pontos e barras ──────────────────────────────
for (const [theme, colors] of [['claro', lightColors], ['escuro', darkColors]] as const) {
  const palette = colors.dataviz;
  describe(`CP-N4.2 — tema ${theme}`, () => {
    it('marcas novas: 3:1 sobre o card', () => {
      const marks = [
        palette.dietEaten,
        palette.dietPartial,
        palette.dietDeviated,
        palette.dietSkippedStripe,
        palette.shareMeals,
        palette.shareBlendStripe,
        palette.doseTaken,
        over(palette.doseMissed, palette.card),
        palette.waterGradient[1],
        palette.progressGradient[1],
        over(palette.waterGoalLine, palette.card),
      ];
      for (const mark of marks) assert.ok(contrast(mark, palette.card) >= MARK_MIN, mark);
    });

    it('fatias cheias da rosca: claridades diferentes entre si (Pulei é listrado, Sem marcar é translúcido)', () => {
      const slices = [palette.dietEaten, palette.dietPartial, palette.dietDeviated];
      slices.forEach((a, i) => slices.slice(i + 1).forEach(b => assert.ok(contrast(a, b) >= LIGHTNESS_STEP_MIN, `${a} × ${b}`)));
      assert.ok(contrast(palette.shareMeals, palette.shareBlendStripe) >= LIGHTNESS_STEP_MIN);
    });

    it('fora do stack e sem marcar ficam mais apagados que o anel de "não tomou"', () => {
      const card = palette.card;
      assert.ok(contrast(over(palette.doseOff, card), card) < contrast(over(palette.doseMissed, card), card));
      assert.ok(contrast(over(palette.dietUnmarked, card), card) < contrast(palette.dietPartial, card));
    });
  });
}

describe('CP-N4.2 — medidas', () => {
  it('frações entre 0 e 1 e mínimos abaixo dos máximos', () => {
    for (const value of [dataviz.donut.widthShare, dataviz.donut.thicknessRatio, dataviz.capsules.belowGoalOpacity, dataviz.doses.dotRatio, dataviz.doses.offRatio]) {
      assert.ok(value > 0 && value < 1, String(value));
    }
    assert.ok(dataviz.doses.offRatio < dataviz.doses.dotRatio);
    assert.ok(dataviz.doses.minCell < dataviz.doses.maxCell);
    assert.ok(dataviz.capsules.minWidth < dataviz.capsules.maxWidth);
  });
});

// ─── CP-N4.4 — relatório semanal ─────────────────────────────────────────────
for (const [theme, colors] of [['claro', lightColors], ['escuro', darkColors]] as const) {
  const palette = colors.dataviz;
  const glow = `rgba(${rgb(palette.reportHeroGlow.color).join(',')},${palette.reportHeroGlow.opacity})`;
  const hero = palette.reportHeroGradient.flatMap(color => [color, over(glow, color)]);
  describe(`CP-N4.4 — tema ${theme}`, () => {
    it('capa: texto ≥ 4,5:1 no degradê, no brilho e no bloco de número', () => {
      for (const surface of hero) {
        for (const text of [palette.reportHeroText, over(palette.reportHeroTextSecondary, surface)]) {
          assert.ok(contrast(text, surface) >= TEXT_MIN, `${text} × ${surface}`);
        }
        const tile = over(palette.reportHeroTile, surface);
        assert.ok(contrast(palette.reportHeroText, tile) >= TEXT_MIN, `tile ${tile}`);
      }
    });

    it('CP-N4.5 — comparação da capa: seta 3:1, texto da subida e neutro 4,5:1 no bloco de número', () => {
      for (const surface of hero) {
        const tile = over(palette.reportHeroTile, surface);
        assert.ok(contrast(palette.reportDeltaUpMark, tile) >= MARK_MIN, `seta × ${tile}`);
        assert.ok(contrast(palette.reportDeltaUpText, tile) >= TEXT_MIN, `subiu × ${tile}`);
        assert.ok(contrast(over(palette.reportDeltaNeutral, tile), tile) >= TEXT_MIN, `neutro × ${tile}`);
      }
      assert.notEqual(palette.reportDeltaUpText, palette.reportDeltaNeutral);
    });

    it('anel da capa: dia registrado 3:1 sobre a capa e mais forte que o dia sem registro', () => {
      for (const surface of hero) {
        assert.ok(contrast(palette.ringLogged, surface) >= MARK_MIN, surface);
        assert.ok(contrast(over(palette.ringEmpty, surface), surface) < contrast(palette.ringLogged, surface));
      }
    });

    it('marcas do relatório: 3:1 sobre o card', () => {
      for (const mark of [palette.goalTick, palette.mapEaten, palette.ctaBackground, palette.noMacros]) {
        assert.ok(contrast(mark, palette.card) >= MARK_MIN, mark);
      }
      assert.ok(contrast(palette.mapEaten, palette.dietPartial) >= LIGHTNESS_STEP_MIN, 'comi × em parte');
      // "Sem macros" é neutro: não pode ser confundido com as cores dos macros pela claridade.
      for (const macro of [palette.protein, palette.carbs, palette.fat]) {
        assert.ok(contrast(palette.noMacros, macro) >= LIGHTNESS_STEP_MIN, `sem macros × ${macro}`);
      }
    });

    it('texto do botão e do "≈" legíveis', () => {
      assert.ok(contrast(palette.ctaText, palette.ctaBackground) >= TEXT_MIN);
      assert.ok(contrast(palette.mapDeviatedGlyph, palette.dietDeviated) >= MARK_MIN);
    });
  });
}

describe('CP-N4.4 — medidas', () => {
  it('frações entre 0 e 1 e mínimos abaixo dos máximos', () => {
    const { report } = dataviz;
    for (const value of [report.glowOriginX, report.glowOriginY, report.ring.gapTurn, report.stacked.gapRatio, report.stacked.headroom, report.map.labelShare, report.map.dotRatio, report.drop.gapRatio]) {
      assert.ok(value > 0 && value < 1, String(value));
    }
    assert.ok(report.stacked.minWidth < report.stacked.maxWidth);
    assert.ok(report.map.minCell < report.map.maxCell);
    assert.ok(report.ring.thickness * 2 < report.ring.size);
    assert.ok(report.smallRing.thickness * 2 < report.smallRing.size);
  });
});
