// CP-N4.4 — Geometria nova do relatório semanal (anel, barra empilhada, gota).
import { arc, clipBelow, dropOutline, polygon, ringSegments, stackParts, stackedRect } from './chartGeometry';

describe('CP-N4.4 — geometria', () => {
  it('anel de 7 partes: partes iguais, em ordem, com respiro que desconta a ponta redonda', () => {
    const parts = ringSegments(7, 50, 10, 0.035);
    expect(parts).toHaveLength(7);
    const cap = 5 / (2 * Math.PI * 50);
    parts.forEach(([start, end], index) => {
      expect(start).toBeCloseTo(index / 7 + 0.0175 + cap);
      expect(end).toBeCloseTo((index + 1) / 7 - 0.0175 - cap);
      expect(end).toBeGreaterThan(start);
    });
    expect(ringSegments(0, 50, 10, 0.035)).toEqual([]);
  });

  it('arco: vazio quando não anda, volta inteira em duas metades', () => {
    expect(arc(50, 50, 40, 0.3, 0.3)).toBe('');
    expect(arc(50, 50, 40, 0, 0.25)).toBe('M50 10A40 40 0 0 1 90 50');
    expect(arc(50, 50, 40, 0, 1).match(/A/g)).toHaveLength(2);
  });

  it('barra empilhada: de baixo para cima, respiro entre partes, só as pontas redondas', () => {
    const parts = stackParts(
      [
        { key: 'protein', height: 40 },
        { key: 'carbs', height: 0 },
        { key: 'carbs2', height: 30 },
        { key: 'fat', height: 20 },
      ],
      100,
      { gap: 2, radius: 6 },
    );
    expect(parts.map(part => part.key)).toEqual(['protein', 'carbs2', 'fat']);
    const [protein, carbs, fat] = parts;
    expect(protein).toMatchObject({ top: 61, height: 39, topRadius: 0, bottomRadius: 6 });
    expect(carbs).toMatchObject({ top: 31, height: 28, topRadius: 0, bottomRadius: 0 });
    expect(fat).toMatchObject({ top: 10, height: 19, topRadius: 6, bottomRadius: 0 });
    // O respiro é de 2 entre cada parte e o topo fica onde a soma manda.
    expect((protein?.top ?? 0) - ((carbs?.top ?? 0) + (carbs?.height ?? 0))).toBeCloseTo(2);
    expect(fat?.top).toBe(10);
    const single = stackParts([{ key: 'p', height: 30 }], 100, { gap: 2, radius: 6 });
    expect(single[0]).toMatchObject({ height: 30, topRadius: 6, bottomRadius: 6 });
    expect(stackedRect(0, 0, 0, 10, 6, 6)).toBe('');
  });

  it('gota: contorno fechado dentro da caixa, ponta no topo; o enchimento fica abaixo do nível', () => {
    const outline = dropOutline(10, 0, 20, 26, 0.55, 12);
    expect(outline[0]).toEqual({ x: 20, y: 0 });
    for (const point of outline) {
      expect(point.x).toBeGreaterThanOrEqual(10 - 1e-9);
      expect(point.x).toBeLessThanOrEqual(30 + 1e-9);
      expect(point.y).toBeGreaterThanOrEqual(0);
      expect(point.y).toBeLessThanOrEqual(26 + 1e-9);
    }
    const half = clipBelow(outline, 13);
    expect(half.length).toBeGreaterThan(2);
    for (const point of half) expect(point.y).toBeGreaterThanOrEqual(13 - 1e-9);
    expect(clipBelow(outline, 30)).toEqual([]);
    expect(clipBelow(outline, -1)).toHaveLength(outline.length);
    expect(polygon(half)).toMatch(/^M.*Z$/);
    expect(polygon([])).toBe('');
  });
});
