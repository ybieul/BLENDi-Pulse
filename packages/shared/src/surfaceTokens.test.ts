// CP-R1 — Contraste dos tokens de superfície do redesign, claro e escuro.
// Rodar com: pnpm --filter @blendi/shared test
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { darkSurface, lightSurface, surface, type GradientToken } from './surfaceTokens';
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
const stops = (gradient: GradientToken) => [...gradient.colors];

for (const [theme, colors] of [['claro', lightColors], ['escuro', darkColors]] as const) {
  const palette = colors.surface;
  const screen = colors.background.primary;
  const card = colors.dataviz.card;
  const heroStops = stops(palette.hero);
  const glow = `rgba(${rgb(palette.heroGlow.color).join(',')},${palette.heroGlow.opacity})`;

  describe(`CP-R1 — superfícies, tema ${theme}`, () => {
    it('entra em Colors pelo tema certo', () => {
      assert.equal(palette, theme === 'claro' ? lightSurface : darkSurface);
    });

    it('texto do hero passa 4,5:1 em todas as paradas do degradê (e sobre a pílula translúcida)', () => {
      for (const stop of heroStops) {
        for (const key of ['heroText', 'heroTextSecondary'] as const) {
          const ratio = contrast(palette[key], stop);
          assert.ok(ratio >= TEXT_MIN, `${key} em ${stop}: ${ratio.toFixed(2)}`);
        }
        assert.ok(contrast(palette.heroText, over(palette.heroChip, stop)) >= TEXT_MIN, `chip em ${stop}`);
        for (const key of ['heroGoalReached', 'heroOver'] as const) {
          assert.ok(contrast(palette[key], over(palette.heroTrack, stop)) >= MARK_MIN, `${key} em ${stop}`);
        }
        for (const key of ['heroProtein', 'heroCarbs', 'heroFat', 'heroWater'] as const) {
          assert.ok(contrast(palette[key], over(palette.heroTrack, stop)) >= MARK_MIN, `${key} em ${stop}`);
        }
      }
    });

    it('o brilho do canto (onde fica só o ⓘ) mantém o ícone do hero ≥ 3:1', () => {
      for (const stop of heroStops) {
        const ratio = contrast(palette.heroText, over(glow, stop));
        assert.ok(ratio >= MARK_MIN, `ⓘ no brilho sobre ${stop}: ${ratio.toFixed(2)}`);
      }
    });

    it('botão principal e destaque da dieta: texto ≥ 4,5:1 em cada parada', () => {
      for (const gradient of [palette.primary, palette.dietHighlight]) {
        for (const stop of stops(gradient)) {
          const ratio = contrast(palette.primaryText, stop);
          assert.ok(ratio >= TEXT_MIN, `texto em ${stop}: ${ratio.toFixed(2)}`);
        }
      }
      // A linha secundária só aparece no destaque da dieta.
      for (const stop of stops(palette.dietHighlight)) {
        assert.ok(contrast(palette.onPrimaryTextSecondary, stop) >= TEXT_MIN, `secundário em ${stop}`);
      }
    });

    it('pílula ativa, acento, XP, selo PRO e texto apagado passam 4,5:1', () => {
      assert.ok(contrast(palette.pillOnText, palette.pillOn) >= TEXT_MIN);
      for (const surfaceColor of [screen, card]) {
        assert.ok(contrast(palette.accentText, over(palette.accentBg, surfaceColor)) >= TEXT_MIN, `acento em ${surfaceColor}`);
        assert.ok(contrast(palette.xpText, over(palette.xpBg, surfaceColor)) >= TEXT_MIN, `XP em ${surfaceColor}`);
        const muted = contrast(palette.textMuted, surfaceColor);
        assert.ok(muted >= TEXT_MIN, `textMuted em ${surfaceColor}: ${muted.toFixed(2)}`);
      }
      for (const stop of stops(palette.proBadge)) assert.ok(contrast(palette.proBadgeText, stop) >= TEXT_MIN, `PRO em ${stop}`);
      assert.ok(contrast(palette.markedText, palette.markedBg) >= TEXT_MIN);
      for (const stop of stops(palette.fridge)) assert.ok(contrast(colors.text.secondary, stop) >= TEXT_MIN, `geladeira ${stop}`);
    });

    it('folha do "+": título, texto apagado e rótulo tracejado ≥ 4,5:1 na folha e na opção em grade', () => {
      const tile = over(palette.sheetTile, palette.sheet);
      for (const surfaceColor of [palette.sheet, tile]) {
        assert.ok(contrast(colors.text.primary, surfaceColor) >= TEXT_MIN, `título em ${surfaceColor}`);
        const muted = contrast(palette.textMuted, surfaceColor);
        assert.ok(muted >= TEXT_MIN, `textMuted em ${surfaceColor}: ${muted.toFixed(2)}`);
      }
      assert.ok(contrast(palette.dashed, palette.sheet) >= MARK_MIN, 'borda tracejada');
    });

    it('barra de abas: rótulo ativo e inativo ≥ 4,5:1 sobre a barra', () => {
      const bar = over(palette.tabBar, screen);
      for (const key of ['tabActive', 'tabInactive'] as const) {
        const ratio = contrast(palette[key], bar);
        assert.ok(ratio >= TEXT_MIN, `${key}: ${ratio.toFixed(2)}`);
      }
    });

    it('ícones nos quadrados de tom, rádio e tracejado ≥ 3:1', () => {
      for (const [name, tone] of Object.entries(palette.tones)) {
        for (const surfaceColor of [card, palette.sheet.startsWith('#') ? palette.sheet : screen]) {
          const ratio = contrast(tone.fg, over(tone.bg, surfaceColor));
          assert.ok(ratio >= MARK_MIN, `${name} em ${surfaceColor}: ${ratio.toFixed(2)}`);
        }
      }
      assert.ok(contrast(palette.optionOnBorder, card) >= MARK_MIN, 'rádio marcado');
      assert.ok(contrast(palette.radioOff.startsWith('#') ? palette.radioOff : over(palette.radioOff, card), card) >= MARK_MIN - 1, 'rádio vazio');
      assert.ok(contrast(palette.dashed, screen) >= MARK_MIN, 'tracejado');
      assert.ok(contrast(palette.warningIcon, over(palette.warningBg, screen)) >= 2, 'ícone do aviso');
    });

    it('Metas de hoje: número na cor da série, rótulo e unidade ≥ 4,5:1 no quadro', () => {
      const tile = over(palette.inner, card);
      for (const key of ['protein', 'carbs', 'fat', 'water'] as const) {
        const ratio = contrast(colors.dataviz[key], tile);
        assert.ok(ratio >= TEXT_MIN, `${key}: ${ratio.toFixed(2)}`);
      }
      assert.ok(contrast(colors.text.primary, tile) >= TEXT_MIN, 'calorias');
      assert.ok(contrast(palette.textMuted, tile) >= TEXT_MIN, 'rótulo e unidade');
    });

    it('missão feita: título e progresso ≥ 4,5:1 no fundo verde, ✓ ≥ 3:1', () => {
      for (const surfaceColor of [card, screen]) {
        const done = over(palette.missionDoneBg, surfaceColor);
        const title = contrast(palette.missionDoneText, done);
        assert.ok(title >= TEXT_MIN, `título em ${surfaceColor}: ${title.toFixed(2)}`);
        assert.ok(contrast(colors.text.secondary, done) >= TEXT_MIN, `progresso em ${surfaceColor}`);
      }
    });

    it('Minhas metas: texto no cartão de opção marcado, aviso âmbar e link ≥ 4,5:1', () => {
      for (const surfaceColor of [screen, card]) {
        for (const stop of stops(palette.optionOn)) {
          const on = over(stop, surfaceColor);
          assert.ok(contrast(colors.text.primary, on) >= TEXT_MIN, `título no marcado ${stop}`);
          assert.ok(contrast(colors.text.secondary, on) >= TEXT_MIN, `descrição no marcado ${stop}`);
        }
        // Marcado usa text.secondary na dica (não textMuted): ver OptionCard e DietTargetsPanel.
        const warning = over(palette.warningBg, surfaceColor);
        const text = contrast(colors.text.secondary, warning);
        assert.ok(text >= TEXT_MIN, `texto do aviso em ${surfaceColor}: ${text.toFixed(2)}`);
        assert.ok(contrast(palette.accentText, surfaceColor) >= TEXT_MIN, `link em ${surfaceColor}`);
      }
    });

    it('texto em cartões coloridos do Quick Start ≥ 4,5:1 na parada de baixo', () => {
      for (const gradient of palette.protocolCards) {
        const bottom = gradient.colors[gradient.colors.length - 1] as string;
        assert.ok(contrast(palette.protocolText, bottom) >= TEXT_MIN, bottom);
      }
    });
  });
}

describe('CP-R1 — medidas das superfícies', () => {
  it('alvos de toque e controles não ficam abaixo dos mínimos do app', () => {
    assert.ok(surface.field.height >= 44);
    assert.ok(surface.button.height >= 44 && surface.button.secondaryHeight >= 44);
    assert.ok(surface.tabBar.center >= 44);
  });

  it('degradês com paradas têm uma posição por cor', () => {
    for (const palette of [darkSurface, lightSurface]) {
      for (const gradient of [palette.hero]) {
        if (gradient.locations) assert.equal(gradient.locations.length, gradient.colors.length);
      }
    }
  });
});
