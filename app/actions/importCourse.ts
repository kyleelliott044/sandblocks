'use server';

import { db, ensureTablesExist } from '@/db';
import {
  courses,
  blocks,
  CourseDomain,
  BlockTileType,
  PracticeSetData,
  GoldMasteryData,
} from '@/db/schema';
import { eq } from 'drizzle-orm';
import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';

interface BlueprintTile {
  slug: string;
  title: string;
  conceptScope: string;
  biomeName?: string;
  tileType?: BlockTileType;
  gridX: number;
  gridY: number;
  prerequisiteSlugs: string[];
}

interface BlueprintPayload {
  title: string;
  description: string;
  tiles: BlueprintTile[];
}

const MODEL_FALLBACK_CHAIN = [
  'openai/gpt-oss-120b',
  'openai/gpt-oss-20b',
  'llama-3.1-8b-instant',
  'openai/gpt-oss-20b',
];

function extractJsonObject(raw: string): string {
  const cleaned = raw.replace(/```json\s*/gi, '').replace(/```\s*/g, '').trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start === -1 || end === -1 || end <= start) {
    throw new Error('Model response did not contain a valid JSON object.');
  }
  return cleaned.slice(start, end + 1);
}

function parseSafeJson<T>(raw: string): T {
  const slice = extractJsonObject(raw);
  try {
    return JSON.parse(slice) as T;
  } catch {
    const repaired = slice
      .replace(/\\([^"\\/bfnrtu])/g, '\\\\$1')
      .replace(/[\u0000-\u001F]+/g, ' ');
    return JSON.parse(repaired) as T;
  }
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function getDomainGuidance(domain: CourseDomain): string {
  switch (domain) {
    case 'math':
      return 'MATH: Decompose into definitions, concrete computational tiles, general theorems, proof mechanisms, and counterexample edge cases. Give clusters playful math biome names like "Epsilon Swamp", "Cauchy Cliffs", "Cantor Dust Desert", "Eigenvalue Peak", or "Nullspace Hollow".';
    case 'econ':
      return 'ECON: Decompose into intuition, causal mechanisms, comparative statics shifts, equilibrium conditions, and welfare tradeoffs. Give clusters playful econ biome names like "Deadweight Marsh", "Ceteris Paribus Plains", "Stagflation Ridge", or "Elasticity Estuary".';
    case 'finance':
      return 'FINANCE: Decompose into instrument mechanics, cash-flow timing, valuation formulas, risk sensitivities, and arbitrage bounds. Give clusters playful finance biome names like "Convexity Cove", "Arbitrage Archipelago", "Duration Dunes", or "Yield Curve Canyon".';
    default:
      return 'GENERAL: Decompose into mental models, mechanisms, concrete examples, frameworks, and synthesis tiles. Give clusters memorable, playful biome names themed to the topic (e.g. "First-Principles Fjord", "Edge-Case Badlands").';
  }
}

async function callGroqJson<T>(
  systemPrompt: string,
  userContent: string,
  maxTokens = 4200
): Promise<T> {
  let lastError = 'Groq API request failed.';

  for (let i = 0; i < MODEL_FALLBACK_CHAIN.length; i++) {
    const model = MODEL_FALLBACK_CHAIN[i];
    const isGptOss = model.startsWith('openai/gpt-oss');

    const payload: Record<string, unknown> = {
      model,
      temperature: 0.25,
      max_completion_tokens: maxTokens,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userContent },
      ],
    };

    if (isGptOss) {
      payload.reasoning_effort = 'low';
    }

    const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${process.env.GROQ_API_KEY}`,
      },
      body: JSON.stringify(payload),
    });

    if (response.ok) {
      const data = await response.json();
      const content = data.choices?.[0]?.message?.content || '';
      return parseSafeJson<T>(content);
    }

    const errJson = await response.json().catch(() => null);
    const failedGen = errJson?.error?.failed_generation;
    if (typeof failedGen === 'string' && failedGen.includes('{')) {
      try {
        return parseSafeJson<T>(failedGen);
      } catch {
        // Fall through to next model if truncated beyond repair
      }
    }

    const detail = errJson?.error?.message || (await response.text());
    lastError = `Groq API error (${response.status}) on ${model}: ${detail}`;

    if (
      response.status === 429 ||
      response.status === 413 ||
      response.status === 404 ||
      response.status === 400 ||
      response.status >= 500
    ) {
      const retryAfterSec = Number(response.headers.get('retry-after'));
      const waitMs =
        i >= 2 && !Number.isNaN(retryAfterSec) && retryAfterSec > 0
          ? Math.min(retryAfterSec * 1000 + 250, 15000)
          : 600 * (i + 1);
      await sleep(waitMs);
      continue;
    }

    throw new Error(lastError);
  }

  throw new Error(lastError);
}

/** Measures heading + word density to decide whether a course needs 1 pass (~12-22 tiles) or 2 waves (~28-38 tiles) */
function estimateCourseScale(rawMarkdown: string) {
  const headings = (rawMarkdown.match(/^#{1,4}\s+.+/gm) || []).length;
  const words = rawMarkdown.trim().split(/\s+/).filter(Boolean).length;
  const isDense = headings >= 16 || words >= 750;
  return { headings, words, isDense };
}

async function generateSinglePassBlueprint(
  rawMarkdown: string,
  domain: CourseDomain
): Promise<BlueprintPayload> {
  const systemPrompt = `Curriculum architect for Sandblocks: decompose Markdown into a focused 2D archipelago & continent exploration map.
${getDomainGuidance(domain)}

Rules:
1. Create 1 tile per distinct atomic concept/heading (12 to 22 tiles total so JSON never truncates). Keep titles 2-4 words and conceptScope 1 plain-English sentence (no backslashes in JSON strings).
2. Assign every tile a whimsical, topic-themed "biomeName" (2-3 words) shared across neighboring tiles in the same sub-topic region.
3. Mainland vs. River vs. 1-2 Tile Application Islands:
   - West Mainland (gridX <= 1): Core theory, definitions, and theorems arranged in 2-3 branching fronts (Y from -3 to +3).
   - River Channel (gridX === 2): Reserve column gridX = 2 ONLY for 1-2 "bridge" tiles spanning into the East Mainland.
   - East Mainland (gridX >= 3 and gridX <= 6): Advanced synthesis and multi-concept theorems connected orthogonally to the bridges.
   - Offshore Application Islands (gridX >= 8): Create 1-2 tiny standalone "island" clusters (strictly 1-2 tiles each with "tileType": "island") for applied case studies/proof drills, separated from the mainland by ocean at gridX = 7, with ONE "bridge" tile at gridX = 7 entering each island.
4. Every tile within a landmass must connect orthogonally (|x1-x2| + |y1-y2| === 1) with NO duplicate coordinates.

Respond ONLY with valid JSON:
{
  "title": "Course Title",
  "description": "1-2 sentence overview",
  "tiles": [
    {
      "slug": "kebab-slug",
      "title": "Atomic Concept",
      "conceptScope": "One plain-English sentence.",
      "biomeName": "Epsilon Swamp",
      "tileType": "standard",
      "gridX": 0,
      "gridY": 0,
      "prerequisiteSlugs": []
    }
  ]
}`;

  return callGroqJson<BlueprintPayload>(systemPrompt, rawMarkdown.slice(0, 7200), 4200);
}

async function generateMultiWaveBlueprint(
  rawMarkdown: string,
  domain: CourseDomain
): Promise<BlueprintPayload> {
  const wave1Prompt = `Curriculum architect for Sandblocks (WAVE 1 of 2 — Core Mainland): decompose the foundational and intermediate concepts of this dense Markdown into 16 to 20 granular atomic tiles.
${getDomainGuidance(domain)}

Rules:
1. Keep titles 2-4 words and conceptScope 1 plain-English sentence (no backslashes in JSON strings).
2. Assign every tile a whimsical, topic-themed "biomeName" (2-3 words).
3. Place core theory on West Mainland (gridX <= 1, Y from -4 to +4), 2 River Bridges at gridX = 2, and synthesis topics on East Mainland (gridX = 3..6). Do NOT generate islands (gridX >= 8) in Wave 1.

Respond ONLY with valid JSON:
{
  "title": "Course Title",
  "description": "1-2 sentence overview",
  "tiles": [
    {
      "slug": "kebab-slug",
      "title": "Atomic Concept",
      "conceptScope": "One plain-English sentence.",
      "biomeName": "Epsilon Swamp",
      "tileType": "standard",
      "gridX": 0,
      "gridY": 0,
      "prerequisiteSlugs": []
    }
  ]
}`;

  const wave1 = await callGroqJson<BlueprintPayload>(
    wave1Prompt,
    rawMarkdown.slice(0, 6800),
    4000
  );
  const w1Tiles = Array.isArray(wave1.tiles) ? wave1.tiles : [];

  await sleep(1100);

  const wave2Prompt = `Curriculum architect for Sandblocks (WAVE 2 of 2 — Deep Expansion & Application Islands): inspect "alreadyPlannedTitles" and decompose all remaining sub-topics, edge-case traps, counterexamples, and applied case studies into 14 to 18 BRAND-NEW atomic tiles (zero overlap with alreadyPlannedTitles).
${getDomainGuidance(domain)}

Rules:
1. Keep titles 2-4 words and conceptScope 1 plain-English sentence (no backslashes in JSON strings).
2. Place ~10-12 deep synthesis/edge-case tiles on East Mainland (gridX = 3..6) and 2-4 applied case-study tiles as 1-2 separate offshore Application Islands (strictly 1-2 tiles per island at gridX >= 8, "tileType": "island", each entered via 1 Strait Bridge at gridX = 7).

Respond ONLY with valid JSON:
{
  "title": "${(wave1.title || 'Course Title').replace(/"/g, '')}",
  "description": "1-2 sentence overview",
  "tiles": [
    {
      "slug": "kebab-slug",
      "title": "Atomic Concept",
      "conceptScope": "One plain-English sentence.",
      "biomeName": "Convexity Cove",
      "tileType": "island",
      "gridX": 8,
      "gridY": 0,
      "prerequisiteSlugs": []
    }
  ]
}`;

  const wave2 = await callGroqJson<BlueprintPayload>(
    wave2Prompt,
    JSON.stringify({
      alreadyPlannedTitles: w1Tiles.map((t) => t.title),
      sourceMarkdown: rawMarkdown.slice(0, 6500),
    }),
    3800
  );
  const w2Tiles = Array.isArray(wave2.tiles) ? wave2.tiles : [];

  const seen = new Set<string>();
  const combined: BlueprintTile[] = [];
  for (const t of [...w1Tiles, ...w2Tiles]) {
    const key = (t.title || t.slug || '').toLowerCase().trim();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    combined.push({
      ...t,
      slug: `${t.slug || 'tile'}-${combined.length + 1}`,
    });
  }

  return {
    title: wave1.title || wave2.title || 'Untitled Sandblocks Course',
    description: wave1.description || wave2.description || 'AI-generated mastery course.',
    tiles: combined,
  };
}

async function generateBlueprintFromGroq(
  rawMarkdown: string,
  domain: CourseDomain
): Promise<BlueprintPayload> {
  const { isDense } = estimateCourseScale(rawMarkdown);
  if (isDense) {
    return generateMultiWaveBlueprint(rawMarkdown, domain);
  }
  return generateSinglePassBlueprint(rawMarkdown, domain);
}

/**
 * Sanitizes coordinates so:
 * - West Mainland sits at x <= 1, River Bridges at x = 2, East Mainland at x = 3..6
 * - Offshore Application Islands are strictly 1-2 tiles large at x >= 8, surrounded by water
 *   on all sides (1-tile ocean buffer between distinct islands), each entered via 1 bridge at x = 7.
 */
function sanitizeBlueprintTiles(rawTiles: BlueprintTile[]) {
  const usedCoords = new Set<string>();
  const dirs = [
    [1, 0],
    [0, 1],
    [-1, 0],
    [0, -1],
  ];

  const hasExplicitIsland = rawTiles.some((t) => t.tileType === 'island' || t.gridX >= 8);
  const workingTiles = rawTiles.map((t, idx) => {
    let tileType: BlockTileType =
      t.tileType === 'bridge'
        ? 'bridge'
        : t.tileType === 'island'
        ? 'island'
        : 'standard';
    let x = Number(t.gridX) || 0;
    let y = Number(t.gridY) || 0;

    if (!hasExplicitIsland && rawTiles.length >= 10 && idx >= rawTiles.length - 2) {
      const islandOffset = idx - (rawTiles.length - 2);
      tileType = 'island';
      x = 8 + islandOffset;
      y = 0;
    }

    if (idx === 0) {
      x = 0;
      y = 0;
      tileType = 'standard';
    } else if (tileType === 'bridge') {
      x = x >= 5 ? 7 : 2;
    } else if (tileType === 'island') {
      if (x < 8) x = 8;
    } else {
      if (x === 2) x = 1;
      if (x === 7) x = 6;
      if (x >= 8) tileType = 'island';
    }

    return {
      ...t,
      biomeName: (t.biomeName || 'Discovery Frontier').trim(),
      gridX: x,
      gridY: y,
      tileType,
    };
  });

  // Ensure balanced East Mainland population (~38% of standard tiles)
  const standardPool = workingTiles.filter((t, i) => i > 0 && t.tileType === 'standard');
  const eastCount = standardPool.filter((t) => t.gridX >= 3 && t.gridX <= 6).length;

  if (standardPool.length >= 6 && eastCount < 3) {
    const promoteCount = Math.max(3, Math.floor(standardPool.length * 0.38));
    const toPromote = standardPool.slice(-promoteCount);
    toPromote.forEach((t, idx) => {
      t.gridX = 3 + (idx % 4);
      t.gridY = Math.floor(idx / 4) - 1;
    });
  }

  // Cap total island tiles at 4 (so we form at most two 1-2 tile ocean-surrounded islands)
  const islandTilesAll = workingTiles.filter((t) => t.tileType === 'island');
  if (islandTilesAll.length > 4) {
    islandTilesAll.slice(4).forEach((overflow, idx) => {
      overflow.tileType = 'standard';
      overflow.gridX = 3 + (idx % 4);
    });
  }

  const hasRiverBridge = workingTiles.some((t) => t.tileType === 'bridge' && t.gridX === 2);
  if (!hasRiverBridge && workingTiles.some((t) => t.gridX >= 3 && t.gridX <= 6)) {
    const candidate = workingTiles.find((t) => t.gridX === 3) || workingTiles[1];
    if (candidate && workingTiles.length >= 6) {
      candidate.tileType = 'bridge';
      candidate.gridX = 2;
    }
  }

  // Ensure 1 strait bridge at x = 7 per 1-2 tile island cluster
  const finalIslandCount = workingTiles.filter((t) => t.tileType === 'island').length;
  const neededStraitBridges = finalIslandCount === 0 ? 0 : finalIslandCount <= 2 ? 1 : 2;
  const existingStraitBridges = workingTiles.filter(
    (t) => t.tileType === 'bridge' && t.gridX === 7
  );

  for (let b = existingStraitBridges.length; b < neededStraitBridges; b++) {
    workingTiles.push({
      slug: `strait-crossing-${b + 1}`,
      title: b === 0 ? 'Applied Strait Crossing' : 'Case Study Crossing',
      conceptScope: 'Synthesize core theory before crossing onto the offshore Application Island.',
      biomeName: 'Strait of Practice',
      tileType: 'bridge',
      gridX: 7,
      gridY: b === 0 ? 0 : 3,
      prerequisiteSlugs: [],
    });
  }

  const zoneOrder = (t: (typeof workingTiles)[number]) => {
    if (t.gridX === 0 && t.gridY === 0) return 0;
    if (t.gridX <= 1 && t.tileType === 'standard') return 1;
    if (t.tileType === 'bridge' && t.gridX === 2) return 2;
    if (t.gridX >= 3 && t.gridX <= 6 && t.tileType === 'standard') return 3;
    if (t.tileType === 'bridge' && t.gridX === 7) return 4;
    return 5;
  };
  workingTiles.sort((a, b) => zoneOrder(a) - zoneOrder(b));

  const sanitized: typeof workingTiles = [];

  const isAdjacentToInZone = (
    cx: number,
    cy: number,
    zoneFilter: (s: (typeof workingTiles)[number]) => boolean
  ) =>
    dirs.some(([dx, dy]) =>
      sanitized.some(
        (s) => zoneFilter(s) && s.gridX === cx + dx && s.gridY === cy + dy
      )
    );

  // Separate island tiles from mainland/bridges so we can group them into strict 1-2 tile water-surrounded islands
  const nonIslandTiles = workingTiles.filter((t) => t.tileType !== 'island');
  const rawIslandTiles = workingTiles.filter((t) => t.tileType === 'island');

  for (let idx = 0; idx < nonIslandTiles.length; idx++) {
    const t = nonIslandTiles[idx];
    if (idx === 0) {
      usedCoords.add('0,0');
      sanitized.push({ ...t, gridX: 0, gridY: 0, tileType: 'standard' });
      continue;
    }

    let { gridX: x, gridY: y, tileType } = t;

    if (tileType === 'bridge') {
      const bridgeX = x === 7 ? 7 : 2;
      const anchorX = bridgeX === 7 ? 6 : 1;

      let validYs = sanitized
        .filter((s) => s.gridX === anchorX && !usedCoords.has(`${bridgeX},${s.gridY}`))
        .map((s) => s.gridY);

      if (validYs.length === 0 && bridgeX === 2) {
        if (!usedCoords.has('1,0')) {
          usedCoords.add('1,0');
          sanitized.push({
            slug: 'west-riverbank',
            title: 'Western Riverbank',
            conceptScope: 'Consolidate foundational concepts before crossing the river.',
            biomeName: sanitized[0]?.biomeName || 'Western Shore',
            tileType: 'standard',
            gridX: 1,
            gridY: 0,
            prerequisiteSlugs: [],
          });
        }
        validYs = [0];
      }

      if (validYs.length === 0 && bridgeX === 7) {
        const eastTiles = sanitized.filter((s) => s.gridX >= 3 && s.gridX <= 5);
        // Pick a Y separated by at least 3 rows from any existing strait bridge so islands have full water buffers
        const existingBridge7Ys = sanitized
          .filter((s) => s.tileType === 'bridge' && s.gridX === 7)
          .map((s) => s.gridY);
        let seedY = eastTiles[0]?.gridY ?? 0;
        while (existingBridge7Ys.some((by) => Math.abs(by - seedY) < 3)) {
          seedY += 1;
        }
        for (let stepX = 3; stepX <= 6; stepX++) {
          if (!usedCoords.has(`${stepX},${seedY}`)) {
            usedCoords.add(`${stepX},${seedY}`);
            sanitized.push({
              slug: `east-approach-${stepX}-${seedY}`,
              title: stepX === 6 ? 'Eastern Harbor' : 'Eastern Frontier',
              conceptScope: 'Synthesize core concepts along the eastern frontier.',
              biomeName: eastTiles[0]?.biomeName || 'Eastern Ridge',
              tileType: 'standard',
              gridX: stepX,
              gridY: seedY,
              prerequisiteSlugs: [],
            });
          }
        }
        validYs = [seedY];
      }

      if (validYs.length > 0) {
        validYs.sort((a, b) => Math.abs(a - y) - Math.abs(b - y));
        x = bridgeX;
        y = validYs[0];
        usedCoords.add(`${x},${y}`);
        sanitized.push({ ...t, gridX: x, gridY: y, tileType: 'bridge' });
        continue;
      }
    }

    const isEastMainland = tileType === 'standard' && x >= 3 && x <= 6;
    if (isEastMainland && !sanitized.some((s) => s.gridX >= 3 && s.gridX <= 6)) {
      const riverBridge = sanitized.find((s) => s.tileType === 'bridge' && s.gridX === 2);
      x = 3;
      y = riverBridge ? riverBridge.gridY : 0;
      while (usedCoords.has(`${x},${y}`)) y += 1;
      usedCoords.add(`${x},${y}`);
      sanitized.push({ ...t, gridX: x, gridY: y, tileType: 'standard' });
      continue;
    }

    const inTargetZone = (cx: number) =>
      isEastMainland ? cx >= 3 && cx <= 6 : cx <= 1;
    const zoneAdjacencyFilter = (s: (typeof workingTiles)[number]) =>
      isEastMainland ? s.gridX >= 3 && s.gridX <= 6 : s.gridX <= 1;

    if (
      !inTargetZone(x) ||
      usedCoords.has(`${x},${y}`) ||
      !isAdjacentToInZone(x, y, zoneAdjacencyFilter)
    ) {
      const anchorTile =
        sanitized.find(zoneAdjacencyFilter) || sanitized[sanitized.length - 1];
      const baseX = anchorTile.gridX;
      const baseY = anchorTile.gridY;
      let found = false;

      for (let radius = 1; radius <= 25 && !found; radius++) {
        for (let dx = -radius; dx <= radius && !found; dx++) {
          for (let dy = -radius; dy <= radius && !found; dy++) {
            const cx = baseX + dx;
            const cy = baseY + dy;
            if (!inTargetZone(cx)) continue;
            if (
              !usedCoords.has(`${cx},${cy}`) &&
              isAdjacentToInZone(cx, cy, zoneAdjacencyFilter)
            ) {
              x = cx;
              y = cy;
              found = true;
            }
          }
        }
      }
    }

    const finalType: BlockTileType = x === 2 || x === 7 ? 'bridge' : 'standard';
    const cleanTitle =
      finalType !== 'bridge'
        ? t.title.replace(/\bbridge\b/gi, 'Synthesis').trim()
        : t.title;

    usedCoords.add(`${x},${y}`);
    sanitized.push({
      ...t,
      title: cleanTitle,
      gridX: x,
      gridY: y,
      tileType: finalType,
    });
  }

  // Place offshore Application Islands in 1-2 tile clusters anchored directly to each Strait Bridge at x = 7
  const straitBridges = sanitized.filter((s) => s.tileType === 'bridge' && s.gridX === 7);
  if (rawIslandTiles.length > 0 && straitBridges.length > 0) {
    rawIslandTiles.forEach((islandTile, i) => {
      const clusterIdx = Math.min(straitBridges.length - 1, Math.floor(i / 2));
      const posInCluster = i % 2; // 0 = tile directly off bridge at (8, bridgeY), 1 = second tile at (9, bridgeY)
      const bridge = straitBridges[clusterIdx];
      const ix = 8 + posInCluster;
      const iy = bridge.gridY;
      const cleanTitle = islandTile.title.replace(/\bbridge\b/gi, 'Application').trim();

      if (!usedCoords.has(`${ix},${iy}`)) {
        usedCoords.add(`${ix},${iy}`);
        sanitized.push({
          ...islandTile,
          title: cleanTitle,
          gridX: ix,
          gridY: iy,
          tileType: 'island',
        });
      }
    });
  }

  return sanitized;
}

/**
 * Picks 2-3 scattered starting hubs strictly on the West Mainland (gridX <= 1, never bridges/islands)
 * so only 2-3 tiles total are revealed at the start of a course.
 */
function pickScatteredSpawnIds<T extends { gridX: number; gridY: number; tileType?: BlockTileType }>(
  tiles: T[]
): Set<string> {
  const westMainland = tiles.filter(
    (t) => t.tileType !== 'bridge' && t.tileType !== 'island' && t.gridX <= 1
  );

  const pool =
    westMainland.length > 0
      ? westMainland
      : tiles.filter((t) => t.tileType === 'standard' && t.gridX < 7);

  const hubs: T[] = [];

  if (pool.length > 0) {
    const origin = pool.find((t) => t.gridX === 0 && t.gridY === 0) || pool[0];
    hubs.push(origin);
  }

  const targetTotalRevealed = pool.length >= 6 ? 3 : pool.length >= 2 ? 2 : 1;

  while (hubs.length < targetTotalRevealed && hubs.length < pool.length) {
    let bestTile: T | null = null;
    let bestMinDist = -1;

    for (const candidate of pool) {
      if (hubs.includes(candidate)) continue;
      const minDist = Math.min(
        ...hubs.map(
          (c) => Math.abs(c.gridX - candidate.gridX) + Math.abs(c.gridY - candidate.gridY)
        )
      );
      if (minDist > bestMinDist) {
        bestMinDist = minDist;
        bestTile = candidate;
      }
    }

    if (!bestTile || bestMinDist < 2) break;
    hubs.push(bestTile);
  }

  return new Set(hubs.map((t) => `${t.gridX},${t.gridY}`));
}

/** Shared helper to rebuild a course's tiles from Markdown while preserving all existing mastery progress */
async function rebuildCourseBlocksFromMarkdown(
  courseId: number,
  rawMarkdown: string,
  domain: CourseDomain
) {
  const existingBlocks = await db
    .select()
    .from(blocks)
    .where(eq(blocks.courseId, courseId));

  const progressByKey = new Map<
    string,
    {
      status: string;
      currentLevel: number;
      masteryScore: number;
      lastFeedback: string | null;
      lastStudiedAt: Date | null;
      isHydrated: boolean;
      lessonMarkdown: string;
      examples: string[];
      explainedSimply: string;
      smallHurdle: PracticeSetData;
      largeHurdle: GoldMasteryData;
    }
  >();

  for (const b of existingBlocks) {
    const saved = {
      status: b.status,
      currentLevel: b.currentLevel,
      masteryScore: b.masteryScore,
      lastFeedback: b.lastFeedback,
      lastStudiedAt: b.lastStudiedAt,
      isHydrated: b.isHydrated,
      lessonMarkdown: b.lessonMarkdown,
      examples: b.examples,
      explainedSimply: b.explainedSimply,
      smallHurdle: b.smallHurdle,
      largeHurdle: b.largeHurdle,
    };
    progressByKey.set(b.slug.toLowerCase().trim(), saved);
    progressByKey.set(b.title.toLowerCase().trim(), saved);
  }

  const parsed = await generateBlueprintFromGroq(rawMarkdown, domain);
  const sanitizedTiles = sanitizeBlueprintTiles(parsed.tiles || []);
  if (sanitizedTiles.length === 0) {
    throw new Error('Failed to generate tiles from Markdown.');
  }

  const scatteredSpawns = pickScatteredSpawnIds(sanitizedTiles);

  const rebuiltRows = sanitizedTiles.map((t) => {
    const match =
      progressByKey.get(t.slug.toLowerCase().trim()) ||
      progressByKey.get(t.title.toLowerCase().trim());

    const requiredLevels = t.tileType === 'bridge' ? 3 : 5;
    const savedLevel = match?.currentLevel ?? 1;

    const keepHydration =
      Boolean(match?.isHydrated) &&
      ((t.tileType === 'bridge' && (match?.smallHurdle?.levels?.length ?? 0) <= 3) ||
        (t.tileType !== 'bridge' && (match?.smallHurdle?.levels?.length ?? 0) >= 5));

    const isGold = match?.status === 'gold' || match?.status === 'mastered';
    const isFullyCleared =
      isGold ||
      ((match?.status === 'cleared' || match?.status === 'small_cleared') &&
        savedLevel > requiredLevels) ||
      savedLevel > requiredLevels;

    const isInProgress = !isFullyCleared && savedLevel > 1;

    const status = isGold
      ? 'gold'
      : isFullyCleared
      ? 'cleared'
      : isInProgress || scatteredSpawns.has(`${t.gridX},${t.gridY}`)
      ? 'revealed'
      : 'clouded';

    return {
      courseId,
      slug: t.slug,
      title: t.title,
      conceptScope: t.conceptScope || t.title,
      biomeName: t.biomeName || 'Discovery Frontier',
      tileType: t.tileType,
      gridX: t.gridX,
      gridY: t.gridY,
      prerequisiteSlugs: t.prerequisiteSlugs || [],
      isHydrated: keepHydration,
      currentLevel: savedLevel,
      lessonMarkdown: keepHydration ? match!.lessonMarkdown : '',
      examples: keepHydration ? match!.examples : [],
      explainedSimply: keepHydration ? match!.explainedSimply : '',
      smallHurdle: keepHydration ? match!.smallHurdle : { questions: [] },
      largeHurdle: keepHydration
        ? match!.largeHurdle
        : {
            scenarioPrompt: '',
            rubricCriteria: [],
            referenceSolution: '',
          },
      status,
      masteryScore: match?.masteryScore ?? 0,
      lastFeedback: match?.lastFeedback ?? null,
      lastStudiedAt: match?.lastStudiedAt ?? null,
    };
  });

  const clearedCoords = rebuiltRows
    .filter((r) => r.status === 'cleared' || r.status === 'gold')
    .map((r) => [r.gridX, r.gridY]);

  for (const row of rebuiltRows) {
    if (row.status === 'clouded') {
      const adjacentToCleared = clearedCoords.some(
        ([cx, cy]) => Math.abs(cx - row.gridX) + Math.abs(cy - row.gridY) === 1
      );
      if (adjacentToCleared) {
        row.status = 'revealed';
      }
    }
  }

  await db.delete(blocks).where(eq(blocks.courseId, courseId));
  for (let i = 0; i < rebuiltRows.length; i += 100) {
    await db.insert(blocks).values(rebuiltRows.slice(i, i + 100));
  }

  return rebuiltRows.length;
}

export async function generateCourseFromMarkdown(
  rawMarkdown: string,
  domain: CourseDomain = 'misc'
) {
  if (!rawMarkdown || rawMarkdown.trim().length < 20) {
    throw new Error('Please paste more detailed Markdown course content.');
  }

  await ensureTablesExist();

  const parsed = await generateBlueprintFromGroq(rawMarkdown, domain);
  const sanitizedTiles = sanitizeBlueprintTiles(parsed.tiles || []);
  const scatteredSpawns = pickScatteredSpawnIds(sanitizedTiles);

  const [newCourse] = await db
    .insert(courses)
    .values({
      title: parsed.title || 'Untitled Sandblocks Course',
      description: parsed.description || 'AI-generated mastery course.',
      domain,
      sourceMarkdown: rawMarkdown,
    })
    .returning();

  const rowsToInsert = sanitizedTiles.map((t) => ({
    courseId: newCourse.id,
    slug: t.slug,
    title: t.title,
    conceptScope: t.conceptScope || t.title,
    biomeName: t.biomeName || 'Discovery Frontier',
    tileType: t.tileType,
    gridX: t.gridX,
    gridY: t.gridY,
    prerequisiteSlugs: t.prerequisiteSlugs || [],
    isHydrated: false,
    lessonMarkdown: '',
    examples: [],
    explainedSimply: '',
    smallHurdle: { questions: [] },
    largeHurdle: {
      scenarioPrompt: '',
      rubricCriteria: [],
      referenceSolution: '',
    },
    status: scatteredSpawns.has(`${t.gridX},${t.gridY}`) ? 'revealed' : 'clouded',
  }));

  for (let i = 0; i < rowsToInsert.length; i += 100) {
    await db.insert(blocks).values(rowsToInsert.slice(i, i + 100));
  }

  redirect(`/course/${newCourse.id}`);
}

/** #2 & #3 Helper: Structures raw notes OR expands dense existing Markdown into granular ## / ### Sandblocks Markdown */
export async function synthesizeStructuredMarkdown(
  rawInput: string,
  domain: CourseDomain = 'misc',
  mode: 'structure' | 'expand' = 'structure'
): Promise<{ markdown: string }> {
  if (!rawInput || rawInput.trim().length < 15) {
    throw new Error('Please enter notes, a syllabus, or a topic outline first.');
  }

  const modeDirective =
    mode === 'expand'
      ? `EXPANSION MODE: The user's existing course Markdown is too condensed. Break every broad ## or ### section into 2-3 granular ### sub-concept sections (aiming for 24-36 total ### headings across the document) so every single theorem, formula, edge-case trap, and applied case study gets its own dedicated section.`
      : `SYNTHESIS MODE: Transform the user's raw lecture notes, textbook paste, or topic list into clean, canonical Sandblocks Course Markdown. Create 16 to 30 atomic ### sections grouped under 3-5 ## Unit headings, plus a dedicated "## Applied Case Studies & Proof Drills" section at the end for offshore Application Islands.`;

  const systemPrompt = `You are a curriculum designer for Sandblocks (an active-recall mastery map where each ### section becomes one 5-level tile).
${getDomainGuidance(domain)}

${modeDirective}

Format rules:
- Start with "# Course Title" and a 1-2 sentence overview.
- Use "## Unit Name" for major regions/biomes, and "### Atomic Concept Title" (2-4 words) for every individual tile.
- Under each "###" heading, write 2-4 crisp bullet points covering: core definition/formula, why it works (intuition), and a common exam trap or boundary condition.
- Keep total output around 900-1,600 words so it generates cleanly and maps to a rich 20-36 tile board.

Respond ONLY with valid JSON:
{
  "markdown": "# Course Title\\n\\n..."
}`;

  const res = await callGroqJson<{ markdown?: string }>(
    systemPrompt,
    rawInput.slice(0, 7500),
    3800
  );

  if (!res.markdown || res.markdown.trim().length < 30) {
    throw new Error('Failed to generate structured Markdown.');
  }

  return { markdown: res.markdown.trim() };
}

/** #3: Save edited sourceMarkdown on an existing course and rebuild the tile map */
export async function updateCourseMarkdownAndRebuild(
  courseId: number,
  updatedMarkdown: string
) {
  if (!updatedMarkdown || updatedMarkdown.trim().length < 20) {
    throw new Error('Markdown content cannot be empty.');
  }

  await ensureTablesExist();

  const [course] = await db.select().from(courses).where(eq(courses.id, courseId));
  if (!course) {
    throw new Error('Course not found.');
  }

  await db
    .update(courses)
    .set({ sourceMarkdown: updatedMarkdown })
    .where(eq(courses.id, courseId));

  const newTileCount = await rebuildCourseBlocksFromMarkdown(
    courseId,
    updatedMarkdown,
    (course.domain as CourseDomain) || 'misc'
  );

  revalidatePath('/');
  revalidatePath(`/course/${courseId}`);
  return { newTileCount };
}

/** #4: In-place Zone-Constrained Spiral Outgrowth split of a single broad tile into 3-4 atomic sub-tiles */
export async function splitBlockInPlace(blockId: number) {
  await ensureTablesExist();

  const [targetBlock] = await db.select().from(blocks).where(eq(blocks.id, blockId));
  if (!targetBlock) {
    throw new Error('Tile not found.');
  }

  if (targetBlock.tileType === 'bridge' || targetBlock.gridX === 2 || targetBlock.gridX === 7) {
    throw new Error('Bridge crossings cannot be split into sub-tiles.');
  }

  const [course] = await db
    .select()
    .from(courses)
    .where(eq(courses.id, targetBlock.courseId));

  const domain = (course?.domain as CourseDomain) || 'misc';

  const systemPrompt = `Decompose ONE broad Sandblocks concept tile into 3 or 4 narrower, atomic sub-concept tiles (each suitable for a 5-level mastery drill).
${getDomainGuidance(domain)}

Rules:
- Return 3 or 4 sub-tiles in logical progression (foundational -> computational/mechanistic -> edge-case/application).
- Keep titles 2-4 words and conceptScope 1 plain-English sentence (avoid backslashes in JSON strings).

Respond ONLY with valid JSON:
{
  "subTiles": [
    {
      "slug": "kebab-slug",
      "title": "Sub-Concept Title",
      "conceptScope": "One plain-English sentence."
    }
  ]
}`;

  const generated = await callGroqJson<{
    subTiles?: { slug: string; title: string; conceptScope: string }[];
  }>(
    systemPrompt,
    JSON.stringify({
      courseTitle: course?.title ?? '',
      parentTitle: targetBlock.title,
      parentScope: targetBlock.conceptScope,
      biomeName: targetBlock.biomeName,
      courseContext: (course?.sourceMarkdown ?? '').slice(0, 2000),
    }),
    1500
  );

  const subTiles = Array.isArray(generated.subTiles) ? generated.subTiles.slice(0, 4) : [];
  if (subTiles.length < 2) {
    throw new Error('Could not split this tile into multiple sub-concepts.');
  }

  const allBlocks = await db
    .select()
    .from(blocks)
    .where(eq(blocks.courseId, targetBlock.courseId));

  const occupied = new Set(allBlocks.map((b) => `${b.gridX},${b.gridY}`));
  const isIsland = targetBlock.tileType === 'island' || targetBlock.gridX >= 8;
  const isEast = !isIsland && targetBlock.gridX >= 3 && targetBlock.gridX <= 6;

  // Keep original tile anchored at (gridX, gridY) as sub-tile #0
  const assignedCoords: { x: number; y: number }[] = [
    { x: targetBlock.gridX, y: targetBlock.gridY },
  ];

  const dirs = [
    [0, 1],
    [0, -1],
    [-1, 0],
    [1, 0],
  ];

  // Spiral outward into nearest open cells within the same landmass zone
  for (let sIdx = 1; sIdx < subTiles.length; sIdx++) {
    let placed: { x: number; y: number } | null = null;

    for (let radius = 1; radius <= 12 && !placed; radius++) {
      for (const anchor of assignedCoords) {
        if (placed) break;
        for (const [dx, dy] of dirs) {
          const cx = anchor.x + dx * radius;
          const cy = anchor.y + dy * (radius === 1 ? 1 : 0);

          if (isIsland && cx < 8) continue;
          if (isEast && (cx < 3 || cx > 6)) continue;
          if (!isIsland && !isEast && cx > 1) continue;

          if (!occupied.has(`${cx},${cy}`)) {
            occupied.add(`${cx},${cy}`);
            placed = { x: cx, y: cy };
            break;
          }
        }
      }
    }

    // Fallback scan across full zone bounding box
    if (!placed) {
      for (let radius = 1; radius <= 20 && !placed; radius++) {
        for (let dx = -radius; dx <= radius && !placed; dx++) {
          for (let dy = -radius; dy <= radius && !placed; dy++) {
            const cx = targetBlock.gridX + dx;
            const cy = targetBlock.gridY + dy;
            if (isIsland && cx < 8) continue;
            if (isEast && (cx < 3 || cx > 6)) continue;
            if (!isIsland && !isEast && cx > 1) continue;
            if (!occupied.has(`${cx},${cy}`)) {
              occupied.add(`${cx},${cy}`);
              placed = { x: cx, y: cy };
            }
          }
        }
      }
    }

    if (placed) {
      assignedCoords.push(placed);
    }
  }

  // Update original tile in place as sub-tile #0
  const first = subTiles[0];
  await db
    .update(blocks)
    .set({
      slug: `${first.slug || targetBlock.slug}-1`,
      title: first.title,
      conceptScope: first.conceptScope || first.title,
      isHydrated: false,
      lessonMarkdown: '',
      smallHurdle: { questions: [] },
    })
    .where(eq(blocks.id, targetBlock.id));

  // Insert remaining sub-tiles at the newly claimed adjacent coordinates
  const extraRows = subTiles.slice(1, assignedCoords.length).map((st, idx) => {
    const coord = assignedCoords[idx + 1];
    return {
      courseId: targetBlock.courseId,
      slug: `${st.slug || targetBlock.slug}-${idx + 2}-${Date.now()}`,
      title: st.title,
      conceptScope: st.conceptScope || st.title,
      biomeName: targetBlock.biomeName || 'Discovery Frontier',
      tileType: isIsland ? ('island' as const) : ('standard' as const),
      gridX: coord.x,
      gridY: coord.y,
      prerequisiteSlugs: [targetBlock.slug],
      isHydrated: false,
      lessonMarkdown: '',
      examples: [],
      explainedSimply: '',
      smallHurdle: { questions: [] },
      largeHurdle: {
        scenarioPrompt: '',
        rubricCriteria: [],
        referenceSolution: '',
      },
      status: targetBlock.status === 'clouded' ? 'clouded' : 'revealed',
    };
  });

  if (extraRows.length > 0) {
    await db.insert(blocks).values(extraRows);
  }

  revalidatePath(`/course/${targetBlock.courseId}`);
  return { createdCount: 1 + extraRows.length };
}

export async function refreshAllCourses() {
  await ensureTablesExist();
  const allCourses = await db.select().from(courses);

  let refreshedCount = 0;
  let totalNewTiles = 0;

  for (let cIdx = 0; cIdx < allCourses.length; cIdx++) {
    const course = allCourses[cIdx];
    if (cIdx > 0) {
      await sleep(1500);
    }

    const existingBlocks = await db
      .select()
      .from(blocks)
      .where(eq(blocks.courseId, course.id));

    const effectiveMarkdown =
      course.sourceMarkdown && course.sourceMarkdown.trim().length >= 20
        ? course.sourceMarkdown
        : `# ${course.title}\n${course.description}\n\n` +
          existingBlocks
            .map((b) => `## ${b.title}\n${b.conceptScope || b.lessonMarkdown}`)
            .join('\n\n');

    if (effectiveMarkdown.trim().length < 20) continue;

    const tileCount = await rebuildCourseBlocksFromMarkdown(
      course.id,
      effectiveMarkdown,
      (course.domain as CourseDomain) || 'misc'
    );

    refreshedCount += 1;
    totalNewTiles += tileCount;
  }

  revalidatePath('/');
  return { refreshedCount, totalNewTiles };
}
