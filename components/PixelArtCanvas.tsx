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
  thick = false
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

  while (true) {
    setPixel(grid, xi0, yi0, c);
    if (thick) {
      setPixel(grid, xi0 + 1, yi0, c);
      setPixel(grid, xi0, yi0 + 1, c);
    }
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

/** Rejects lazy AI specs that only draw axes + a single dot so rich contextual presets take over */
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

const ECON_PRESETS: Record<string, PixelArtSpec> = {
  gdp_deflator: {
    caption: 'NOMINAL VS REAL',
    primitives: [
      { op: 'axes', ox: 8, oy: 54 },
      // Nominal GDP bar (tall charcoal)
      { op: 'rect', x: 14, y: 12, w: 10, h: 42, c: 1 },
      // Deflator index marker bar (soft rose)
      { op: 'rect', x: 28, y: 24, w: 10, h: 30, c: 3 },
      // Real GDP bar (crimson adjusted)
      { op: 'rect', x: 42, y: 20, w: 10, h: 34, c: 2 },
      { op: 'line', x1: 14, y1: 20, x2: 52, y2: 20, c: 2 },
    ],
  },
  value_added: {
    caption: 'VALUE ADDED',
    primitives: [
      { op: 'axes', ox: 8, oy: 54 },
      // Intermediate input stage
      { op: 'rect', x: 13, y: 38, w: 11, h: 16, c: 3 },
      // Value added increment
      { op: 'rect', x: 27, y: 22, w: 11, h: 16, c: 2 },
      { op: 'rect', x: 27, y: 38, w: 11, h: 16, c: 3 },
      // Final market value (equals sum of value added)
      { op: 'rect', x: 41, y: 22, w: 11, h: 32, c: 1 },
    ],
  },
  equilibrium_shift: {
    caption: 'EQUILIBRIUM SHIFT',
    primitives: [
      { op: 'axes', ox: 9, oy: 54 },
      { op: 'line', x1: 14, y1: 14, x2: 52, y2: 48, c: 1 },
      { op: 'line', x1: 14, y1: 48, x2: 46, y2: 14, c: 3 },
      { op: 'line', x1: 22, y1: 50, x2: 54, y2: 16, c: 2 },
      { op: 'dot', x: 36, y: 34, r: 2, c: 2 },
    ],
  },
  ppf_frontier: {
    caption: 'PPF TRADEOFF',
    primitives: [
      { op: 'axes', ox: 9, oy: 54 },
      {
        op: 'curve',
        fillUnder: true,
        points: [
          [10, 12],
          [24, 15],
          [37, 23],
          [46, 36],
          [51, 53],
        ],
        c: 2,
      },
      { op: 'dot', x: 37, y: 23, r: 2, c: 1 },
      { op: 'dot', x: 24, y: 36, r: 2, c: 1 },
    ],
  },
  welfare_wedge: {
    caption: 'SURPLUS & DWL',
    primitives: [
      { op: 'axes', ox: 9, oy: 54 },
      { op: 'line', x1: 13, y1: 12, x2: 53, y2: 50, c: 1 },
      { op: 'line', x1: 13, y1: 50, x2: 53, y2: 12, c: 1 },
      // Tax wedge vertical bar & deadweight triangle
      { op: 'rect', x: 25, y: 24, w: 8, h: 14, c: 2 },
      { op: 'rect', x: 13, y: 24, w: 12, h: 7, c: 3 },
    ],
  },
  growth_trend: {
    caption: 'MACRO GROWTH',
    primitives: [
      { op: 'axes', ox: 8, oy: 54 },
      // Potential GDP trend line
      { op: 'line', x1: 10, y1: 46, x2: 55, y2: 14, c: 1 },
      // Business cycle oscillation
      {
        op: 'curve',
        points: [
          [10, 48],
          [19, 34],
          [28, 39],
          [38, 20],
          [47, 25],
          [55, 11],
        ],
        c: 2,
      },
    ],
  },
};

const MATH_PRESETS: Record<string, PixelArtSpec> = {
  convergence: {
    caption: 'CONVERGENCE BAND',
    primitives: [
      { op: 'axes', ox: 8, oy: 54 },
      { op: 'rect', x: 9, y: 20, w: 48, h: 12, c: 3 },
      { op: 'line', x1: 9, y1: 26, x2: 56, y2: 26, c: 1 },
      { op: 'dot', x: 14, y: 10, r: 2, c: 2 },
      { op: 'dot', x: 22, y: 42, r: 2, c: 2 },
      { op: 'dot', x: 30, y: 18, r: 2, c: 2 },
      { op: 'dot', x: 38, y: 29, r: 2, c: 2 },
      { op: 'dot', x: 46, y: 24, r: 2, c: 2 },
      { op: 'dot', x: 53, y: 26, r: 2, c: 2 },
    ],
  },
  riemann: {
    caption: 'RIEMANN PARTITION',
    primitives: [
      { op: 'axes', ox: 8, oy: 54 },
      { op: 'rect', x: 12, y: 42, w: 7, h: 12, c: 3 },
      { op: 'rect', x: 20, y: 34, w: 7, h: 20, c: 3 },
      { op: 'rect', x: 28, y: 24, w: 7, h: 30, c: 3 },
      { op: 'rect', x: 36, y: 16, w: 7, h: 38, c: 3 },
      { op: 'rect', x: 44, y: 10, w: 7, h: 44, c: 3 },
      {
        op: 'curve',
        points: [
          [10, 46],
          [22, 36],
          [34, 24],
          [46, 12],
          [54, 7],
        ],
        c: 2,
      },
    ],
  },
  projection: {
    caption: 'VECTOR PROJECTION',
    primitives: [
      { op: 'axes', ox: 10, oy: 52 },
      { op: 'line', x1: 10, y1: 52, x2: 52, y2: 40, c: 1 },
      { op: 'line', x1: 10, y1: 52, x2: 36, y2: 14, c: 2 },
      { op: 'line', x1: 36, y1: 14, x2: 42, y2: 43, c: 3 },
      { op: 'dot', x: 42, y: 43, r: 2, c: 2 },
    ],
  },
  eigen_ellipse: {
    caption: 'EIGEN-TRANSFORM',
    primitives: [
      { op: 'axes', ox: 32, oy: 32 },
      { op: 'circle', cx: 32, cy: 32, r: 18, fill: false, c: 3 },
      { op: 'line', x1: 32, y1: 32, x2: 49, y2: 18, c: 2 },
      { op: 'line', x1: 32, y1: 32, x2: 20, y2: 22, c: 1 },
      { op: 'dot', x: 49, y: 18, r: 2, c: 2 },
      { op: 'dot', x: 20, y: 22, r: 2, c: 1 },
    ],
  },
  tangent_slope: {
    caption: 'TANGENT SLOPE',
    primitives: [
      { op: 'axes', ox: 8, oy: 54 },
      {
        op: 'curve',
        points: [
          [12, 48],
          [22, 44],
          [32, 34],
          [42, 20],
          [50, 8],
        ],
        c: 1,
      },
      { op: 'line', x1: 18, y1: 52, x2: 48, y2: 12, c: 2 },
      { op: 'dot', x: 32, y: 34, r: 2, c: 2 },
    ],
  },
};

const FINANCE_PRESETS: Record<string, PixelArtSpec> = {
  cash_flows: {
    caption: 'CASH FLOW & YIELD',
    primitives: [
      { op: 'bars', values: [14, 14, 14, 14, 14, 52], c: 2 },
      {
        op: 'curve',
        points: [
          [10, 44],
          [24, 34],
          [40, 26],
          [55, 22],
        ],
        c: 1,
      },
    ],
  },
  option_payoff: {
    caption: 'OPTION PAYOFF',
    primitives: [
      { op: 'axes', ox: 9, oy: 42 },
      // Long call hockey-stick payoff
      { op: 'line', x1: 10, y1: 48, x2: 32, y2: 48, c: 1 },
      { op: 'line', x1: 32, y1: 48, x2: 54, y2: 14, c: 2 },
      { op: 'dot', x: 32, y: 48, r: 2, c: 2 },
    ],
  },
  convexity: {
    caption: 'PRICE-YIELD CONVEX',
    primitives: [
      { op: 'axes', ox: 9, oy: 54 },
      {
        op: 'curve',
        points: [
          [13, 12],
          [21, 27],
          [32, 38],
          [44, 45],
          [55, 49],
        ],
        c: 2,
      },
      // Linear duration tangent
      { op: 'line', x1: 15, y1: 21, x2: 50, y2: 53, c: 1 },
      { op: 'dot', x: 32, y: 38, r: 2, c: 2 },
    ],
  },
  frontier: {
    caption: 'EFFICIENT FRONTIER',
    primitives: [
      { op: 'axes', ox: 9, oy: 54 },
      {
        op: 'curve',
        points: [
          [24, 46],
          [18, 36],
          [22, 24],
          [34, 15],
          [52, 10],
        ],
        c: 2,
      },
      { op: 'dot', x: 30, y: 34, r: 2, c: 3 },
      { op: 'dot', x: 38, y: 28, r: 2, c: 3 },
      { op: 'dot', x: 34, y: 15, r: 2, c: 1 },
    ],
  },
};

const MISC_PRESETS: PixelArtSpec[] = [
  {
    caption: 'CONCEPT SCHEMATIC',
    primitives: [
      { op: 'rect', x: 10, y: 12, w: 16, h: 14, c: 2 },
      { op: 'rect', x: 38, y: 12, w: 16, h: 14, c: 1 },
      { op: 'rect', x: 24, y: 38, w: 16, h: 14, c: 2 },
      { op: 'line', x1: 18, y1: 26, x2: 32, y2: 38, c: 1 },
      { op: 'line', x1: 46, y1: 26, x2: 32, y2: 38, c: 2 },
    ],
  },
  {
    caption: 'CAUSAL PIPELINE',
    primitives: [
      { op: 'rect', x: 6, y: 25, w: 13, h: 14, c: 1 },
      { op: 'line', x1: 19, y1: 32, x2: 25, y2: 32, c: 2 },
      { op: 'rect', x: 25, y: 25, w: 14, h: 14, c: 2 },
      { op: 'line', x1: 39, y1: 32, x2: 45, y2: 32, c: 2 },
      { op: 'rect', x: 45, y: 25, w: 13, h: 14, c: 1 },
    ],
  },
  {
    caption: 'QUADRANT MATRIX',
    primitives: [
      { op: 'axes', ox: 32, oy: 32 },
      { op: 'rect', x: 36, y: 12, w: 16, h: 16, c: 2 },
      { op: 'rect', x: 12, y: 36, w: 16, h: 16, c: 3 },
      { op: 'dot', x: 44, y: 20, r: 2, c: 1 },
    ],
  },
];

/** Contextual keyword + deterministic hash 64x64 fallback art */
function buildFallbackSpec(seedText: string, domain: CourseDomain): PixelArtSpec {
  const lower = seedText.toLowerCase();
  const hash = hashSeed(seedText);

  if (domain === 'econ') {
    if (/\b(deflator|nominal|real gdp|cpi|inflation|price index)\b/.test(lower)) {
      return ECON_PRESETS.gdp_deflator;
    }
    if (/\b(value added|intermediate|final good|farmer|tailor|stages)\b/.test(lower)) {
      return ECON_PRESETS.value_added;
    }
    if (/\b(ppf|production possibilities|opportunity cost|frontier)\b/.test(lower)) {
      return ECON_PRESETS.ppf_frontier;
    }
    if (/\b(tax|subsidy|deadweight|welfare|surplus|tariff|quota)\b/.test(lower)) {
      return ECON_PRESETS.welfare_wedge;
    }
    if (/\b(growth|recession|business cycle|potential|unemployment|okun)\b/.test(lower)) {
      return ECON_PRESETS.growth_trend;
    }
    const econList = Object.values(ECON_PRESETS);
    return econList[hash % econList.length];
  }

  if (domain === 'math') {
    if (/\b(epsilon|delta|converg|limit|sequence|cauchy|neighborhood)\b/.test(lower)) {
      return MATH_PRESETS.convergence;
    }
    if (/\b(integral|riemann|partition|area|sum|upper|lower)\b/.test(lower)) {
      return MATH_PRESETS.riemann;
    }
    if (/\b(project|orthogonal|inner product|gram|subspace|span|dot product)\b/.test(lower)) {
      return MATH_PRESETS.projection;
    }
    if (/\b(eigen|diagonaliz|matrix|symmetric|spectral|determinant)\b/.test(lower)) {
      return MATH_PRESETS.eigen_ellipse;
    }
    if (/\b(derivative|tangent|slope|differentiab|mean value)\b/.test(lower)) {
      return MATH_PRESETS.tangent_slope;
    }
    const mathList = Object.values(MATH_PRESETS);
    return mathList[hash % mathList.length];
  }

  if (domain === 'finance') {
    if (/\b(option|call|put|strike|payoff|black-scholes|hedge)\b/.test(lower)) {
      return FINANCE_PRESETS.option_payoff;
    }
    if (/\b(convexity|duration|bond price|yield change)\b/.test(lower)) {
      return FINANCE_PRESETS.convexity;
    }
    if (/\b(portfolio|frontier|sharpe|variance|diversif|capm|beta)\b/.test(lower)) {
      return FINANCE_PRESETS.frontier;
    }
    const finList = Object.values(FINANCE_PRESETS);
    return finList[hash % finList.length];
  }

  return MISC_PRESETS[hash % MISC_PRESETS.length];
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
  const resolvedSpec = useMemo(() => {
    if (isSubstantiveSpec(spec)) {
      return spec;
    }
    return buildFallbackSpec(seedText, domain);
  }, [spec, seedText, domain]);

  const grid = useMemo(
    () => rasterizePrimitives(resolvedSpec.primitives),
    [resolvedSpec]
  );

  return (
    <div className="flex w-[148px] shrink-0 flex-col items-center rounded-xl border-2 border-neutral-900 bg-white p-2.5 shadow-[3px_3px_0px_#dc2626] sm:w-[164px]">
      <div className="mb-1.5 flex w-full items-center justify-between gap-1 border-b border-neutral-200 pb-1 text-[8px] font-black uppercase tracking-wider text-neutral-500">
        <span className="flex shrink-0 items-center gap-1">
          <span className="inline-block h-1.5 w-1.5 bg-red-600" />
          64×64
        </span>
        <span className="min-w-0 truncate text-right text-neutral-800">
          {resolvedSpec.caption || 'DIAGRAM'}
        </span>
      </div>

      <svg
        viewBox={`0 0 ${GRID_SIZE} ${GRID_SIZE}`}
        shapeRendering="crispEdges"
        className="h-32 w-32 border border-neutral-200 bg-neutral-50/70 sm:h-36 sm:w-36"
        aria-label={resolvedSpec.caption || '64x64 pixel diagram'}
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
