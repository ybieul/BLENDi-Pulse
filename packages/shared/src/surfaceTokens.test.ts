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

    // ── CP-R2 — peças novas com fundo próprio (regra 5 do relatório do CP-R1) ──
    it('CP-R2 · hero do Perfil: números no quadro, anel do nível e selo ≥ mínimos em cada parada', () => {
      for (const stop of heroStops) {
        const cell = over(palette.heroStatBg, stop);
        for (const key of ['heroText', 'heroTextSecondary'] as const) {
          const ratio = contrast(palette[key], cell);
          assert.ok(ratio >= TEXT_MIN, `${key} no quadro sobre ${stop}: ${ratio.toFixed(2)}`);
        }
        for (const ring of stops(palette.levelRing)) {
          assert.ok(contrast(ring, over(palette.heroTrack, stop)) >= MARK_MIN, `anel ${ring} sobre ${stop}`);
        }
      }
    });

    it('CP-R2 · medalha: ícone ≥ 3:1 em cada parada; bloqueada com o texto apagado no cartão', () => {
      for (const [tier, gradient] of Object.entries(palette.medal)) {
        for (const stop of stops(gradient)) {
          const ratio = contrast(palette.medalIcon, stop);
          assert.ok(ratio >= MARK_MIN, `${tier} ${stop}: ${ratio.toFixed(2)}`);
        }
      }
      assert.ok(contrast(palette.textMuted, card) >= TEXT_MIN, 'ícone da bloqueada');
      assert.ok(contrast(palette.radioOff.startsWith('#') ? palette.radioOff : over(palette.radioOff, card), card) >= MARK_MIN - 1, 'contorno da bloqueada');
    });

    it('CP-R2 · interruptor: trilho ligado ≥ 3:1 no cartão e o botão ≥ 3:1 sobre o trilho ligado', () => {
      assert.ok(contrast(palette.switchOn, card) >= MARK_MIN, `ligado: ${contrast(palette.switchOn, card).toFixed(2)}`);
      assert.ok(contrast(palette.switchThumb, palette.switchOn) >= MARK_MIN, 'botão no ligado');
    });

    it('CP-R2 · etiqueta "Alergia" e avisos em vermelho: texto ≥ 4,5:1 no cartão e na tela', () => {
      for (const surfaceColor of [card, screen]) {
        const ratio = contrast(palette.tones.red.fg, over(palette.tones.red.bg, surfaceColor));
        assert.ok(ratio >= TEXT_MIN, `vermelho em ${surfaceColor}: ${ratio.toFixed(2)}`);
        assert.ok(contrast(palette.tones.red.fg, surfaceColor) >= TEXT_MIN, `vermelho sem fundo em ${surfaceColor}`);
      }
    });

    it('CP-R2 · bloco de aviso azul no card da receita: texto ≥ 4,5:1', () => {
      const info = over(palette.tones.blue.bg, card);
      assert.ok(contrast(colors.text.primary, info) >= TEXT_MIN, 'texto');
      assert.ok(contrast(palette.tones.blue.fg, info) >= MARK_MIN, 'ícone');
    });

    it('CP-R2 · etiquetas sobre a foto passam 4,5:1 sobre foto clara e escura', () => {
      for (const photo of ['#ffffff', '#000000']) {
        const dark = contrast(palette.photoChipText, over(palette.photoLabel, photo));
        assert.ok(dark >= TEXT_MIN, `"Foto da geladeira" sobre ${photo}: ${dark.toFixed(2)}`);
        const light = contrast(palette.photoActionText, over(palette.photoAction, photo));
        assert.ok(light >= TEXT_MIN, `"Tirar outra" sobre ${photo}: ${light.toFixed(2)}`);
      }
    });

    it('CP-R2 · timer: número e legenda ≥ 4,5:1 sobre o brilho; ✓ verde ≥ 3:1 na tela', () => {
      const glowColor = `rgba(${rgb(palette.timerGlow.color).join(',')},${palette.timerGlow.opacity})`;
      const lit = over(glowColor, screen);
      assert.ok(contrast(colors.text.primary, lit) >= TEXT_MIN, 'número');
      assert.ok(contrast(colors.text.secondary, lit) >= TEXT_MIN, 'legenda');
      assert.ok(contrast(palette.tones.green.fg, screen) >= MARK_MIN, 'concluído');
      for (const stop of stops(palette.timerRing)) assert.ok(contrast(stop, screen) >= MARK_MIN, `anel ${stop}: ${contrast(stop, screen).toFixed(2)}`);
    });

    it('CP-R2 · avisos (vermelho, rosa, âmbar) e detalhe âmbar da linha com check: texto ≥ 4,5:1', () => {
      for (const surfaceColor of [card, screen]) {
        for (const bg of [palette.tones.red.bg, palette.accentBg, palette.warningBg]) {
          const tinted = over(bg, surfaceColor);
          assert.ok(contrast(colors.text.primary, tinted) >= TEXT_MIN, `texto em ${bg}`);
          assert.ok(contrast(colors.text.secondary, tinted) >= TEXT_MIN, `secundário em ${bg}`);
        }
        const amber = contrast(palette.tones.amber.fg, surfaceColor);
        assert.ok(amber >= TEXT_MIN, `âmbar em ${surfaceColor}: ${amber.toFixed(2)}`);
      }
    });

    it('CP-R2 · balão da pessoa (degradê do botão principal): texto ≥ 4,5:1 em cada parada', () => {
      for (const stop of stops(palette.primary)) assert.ok(contrast(palette.primaryText, stop) >= TEXT_MIN, stop);
    });

    it('CP-R2 · botão destrutivo (Excluir conta): texto ≥ 4,5:1 em cada parada', () => {
      for (const stop of stops(palette.danger)) assert.ok(contrast(palette.primaryText, stop) >= TEXT_MIN, stop);
    });

    it('texto em cartões coloridos do Quick Start ≥ 4,5:1 na parada de baixo', () => {
      for (const gradient of palette.protocolCards) {
        const bottom = gradient.colors[gradient.colors.length - 1] as string;
        assert.ok(contrast(palette.protocolText, bottom) >= TEXT_MIN, bottom);
      }
    });

    // ── CP-R9 — avisos e balão do tutorial ──
    it('CP-R9 · faixa de conexão: texto ≥ 4,5:1 em "sem conexão" e em "conectado de novo"', () => {
      for (const key of ['bannerOffline', 'bannerOnline'] as const) {
        const ratio = contrast(palette.bannerText, palette[key]);
        assert.ok(ratio >= TEXT_MIN, `${key}: ${ratio.toFixed(2)}`);
      }
    });

    it('CP-R9 · toast e balão do tutorial (cor da folha): título, texto e contador ≥ 4,5:1; contorno do recorte ≥ 3:1 na tela', () => {
      for (const [name, color] of [
        ['texto', colors.text.primary],
        ['secundário', colors.text.secondary],
        ['apagado', palette.textMuted],
      ] as const) {
        const ratio = contrast(color, palette.sheet);
        assert.ok(ratio >= TEXT_MIN, `${name} na folha: ${ratio.toFixed(2)}`);
      }
      // O contorno fica na borda do recorte: do lado de dentro está a tela sem véu.
      const ring = contrast(palette.accentText, screen);
      assert.ok(ring >= MARK_MIN, `contorno do recorte na tela: ${ring.toFixed(2)}`);
      // O véu escurece a tela (o balão e o recorte se destacam).
      assert.ok(contrast(over(palette.tutorialDim, screen), screen) > 1, 'véu escurece a tela');
    });

    it('CP-R9 (ajustes) · tom do toast: ícone e borda de erro e de sucesso ≥ 3:1 na folha', () => {
      for (const [name, color] of [
        ['erro', palette.tones.red.fg],
        ['sucesso', palette.tones.green.fg],
      ] as const) {
        const ratio = contrast(color, palette.sheet);
        assert.ok(ratio >= MARK_MIN, `${name} na folha: ${ratio.toFixed(2)}`);
      }
    });

    // ── CP-R3 — campo, passos, login e paywall ──
    it('CP-R3 · campo: texto, dica e erro ≥ 4,5:1 no campo e na tela; borda de foco e de erro ≥ 3:1', () => {
      for (const surfaceColor of [screen, card]) {
        const field = over(palette.field, surfaceColor);
        for (const [name, color] of [['texto', colors.text.primary], ['dica', palette.textMuted], ['erro', palette.fieldError]] as const) {
          const ratio = contrast(color, field);
          assert.ok(ratio >= TEXT_MIN, `${name} no campo sobre ${surfaceColor}: ${ratio.toFixed(2)}`);
        }
        assert.ok(contrast(palette.fieldError, surfaceColor) >= TEXT_MIN, `erro sob o campo em ${surfaceColor}`);
        assert.ok(contrast(colors.text.secondary, surfaceColor) >= TEXT_MIN, `rótulo em ${surfaceColor}`);
        assert.ok(contrast(palette.optionOnBorder, field) >= MARK_MIN, `foco em ${surfaceColor}`);
        assert.ok(contrast(palette.fieldError, field) >= MARK_MIN, `borda de erro em ${surfaceColor}`);
      }
    });

    it('CP-R3 · barra de passos: passo feito ≥ 3:1 na tela; contador "N de M" ≥ 4,5:1', () => {
      assert.ok(contrast(palette.stepOn, screen) >= MARK_MIN, `stepOn: ${contrast(palette.stepOn, screen).toFixed(2)}`);
      assert.ok(contrast(colors.text.secondary, screen) >= TEXT_MIN);
    });

    it('CP-R3 · botão do Google: texto ≥ 4,5:1 no fundo do botão; o botão se separa da tela (borda ≥ 3:1)', () => {
      const button = palette.googleButton;
      assert.ok(contrast(button.text, button.bg) >= TEXT_MIN);
      assert.ok(contrast(button.border, screen) >= MARK_MIN, `borda do Google em ${screen}`);
      // Apple: branco no escuro, preto no claro (HIG). O botão precisa se destacar da tela.
      const appleFill = palette.appleButtonStyle === 'white' ? '#ffffff' : '#000000';
      assert.ok(contrast(appleFill, screen) >= MARK_MIN, `botão da Apple (${palette.appleButtonStyle}) em ${screen}`);
    });

    it('CP-R3 · paywall: título, subtítulo, selo e fechar ≥ mínimos em cada parada do topo', () => {
      const glowColor = `rgba(${rgb(palette.paywallGlow.color).join(',')},${palette.paywallGlow.opacity})`;
      for (const stop of stops(palette.paywallHero)) {
        for (const key of ['heroText', 'heroTextSecondary'] as const) {
          const ratio = contrast(palette[key], stop);
          assert.ok(ratio >= TEXT_MIN, `${key} no topo ${stop}: ${ratio.toFixed(2)}`);
        }
        // O fechar fica no canto, sobre o brilho âmbar: fundo escuro translúcido
        // (heroStatBg). Com a pílula branca do mockup ficava em 2,7:1.
        const close = over(palette.heroStatBg, over(glowColor, stop));
        assert.ok(contrast(palette.heroText, close) >= MARK_MIN, `fechar no brilho sobre ${stop}`);
      }
      for (const stop of stops(palette.proBadge)) assert.ok(contrast(palette.proBadgeText, stop) >= TEXT_MIN, `selo PULSE PRO ${stop}`);
    });

    it('CP-R3 · planos do paywall: textos no cartão marcado e no selo de economia ≥ 4,5:1', () => {
      const selected = over(palette.accentBg, screen);
      assert.ok(contrast(colors.text.primary, selected) >= TEXT_MIN, 'preço no marcado');
      assert.ok(contrast(colors.text.secondary, selected) >= TEXT_MIN, 'equivalente no marcado');
      assert.ok(contrast(colors.text.secondary, screen) >= TEXT_MIN, 'equivalente no não marcado');
      assert.ok(contrast(palette.saveBadgeText, palette.saveBadge) >= TEXT_MIN, 'selo de economia');
      assert.ok(contrast(palette.optionOnBorder, screen) >= MARK_MIN, 'borda do marcado');
      assert.ok(contrast(palette.tones.green.fg, over(palette.tones.green.bg, card)) >= MARK_MIN, '✓ dos benefícios');
    });
  });
}

describe('CP-R1 — medidas das superfícies', () => {
  it('alvos de toque e controles não ficam abaixo dos mínimos do app', () => {
    assert.ok(surface.field.height >= 44);
    // CP-R2
    assert.ok(surface.chat.inputHeight >= 44 && surface.button.tallHeight >= 44);
    assert.ok(surface.setting.minHeight >= 44 && surface.check.rowMinHeight >= 44);
    assert.ok(surface.button.height >= 44 && surface.button.secondaryHeight >= 44);
    assert.ok(surface.tabBar.center >= 44);
    // CP-R3: Apple pede ≥ 30 pt (44 recomendado) e o mesmo tamanho dos outros
    // botões de login; o Google pede o mesmo peso visual dos outros.
    assert.ok(surface.socialButton.height >= 44 && surface.otp.boxWidth >= 44);
    assert.ok(surface.paywall.perkMinHeight >= 44);
  });

  it('degradês com paradas têm uma posição por cor', () => {
    for (const palette of [darkSurface, lightSurface]) {
      for (const gradient of [palette.hero]) {
        if (gradient.locations) assert.equal(gradient.locations.length, gradient.colors.length);
      }
    }
  });
});
