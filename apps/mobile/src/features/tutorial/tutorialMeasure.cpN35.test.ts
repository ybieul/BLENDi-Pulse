// CP-N3.5 — Geometria do destaque (prints do aparelho):
//  - lista alta com o topo no fim da tela não conta como visível (a tela rola);
//  - o destaque é recortado pela área visível da rolagem (não cobre a barra de
//    abas);
//  - âncora fora da rolagem (o "+" da barra) não faz a Home rolar.
import type { RefObject } from 'react';
import type { ScrollView, View } from 'react-native';

import {
  clipRectToViewport,
  computeScrollTarget,
  isRectInsideViewport,
  measureScrollViewportOf,
  revealAnchorInScroll,
} from './tutorialMeasure';
import type { TutorialRect } from './tutorial.types';

// Área visível da rolagem como no print: abaixo do cabeçalho, acima da barra.
const VIEWPORT: TutorialRect = { x: 0, y: 110, width: 393, height: 650 };

type Box = { x: number; y: number; width: number; height: number };

function fakeAnchor(box: Box, contentY: number | null): View {
  return {
    measureInWindow: (callback: (x: number, y: number, w: number, h: number) => void) =>
      callback(box.x, box.y, box.width, box.height),
    // Âncora fora do conteúdo da rolagem: o nativo chama o erro.
    measureLayout: (_relativeTo: unknown, onSuccess: (x: number, y: number) => void, onFail: () => void) =>
      contentY === null ? onFail() : onSuccess(0, contentY),
  } as unknown as View;
}

function fakeScroll(contentHeight: number) {
  const scrollTo = jest.fn();
  const inner = {
    measureInWindow: jest.fn(),
    measure: (callback: (x: number, y: number, w: number, h: number) => void) => callback(0, 0, VIEWPORT.width, contentHeight),
  };
  const host = {
    measureInWindow: (callback: (x: number, y: number, w: number, h: number) => void) =>
      callback(VIEWPORT.x, VIEWPORT.y, VIEWPORT.width, VIEWPORT.height),
  };
  const scroll = { scrollTo, getNativeScrollRef: () => host, getInnerViewRef: () => inner } as unknown as ScrollView;
  return { scroll, scrollTo };
}

const ref = <T,>(current: T) => ({ current }) as RefObject<T>;

describe('isRectInsideViewport — âncora alta', () => {
  it('lista maior que a tela com o topo no fim da área: NÃO conta como visível (tem que rolar)', () => {
    expect(isRectInsideViewport({ x: 0, y: 700, width: 393, height: 700 }, VIEWPORT)).toBe(false);
  });

  it('com o topo na parte de cima (onde a rolagem o põe): conta como visível', () => {
    const top = VIEWPORT.y + VIEWPORT.height * 0.2;
    expect(isRectInsideViewport({ x: 0, y: top, width: 393, height: 700 }, VIEWPORT)).toBe(true);
  });

  it('âncora que cabe inteira segue como antes', () => {
    expect(isRectInsideViewport({ x: 0, y: 300, width: 393, height: 100 }, VIEWPORT)).toBe(true);
    expect(isRectInsideViewport({ x: 0, y: 700, width: 393, height: 100 }, VIEWPORT)).toBe(false);
  });
});

describe('clipRectToViewport — destaque só na parte visível', () => {
  it('lista que desce por trás da barra de abas: corta no fim da área visível', () => {
    expect(clipRectToViewport({ x: 16, y: 700, width: 361, height: 400 }, VIEWPORT)).toEqual({ x: 16, y: 700, width: 361, height: 60 });
  });

  it('âncora inteira dentro: igual', () => {
    const rect = { x: 16, y: 200, width: 361, height: 80 };
    expect(clipRectToViewport(rect, VIEWPORT)).toEqual(rect);
  });

  it('nada à vista: null', () => {
    expect(clipRectToViewport({ x: 16, y: 900, width: 361, height: 80 }, VIEWPORT)).toBeNull();
  });
});

describe('revealAnchorInScroll', () => {
  it('lista alta com o topo no fim da tela (prévia, alimentos): rola até o topo ficar a 20%', async () => {
    const { scroll, scrollTo } = fakeScroll(2000);
    const anchor = fakeAnchor({ x: 16, y: 700, width: 361, height: 700 }, 590);
    await revealAnchorInScroll(ref(anchor), ref(scroll), { animated: false });
    expect(scrollTo).toHaveBeenCalledWith({ y: computeScrollTarget(590, VIEWPORT.height, 2000), animated: false });
  });

  it('âncora fora da rolagem (o "+" da barra de abas na Home): não rola', async () => {
    const { scroll, scrollTo } = fakeScroll(2000);
    const tabButton = fakeAnchor({ x: 170, y: 770, width: 52, height: 52 }, null);
    await revealAnchorInScroll(ref(tabButton), ref(scroll), { animated: false });
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it('âncora visível: não rola', async () => {
    const { scroll, scrollTo } = fakeScroll(2000);
    await revealAnchorInScroll(ref(fakeAnchor({ x: 16, y: 300, width: 361, height: 80 }, 190)), ref(scroll), { animated: false });
    expect(scrollTo).not.toHaveBeenCalled();
  });
});

describe('measureScrollViewportOf — recorta só quem está dentro da rolagem', () => {
  it('âncora dentro da rolagem: devolve a área visível', async () => {
    const { scroll } = fakeScroll(2000);
    await expect(measureScrollViewportOf(ref(fakeAnchor({ x: 0, y: 0, width: 1, height: 1 }, 10)), ref(scroll))).resolves.toEqual(VIEWPORT);
  });

  it('âncora fora (barra de abas): null, o destaque fica inteiro', async () => {
    const { scroll } = fakeScroll(2000);
    await expect(measureScrollViewportOf(ref(fakeAnchor({ x: 0, y: 0, width: 1, height: 1 }, null)), ref(scroll))).resolves.toBeNull();
  });

  it('tela sem rolagem registrada: null', async () => {
    await expect(measureScrollViewportOf(ref(fakeAnchor({ x: 0, y: 0, width: 1, height: 1 }, 10)), undefined)).resolves.toBeNull();
  });
});
