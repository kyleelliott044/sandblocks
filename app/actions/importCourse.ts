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
      return 'MATH: Decompose into definitions, concrete computational tiles, general theorems, proof mechanisms, and counterexample edge cases. Give clusters playful math biome names like "Epsilon Atoll", "Cauchy Cliffs", "Cantor Dust Cay", "Eigenvalue Peak", or "Nullspace Hollow".';
    case 'econ':
      return 'ECON: Decompose into intuition, causal mechanisms, comparative statics shifts, equilibrium conditions, and welfare tradeoffs. Give clusters playful econ biome names like "Deadweight Shoals", "Ceteris Paribus Keys", "Stagflation Ridge", or "Elasticity Estuary".';
    case 'finance':
      return 'FINANCE: Decompose into instrument mechanics, cash-flow timing, valuation formulas, risk sensitivities, and arbitrage bounds. Give clusters playful finance biome names like "Convexity Cove", "Arbitrage Archipelago", "Duration Dunes", or "Yield Curve Cay".';
    default:
      return 'GENERAL: Decompose into mental models, mechanisms, concrete examples, frameworks, and synthesis tiles. Give clusters memorable, playful biome names themed to the topic (e.g. "First-Principles Fjord", "Edge-Case Atoll").';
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
      temperature: 0.35,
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
        // Fall through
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
  const systemPrompt = `Curriculum architect for Sandblocks: decompose Markdown into an organic multi-island ocean archipelago where every empty cell is sea water.
${getDomainGuidance(domain)}

Rules:
1. Create 1 tile per distinct atomic concept/heading (12 to 22 tiles total). Keep titles 2-4 words and conceptScope 1 plain-English sentence (no backslashes in JSON strings).
2. Group tiles into 3 to 4 distinct islands separated by open ocean water, connected by single-tile "bridge" crossings (either East-West or North-South):
   - Starter Island (4-6 "standard" tiles around (0,0)): Core foundations & definitions.
   - Central Island (5-8 "standard" tiles): Core theorems, mechanisms & synthesis, linked to the Starter Island via 1 "bridge" tile.
   - Northern/Southern Reef Island (3-5 "standard" tiles): Edge cases & extensions, linked via 1 "bridge" tile.
   - 1-2 Offshore Application Atolls (1-2 "island" tiles each): Applied case studies/proof drills surrounded by open water, each entered via 1 "bridge" tile.
3. Assign every island/region a whimsical "biomeName" (2-3 words).

Respond ONLY with valid JSON:
{
  "title": "Course Title",
  "description": "1-2 sentence overview",
  "tiles": [
    {
      "slug": "kebab-slug",
      "title": "Atomic Concept",
      "conceptScope": "One plain-English sentence.",
      "biomeName": "Epsilon Atoll",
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
  const wave1Prompt = `Curriculum architect for Sandblocks (WAVE 1 of 2 — Core Archipelago): decompose the foundational and intermediate concepts of this dense Markdown into 16 to 20 granular atomic tiles.
${getDomainGuidance(domain)}

Rules:
1. Keep titles 2-4 words and conceptScope 1 plain-English sentence (no backslashes in JSON strings).
2. Assign every cluster a whimsical "biomeName" (2-3 words).
3. Use "standard" for mainland/island tiles and "bridge" for 2 inter-island sea crossings.

Respond ONLY with valid JSON:
{
  "title": "Course Title",
  "description": "1-2 sentence overview",
  "tiles": [
    {
      "slug": "kebab-slug",
      "title": "Atomic Concept",
      "conceptScope": "One plain-English sentence.",
      "biomeName": "Epsilon Atoll",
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

  const wave2Prompt = `Curriculum architect for Sandblocks (WAVE 2 of 2 — Outer Islands & Applied Atolls): inspect "alreadyPlannedTitles" and decompose all remaining sub-topics, edge-case traps, counterexamples, and applied case studies into 14 to 18 BRAND-NEW atomic tiles (zero overlap with alreadyPlannedTitles).
${getDomainGuidance(domain)}

Rules:
1. Keep titles 2-4 words and conceptScope 1 plain-English sentence (no backslashes in JSON strings).
2. Include 2-4 applied case-study tiles marked "tileType": "island" and 1-2 "bridge" tiles.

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
      "gridX": 6,
      "gridY": 2,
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

/** Deterministic PRNG seeded by course title so every course gets a distinct archipelago silhouette */
function createSeededRng(seedStr: string) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < seedStr.length; i++) {
    h ^= seedStr.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return () => {
    h += 0x6d2b79f5;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Sculpts an organic, non-uniform archipelago where EVERY empty cell is ocean water:
 * - Splits tiles into 3 to 5 distinct islands separated by open water channels (>= 1 cell gap)
 * - Grows each island organically via seeded random-walk accretion (creating peninsulas, bays & coves)
 * - Connects islands via single-tile bridges spanning water either horizontally (E/W) or vertically (N/S)
 * - Places 1-2 tile offshore Application Islands surrounded by open water on all sides
 */
function sculptArchipelago(rawTiles: BlueprintTile[], courseSeed: string) {
  if (rawTiles.length === 0) return [];
  const rng = createSeededRng(courseSeed);

  const dirs: [number, number][] = [
    [1, 0],
    [0, 1],
    [-1, 0],
    [0, -1],
  ];

  // Separate explicit application island tiles (up to 4 tiles -> one or two 1-2 tile islands)
  const explicitIslands = rawTiles.filter((t) => t.tileType === 'island').slice(0, 4);
  const explicitIslandSet = new Set(explicitIslands);
  const nonIslandRaw = rawTiles.filter((t) => !explicitIslandSet.has(t));

  // Ensure we have 1-2 Application Island tiles even if AI didn't tag any
  const appTiles: BlueprintTile[] =
    explicitIslands.length > 0
      ? explicitIslands
      : nonIslandRaw.length >= 10
      ? nonIslandRaw.splice(-2, 2)
      : [];

  // Pull out bridge candidates vs regular land tiles
  const bridgePool = nonIslandRaw.filter((t) => t.tileType === 'bridge');
  const landPool = nonIslandRaw.filter((t) => t.tileType !== 'bridge');

  // Decide how many main islands to sculpt (2 to 4 depending on course size)
  const numMainIslands =
    landPool.length >= 24 ? 4 : landPool.length >= 12 ? 3 : landPool.length >= 6 ? 2 : 1;

  // Partition landPool into organic chunks for each island
  const islandChunks: BlueprintTile[][] = Array.from({ length: numMainIslands }, () => []);
  landPool.forEach((tile, idx) => {
    const bucket = Math.min(
      numMainIslands - 1,
      Math.floor((idx / Math.max(1, landPool.length)) * numMainIslands)
    );
    islandChunks[bucket].push(tile);
  });

  const occupied = new Set<string>();
  const islandIdByCoord = new Map<string, number>();
  const result: {
    slug: string;
    title: string;
    conceptScope: string;
    biomeName: string;
    tileType: BlockTileType;
    gridX: number;
    gridY: number;
    prerequisiteSlugs: string[];
  }[] = [];

  // Helper: check if (x,y) is free AND doesn't touch any OTHER island orthogonally (keeps water channels open!)
  const canPlaceOnIsland = (x: number, y: number, islandIdx: number) => {
    if (occupied.has(`${x},${y}`)) return false;
    for (const [dx, dy] of dirs) {
      const nKey = `${x + dx},${y + dy}`;
      const owner = islandIdByCoord.get(nKey);
      if (owner !== undefined && owner !== islandIdx) {
        return false;
      }
    }
    return true;
  };

  // Helper: grow an organic coastline blob of `count` cells starting from (startX, startY)
  const growOrganicIsland = (
    tiles: BlueprintTile[],
    startX: number,
    startY: number,
    islandIdx: number,
    asIslandType = false
  ) => {
    const placedCoords: [number, number][] = [];

    for (let i = 0; i < tiles.length; i++) {
      const t = tiles[i];
      let px = startX;
      let py = startY;

      if (i > 0) {
        // Pick a random existing cell on this island and step in a biased organic direction
        const candidates: [number, number][] = [];
        for (const [bx, by] of placedCoords) {
          for (const [dx, dy] of dirs) {
            const nx = bx + dx;
            const ny = by + dy;
            if (canPlaceOnIsland(nx, ny, islandIdx)) {
              candidates.push([nx, ny]);
            }
          }
        }

        if (candidates.length > 0) {
          // Prefer candidates with 1-2 neighbors (creates natural peninsulas & coves instead of rigid squares)
          candidates.sort((a, b) => {
            const nA = dirs.filter(([dx, dy]) =>
              placedCoords.some(([px0, py0]) => px0 === a[0] + dx && py0 === a[1] + dy)
            ).length;
            const nB = dirs.filter(([dx, dy]) =>
              placedCoords.some(([px0, py0]) => px0 === b[0] + dx && py0 === b[1] + dy)
            ).length;
            const scoreA = nA === 2 ? 0 : nA === 1 ? 1 : 2;
            const scoreB = nB === 2 ? 0 : nB === 1 ? 1 : 2;
            return scoreA - scoreB + (rng() - 0.5) * 1.4;
          });
          [px, py] = candidates[0];
        } else {
          // Fallback spiral search
          let found = false;
          for (let r = 1; r <= 15 && !found; r++) {
            for (let dx = -r; dx <= r && !found; dx++) {
              for (let dy = -r; dy <= r && !found; dy++) {
                if (canPlaceOnIsland(startX + dx, startY + dy, islandIdx)) {
                  px = startX + dx;
                  py = startY + dy;
                  found = true;
                }
              }
            }
          }
        }
      }

      occupied.add(`${px},${py}`);
      islandIdByCoord.set(`${px},${py}`, islandIdx);
      placedCoords.push([px, py]);

      const cleanTitle = t.title.replace(/\bbridge\b/gi, 'Synthesis').trim();
      result.push({
        slug: t.slug,
        title: cleanTitle,
        conceptScope: t.conceptScope || cleanTitle,
        biomeName: (t.biomeName || 'Discovery Atoll').trim(),
        tileType: asIslandType ? 'island' : 'standard',
        gridX: px,
        gridY: py,
        prerequisiteSlugs: t.prerequisiteSlugs || [],
      });
    }

    return placedCoords;
  };

  // 1. Sculpt Starter Island #0 around (0,0)
  const islandCoordsList: [number, number][][] = [];
  if (islandChunks[0]?.length > 0) {
    islandCoordsList.push(growOrganicIsland(islandChunks[0], 0, 0, 0, false));
  }

  // Available directions to branch subsequent islands across open water (E, S, N, NE, SE)
  const branchVectors: [number, number][] = [
    [1, 0], // East across water strait
    [0, 1], // South across water channel
    [0, -1], // North across water channel
    [1, 0], // Eastward archipelago chain
  ];
  // Rotate starting branch direction per course so maps have varied silhouettes
  const rot = Math.floor(rng() * 3);
  const rotatedVectors = [
    ...branchVectors.slice(rot),
    ...branchVectors.slice(0, rot),
  ];

  // 2. For each subsequent main island, pick a coastal cell on an existing island,
  // place a 1-tile water Bridge (bx, by), and grow the new island starting 1 cell beyond the bridge!
  for (let iIdx = 1; iIdx < islandChunks.length; iIdx++) {
    const chunk = islandChunks[iIdx];
    if (!chunk || chunk.length === 0) continue;

    const parentCoords = islandCoordsList[iIdx - 1] || islandCoordsList[0];
    const [prefDx, prefDy] = rotatedVectors[(iIdx - 1) % rotatedVectors.length];
    const orderedDirs: [number, number][] = [
      [prefDx, prefDy],
      ...dirs.filter(([dx, dy]) => dx !== prefDx || dy !== prefDy),
    ];

    let chosenBridge: [number, number] | null = null;
    let chosenLanding: [number, number] | null = null;

    // Shuffle parent coastal cells for organic bridge anchor selection
    const shuffledCoast = [...parentCoords].sort(() => rng() - 0.5);

    for (const [cx, cy] of shuffledCoast) {
      if (chosenBridge) break;
      for (const [dx, dy] of orderedDirs) {
        const bx = cx + dx;
        const by = cy + dy;
        const lx = cx + dx * 2;
        const ly = cy + dy * 2;

        // Bridge cell (bx, by) must be open water and only touch the parent island at (cx, cy)
        const bridgeTouchesOther = dirs.some(([odx, ody]) => {
          const nx = bx + odx;
          const ny = by + ody;
          if (nx === cx && ny === cy) return false;
          return occupied.has(`${nx},${ny}`);
        });

        // Landing cell (lx, ly) must have open water clearance so the new island doesn't collide
        const landingClear =
          !occupied.has(`${lx},${ly}`) &&
          dirs.every(([odx, ody]) => {
            const nx = lx + odx;
            const ny = ly + ody;
            if (nx === bx && ny === by) return false;
            return !occupied.has(`${nx},${ny}`);
          });

        if (!occupied.has(`${bx},${by}`) && !bridgeTouchesOther && landingClear) {
          chosenBridge = [bx, by];
          chosenLanding = [lx, ly];
          break;
        }
      }
    }

    if (chosenBridge && chosenLanding) {
      const [bx, by] = chosenBridge;
      const [lx, ly] = chosenLanding;
      const bridgeTile = bridgePool.shift();

      occupied.add(`${bx},${by}`);
      islandIdByCoord.set(`${bx},${by}`, -1); // -1 = bridge over water
      result.push({
        slug: bridgeTile?.slug || `sea-bridge-${iIdx}`,
        title: bridgeTile?.title || `Strait Crossing ${iIdx}`,
        conceptScope:
          bridgeTile?.conceptScope ||
          'Synthesize concepts from the current island to cross the strait.',
        biomeName: bridgeTile?.biomeName || 'Strait Crossing',
        tileType: 'bridge',
        gridX: bx,
        gridY: by,
        prerequisiteSlugs: bridgeTile?.prerequisiteSlugs || [],
      });

      islandCoordsList.push(growOrganicIsland(chunk, lx, ly, iIdx, false));
    } else {
      // Fallback: attach onto island 0 if completely boxed in
      islandCoordsList.push(growOrganicIsland(chunk, 0, 0, 0, false));
    }
  }

  // 3. Place 1-2 tile offshore Application Islands (each with its own 1-tile bridge entry)
  if (appTiles.length > 0) {
    const appClusters: BlueprintTile[][] = [];
    for (let i = 0; i < appTiles.length; i += 2) {
      appClusters.push(appTiles.slice(i, i + 2));
    }

    appClusters.forEach((cluster, cIdx) => {
      const hostCoords =
        islandCoordsList[islandCoordsList.length - 1] || islandCoordsList[0];
      const shuffledCoast = [...hostCoords].sort(() => rng() - 0.5);

      let placedApp = false;
      for (const [cx, cy] of shuffledCoast) {
        if (placedApp) break;
        for (const [dx, dy] of dirs) {
          const bx = cx + dx;
          const by = cy + dy;
          const lx = cx + dx * 2;
          const ly = cy + dy * 2;

          const bridgeFree =
            !occupied.has(`${bx},${by}`) &&
            dirs.every(([odx, ody]) => {
              const nx = bx + odx;
              const ny = by + ody;
              return (nx === cx && ny === cy) || !occupied.has(`${nx},${ny}`);
            });

          const landingFree =
            !occupied.has(`${lx},${ly}`) &&
            dirs.every(([odx, ody]) => {
              const nx = lx + odx;
              const ny = ly + ody;
              return (nx === bx && ny === by) || !occupied.has(`${nx},${ny}`);
            });

          if (bridgeFree && landingFree) {
            const bridgeTile = bridgePool.shift();
            occupied.add(`${bx},${by}`);
            islandIdByCoord.set(`${bx},${by}`, -1);
            result.push({
              slug: bridgeTile?.slug || `atoll-bridge-${cIdx + 1}`,
              title: bridgeTile?.title || 'Application Causeway',
              conceptScope:
                bridgeTile?.conceptScope ||
                'Connect theory to applied problem-solving across the lagoon.',
              biomeName: 'Lagoon Causeway',
              tileType: 'bridge',
              gridX: bx,
              gridY: by,
              prerequisiteSlugs: [],
            });

            growOrganicIsland(cluster, lx, ly, 100 + cIdx, true);
            placedApp = true;
            break;
          }
        }
      }
    });
  }

  return result;
}

/**
 * Picks 2-3 scattered starting hubs strictly on the Starter Island (island 0, around (0,0)),
 * keeping bridges and distant islands shrouded in clouds until unlocked.
 */
function pickScatteredSpawnIds<T extends { gridX: number; gridY: number; tileType?: BlockTileType }>(
  tiles: T[]
): Set<string> {
  // Find connected component of 'standard' tiles containing (0,0) = Starter Island
  const standardMap = new Map<string, T>();
  for (const t of tiles) {
    if (t.tileType === 'standard') {
      standardMap.set(`${t.gridX},${t.gridY}`, t);
    }
  }

  const starterIsland: T[] = [];
  const visited = new Set<string>();
  const startTile = standardMap.get('0,0') || Array.from(standardMap.values())[0];

  if (startTile) {
    const queue: T[] = [startTile];
    visited.add(`${startTile.gridX},${startTile.gridY}`);
    while (queue.length > 0) {
      const curr = queue.shift()!;
      starterIsland.push(curr);
      for (const [dx, dy] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]) {
        const key = `${curr.gridX + dx},${curr.gridY + dy}`;
        if (!visited.has(key) && standardMap.has(key)) {
          visited.add(key);
          queue.push(standardMap.get(key)!);
        }
      }
    }
  }

  const pool = starterIsland.length > 0 ? starterIsland : tiles.filter((t) => t.tileType !== 'bridge');
  const hubs: T[] = [];
  if (pool.length > 0) {
    hubs.push(pool[0]);
  }

  const targetTotalRevealed = pool.length >= 6 ? 3 : pool.length >= 3 ? 2 : 1;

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

async function rebuildCourseBlocksFromMarkdown(
  courseId: number,
  courseTitle: string,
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
  const sculptedTiles = sculptArchipelago(
    parsed.tiles || [],
    `${courseTitle}-${Date.now()}`
  );
  if (sculptedTiles.length === 0) {
    throw new Error('Failed to generate tiles from Markdown.');
  }

  const scatteredSpawns = pickScatteredSpawnIds(sculptedTiles);

  const rebuiltRows = sculptedTiles.map((t) => {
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
      biomeName: t.biomeName || 'Discovery Atoll',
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
  const courseTitle = parsed.title || 'Untitled Sandblocks Course';
  const sculptedTiles = sculptArchipelago(parsed.tiles || [], courseTitle);
  const scatteredSpawns = pickScatteredSpawnIds(sculptedTiles);

  const [newCourse] = await db
    .insert(courses)
    .values({
      title: courseTitle,
      description: parsed.description || 'AI-generated mastery course.',
      domain,
      sourceMarkdown: rawMarkdown,
    })
    .returning();

  const rowsToInsert = sculptedTiles.map((t) => ({
    courseId: newCourse.id,
    slug: t.slug,
    title: t.title,
    conceptScope: t.conceptScope || t.title,
    biomeName: t.biomeName || 'Discovery Atoll',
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
- Use "## Unit Name" for major islands/biomes, and "### Atomic Concept Title" (2-4 words) for every individual tile.
- Under each "###" heading, write 2-4 crisp bullet points covering: core definition/formula, why it works (intuition), and a common exam trap or boundary condition.
- Keep total output around 900-1,600 words so it generates cleanly and maps to a rich 20-36 tile archipelago.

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
    course.title,
    updatedMarkdown,
    (course.domain as CourseDomain) || 'misc'
  );

  revalidatePath('/');
  revalidatePath(`/course/${courseId}`);
  return { newTileCount };
}

export async function splitBlockInPlace(blockId: number) {
  await ensureTablesExist();

  const [targetBlock] = await db.select().from(blocks).where(eq(blocks.id, blockId));
  if (!targetBlock) {
    throw new Error('Tile not found.');
  }

  if (targetBlock.tileType === 'bridge') {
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
  const isIsland = targetBlock.tileType === 'island';

  const assignedCoords: { x: number; y: number }[] = [
    { x: targetBlock.gridX, y: targetBlock.gridY },
  ];

  const dirs = [
    [0, 1],
    [0, -1],
    [-1, 0],
    [1, 0],
  ];

  // Spiral into adjacent water cells attached to this tile without bridging onto another island
  for (let sIdx = 1; sIdx < subTiles.length; sIdx++) {
    let placed: { x: number; y: number } | null = null;

    for (const anchor of assignedCoords) {
      if (placed) break;
      for (const [dx, dy] of dirs) {
        const cx = anchor.x + dx;
        const cy = anchor.y + dy;
        if (occupied.has(`${cx},${cy}`)) continue;

        // Avoid merging two separate islands accidentally
        const touchesForeignLand = dirs.some(([odx, ody]) => {
          const nx = cx + odx;
          const ny = cy + ody;
          if (assignedCoords.some((ac) => ac.x === nx && ac.y === ny)) return false;
          return occupied.has(`${nx},${ny}`);
        });

        if (!touchesForeignLand) {
          occupied.add(`${cx},${cy}`);
          placed = { x: cx, y: cy };
          break;
        }
      }
    }

    if (placed) {
      assignedCoords.push(placed);
    }
  }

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

  const extraRows = subTiles.slice(1, assignedCoords.length).map((st, idx) => {
    const coord = assignedCoords[idx + 1];
    return {
      courseId: targetBlock.courseId,
      slug: `${st.slug || targetBlock.slug}-${idx + 2}-${Date.now()}`,
      title: st.title,
      conceptScope: st.conceptScope || st.title,
      biomeName: targetBlock.biomeName || 'Discovery Atoll',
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
      course.title,
      effectiveMarkdown,
      (course.domain as CourseDomain) || 'misc'
    );

    refreshedCount += 1;
    totalNewTiles += tileCount;
  }

  revalidatePath('/');
  return { refreshedCount, totalNewTiles };
}
