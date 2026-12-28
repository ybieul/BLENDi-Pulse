// CP-N4.1 — Geometria dos gráficos (pura, sem React). Cada função devolve um
// trecho de `d` do SVG: juntar centenas de células num só <Path> por cor é o
// que mantém a tela leve (o relógio tem 168 células e no máximo 9 <Path>).

const FULL_TURN = 2 * Math.PI;
const QUARTER_TURN = Math.PI / 2;
/** Casas do SVG: meio centésimo de ponto não se vê e o texto do path encolhe. */
const COORDINATE_DECIMALS = 2;

function n(value: number): string {
  return String(Number(value.toFixed(COORDINATE_DECIMALS)));
}

export interface ColumnLayout {
  /** Largura de cada coluna (barra + respiro). */
  slot: number;
  /** Largura do desenho dentro da coluna. */
  mark: number;
  /** Esquerda do desenho da coluna `index`. */
  x: (index: number) => number;
  center: (index: number) => number;
}

export function columnLayout(
  count: number,
  width: number,
  { gapRatio, minWidth, maxWidth }: { gapRatio: number; minWidth: number; maxWidth: number },
): ColumnLayout {
  const slot = count > 0 ? width / count : 0;
  const mark = Math.min(maxWidth, Math.max(Math.min(minWidth, slot), slot * (1 - gapRatio)));
  const center = (index: number) => slot * index + slot / 2;
  return { slot, mark, center, x: index => center(index) - mark / 2 };
}

/** Coluna sob o toque (fora da área, a mais próxima); null sem colunas. */
export function columnAt(x: number, count: number, width: number): number | null {
  if (count <= 0 || width <= 0 || !Number.isFinite(x)) return null;
  return Math.min(count - 1, Math.max(0, Math.floor((x / width) * count)));
}

/** `ticks` posições espalhadas de 0 a count − 1, com as duas pontas. */
export function spreadIndexes(count: number, ticks: number): number[] {
  if (count <= 0 || ticks <= 0) return [];
  if (count === 1 || ticks === 1) return [count - 1];
  const total = Math.min(count, ticks);
  return Array.from({ length: total }, (_, i) => Math.round((i * (count - 1)) / (total - 1)));
}

/** Retângulo de cantos arredondados; `bottom` deixa a base reta (barra). */
export function roundedRect(x: number, y: number, width: number, height: number, radius: number, flatBottom = false): string {
  if (width <= 0 || height <= 0) return '';
  const r = Math.min(radius, width / 2, flatBottom ? height : height / 2);
  const bottom = flatBottom ? 0 : r;
  const right = x + width;
  const base = y + height;
  return [
    `M${n(x)} ${n(y + r)}`,
    `Q${n(x)} ${n(y)} ${n(x + r)} ${n(y)}`,
    `L${n(right - r)} ${n(y)}`,
    `Q${n(right)} ${n(y)} ${n(right)} ${n(y + r)}`,
    `L${n(right)} ${n(base - bottom)}`,
    `Q${n(right)} ${n(base)} ${n(right - bottom)} ${n(base)}`,
    `L${n(x + bottom)} ${n(base)}`,
    `Q${n(x)} ${n(base)} ${n(x)} ${n(base - bottom)}`,
    'Z',
  ].join('');
}

export function circle(cx: number, cy: number, radius: number): string {
  if (radius <= 0) return '';
  const r = n(radius);
  const d = n(radius * 2);
  return `M${n(cx - radius)} ${n(cy)}a${r} ${r} 0 1 0 ${d} 0a${r} ${r} 0 1 0 -${d} 0Z`;
}

/** Pedaço de anel de `start` a `end` (frações da volta; 0 = topo, sentido horário). */
export function ringSector(cx: number, cy: number, inner: number, outer: number, start: number, end: number): string {
  const point = (radius: number, fraction: number) => {
    const angle = fraction * FULL_TURN - QUARTER_TURN;
    return `${n(cx + radius * Math.cos(angle))} ${n(cy + radius * Math.sin(angle))}`;
  };
  const large = end - start > 1 / 2 ? 1 : 0;
  return [
    `M${point(outer, start)}`,
    `A${n(outer)} ${n(outer)} 0 ${large} 1 ${point(outer, end)}`,
    `L${point(inner, end)}`,
    `A${n(inner)} ${n(inner)} 0 ${large} 0 ${point(inner, start)}`,
    'Z',
  ].join('');
}

/** Ponto do círculo na fração da volta (rótulos do relógio). */
export function pointOnCircle(cx: number, cy: number, radius: number, fraction: number): { x: number; y: number } {
  const angle = fraction * FULL_TURN - QUARTER_TURN;
  return { x: cx + radius * Math.cos(angle), y: cy + radius * Math.sin(angle) };
}

/** Junta os trechos de cada grupo (cor/passo) num path só. */
export function groupPaths<K>(items: ReadonlyArray<{ group: K; d: string }>): Array<{ group: K; d: string }> {
  const groups = new Map<K, string[]>();
  for (const { group, d } of items) {
    if (d === '') continue;
    const list = groups.get(group);
    if (list) list.push(d);
    else groups.set(group, [d]);
  }
  return [...groups].map(([group, parts]) => ({ group, d: parts.join('') }));
}

// ─── CP-N4.2 ─────────────────────────────────────────────────────────────────

/** Metade esquerda de um círculo (dose em parte). */
export function halfCircle(cx: number, cy: number, radius: number): string {
  if (radius <= 0) return '';
  const r = n(radius);
  return `M${n(cx)} ${n(cy - radius)}A${r} ${r} 0 0 0 ${n(cx)} ${n(cy + radius)}Z`;
}

/** Cápsula (cantos todos redondos) apoiada em `bottom`, crescendo para cima. */
export function capsule(x: number, bottom: number, width: number, height: number): string {
  return roundedRect(x, bottom - height, width, height, width / 2);
}

/**
 * Fatia sob o toque numa rosca centrada em (cx, cy): o índice da fração que
 * contém o ângulo, só dentro do anel (com folga `slack`); null fora.
 */
export function sliceAt(
  x: number,
  y: number,
  geometry: { cx: number; cy: number; inner: number; outer: number; slack: number },
  fractions: readonly number[],
): number | null {
  const dx = x - geometry.cx;
  const dy = y - geometry.cy;
  const distance = Math.hypot(dx, dy);
  if (distance < geometry.inner - geometry.slack || distance > geometry.outer + geometry.slack) return null;
  const turn = (((Math.atan2(dy, dx) + QUARTER_TURN) / FULL_TURN) % 1 + 1) % 1;
  let start = 0;
  for (let index = 0; index < fractions.length; index += 1) {
    const end = start + (fractions[index] ?? 0);
    if (turn >= start && turn < end) return index;
    start = end;
  }
  return null;
}

/** Linhas e lado da célula de uma fila de pontos que quebra quando não cabe. */
export function wrapCells(
  count: number,
  width: number,
  { maxCell, minCell }: { maxCell: number; minCell: number },
): { cell: number; perRow: number; rows: number } {
  if (count <= 0 || width <= 0) return { cell: 0, perRow: 0, rows: 0 };
  const fit = width / count;
  if (fit >= minCell) return { cell: Math.min(maxCell, fit), perRow: count, rows: 1 };
  const perRow = Math.max(1, Math.floor(width / minCell));
  return { cell: width / perRow, perRow, rows: Math.ceil(count / perRow) };
}

// ─── CP-N4.4 ─────────────────────────────────────────────────────────────────

/**
 * Só a LINHA de um arco, de `start` a `end` (frações da volta; 0 = topo,
 * sentido horário), para traço com ponta redonda. Volta inteira = duas metades.
 */
export function arc(cx: number, cy: number, radius: number, start: number, end: number): string {
  if (radius <= 0 || end <= start) return '';
  if (end - start >= 1) return arc(cx, cy, radius, start, start + 1 / 2) + arc(cx, cy, radius, start + 1 / 2, start + 1 - Number.EPSILON);
  const from = pointOnCircle(cx, cy, radius, start);
  const to = pointOnCircle(cx, cy, radius, end);
  const large = end - start > 1 / 2 ? 1 : 0;
  return `M${n(from.x)} ${n(from.y)}A${n(radius)} ${n(radius)} 0 ${large} 1 ${n(to.x)} ${n(to.y)}`;
}

/**
 * Início e fim de cada parte de um anel de `count` partes com respiro
 * `gapTurn` entre elas. A ponta redonda passa do fim em meia espessura: a
 * conta já desconta, e o respiro que se vê é o pedido.
 */
export function ringSegments(count: number, radius: number, thickness: number, gapTurn: number): Array<[number, number]> {
  if (count <= 0 || radius <= 0) return [];
  const cap = thickness / 2 / (2 * Math.PI * radius);
  const step = 1 / count;
  const inset = Math.min(step / 2, gapTurn / 2 + cap);
  return Array.from({ length: count }, (_, index) => [index * step + inset, (index + 1) * step - inset]);
}

/**
 * Retângulo com raios diferentes em cima e embaixo (partes de uma barra
 * empilhada: só as pontas de fora são redondas).
 */
export function stackedRect(x: number, y: number, width: number, height: number, top: number, bottom: number): string {
  if (width <= 0 || height <= 0) return '';
  const limit = Math.min(width / 2, top > 0 && bottom > 0 ? height / 2 : height);
  const t = Math.min(top, limit);
  const b = Math.min(bottom, limit);
  const right = x + width;
  const base = y + height;
  return [
    `M${n(x)} ${n(y + t)}`,
    `Q${n(x)} ${n(y)} ${n(x + t)} ${n(y)}`,
    `L${n(right - t)} ${n(y)}`,
    `Q${n(right)} ${n(y)} ${n(right)} ${n(y + t)}`,
    `L${n(right)} ${n(base - b)}`,
    `Q${n(right)} ${n(base)} ${n(right - b)} ${n(base)}`,
    `L${n(x + b)} ${n(base)}`,
    `Q${n(x)} ${n(base)} ${n(x)} ${n(base - b)}`,
    'Z',
  ].join('');
}

export interface StackPart<K> {
  key: K;
  top: number;
  height: number;
  /** Raio de cima / de baixo (só a parte de cima e a de baixo arredondam). */
  topRadius: number;
  bottomRadius: number;
}

/**
 * Partes de uma barra empilhada, de BAIXO para cima, apoiada em `bottom`.
 * Partes zeradas somem; entre as que ficam há `gap` de respiro (tirado de
 * cada parte, sem mudar a altura total).
 */
export function stackParts<K>(
  parts: ReadonlyArray<{ key: K; height: number }>,
  bottom: number,
  { gap, radius }: { gap: number; radius: number },
): Array<StackPart<K>> {
  const visible = parts.filter(part => part.height > 0);
  let cursor = bottom;
  return visible.map((part, index) => {
    const isFirst = index === 0;
    const isLast = index === visible.length - 1;
    const trim = (isFirst ? 0 : gap / 2) + (isLast ? 0 : gap / 2);
    const height = Math.max(0, part.height - trim);
    const base = cursor - (isFirst ? 0 : gap / 2);
    cursor -= part.height;
    return { key: part.key, top: base - height, height, topRadius: isLast ? radius : 0, bottomRadius: isFirst ? radius : 0 };
  });
}

export interface Point {
  x: number;
  y: number;
}

/**
 * Contorno de uma gota (ponta em cima, fundo redondo) dentro da caixa
 * (x, top, width, height), em pontos. `shoulder` = onde a curva encosta
 * na largura total (fração da altura); `samples` = pontos por trecho.
 */
export function dropOutline(x: number, top: number, width: number, height: number, shoulder: number, samples: number): Point[] {
  if (width <= 0 || height <= 0 || samples <= 0) return [];
  const radius = width / 2;
  const cx = x + radius;
  const cy = top + height - radius;
  const controlY = top + height * shoulder;
  const quad = (side: number, t: number): Point => {
    const u = 1 - t;
    return { x: u * u * cx + 2 * u * t * (cx + side * radius) + t * t * (cx + side * radius), y: u * u * top + 2 * u * t * controlY + t * t * cy };
  };
  const steps = Array.from({ length: samples + 1 }, (_, index) => index / samples);
  const right = steps.map(t => quad(1, t));
  const bottom = steps.slice(1).map(t => ({ x: cx + radius * Math.cos(t * Math.PI), y: cy + radius * Math.sin(t * Math.PI) }));
  const left = steps.slice(1, -1).map(t => quad(-1, 1 - t));
  return [...right, ...bottom, ...left];
}

/** A parte do polígono ABAIXO da linha `level` (y cresce para baixo). */
export function clipBelow(points: readonly Point[], level: number): Point[] {
  const out: Point[] = [];
  points.forEach((current, index) => {
    const previous = points[(index + points.length - 1) % points.length];
    if (!previous) return;
    const inside = current.y >= level;
    const wasInside = previous.y >= level;
    if (inside !== wasInside) {
      const t = (level - previous.y) / (current.y - previous.y);
      out.push({ x: previous.x + t * (current.x - previous.x), y: level });
    }
    if (inside) out.push(current);
  });
  return out;
}

export function polygon(points: readonly Point[]): string {
  if (points.length < 2) return '';
  return `${points.map((point, index) => `${index === 0 ? 'M' : 'L'}${n(point.x)} ${n(point.y)}`).join('')}Z`;
}
