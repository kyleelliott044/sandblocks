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

/** 3x5 Ultra-Crisp Pixel Bitmap Font for Axis & Diagram Micro-Labels */
const PIXEL_FONT_3X5: Record<string, string[]> = {
  A: ['010', '101', '111', '101', '101'],
  B: ['110', '101', '110', '101', '110'],
  C: ['011', '100', '100', '100', '011'],
  D: ['110', '101', '101', '101', '110'],
  E: ['111', '100', '110', '100', '111'],
  F: ['111', '100', '110', '100', '100'],
  G: ['011', '100', '101', '101', '011'],
  H: ['101', '101', '111', '101', '101'],
  I: ['111', '010', '010', '010', '111'],
  K: ['101', '101', '110', '101', '101'],
  L: ['100', '100', '100', '100', '111'],
  M: ['101', '111', '111', '101', '101'],
  N: ['101', '111', '111', '101', '101'],
  O: ['010', '101', '101', '101', '010'],
  P: ['110', '101', '110', '100', '100'],
  Q: ['010', '101', '101', '111', '011'],
  R: ['110', '101', '110', '101', '101'],
  S: ['011', '100', '010', '001', '110'],
  T: ['111', '010', '010', '010', '010'],
  U: ['101', '101', '101', '101', '111'],
  V: ['101', '101', '101', '101', '010'],
  W: ['101', '101', '111', '111', '101'],
  X: ['101', '101', '010', '101', '101'],
  Y: ['101', '101', '010', '010', '010'],
  Z: ['111', '001', '010', '100', '111'],
  '0': ['111', '101', '101', '101', '111'],
  '1': ['010', '110', '010', '010', '111'],
  '2': ['110', '001', '010', '100', '111'],
  '3': ['110', '001', '010', '001', '110'],
  '4': ['101', '101', '111', '001', '001'],
  '5': ['111', '100', '110', '001', '110'],
  '%': ['101', '001', '010', '100', '101'],
  '$': ['011', '110', '010', '011', '110'],
  '+': ['000', '010', '111', '010', '000'],
  '-': ['000', '000', '111', '000', '000'],
  'ε': ['011', '100', '010', '100', '011'],
  'Δ': ['010', '010', '101', '101', '111'],
  'λ': ['100', '010', '010', '101', '101'],
};

function drawPixelText(
  grid: CellColor[][],
  text: string,
  x: number,
  y: number,
  c: CellColor = 1
) {
  let cursorX = Math.round(x);
  const startY = Math.round(y);
  for (const ch of text) {
    const glyph = PIXEL_FONT_3X5[ch] || PIXEL_FONT_3X5[ch.toUpperCase()];
    if (!glyph) {
      cursorX += 3;
      continue;
    }
    for (let gy = 0; gy < 5; gy++) {
      for (let gx = 0; gx < 3; gx++) {
        if (glyph[gy][gx] === '1') {
          setPixel(grid, cursorX + gx, startY + gy, c);
        }
      }
    }
    cursorX += 4;
  }
}

/** #5 Visual Primitive A: Matrix / Pivot Grid */
function drawMatrixPrimitive(
  grid: CellColor[][],
  x: number,
  y: number,
  rows: number,
  cols: number,
  highlights: [number, number, CellColor][]
) {
  const cellW = Math.max(5, Math.floor(38 / Math.max(1, cols)));
  const cellH = Math.max(5, Math.floor(38 / Math.max(1, rows)));
  const totalW = cols * cellW;
  const totalH = rows * cellH;

  // Matrix brackets
  drawLine(grid, x - 3, y - 2, x - 3, y + totalH + 1, 1, true);
  drawLine(grid, x - 3, y - 2, x, y - 2, 1);
  drawLine(grid, x - 3, y + totalH + 1, x, y + totalH + 1, 1);

  drawLine(grid, x + totalW + 2, y - 2, x + totalW + 2, y + totalH + 1, 1, true);
  drawLine(grid, x + totalW - 1, y - 2, x + totalW + 2, y - 2, 1);
  drawLine(grid, x + totalW - 1, y + totalH + 1, x + totalW + 2, y + totalH + 1, 1);

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const cx = x + c * cellW + 1;
      const cy = y + r * cellH + 1;
      const hl = highlights.find(([hr, hc]) => hr === r && hc === c);
      drawRect(grid, cx, cy, cellW - 2, cellH - 2, hl ? hl[2] : 3);
    }
  }
}

/** #5 Visual Primitive B: Binary Decision / Probability Tree */
function drawTreePrimitive(
  grid: CellColor[][],
  highlightRightBranch: boolean
) {
  // Root node
  drawRect(grid, 6, 28, 7, 8, 1);
  // Mid nodes
  drawLine(grid, 13, 30, 27, 16, highlightRightBranch ? 1 : 2, true);
  drawLine(grid, 13, 34, 27, 48, highlightRightBranch ? 2 : 1, true);
  drawRect(grid, 27, 12, 7, 8, highlightRightBranch ? 1 : 2);
  drawRect(grid, 27, 44, 7, 8, highlightRightBranch ? 2 : 1);
  // Leaf nodes
  drawLine(grid, 34, 14, 48, 8, 1);
  drawLine(grid, 34, 18, 48, 24, 1);
  drawLine(grid, 34, 46, 48, 40, highlightRightBranch ? 2 : 1, highlightRightBranch);
  drawLine(grid, 34, 50, 48, 56, 1);

  drawRect(grid, 48, 5, 7, 6, 3);
  drawRect(grid, 48, 21, 7, 6, highlightRightBranch ? 3 : 2);
  drawRect(grid, 48, 37, 7, 6, highlightRightBranch ? 2 : 3);
  drawRect(grid, 48, 53, 7, 6, 3);
}

/** #5 Visual Primitive C: Shaded Area / Band Between Curves */
function drawBandPrimitive(
  grid: CellColor[][],
  upperPts: [number, number][],
  lowerPts: [number, number][],
  shadeColor: CellColor = 3
) {
  for (let i = 0; i < Math.min(upperPts.length, lowerPts.length) - 1; i++) {
    const [ux0, uy0] = upperPts[i];
    const [ux1, uy1] = upperPts[i + 1];
    const [lx0, ly0] = lowerPts[i];
    const [lx1, ly1] = lowerPts[i + 1];
    const steps = Math.max(1, Math.abs(Math.round(ux1 - ux0)));
    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      const px = Math.round(ux0 + (ux1 - ux0) * t);
      const topY = Math.round(uy0 + (uy1 - uy0) * t);
      const botY = Math.round(ly0 + (ly1 - ly0) * t);
      if (botY > topY) {
        drawRect(grid, px, topY, 1, botY - topY, shadeColor);
      }
    }
    drawLine(grid, ux0, uy0, ux1, uy1, 2, true);
    drawLine(grid, lx0, ly0, lx1, ly1, 1, true);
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

/** #2 Data-Driven Prompt Parser: Extracts numbers & directional cues directly from question text */
function extractPromptChartData(seedText: string) {
  const lower = seedText.toLowerCase();
  const rawNums = Array.from(seedText.matchAll(/\$?\b(\d+(?:,\d{3})*(?:\.\d+)?)\b/g))
    .map((m) => Number(m[1].replace(/,/g, '')))
    .filter((n) => !Number.isNaN(n) && n > 0 && n < 1_000_000_000);

  const shiftsLeft = /\b(decrease|decreases|fall|falls|drop|drops|leftward|shift left|contract|contraction|tighten|recession)\b/.test(
    lower
  );
  const isPut = /\b(put option|long put|short put)\b/.test(lower);
  const isShort = /\b(short call|short put|write a|seller of)\b/.test(lower);

  return { numbers: rawNums, shiftsLeft, isPut, isShort };
}

type SceneContext = {
  answered: boolean;
  isCorrect: boolean;
  numbers: number[];
  shiftsLeft: boolean;
  isPut: boolean;
  isShort: boolean;
};

type ReactivePreset = {
  caption: string;
  render: (ctx: SceneContext) => CellColor[][];
};

function makeReactivePreset(
  caption: string,
  drawFn: (grid: CellColor[][], ctx: SceneContext) => void
): ReactivePreset {
  return {
    caption,
    render: (ctx) => {
      const g = createGrid();
      drawFn(g, ctx);
      return g;
    },
  };
}

/** Creative Concrete & Domain-Specific Reactive Presets */
const CREATIVE_SCENES: Record<string, ReactivePreset> = {
  // 1. CENTRAL BANK / RESERVE VAULT (Fed, Monetary Policy, Reserve Ratio, Money Multiplier)
  central_bank: makeReactivePreset('RESERVE BANK', (g, ctx) => {
    // Classical pediment roof & columns
    drawLine(g, 8, 16, 32, 5, 1, true);
    drawLine(g, 32, 5, 56, 16, 1, true);
    drawRect(g, 10, 16, 44, 3, 1);
    drawPixelText(g, 'FED', 27, 10, 2);

    // 4 Bank pillars
    [13, 23, 37, 47].forEach((px) => {
      drawRect(gridOr(g), px, 19, 3, 18, 1);
    });
    drawRect(g, 9, 37, 46, 3, 1);

    // Vault reserve meter below foundation (expands/contracts when answered)
    drawRect(g, 11, 43, 18, 13, 3);
    drawPixelText(g, 'RES', 14, 47, 1);
    const loanWidth = ctx.answered ? (ctx.shiftsLeft ? 12 : 24) : 16;
    drawRect(g, 31, 43, loanWidth, 13, ctx.answered ? 2 : 1);
    if (ctx.answered) {
      drawArrow(g, 32, 40, ctx.shiftsLeft ? 28 : 54, 40, 2);
    }
  }),

  // 2. SMOKESTACK FACTORY (Production, Marginal Cost, Economies of Scale, Firm Output)
  factory: makeReactivePreset('FACTORY OUTPUT', (g, ctx) => {
    // Twin smokestacks & puffs
    drawRect(g, 11, 10, 4, 16, 1);
    drawRect(g, 19, 13, 4, 13, 1);
    drawCircle(g, 15, 6, 2, true, 3);
    drawCircle(g, 24, 8, 2.5, true, 2);

    // Sawtooth industrial roof & factory body
    drawLine(g, 8, 26, 18, 19, 1, true);
    drawLine(g, 18, 19, 18, 26, 1, true);
    drawLine(g, 18, 26, 28, 19, 1, true);
    drawLine(g, 28, 19, 28, 26, 1, true);
    drawRect(g, 8, 26, 22, 16, 1);
    drawRect(g, 12, 30, 5, 5, 3);
    drawRect(g, 20, 30, 5, 5, 3);

    // Marginal cost U-curve beside factory (reveals optimal q* when answered)
    drawLine(g, 34, 12, 34, 44, 1);
    drawLine(g, 33, 42, 58, 42, 1);
    const mcPts: [number, number][] = [
      [36, 26],
      [42, 35],
      [48, 32],
      [55, 16],
    ];
    for (let i = 0; i < mcPts.length - 1; i++) {
      drawLine(g, mcPts[i][0], mcPts[i][1], mcPts[i + 1][0], mcPts[i + 1][1], 2, true);
    }
    drawPixelText(g, 'MC', 49, 10, 2);
    if (ctx.answered) {
      drawLine(g, 48, 32, 48, 42, 2, false, true);
      drawCircle(g, 48, 32, 2.5, true, 2);
      drawPixelText(g, 'Q*', 45, 46, 2);
    }
  }),

  // 3. CONTAINER SHIP / TRADE PORT (Exports, Imports, Tariffs, Comparative Advantage)
  trade_ship: makeReactivePreset('TRADE & TARIFF', (g, ctx) => {
    // Stacked shipping containers
    drawRect(g, 16, 16, 10, 8, 2);
    drawRect(g, 27, 16, 10, 8, 3);
    drawRect(g, 16, 25, 10, 8, 1);
    drawRect(g, 27, 25, 10, 8, 2);
    // Bridge tower
    drawRect(g, 39, 13, 7, 20, 1);
    // Hull
    drawLine(g, 9, 34, 54, 34, 1, true);
    drawLine(g, 9, 34, 15, 44, 1, true);
    drawLine(g, 54, 34, 48, 44, 1, true);
    drawLine(g, 15, 44, 48, 44, 1, true);
    // Ocean waves
    drawLine(g, 6, 49, 58, 49, 3, true, true);
    drawPixelText(g, ctx.answered ? 'TAX' : 'NX', 24, 53, 2);
  }),

  // 4. FARM / GRAIN SILO (Diminishing Returns, Land, Agriculture, Value-Added)
  farm_silo: makeReactivePreset('DIMINISHING MP', (g, ctx) => {
    // Barn + Grain Silo
    drawCircle(g, 14, 15, 5, true, 2);
    drawRect(g, 9, 15, 10, 25, 3);
    drawLine(g, 20, 24, 28, 17, 1, true);
    drawLine(g, 28, 17, 36, 24, 1, true);
    drawRect(g, 21, 24, 14, 16, 1);

    // Concave diminishing marginal product curve
    drawLine(g, 40, 12, 40, 44, 1);
    drawLine(g, 38, 42, 60, 42, 1);
    const pts: [number, number][] = [
      [40, 42],
      [44, 26],
      [50, 18],
      [58, 15],
    ];
    for (let i = 0; i < pts.length - 1; i++) {
      drawLine(g, pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], 2, true);
    }
    drawPixelText(g, 'MP', 46, 8, 2);
    if (ctx.answered) {
      drawCircle(g, 50, 18, 2.5, true, 2);
    }
  }),

  // 5. HOURGLASS / TIME-VALUE OF MONEY (Discounting, Compounding, Present Value)
  time_value: makeReactivePreset('TIME VALUE PV', (g, ctx) => {
    drawRect(g, 10, 10, 22, 3, 1);
    drawRect(g, 10, 49, 22, 3, 1);
    drawLine(g, 12, 13, 21, 30, 1, true);
    drawLine(g, 30, 13, 21, 30, 1, true);
    drawLine(g, 21, 30, 12, 49, 1, true);
    drawLine(g, 21, 30, 30, 49, 1, true);
    // Sand inside
    drawRect(g, 16, 16, 10, 5, 3);
    drawLine(g, 21, 30, 21, 46, 2, false, true);
    drawRect(g, 14, 43, 14, 6, 2);

    // Compounding growth bars beside hourglass
    const bars = ctx.answered ? [10, 16, 25, 38] : [10, 15, 22, 30];
    bars.forEach((h, i) => {
      drawRect(g, 38 + i * 6, 51 - h, 4, h, i === 3 && ctx.answered ? 2 : 3);
    });
    drawPixelText(g, 'PV', 41, 6, 1);
  }),

  // 6. SCALE OF JUSTICE / PARETO EQUILIBRIUM (Welfare, Nash Equilibrium, Tradeoffs)
  equilibrium_scale: makeReactivePreset('BALANCE POINT', (g, ctx) => {
    drawRect(g, 22, 51, 20, 4, 1);
    drawRect(g, 31, 14, 3, 37, 1);
    const tilt = ctx.answered ? 0 : ctx.shiftsLeft ? -4 : 4;
    drawLine(g, 12, 20 + tilt, 52, 20 - tilt, 2, true);
    drawRect(g, 9, 24 + tilt, 10, 6, 3);
    drawRect(g, 45, 24 - tilt, 10, 6, ctx.answered ? 2 : 1);
    drawPixelText(g, ctx.answered ? 'EQ' : 'VS', 28, 6, 2);
  }),
};

function gridOr(g: CellColor[][]) {
  return g;
}

const ECON_PRESETS: Record<string, ReactivePreset> = {
  gdp_deflator: makeReactivePreset('NOMINAL VS REAL', (g, ctx) => {
    drawLine(g, 8, 6, 8, 52, 1);
    drawLine(g, 6, 50, 58, 50, 1);
    drawPixelText(g, 'GDP', 11, 4, 1);

    // Use data-driven ratio if 2 numbers exist in prompt (e.g. 1200 and 125)
    const [n1, n2] = ctx.numbers;
    const nomH = 36;
    const realRatio =
      n1 && n2 && n2 > 50 && n2 < 300
        ? Math.min(1.15, Math.max(0.45, 100 / n2))
        : 0.76;
    const realH = Math.round(nomH * realRatio);

    drawRect(g, 13, 50 - nomH, 11, nomH, 1);
    drawPixelText(g, 'NOM', 13, 53, 1);

    drawRect(g, 28, 26, 10, 24, 3);
    drawPixelText(g, 'DEF', 28, 53, 1);

    if (ctx.answered) {
      drawRect(g, 42, 50 - realH, 11, realH, 2);
      drawLine(g, 13, 50 - realH, 53, 50 - realH, 2, false, true);
      drawPixelText(g, 'REAL', 41, 53, 2);
    } else {
      drawRect(g, 42, 22, 11, 28, 3);
      drawPixelText(g, '?', 46, 32, 2);
    }
  }),
  value_added: makeReactivePreset('VALUE ADDED', (g, ctx) => {
    drawLine(g, 8, 6, 8, 52, 1);
    drawLine(g, 6, 50, 58, 50, 1);
    drawRect(g, 12, 34, 10, 16, 3);
    drawArrow(g, 22, 42, 27, 34, 1);
    drawRect(g, 27, 34, 10, 16, 3);
    drawRect(g, 27, 18, 10, 16, 2);
    if (ctx.answered) {
      drawArrow(g, 37, 26, 42, 18, 2);
      drawRect(g, 42, 18, 10, 32, 1);
      drawPixelText(g, 'SUM', 42, 53, 2);
    }
  }),
  equilibrium_shift: makeReactivePreset('MARKET SHIFT', (g, ctx) => {
    drawLine(g, 9, 6, 9, 52, 1);
    drawLine(g, 6, 50, 58, 50, 1);
    drawPixelText(g, 'P', 4, 6, 1);
    drawPixelText(g, 'Q', 55, 53, 1);

    // Demand curve
    drawLine(g, 13, 12, 51, 46, 1, true);
    // Initial Supply curve
    drawLine(g, 15, 45, 47, 13, ctx.answered ? 3 : 2, true);
    drawCircle(g, 31, 29, 2, true, 1);

    if (ctx.answered) {
      const dx = ctx.shiftsLeft ? -7 : 8;
      drawLine(g, 15 + dx, 45, 47 + dx, 13, 2, true);
      drawArrow(g, 31, 22, 31 + dx, 22, 2);
      const eqX = 31 + Math.round(dx / 2);
      const eqY = 29 + Math.round(dx / 2);
      drawCircle(g, eqX, eqY, 2.5, true, 2);
    }
  }),
  price_control: makeReactivePreset('PRICE CONTROL', (g, ctx) => {
    drawLine(g, 9, 6, 9, 52, 1);
    drawLine(g, 6, 50, 58, 50, 1);
    drawLine(g, 13, 12, 52, 48, 1, true);
    drawLine(g, 13, 48, 52, 12, 1, true);
    drawLine(g, 9, 38, 55, 38, 2, true);
    if (ctx.answered) {
      drawRect(g, 22, 38, 20, 4, 3);
      drawCircle(g, 22, 38, 2, true, 2);
      drawCircle(g, 42, 38, 2, true, 2);
      drawPixelText(g, 'GAP', 27, 44, 2);
    }
  }),
  ppf_frontier: makeReactivePreset('PPF FRONTIER', (g, ctx) => {
    drawLine(g, 9, 6, 9, 52, 1);
    drawLine(g, 6, 50, 58, 50, 1);
    const upper: [number, number][] = [
      [10, 11],
      [24, 14],
      [37, 22],
      [46, 35],
      [51, 50],
    ];
    const base: [number, number][] = [
      [10, 50],
      [24, 50],
      [37, 50],
      [46, 50],
      [51, 50],
    ];
    if (ctx.answered) {
      drawBandPrimitive(g, upper, base, 3);
    } else {
      for (let i = 0; i < upper.length - 1; i++) {
        drawLine(g, upper[i][0], upper[i][1], upper[i + 1][0], upper[i + 1][1], 2, true);
      }
    }
    drawCircle(g, 37, 22, 2.5, true, 1);
  }),
  welfare_wedge: makeReactivePreset('SURPLUS & DWL', (g, ctx) => {
    drawLine(g, 9, 6, 9, 52, 1);
    drawLine(g, 6, 50, 58, 50, 1);
    drawLine(g, 13, 12, 53, 48, 1, true);
    drawLine(g, 13, 48, 53, 12, 1, true);
    if (ctx.answered) {
      drawRect(g, 24, 22, 9, 16, 2);
      drawRect(g, 10, 22, 14, 8, 3);
      drawPixelText(g, 'DWL', 25, 42, 2);
    } else {
      drawLine(g, 24, 12, 24, 48, 2, false, true);
    }
  }),
};

const MATH_PRESETS: Record<string, ReactivePreset> = {
  convergence: makeReactivePreset('EPSILON BAND', (g, ctx) => {
    drawLine(g, 8, 6, 8, 52, 1);
    drawLine(g, 6, 50, 58, 50, 1);
    drawPixelText(g, 'ε', 3, 23, 2);
    drawRect(g, 9, 20, 48, 12, 3);
    drawLine(g, 9, 26, 56, 26, 1, false, true);
    drawCircle(g, 14, 10, 2, true, 2);
    drawCircle(g, 22, 42, 2, true, 2);
    drawCircle(g, 30, 17, 2, true, 2);
    drawCircle(g, 38, 29, 2, true, 2);
    drawCircle(g, 46, 24, 2, true, 2);
    drawCircle(g, 53, 26, 2, true, 2);
    if (ctx.answered) {
      drawLine(g, 34, 12, 34, 50, 2, true);
      drawPixelText(g, 'N', 33, 53, 2);
    }
  }),
  riemann: makeReactivePreset('AREA INTEGRAL', (g, ctx) => {
    drawLine(g, 8, 6, 8, 52, 1);
    drawLine(g, 6, 50, 58, 50, 1);
    const upper: [number, number][] = [
      [11, 43],
      [22, 34],
      [33, 23],
      [44, 13],
      [53, 8],
    ];
    const axis: [number, number][] = [
      [11, 50],
      [22, 50],
      [33, 50],
      [44, 50],
      [53, 50],
    ];
    if (ctx.answered) {
      drawBandPrimitive(g, upper, axis, 3);
    } else {
      drawRect(g, 12, 40, 8, 10, 3);
      drawRect(g, 22, 32, 8, 18, 3);
      drawRect(g, 32, 22, 8, 28, 3);
      drawRect(g, 42, 13, 8, 37, 3);
      for (let i = 0; i < upper.length - 1; i++) {
        drawLine(g, upper[i][0], upper[i][1], upper[i + 1][0], upper[i + 1][1], 2, true);
      }
    }
  }),
  projection: makeReactivePreset('ORTHO PROJ', (g, ctx) => {
    drawLine(g, 10, 6, 10, 52, 1);
    drawLine(g, 6, 48, 58, 48, 1);
    drawArrow(g, 10, 48, 53, 36, 1);
    drawArrow(g, 10, 48, 36, 12, 2);
    drawPixelText(g, 'U', 32, 7, 2);
    if (ctx.answered) {
      drawLine(g, 36, 12, 42, 39, 3, false, true);
      drawCircle(g, 42, 39, 2.5, true, 2);
      drawPixelText(g, 'PROJ', 38, 53, 2);
    }
  }),
  matrix_pivot: makeReactivePreset('MATRIX PIVOTS', (g, ctx) => {
    drawMatrixPrimitive(
      g,
      14,
      10,
      4,
      4,
      ctx.answered
        ? [
            [0, 0, 2],
            [1, 1, 2],
            [2, 2, 2],
            [3, 3, 2],
          ]
        : [
            [0, 0, 1],
            [1, 2, 1],
            [2, 1, 1],
          ]
    );
    drawPixelText(g, ctx.answered ? 'RREF' : 'MAT', 24, 53, 2);
  }),
  tangent_slope: makeReactivePreset('TANGENT LINE', (g, ctx) => {
    drawLine(g, 8, 6, 8, 52, 1);
    drawLine(g, 6, 50, 58, 50, 1);
    const pts = [
      [12, 45],
      [22, 41],
      [32, 31],
      [42, 18],
      [50, 8],
    ];
    for (let i = 0; i < pts.length - 1; i++) {
      drawLine(g, pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], 1, true);
    }
    drawCircle(g, 32, 31, 2.5, true, 2);
    if (ctx.answered) {
      drawLine(g, 18, 49, 48, 10, 2, true);
      drawPixelText(g, 'DY', 44, 24, 2);
    }
  }),
};

const FINANCE_PRESETS: Record<string, ReactivePreset> = {
  cash_flows: makeReactivePreset('BOND COUPONS', (g, ctx) => {
    drawLine(g, 7, 50, 57, 50, 1);
    [12, 12, 12, 12, 40].forEach((h, idx) => {
      drawRect(g, 11 + idx * 9, 50 - h, 6, h, idx === 4 ? 2 : 3);
    });
    if (ctx.answered) {
      drawArrow(g, 48, 12, 14, 24, 1);
      drawPixelText(g, 'NPV', 12, 12, 2);
    }
  }),
  option_payoff: makeReactivePreset('OPTION PAYOFF', (g, ctx) => {
    drawLine(g, 9, 6, 9, 54, 1);
    drawLine(g, 6, 40, 58, 40, 1);
    drawPixelText(g, 'K', 30, 53, 1);
    if (ctx.isPut) {
      drawLine(g, 10, 14, 32, 45, 2, true);
      drawLine(g, 32, 45, 54, 45, 1, true);
    } else {
      drawLine(g, 10, 45, 32, 45, 1, true);
      drawLine(g, 32, 45, 54, 14, 2, true);
    }
    if (ctx.answered) {
      drawLine(g, 32, 10, 32, 50, 3, false, true);
      drawCircle(g, 32, 45, 2.5, true, 2);
    }
  }),
  convexity: makeReactivePreset('CONVEXITY', (g, ctx) => {
    drawLine(g, 9, 6, 9, 52, 1);
    drawLine(g, 6, 50, 58, 50, 1);
    const pts = [
      [13, 11],
      [21, 25],
      [32, 36],
      [44, 43],
      [55, 47],
    ];
    for (let i = 0; i < pts.length - 1; i++) {
      drawLine(g, pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], 2, true);
    }
    if (ctx.answered) {
      drawLine(g, 15, 20, 50, 50, 1, false, true);
      drawPixelText(g, 'DUR', 38, 22, 1);
    }
    drawCircle(g, 32, 36, 2.5, true, 2);
  }),
  decision_tree: makeReactivePreset('BINOMIAL TREE', (g, ctx) => {
    drawTreePrimitive(g, ctx.answered && !ctx.shiftsLeft);
    drawPixelText(g, 'U/D', 6, 8, 1);
  }),
};

const MISC_PRESETS: ReactivePreset[] = [
  makeReactivePreset('DECISION TREE', (g, ctx) => {
    drawTreePrimitive(g, ctx.answered);
  }),
  makeReactivePreset('CAUSAL CHAIN', (g, ctx) => {
    drawRect(g, 5, 24, 13, 15, 1);
    drawArrow(g, 18, 31, 25, 31, 2);
    drawRect(g, 25, 24, 14, 15, ctx.answered ? 2 : 3);
    drawArrow(g, 39, 31, 46, 31, 2);
    drawRect(g, 46, 24, 13, 15, ctx.answered ? 2 : 1);
  }),
  makeReactivePreset('STATE MATRIX', (g, ctx) => {
    drawMatrixPrimitive(
      g,
      16,
      11,
      3,
      3,
      ctx.answered
        ? [
            [0, 0, 2],
            [1, 1, 2],
            [2, 2, 2],
          ]
        : [[0, 1, 1]]
    );
  }),
];

function buildContextualGrid(
  seedText: string,
  domain: CourseDomain,
  answered: boolean,
  isCorrect: boolean
): {
  caption: string;
  grid: CellColor[][];
} {
  const lower = seedText.toLowerCase();
  const hash = hashSeed(seedText);
  const parsed = extractPromptChartData(seedText);
  const ctx: SceneContext = {
    answered,
    isCorrect,
    ...parsed,
  };

  // Creative Concrete Scene Triggers (across Econ, Finance, Math, Misc)
  if (/\b(bank|fed|central bank|reserve|money supply|deposit|vault|fomc|monetary)\b/.test(lower)) {
    return {
      caption: CREATIVE_SCENES.central_bank.caption,
      grid: CREATIVE_SCENES.central_bank.render(ctx),
    };
  }
  if (/\b(factory|firm|plant|manufactur|marginal cost|economies of scale|assembly|widget)\b/.test(lower)) {
    return {
      caption: CREATIVE_SCENES.factory.caption,
      grid: CREATIVE_SCENES.factory.render(ctx),
    };
  }
  if (/\b(export|import|tariff|trade|ship|port|quota|comparative advantage|net exports)\b/.test(lower)) {
    return {
      caption: CREATIVE_SCENES.trade_ship.caption,
      grid: CREATIVE_SCENES.trade_ship.render(ctx),
    };
  }
  if (/\b(farmer|wheat|harvest|agriculture|acre|diminishing|land|crop)\b/.test(lower)) {
    return {
      caption: CREATIVE_SCENES.farm_silo.caption,
      grid: CREATIVE_SCENES.farm_silo.render(ctx),
    };
  }
  if (/\b(present value|future value|discount|compound|annuity|perpetuity|time value)\b/.test(lower)) {
    return {
      caption: CREATIVE_SCENES.time_value.caption,
      grid: CREATIVE_SCENES.time_value.render(ctx),
    };
  }
  if (/\b(nash|game theory|pareto|tradeoff|balance|fair|justice|arbitrage)\b/.test(lower)) {
    return {
      caption: CREATIVE_SCENES.equilibrium_scale.caption,
      grid: CREATIVE_SCENES.equilibrium_scale.render(ctx),
    };
  }

  if (domain === 'econ') {
    if (/\b(deflator|nominal|real gdp|cpi|inflation|price index)\b/.test(lower)) {
      const p = ECON_PRESETS.gdp_deflator;
      return { caption: p.caption, grid: p.render(ctx) };
    }
    if (/\b(value added|intermediate|final good|tailor|stages)\b/.test(lower)) {
      const p = ECON_PRESETS.value_added;
      return { caption: p.caption, grid: p.render(ctx) };
    }
    if (/\b(ceiling|floor|shortage|surplus|binding|minimum wage|rent control)\b/.test(lower)) {
      const p = ECON_PRESETS.price_control;
      return { caption: p.caption, grid: p.render(ctx) };
    }
    if (/\b(ppf|production possibilities|opportunity cost|frontier)\b/.test(lower)) {
      const p = ECON_PRESETS.ppf_frontier;
      return { caption: p.caption, grid: p.render(ctx) };
    }
    if (/\b(tax|subsidy|deadweight|welfare)\b/.test(lower)) {
      const p = ECON_PRESETS.welfare_wedge;
      return { caption: p.caption, grid: p.render(ctx) };
    }
    const list = Object.values(ECON_PRESETS);
    const picked = list[hash % list.length];
    return { caption: picked.caption, grid: picked.render(ctx) };
  }

  if (domain === 'math') {
    if (/\b(matrix|rref|gaussian|pivot|rank|eigen|determinant|linear system)\b/.test(lower)) {
      const p = MATH_PRESETS.matrix_pivot;
      return { caption: p.caption, grid: p.render(ctx) };
    }
    if (/\b(epsilon|delta|converg|sequence|cauchy|neighborhood|limit)\b/.test(lower)) {
      const p = MATH_PRESETS.convergence;
      return { caption: p.caption, grid: p.render(ctx) };
    }
    if (/\b(integral|riemann|partition|area|upper|lower)\b/.test(lower)) {
      const p = MATH_PRESETS.riemann;
      return { caption: p.caption, grid: p.render(ctx) };
    }
    if (/\b(project|orthogonal|inner product|gram|subspace|span|dot product)\b/.test(lower)) {
      const p = MATH_PRESETS.projection;
      return { caption: p.caption, grid: p.render(ctx) };
    }
    if (/\b(derivative|tangent|slope|differentiab|mean value)\b/.test(lower)) {
      const p = MATH_PRESETS.tangent_slope;
      return { caption: p.caption, grid: p.render(ctx) };
    }
    const list = Object.values(MATH_PRESETS);
    const picked = list[hash % list.length];
    return { caption: picked.caption, grid: picked.render(ctx) };
  }

  if (domain === 'finance') {
    if (/\b(option|call|put|strike|payoff|black-scholes|hedge)\b/.test(lower)) {
      const p = FINANCE_PRESETS.option_payoff;
      return { caption: p.caption, grid: p.render(ctx) };
    }
    if (/\b(convexity|duration|bond price|yield change)\b/.test(lower)) {
      const p = FINANCE_PRESETS.convexity;
      return { caption: p.caption, grid: p.render(ctx) };
    }
    if (/\b(binomial|tree|branch|probability|scenario)\b/.test(lower)) {
      const p = FINANCE_PRESETS.decision_tree;
      return { caption: p.caption, grid: p.render(ctx) };
    }
    const list = Object.values(FINANCE_PRESETS);
    const picked = list[hash % list.length];
    return { caption: picked.caption, grid: picked.render(ctx) };
  }

  const picked = MISC_PRESETS[hash % MISC_PRESETS.length];
  return { caption: picked.caption, grid: picked.render(ctx) };
}

export default function PixelArtCanvas({
  spec,
  seedText = '',
  domain = 'misc',
  answered = false,
  isCorrect = false,
}: {
  spec?: PixelArtSpec;
  seedText?: string;
  domain?: CourseDomain;
  answered?: boolean;
  isCorrect?: boolean;
}) {
  const { caption, grid } = useMemo(() => {
    if (isSubstantiveSpec(spec)) {
      return {
        caption: spec.caption || 'DIAGRAM',
        grid: rasterizePrimitives(spec.primitives),
      };
    }
    return buildContextualGrid(seedText, domain, answered, isCorrect);
  }, [spec, seedText, domain, answered, isCorrect]);

  return (
    <div
      className={`flex w-[148px] shrink-0 flex-col items-center rounded-xl border-2 bg-white p-2.5 transition-all duration-300 sm:w-[164px] ${
        answered
          ? isCorrect
            ? 'border-emerald-700 shadow-[3px_3px_0px_#059669]'
            : 'border-red-600 shadow-[3px_3px_0px_#dc2626]'
          : 'border-neutral-900 shadow-[3px_3px_0px_#dc2626]'
      }`}
    >
      <div className="mb-1.5 flex w-full items-center justify-between gap-1 border-b border-neutral-200 pb-1 text-[8px] font-black uppercase tracking-wider text-neutral-500">
        <span className="flex shrink-0 items-center gap-1">
          <span
            className={`inline-block h-1.5 w-1.5 rounded-full ${
              answered ? (isCorrect ? 'bg-emerald-600' : 'bg-red-600') : 'bg-red-600'
            }`}
          />
          {answered ? 'SOLVED' : 'SETUP'}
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
