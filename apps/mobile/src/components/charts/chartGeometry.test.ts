import { capsule, circle, columnAt, columnLayout, groupPaths, halfCircle, pointOnCircle, ringSector, roundedRect, sliceAt, spreadIndexes, wrapCells } from './chartGeometry';
import { dotCellAt, dotCalendarMetrics } from './DotCalendar';

describe('CP-N4.1 — geometria dos gráficos', () => {
  it('coluna sob o toque: a mesma do desenho, presa nas pontas', () => {
    const layout = columnLayout(90, 300, { gapRatio: 0.28, minWidth: 1.5, maxWidth: 26 });
    for (const index of [0, 44, 89]) expect(columnAt(layout.center(index), 90, 300)).toBe(index);
    expect(columnAt(-10, 90, 300)).toBe(0);
    expect(columnAt(999, 90, 300)).toBe(89);
    expect(columnAt(10, 0, 300)).toBeNull();
    expect(columnAt(10, 90, 0)).toBeNull();
    expect(layout.mark).toBeLessThanOrEqual(layout.slot);
  });

  it('eixo: 5 datas com as duas pontas; poucos dias não repetem data', () => {
    expect(spreadIndexes(30, 5)).toEqual([0, 7, 15, 22, 29]);
    expect(spreadIndexes(3, 5)).toEqual([0, 1, 2]);
    expect(spreadIndexes(1, 5)).toEqual([0]);
    expect(spreadIndexes(0, 5)).toEqual([]);
  });

  it('formas vazias não geram path e nenhuma sai com NaN', () => {
    expect(roundedRect(0, 0, 0, 10, 4)).toBe('');
    expect(roundedRect(0, 0, 10, 0, 4)).toBe('');
    expect(circle(0, 0, 0)).toBe('');
    const all = [roundedRect(1, 2, 3, 4, 9, true), circle(5, 5, 2), ringSector(100, 100, 30, 40, 0, 1 / 24)].join('');
    expect(all).not.toMatch(/NaN|undefined/);
  });

  it('relógio: 0h no topo, 6h à direita', () => {
    expect(pointOnCircle(100, 100, 50, 0).y).toBeCloseTo(50);
    expect(pointOnCircle(100, 100, 50, 6 / 24).x).toBeCloseTo(150);
  });

  it('agrupa por passo: 168 células viram poucos paths', () => {
    const cells = Array.from({ length: 168 }, (_, index) => ({ group: index % 8, d: 'M0 0Z' }));
    expect(groupPaths(cells)).toHaveLength(8);
  });

  it('Constância: toque no ponto certo e fora da grade', () => {
    const { cell } = dotCalendarMetrics(330, 13);
    expect(dotCellAt(18 + cell * 12.5, cell * 6.5, cell, 13)).toEqual({ week: 12, weekday: 6 });
    expect(dotCellAt(5, 5, cell, 13)).toBeNull();
    expect(dotCellAt(18 + cell * 13.5, 5, cell, 13)).toBeNull();
  });
});

describe('CP-N4.2 — geometria nova (rosca, cápsulas, pontos)', () => {
  const ring = { cx: 50, cy: 50, inner: 30, outer: 40, slack: 4 };

  it('fatia sob o toque: começa no topo e anda no sentido horário; fora do anel é null', () => {
    const fractions = [0.25, 0.25, 0.5];
    expect(sliceAt(60, 15, ring, fractions)).toBe(0); // logo à direita do topo
    expect(sliceAt(85, 55, ring, fractions)).toBe(1); // lado direito, um pouco abaixo
    expect(sliceAt(15, 50, ring, fractions)).toBe(2); // lado esquerdo
    expect(sliceAt(50, 50, ring, fractions)).toBeNull(); // centro (o número grande)
    expect(sliceAt(50, 0, ring, fractions)).toBeNull(); // fora
    expect(sliceAt(60, 15, ring, [])).toBeNull();
  });

  it('cápsula apoiada embaixo, toda arredondada; meio ponto só com raio', () => {
    expect(capsule(0, 100, 10, 40)).toBe(roundedRect(0, 60, 10, 40, 5));
    expect(halfCircle(5, 5, 0)).toBe('');
    expect(halfCircle(5, 5, 4)).toMatch(/^M5 1A4 4 0 0 0 5 9Z$/);
  });

  it('fila de pontos: uma linha quando cabe; quebra quando a célula ficaria pequena demais', () => {
    expect(wrapCells(30, 300, { maxCell: 12, minCell: 6 })).toEqual({ cell: 10, perRow: 30, rows: 1 });
    expect(wrapCells(7, 300, { maxCell: 12, minCell: 6 })).toEqual({ cell: 12, perRow: 7, rows: 1 });
    expect(wrapCells(90, 300, { maxCell: 12, minCell: 6 })).toEqual({ cell: 6, perRow: 50, rows: 2 });
    expect(wrapCells(0, 300, { maxCell: 12, minCell: 6 })).toEqual({ cell: 0, perRow: 0, rows: 0 });
  });
});
