import { circle, columnAt, columnLayout, groupPaths, pointOnCircle, ringSector, roundedRect, spreadIndexes } from './chartGeometry';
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
