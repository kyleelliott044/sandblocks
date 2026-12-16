'use client';

import React, { useMemo } from 'react';
import type { PixelArtSpec, PixelPrimitive, CourseDomain } from '@/db/schema';

const GRID_SIZE = 64;

// Color codes: 0 = transparent/white, 1 = charcoal (#0a0a0a), 2 = crimson (#dc2626), 3 = soft rose (#fca5a5)
type CellColor = 0 | 1 | 2 | 3;

function createGrid(): CellColor[][] {
  return Array.from({ length: GRID_SIZE }, () =>
    Array<CellColor>(GRID_SIZE).fill(0)
  );
}

function setPixel(grid: CellColor[][], x: number, y: number, c: CellColor) {
  const xi = Math.round(x);
  const yi = Math.round(y);
  if (xi >= 0 && xi < GRID_SIZE && yi >= 0 && yi < GRID_SIZE) {
    grid[yi][xi] = c;
  }
}

function drawLine(
  grid: CellColor[][],
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  c: CellColor,
  thick = false,
  dashed = false
) {
  let xi0 = Math.round(x0);
  let yi0 = Math.round(y0);
  const xi1 = Math.round(x1);
  const yi1 = Math.round(y1);

  const dx = Math.abs(xi1 - xi0);
  const dy = Math.abs(yi1 - yi0);
  const sx = xi0 < xi1 ? 1 : -1;
  const sy = yi0 < yi1 ? 1 : -1;
  let err = dx - dy;
  let step = 0;

  while (true) {
    if (!dashed || Math.floor(step / 2) % 2 === 0) {
      setPixel(grid, xi0, yi0, c);
      if (thick) {
        setPixel(grid, xi0 + 1, yi0, c);
        setPixel(grid, xi0, yi0 + 1, c);
      }
    }
    step++;
    if (xi0 === xi1 && yi0 === yi1) break;
    const e2 = 2 * err;
    if (e2 > -dy) {
      err -= dy;
      xi0 += sx;
    }
    if (e2 < dx) {
      err += dx;
      yi0 += sy;
    }
  }
}

function drawArrow(
  grid: CellColor[][],
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  c: CellColor
) {
  drawLine(grid, x0, y0, x1, y1, c, true, false);
  const angle = Math.atan2(y1 - y0, x1 - x0);
  const headLen = 5;
  const a1 = angle + Math.PI * 0.8;
  const a2 = angle - Math.PI * 0.8;
  drawLine(
    grid,
    x1,
    y1,
    x1 + headLen * Math.cos(a1),
    y1 + headLen * Math.sin(a1),
    c,
    false
  );
  drawLine(
    grid,
    x1,
    y1,
    x1 + headLen * Math.cos(a2),
    y1 + headLen * Math.sin(a2),
    c,
    false
  );
}

function drawRect(
  grid: CellColor[][],
  x: number,
  y: number,
  w: number,
  h: number,
  c: CellColor
) {
  const xStart = Math.max(0, Math.round(x));
  const yStart = Math.max(0, Math.round(y));
  const xEnd = Math.min(GRID_SIZE - 1, Math.round(x + w - 1));
  const yEnd = Math.min(GRID_SIZE - 1, Math.round(y + h - 1));

  for (let py = yStart; py <= yEnd; py++) {
    for (let px = xStart; px <= xEnd; px++) {
      grid[py][px] = c;
    }
  }
}

function drawCircle(
  grid: CellColor[][],
  cx: number,
  cy: number,
  r: number,
  fill: boolean,
  c: CellColor
) {
  const r2 = r * r;
  const innerR2 = Math.max(0, (r - 1.5) * (r - 1.5));
  for (let py = Math.floor(cy - r - 1); py <= Math.ceil(cy + r + 1); py++) {
    for (let px = Math.floor(cx - r - 1); px <= Math.ceil(cx + r + 1); px++) {
      const d2 = (px - cx) * (px - cx) + (py - cy) * (py - cy);
      if (fill ? d2 <= r2 : d2 <= r2 && d2 >= innerR2) {
        setPixel(grid, px, py, c);
      }
    }
  }
}

function rasterizePrimitives(primitives: PixelPrimitive[]): CellColor[][] {
  const grid = createGrid();

  for (const p of primitives) {
    const color: CellColor = ('c' in p && p.c ? p.c : 2) as CellColor;

    if (p.op === 'axes') {
      const ox = p.ox ?? 8;
      const oy = p.oy ?? 55;
      drawLine(grid, ox, 4, ox, 60, 1);
      drawLine(grid, 4, oy, 60, oy, 1);
      setPixel(grid, ox - 1, 5, 1);
      setPixel(grid, ox + 1, 5, 1);
      setPixel(grid, 59, oy - 1, 1);
      setPixel(grid, 59, oy + 1, 1);
    } else if (p.op === 'rect') {
      drawRect(grid, p.x, p.y, p.w, p.h, color);
    } else if (p.op === 'line') {
      drawLine(grid, p.x1, p.y1, p.x2, p.y2, color, true);
    } else if (p.op === 'circle') {
      drawCircle(grid, p.cx, p.cy, p.r, Boolean(p.fill), color);
    } else if (p.op === 'dot') {
      drawCircle(grid, p.x, p.y, p.r ?? 2, true, color);
    } else if (p.op === 'bars' && Array.isArray(p.values) && p.values.length > 0) {
      const vals = p.values.slice(0, 10);
      const maxVal = Math.max(1, ...vals.map((v) => Math.abs(v)));
      const slotW = Math.max(3, Math.floor(46 / vals.length));
      const barW = Math.max(2, slotW - 2);
      const baseline = 54;
      drawLine(grid, 7, baseline, 57, baseline, 1);
      vals.forEach((v, idx) => {
        const h = Math.max(2, Math.round((Math.abs(v) / maxVal) * 42));
        const bx = 10 + idx * slotW;
        if (v >= 0) {
          drawRect(grid, bx, baseline - h, barW, h, color);
        } else {
          drawRect(grid, bx, baseline + 1, barW, Math.min(8, h), 1);
        }
      });
    } else if (p.op === 'curve' && Array.isArray(p.points) && p.points.length >= 2) {
      for (let i = 0; i < p.points.length - 1; i++) {
        const [x0, y0] = p.points[i];
        const [x1, y1] = p.points[i + 1];
        if (p.fillUnder) {
          const steps = Math.max(1, Math.abs(Math.round(x1 - x0)));
          for (let s = 0; s <= steps; s++) {
            const t = s / steps;
            const px = Math.round(x0 + (x1 - x0) * t);
            const py = Math.round(y0 + (y1 - y0) * t);
            if (py < 55) {
              drawRect(grid, px, py, 1, 55 - py, 3);
            }
          }
        }
        drawLine(grid, x0, y0, x1, y1, color, true);
      }
    }
  }

  return grid;
}

function hashSeed(text: string): number {
  let hash = 0;
  for (let i = 0; i < text.length; i++) {
    hash = (hash * 31 + text.charCodeAt(i)) >>> 0;
  }
  return hash;
}

function isSubstantiveSpec(spec?: PixelArtSpec): spec is PixelArtSpec {
  if (!spec || !Array.isArray(spec.primitives) || spec.primitives.length === 0) {
    return false;
  }
  const drawablePrimitives = spec.primitives.filter((p) => p.op !== 'axes');
  if (drawablePrimitives.length === 0) return false;
  if (drawablePrimitives.length === 1 && drawablePrimitives[0].op === 'dot') {
    return false;
  }
  return true;
}

type ProceduralPreset = {
  caption: string;
  render: () => CellColor[][];
};

function makePreset(
  caption: string,
  drawFn: (grid: CellColor[][]) => void
): ProceduralPreset {
  return {
    caption,
    render: () => {
      const g = createGrid();
      drawFn(g);
      return g;
    },
  };
}

const ECON_PRESETS: Record<string, ProceduralPreset> = {
  gdp_deflator: makePreset('NOMINAL VS REAL', (g) => {
    drawLine(g, 8, 4, 8, 56, 1);
    drawLine(g, 6, 54, 58, 54, 1);
    drawRect(g, 13, 12, 10, 42, 1);
    drawRect(g, 27, 25, 10, 29, 3);
    drawRect(g, 41, 21, 10, 33, 2);
    drawLine(g, 13, 21, 51, 21, 2, false, true);
  }),
  value_added: makePreset('VALUE ADDED', (g) => {
    drawLine(g, 8, 4, 8, 56, 1);
    drawLine(g, 6, 54, 58, 54, 1);
    drawRect(g, 12, 38, 10, 16, 3);
    drawArrow(g, 22, 46, 27, 38, 1);
    drawRect(g, 27, 38, 10, 16, 3);
    drawRect(g, 27, 22, 10, 16, 2);
    drawArrow(g, 37, 30, 42, 22, 1);
    drawRect(g, 42, 22, 10, 32, 1);
  }),
  equilibrium_shift: makePreset('EQUILIBRIUM SHIFT', (g) => {
    drawLine(g, 9, 4, 9, 56, 1);
    drawLine(g, 6, 54, 58, 54, 1);
    drawLine(g, 13, 14, 51, 48, 1, true);
    drawLine(g, 13, 48, 44, 14, 3, true);
    drawLine(g, 22, 50, 53, 16, 2, true);
    drawArrow(g, 26, 34, 34, 34, 2);
    drawCircle(g, 37, 34, 2.5, true, 2);
  }),
  price_control: makePreset('PRICE CEILING', (g) => {
    drawLine(g, 9, 4, 9, 56, 1);
    drawLine(g, 6, 54, 58, 54, 1);
    drawLine(g, 13, 13, 52, 50, 1, true);
    drawLine(g, 13, 50, 52, 13, 1, true);
    // Binding ceiling below equilibrium
    drawLine(g, 9, 40, 55, 40, 2, true);
    drawRect(g, 22, 40, 20, 4, 3);
    drawCircle(g, 22, 40, 2, true, 2);
    drawCircle(g, 42, 40, 2, true, 2);
  }),
  ppf_frontier: makePreset('PPF FRONTIER', (g) => {
    drawLine(g, 9, 4, 9, 56, 1);
    drawLine(g, 6, 54, 58, 54, 1);
    const pts = [
      [10, 12],
      [24, 15],
      [37, 23],
      [46, 36],
      [51, 53],
    ];
    for (let i = 0; i < pts.length - 1; i++) {
      drawLine(g, pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], 2, true);
    }
    drawLine(g, 9, 23, 37, 23, 3, false, true);
    drawLine(g, 37, 23, 37, 54, 3, false, true);
    drawCircle(g, 37, 23, 2.5, true, 1);
    drawCircle(g, 22, 36, 2, true, 3);
  }),
  phillips_curve: makePreset('PHILLIPS CURVE', (g) => {
    drawLine(g, 9, 4, 9, 56, 1);
    drawLine(g, 6, 54, 58, 54, 1);
    drawLine(g, 34, 8, 34, 54, 1, false, true);
    const pts = [
      [14, 12],
      [21, 26],
      [30, 38],
      [42, 45],
      [54, 49],
    ];
    for (let i = 0; i < pts.length - 1; i++) {
      drawLine(g, pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], 2, true);
    }
    drawCircle(g, 34, 41, 2.5, true, 2);
  }),
  welfare_wedge: makePreset('SURPLUS & DWL', (g) => {
    drawLine(g, 9, 4, 9, 56, 1);
    drawLine(g, 6, 54, 58, 54, 1);
    drawLine(g, 13, 12, 53, 50, 1, true);
    drawLine(g, 13, 50, 53, 12, 1, true);
    drawRect(g, 24, 23, 9, 16, 2);
    drawRect(g, 10, 23, 14, 8, 3);
  }),
};

const MATH_PRESETS: Record<string, ProceduralPreset> = {
  convergence: makePreset('EPSILON BAND', (g) => {
    drawLine(g, 8, 4, 8, 56, 1);
    drawLine(g, 6, 54, 58, 54, 1);
    drawRect(g, 9, 20, 48, 12, 3);
    drawLine(g, 9, 26, 56, 26, 1, false, true);
    drawCircle(g, 14, 10, 2, true, 2);
    drawCircle(g, 22, 43, 2, true, 2);
    drawCircle(g, 30, 17, 2, true, 2);
    drawCircle(g, 38, 29, 2, true, 2);
    drawCircle(g, 46, 24, 2, true, 2);
    drawCircle(g, 53, 26, 2, true, 2);
  }),
  riemann: makePreset('RIEMANN SUM', (g) => {
    drawLine(g, 8, 4, 8, 56, 1);
    drawLine(g, 6, 54, 58, 54, 1);
    drawRect(g, 12, 42, 7, 12, 3);
    drawRect(g, 20, 34, 7, 20, 3);
    drawRect(g, 28, 24, 7, 30, 3);
    drawRect(g, 36, 16, 7, 38, 3);
    drawRect(g, 44, 10, 7, 44, 3);
    const pts = [
      [10, 46],
      [22, 36],
      [34, 24],
      [46, 12],
      [54, 7],
    ];
    for (let i = 0; i < pts.length - 1; i++) {
      drawLine(g, pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], 2, true);
    }
  }),
  projection: makePreset('ORTHO PROJECTION', (g) => {
    drawLine(g, 10, 6, 10, 56, 1);
    drawLine(g, 6, 52, 58, 52, 1);
    drawArrow(g, 10, 52, 53, 40, 1);
    drawArrow(g, 10, 52, 36, 14, 2);
    drawLine(g, 36, 14, 42, 43, 3, false, true);
    drawCircle(g, 42, 43, 2.5, true, 2);
  }),
  eigen_ellipse: makePreset('EIGEN-BASIS', (g) => {
    drawLine(g, 32, 4, 32, 60, 1);
    drawLine(g, 4, 32, 60, 32, 1);
    drawCircle(g, 32, 32, 19, false, 3);
    drawArrow(g, 32, 32, 49, 17, 2);
    drawArrow(g, 32, 32, 19, 21, 1);
  }),
  tangent_slope: makePreset('TANGENT & SECANT', (g) => {
    drawLine(g, 8, 4, 8, 56, 1);
    drawLine(g, 6, 54, 58, 54, 1);
    const pts = [
      [12, 48],
      [22, 44],
      [32, 34],
      [42, 20],
      [50, 8],
    ];
    for (let i = 0; i < pts.length - 1; i++) {
      drawLine(g, pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], 1, true);
    }
    drawLine(g, 18, 52, 48, 12, 2, true);
    drawCircle(g, 32, 34, 2.5, true, 2);
  }),
  discontinuity: makePreset('JUMP LIMIT', (g) => {
    drawLine(g, 8, 4, 8, 56, 1);
    drawLine(g, 6, 54, 58, 54, 1);
    drawLine(g, 32, 8, 32, 54, 3, false, true);
    drawLine(g, 11, 42, 30, 34, 1, true);
    drawCircle(g, 32, 33, 2.5, false, 1);
    drawLine(g, 32, 18, 54, 12, 2, true);
    drawCircle(g, 32, 18, 2.5, true, 2);
  }),
};

const FINANCE_PRESETS: Record<string, ProceduralPreset> = {
  cash_flows: makePreset('BOND CASH FLOWS', (g) => {
    drawLine(g, 7, 54, 57, 54, 1);
    [12, 12, 12, 12, 44].forEach((h, idx) => {
      drawRect(g, 11 + idx * 9, 54 - h, 6, h, idx === 4 ? 2 : 3);
    });
    drawArrow(g, 12, 20, 48, 10, 1);
  }),
  option_payoff: makePreset('OPTION PAYOFF', (g) => {
    drawLine(g, 9, 4, 9, 58, 1);
    drawLine(g, 6, 44, 58, 44, 1);
    drawLine(g, 10, 49, 32, 49, 1, true);
    drawLine(g, 32, 49, 54, 14, 2, true);
    drawLine(g, 32, 14, 32, 54, 3, false, true);
    drawCircle(g, 32, 49, 2.5, true, 2);
  }),
  convexity: makePreset('CONVEXITY ARC', (g) => {
    drawLine(g, 9, 4, 9, 56, 1);
    drawLine(g, 6, 54, 58, 54, 1);
    const pts = [
      [13, 12],
      [21, 27],
      [32, 38],
      [44, 45],
      [55, 49],
    ];
    for (let i = 0; i < pts.length - 1; i++) {
      drawLine(g, pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], 2, true);
    }
    drawLine(g, 15, 21, 50, 53, 1, false, true);
    drawCircle(g, 32, 38, 2.5, true, 2);
  }),
  frontier: makePreset('EFFICIENT FRONTIER', (g) => {
    drawLine(g, 9, 4, 9, 56, 1);
    drawLine(g, 6, 54, 58, 54, 1);
    const pts = [
      [24, 46],
      [18, 36],
      [22, 24],
      [34, 15],
      [52, 10],
    ];
    for (let i = 0; i < pts.length - 1; i++) {
      drawLine(g, pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], 2, true);
    }
    drawCircle(g, 30, 34, 2, true, 3);
    drawCircle(g, 39, 27, 2, true, 3);
    drawCircle(g, 34, 15, 2.5, true, 1);
  }),
};

const MISC_PRESETS: ProceduralPreset[] = [
  makePreset('CONCEPT TREE', (g) => {
    drawRect(g, 24, 8, 16, 12, 2);
    drawLine(g, 32, 20, 16, 36, 1, true);
    drawLine(g, 32, 20, 48, 36, 1, true);
    drawRect(g, 8, 36, 16, 14, 1);
    drawRect(g, 40, 36, 16, 14, 3);
  }),
  makePreset('CAUSAL CHAIN', (g) => {
    drawRect(g, 5, 24, 13, 15, 1);
    drawArrow(g, 18, 31, 25, 31, 2);
    drawRect(g, 25, 24, 14, 15, 2);
    drawArrow(g, 39, 31, 46, 31, 2);
    drawRect(g, 46, 24, 13, 15, 1);
  }),
  makePreset('DECISION MATRIX', (g) => {
    drawLine(g, 32, 6, 32, 58, 1);
    drawLine(g, 6, 32, 58, 32, 1);
    drawRect(g, 36, 11, 17, 17, 2);
    drawRect(g, 11, 36, 17, 17, 3);
    drawCircle(g, 44, 19, 2.5, true, 1);
  }),
];

function buildContextualGrid(seedText: string, domain: CourseDomain): {
  caption: string;
  grid: CellColor[][];
} {
  const lower = seedText.toLowerCase();
  const hash = hashSeed(seedText);

  if (domain === 'econ') {
    if (/\b(deflator|nominal|real gdp|cpi|inflation|price index)\b/.test(lower)) {
      const p = ECON_PRESETS.gdp_deflator;
      return { caption: p.caption, grid: p.render() };
    }
    if (/\b(value added|intermediate|final good|farmer|tailor|stages)\b/.test(lower)) {
      const p = ECON_PRESETS.value_added;
      return { caption: p.caption, grid: p.render() };
    }
    if (/\b(ceiling|floor|shortage|surplus|binding|minimum wage|rent control)\b/.test(lower)) {
      const p = ECON_PRESETS.price_control;
      return { caption: p.caption, grid: p.render() };
    }
    if (/\b(phillips|unemployment|nairu|stagflation)\b/.test(lower)) {
      const p = ECON_PRESETS.phillips_curve;
      return { caption: p.caption, grid: p.render() };
    }
    if (/\b(ppf|production possibilities|opportunity cost|frontier)\b/.test(lower)) {
      const p = ECON_PRESETS.ppf_frontier;
      return { caption: p.caption, grid: p.render() };
    }
    if (/\b(tax|subsidy|deadweight|welfare|tariff|quota)\b/.test(lower)) {
      const p = ECON_PRESETS.welfare_wedge;
      return { caption: p.caption, grid: p.render() };
    }
    const list = Object.values(ECON_PRESETS);
    const picked = list[hash % list.length];
    return { caption: picked.caption, grid: picked.render() };
  }

  if (domain === 'math') {
    if (/\b(epsilon|delta|converg|sequence|cauchy|neighborhood)\b/.test(lower)) {
      const p = MATH_PRESETS.convergence;
      return { caption: p.caption, grid: p.render() };
    }
    if (/\b(discontin|jump|removable|piecewise|one-sided)\b/.test(lower)) {
      const p = MATH_PRESETS.discontinuity;
      return { caption: p.caption, grid: p.render() };
    }
    if (/\b(integral|riemann|partition|area|upper|lower)\b/.test(lower)) {
      const p = MATH_PRESETS.riemann;
      return { caption: p.caption, grid: p.render() };
    }
    if (/\b(project|orthogonal|inner product|gram|subspace|span|dot product)\b/.test(lower)) {
      const p = MATH_PRESETS.projection;
      return { caption: p.caption, grid: p.render() };
    }
    if (/\b(eigen|diagonaliz|matrix|symmetric|spectral|determinant)\b/.test(lower)) {
      const p = MATH_PRESETS.eigen_ellipse;
      return { caption: p.caption, grid: p.render() };
    }
    if (/\b(derivative|tangent|slope|differentiab|mean value)\b/.test(lower)) {
      const p = MATH_PRESETS.tangent_slope;
      return { caption: p.caption, grid: p.render() };
    }
    const list = Object.values(MATH_PRESETS);
    const picked = list[hash % list.length];
    return { caption: picked.caption, grid: picked.render() };
  }

  if (domain === 'finance') {
    if (/\b(option|call|put|strike|payoff|black-scholes|hedge)\b/.test(lower)) {
      const p = FINANCE_PRESETS.option_payoff;
      return { caption: p.caption, grid: p.render() };
    }
    if (/\b(convexity|duration|bond price|yield change)\b/.test(lower)) {
      const p = FINANCE_PRESETS.convexity;
      return { caption: p.caption, grid: p.render() };
    }
    if (/\b(portfolio|frontier|sharpe|variance|diversif|capm|beta)\b/.test(lower)) {
      const p = FINANCE_PRESETS.frontier;
      return { caption: p.caption, grid: p.render() };
    }
    const list = Object.values(FINANCE_PRESETS);
    const picked = list[hash % list.length];
    return { caption: picked.caption, grid: picked.render() };
  }

  const picked = MISC_PRESETS[hash % MISC_PRESETS.length];
  return { caption: picked.caption, grid: picked.render() };
}

export default function PixelArtCanvas({
  spec,
  seedText = '',
  domain = 'misc',
}: {
  spec?: PixelArtSpec;
  seedText?: string;
  domain?: CourseDomain;
}) {
  const { caption, grid } = useMemo(() => {
    if (isSubstantiveSpec(spec)) {
      return {
        caption: spec.caption || 'DIAGRAM',
        grid: rasterizePrimitives(spec.primitives),
      };
    }
    return buildContextualGrid(seedText, domain);
  }, [spec, seedText, domain]);

  return (
    <div className="flex w-[148px] shrink-0 flex-col items-center rounded-xl border-2 border-neutral-900 bg-white p-2.5 shadow-[3px_3px_0px_#dc2626] sm:w-[164px]">
      <div className="mb-1.5 flex w-full items-center justify-between gap-1 border-b border-neutral-200 pb-1 text-[8px] font-black uppercase tracking-wider text-neutral-500">
        <span className="flex shrink-0 items-center gap-1">
          <span className="inline-block h-1.5 w-1.5 bg-red-600" />
          64×64
        </span>
        <span className="min-w-0 truncate text-right text-neutral-800">
          {caption}
        </span>
      </div>

      <svg
        viewBox={`0 0 ${GRID_SIZE} ${GRID_SIZE}`}
        shapeRendering="crispEdges"
        className="h-32 w-32 border border-neutral-200 bg-neutral-50/70 sm:h-36 sm:w-36"
        aria-label={caption}
      >
        <defs>
          <pattern id="pixelSubgrid" width="8" height="8" patternUnits="userSpaceOnUse">
            <path
              d="M 8 0 L 0 0 0 8"
              fill="none"
              stroke="rgba(10,10,10,0.05)"
              strokeWidth="0.35"
            />
          </pattern>
        </defs>
        <rect width={GRID_SIZE} height={GRID_SIZE} fill="url(#pixelSubgrid)" />

        {grid.map((row, y) =>
          row.map((cell, x) => {
            if (cell === 0) return null;
            const fill =
              cell === 1 ? '#0a0a0a' : cell === 2 ? '#dc2626' : '#fca5a5';
            return (
              <rect
                key={`${x}-${y}`}
                x={x}
                y={y}
                width={1}
                height={1}
                fill={fill}
              />
            );
          })
        )}
      </svg>
    </div>
  );
}
