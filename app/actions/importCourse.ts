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

// Spread across independent Groq TPM quota pools so a 429 on one model switches buckets immediately
const MODEL_FALLBACK_CHAIN = [
  'llama-3.3-70b-versatile',
  'openai/gpt-oss-20b',
  'meta-llama/llama-4-scout-17b-16e-instruct',
  'llama-3.1-8b-instant',
  'openai/gpt-oss-120b',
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

function parseGroqRetryWaitMs(response: Response, detail: string, attemptIndex: number): number {
  const msMatch = detail.match(/try again in\s+(\d+(?:\.\d+)?)\s*ms/i);
  if (msMatch) {
    return Math.min(20000, Math.ceil(Number(msMatch[1])) + 400);
  }
  const secMatch = detail.match(/try again in\s+(\d+(?:\.\d+)?)\s*s\b/i);
  if (secMatch) {
    return Math.min(20000, Math.ceil(Number(secMatch[1]) * 1000) + 400);
  }
  const retryAfterSec = Number(response.headers.get('retry-after'));
  if (!Number.isNaN(retryAfterSec) && retryAfterSec > 0) {
    return Math.min(20000, Math.ceil(retryAfterSec * 1000) + 400);
  }
  return 1200 * (attemptIndex + 1);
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
  maxTokens = 2400
): Promise<T> {
  let lastError = 'Groq API request failed.';

  for (let i = 0; i < MODEL_FALLBACK_CHAIN.length; i++) {
    const model = MODEL_FALLBACK_CHAIN[i];
    const isGptOss = model.startsWith('openai/gpt-oss');

    const payload: Record<string, unknown> = {
      model,
      temperature: 0.3,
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
      const waitMs =
        response.status === 429
          ? parseGroqRetryWaitMs(response, detail, i)
          : 700 * (i + 1);
      await sleep(waitMs);
      continue;
    }

    throw new Error(lastError);
  }

  throw new Error(lastError);
}

/** Splits large Markdown outlines cleanly along ## / ### section boundaries into ~4,600-char chunks */
function splitMarkdownIntoChunks(rawMarkdown: string, targetChunkChars = 4600): string[] {
  const trimmed = rawMarkdown.trim();
  if (trimmed.length <= targetChunkChars + 800) {
    return [trimmed];
  }

  // Split right before ## or ### headings so atomic concept sections stay intact
  const sections = trimmed.split(/(?=^#{2,3}\s+)/gm).filter((s) => s.trim().length > 0);
  if (sections.length <= 1) {
    const chunks: string[] = [];
    for (let i = 0; i < trimmed.length; i += targetChunkChars) {
      chunks.push(trimmed.slice(i, i + targetChunkChars));
    }
    return chunks.slice(0, 6);
  }

  const chunks: string[] = [];
  let current = '';

  for (const sec of sections) {
    if (current.length > 0 && current.length + sec.length > targetChunkChars) {
      chunks.push(current.trim());
      current = sec;
    } else {
      current += (current ? '\n\n' : '') + sec;
    }
  }
  if (current.trim().length > 0) {
    chunks.push(current.trim());
  }

  // Cap at 6 waves (~90-110 tiles max) so serverless actions complete reliably
  return chunks.slice(0, 6);
}

async function generateSinglePassBlueprint(
  rawMarkdown: string,
  domain: CourseDomain
): Promise<BlueprintPayload> {
  const systemPrompt = `Curriculum architect for Sandblocks: decompose Markdown into an organic multi-island ocean archipelago where every empty cell is sea water.
${getDomainGuidance(domain)}

Rules:
1. Create 1 tile per distinct atomic concept/heading (12 to 20 tiles total). Keep titles 2-4 words and conceptScope 1 plain-English sentence (no backslashes in JSON strings).
2. Group tiles into 3-4 islands separated by water channels, connected by single-tile "bridge" crossings:
   - Starter Island (4-6 "standard" tiles around (0,0)): Core foundations.
   - Central & Reef Islands ("standard" tiles): Mechanisms & edge cases, linked via 1 "bridge" tile each.
   - 1-2 Offshore Application Atolls (1-2 "island" tiles each): Applied case studies/proof drills entered via 1 "bridge" tile.
3. Assign every cluster a whimsical "biomeName" (2-3 words).

Respond ONLY with valid JSON:
{"title":"Course Title","description":"1-2 sentence overview","tiles":[{"slug":"kebab-slug","title":"Atomic Concept","conceptScope":"One plain-English sentence.","biomeName":"Epsilon Atoll","tileType":"standard","gridX":0,"gridY":0,"prerequisiteSlugs":[]}]}`;

  return callGroqJson<BlueprintPayload>(systemPrompt, rawMarkdown, 2400);
}

async function generateMultiWaveBlueprint(
  chunks: string[],
  domain: CourseDomain
): Promise<BlueprintPayload> {
  let courseTitle = 'Untitled Sandblocks Course';
  let courseDescription = 'AI-generated mastery course.';
  const combined: BlueprintTile[] = [];
  const seen = new Set<string>();

  for (let wIdx = 0; wIdx < chunks.length; wIdx++) {
    if (wIdx > 0) {
      await sleep(1400);
    }

    const isFirstWave = wIdx === 0;
    const isLastWave = wIdx === chunks.length - 1;
    const waveNum = wIdx + 1;
    const totalWaves = chunks.length;

    const wavePrompt = isFirstWave
      ? `Curriculum architect for Sandblocks (WAVE 1 of ${totalWaves} — Core Archipelago): decompose EVERY distinct atomic concept/heading in this section of the course outline into granular atomic tiles (14 to 20 tiles).
${getDomainGuidance(domain)}

Rules:
1. Keep titles 2-4 words and conceptScope 1 plain-English sentence (no backslashes in JSON strings).
2. Assign every sub-topic cluster a whimsical "biomeName" (2-3 words).
3. Use "standard" for island tiles and "bridge" for 1-2 inter-island sea crossings.

Respond ONLY with valid JSON:
{"title":"Course Title","description":"1-2 sentence overview","tiles":[{"slug":"kebab-slug","title":"Atomic Concept","conceptScope":"One plain-English sentence.","biomeName":"Epsilon Atoll","tileType":"standard","gridX":0,"gridY":0,"prerequisiteSlugs":[]}]}`
      : `Curriculum architect for Sandblocks (WAVE ${waveNum} of ${totalWaves} — Archipelago Expansion): decompose EVERY distinct concept/heading in this next section of the outline into 12 to 18 BRAND-NEW atomic tiles (zero overlap with alreadyPlannedTitles).
${getDomainGuidance(domain)}

Rules:
1. Keep titles 2-4 words and conceptScope 1 plain-English sentence (no backslashes in JSON strings).
2. Assign every sub-topic cluster a whimsical "biomeName" (2-3 words).
3. ${
          isLastWave
            ? 'Mark 2-4 applied case-study/synthesis tiles as "tileType": "island" and include 1-2 "bridge" tiles.'
            : 'Use "standard" for island tiles and include 1 "bridge" crossing tile.'
        }

Respond ONLY with valid JSON:
{"title":"${courseTitle.replace(/"/g, '')}","description":"1-2 sentence overview","tiles":[{"slug":"kebab-slug","title":"Atomic Concept","conceptScope":"One plain-English sentence.","biomeName":"Convexity Cove","tileType":"standard","gridX":4,"gridY":2,"prerequisiteSlugs":[]}]}`;

    const userPayload = isFirstWave
      ? chunks[wIdx]
      : JSON.stringify({
          alreadyPlannedTitles: combined.slice(-45).map((t) => t.title),
          outlineChunk: chunks[wIdx],
        });

    const waveRes = await callGroqJson<BlueprintPayload>(wavePrompt, userPayload, 2300);

    if (isFirstWave) {
      courseTitle = waveRes.title || courseTitle;
      courseDescription = waveRes.description || courseDescription;
    }

    const waveTiles = Array.isArray(waveRes.tiles) ? waveRes.tiles : [];
    for (const t of waveTiles) {
      const key = (t.title || t.slug || '').toLowerCase().trim();
      if (!key || seen.has(key)) continue;
      seen.add(key);
      combined.push({
        ...t,
        slug: `${t.slug || 'tile'}-${combined.length + 1}`,
      });
    }
  }

  return {
    title: courseTitle,
    description: courseDescription,
    tiles: combined,
  };
}

async function generateBlueprintFromGroq(
  rawMarkdown: string,
  domain: CourseDomain
): Promise<BlueprintPayload> {
  const headings = (rawMarkdown.match(/^#{1,4}\s+.+/gm) || []).length;
  const words = rawMarkdown.trim().split(/\s+/).filter(Boolean).length;
  const chunks = splitMarkdownIntoChunks(rawMarkdown, 4600);

  // If the outline has >= 18 headings even in a single compact chunk, split into 2 waves so every heading gets a tile
  if (chunks.length === 1 && (headings >= 18 || words >= 800)) {
    const mid = Math.floor(rawMarkdown.length / 2);
    const splitAt = rawMarkdown.indexOf('\n#', mid);
    if (splitAt > 200) {
      return generateMultiWaveBlueprint(
        [rawMarkdown.slice(0, splitAt).trim(), rawMarkdown.slice(splitAt).trim()],
        domain
      );
    }
  }

  if (chunks.length > 1) {
    return generateMultiWaveBlueprint(chunks, domain);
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
 * Sculpts an organic, dynamically scaled ocean archipelago supporting courses of any size (10 to 100+ tiles):
 * - Scales island count dynamically (~6-8 tiles per island, up to 12 islands)
 * - Connects islands via single-tile bridges spanning water horizontally (E/W) or vertically (N/S)
 * - Places up to 3 offshore Application Atolls (1-2 tiles each)
 * - Guarantees zero duplicate (gridX, gridY) coordinates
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

  // Allow up to 6 Application Atoll tiles (forming up to three 2-tile offshore atolls on big courses)
  const maxAppTiles = rawTiles.length >= 35 ? 6 : 4;
  const explicitIslands = rawTiles
    .filter((t) => t.tileType === 'island')
    .slice(0, maxAppTiles);
  const explicitIslandSet = new Set(explicitIslands);
  const nonIslandRaw = rawTiles.filter((t) => !explicitIslandSet.has(t));

  const appTiles: BlueprintTile[] =
    explicitIslands.length > 0
      ? explicitIslands
      : nonIslandRaw.length >= 10
      ? nonIslandRaw.splice(-2, 2)
      : [];

  const bridgePool = nonIslandRaw.filter((t) => t.tileType === 'bridge');
  const landPool = nonIslandRaw.filter((t) => t.tileType !== 'bridge');

  // Dynamically scale island count (~7 tiles per island, capped at 12 islands) so 50+ tile courses stay breathable
  const numMainIslands =
    landPool.length < 6
      ? 1
      : Math.min(12, Math.max(2, Math.ceil(landPool.length / 7)));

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

  const growOrganicIsland = (
    tiles: BlueprintTile[],
    startX: number,
    startY: number,
    islandIdx: number,
    asIslandType = false,
    existingIslandCoords: [number, number][] = []
  ) => {
    const placedCoords: [number, number][] = [...existingIslandCoords];

    for (let i = 0; i < tiles.length; i++) {
      const t = tiles[i];
      let px = startX;
      let py = startY;

      if (i > 0 || occupied.has(`${px},${py}`)) {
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
          let found = false;
          for (let r = 1; r <= 35 && !found; r++) {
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
          if (!found) {
            let fallbackX = startX;
            while (occupied.has(`${fallbackX},${startY}`)) {
              fallbackX += 1;
            }
            px = fallbackX;
            py = startY;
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

  const branchVectors: [number, number][] = [
    [1, 0],
    [0, 1],
    [0, -1],
    [1, 0],
  ];
  const rot = Math.floor(rng() * 3);
  const rotatedVectors = [
    ...branchVectors.slice(rot),
    ...branchVectors.slice(0, rot),
  ];

  // 2. Branch subsequent main islands across open water via 1-tile bridges,
  // checking recent islands first and falling back to earlier islands if an endpoint is boxed in
  for (let iIdx = 1; iIdx < islandChunks.length; iIdx++) {
    const chunk = islandChunks[iIdx];
    if (!chunk || chunk.length === 0) continue;

    const [prefDx, prefDy] = rotatedVectors[(iIdx - 1) % rotatedVectors.length];
    const orderedDirs: [number, number][] = [
      [prefDx, prefDy],
      ...dirs.filter(([dx, dy]) => dx !== prefDx || dy !== prefDy),
    ];

    let chosenBridge: [number, number] | null = null;
    let chosenLanding: [number, number] | null = null;

    // Try anchoring off the most recent island first, then walk backward through existing islands
    for (let parentIdx = islandCoordsList.length - 1; parentIdx >= 0 && !chosenBridge; parentIdx--) {
      const parentCoords = islandCoordsList[parentIdx];
      const shuffledCoast = [...parentCoords].sort(() => rng() - 0.5);

      for (const [cx, cy] of shuffledCoast) {
        if (chosenBridge) break;
        for (const [dx, dy] of orderedDirs) {
          const bx = cx + dx;
          const by = cy + dy;
          const lx = cx + dx * 2;
          const ly = cy + dy * 2;

          const bridgeTouchesOther = dirs.some(([odx, ody]) => {
            const nx = bx + odx;
            const ny = by + ody;
            if (nx === cx && ny === cy) return false;
            return occupied.has(`${nx},${ny}`);
          });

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
    }

    if (chosenBridge && chosenLanding) {
      const [bx, by] = chosenBridge;
      const [lx, ly] = chosenLanding;
      const bridgeTile = bridgePool.shift();

      occupied.add(`${bx},${by}`);
      islandIdByCoord.set(`${bx},${by}`, -1);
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
      const targetIdx = islandCoordsList.length - 1;
      islandCoordsList[targetIdx] = growOrganicIsland(
        chunk,
        islandCoordsList[targetIdx][0][0],
        islandCoordsList[targetIdx][0][1],
        targetIdx,
        false,
        islandCoordsList[targetIdx]
      );
    }
  }

  // 3. Place 1-2 tile offshore Application Atolls across different outer islands
  if (appTiles.length > 0) {
    const appClusters: BlueprintTile[][] = [];
    for (let i = 0; i < appTiles.length; i += 2) {
      appClusters.push(appTiles.slice(i, i + 2));
    }

    appClusters.forEach((cluster, cIdx) => {
      const hostIslandIdx = Math.max(
        0,
        islandCoordsList.length - 1 - (cIdx % Math.max(1, islandCoordsList.length))
      );
      const hostCoords = islandCoordsList[hostIslandIdx] || islandCoordsList[0];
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

  const finalCoords = new Set<string>();
  const finalSlugs = new Set<string>();
  return result.filter((item, idx) => {
    const coordKey = `${item.gridX},${item.gridY}`;
    if (finalCoords.has(coordKey)) return false;
    finalCoords.add(coordKey);
    if (finalSlugs.has(item.slug)) {
      item.slug = `${item.slug}-${idx + 1}`;
    }
    finalSlugs.add(item.slug);
    return true;
  });
}

function pickScatteredSpawnIds<T extends { gridX: number; gridY: number; tileType?: BlockTileType }>(
  tiles: T[]
): Set<string> {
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

  const pool =
    starterIsland.length > 0 ? starterIsland : tiles.filter((t) => t.tileType !== 'bridge');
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

  const chunks = splitMarkdownIntoChunks(rawInput, 5400);
  const outputs: string[] = [];

  for (let idx = 0; idx < chunks.length; idx++) {
    if (idx > 0) {
      await sleep(1400);
    }

    const modeDirective =
      mode === 'expand'
        ? `EXPANSION MODE: Break every broad ## or ### section into 2-3 granular ### sub-concept sections so every single theorem, formula, edge-case trap, and applied case study gets its own dedicated section (no upper limit on total sections).`
        : `SYNTHESIS MODE: Transform the user's raw lecture notes, textbook paste, or topic list into clean, canonical Sandblocks Course Markdown with atomic ### sections grouped under ## Unit headings (create as many ### sections as needed to cover every topic thoroughly).`;

    const systemPrompt = `You are a curriculum designer for Sandblocks (an active-recall mastery map where each ### section becomes one 5-level tile).
${getDomainGuidance(domain)}

${modeDirective}

Format rules:
- ${idx === 0 ? 'Start with "# Course Title" and a 1-2 sentence overview.' : 'Continue directly with "## Unit Name" and "### Atomic Concept Title" sections (do not repeat "# Course Title").'}
- Under each "###" heading, write 2-4 crisp bullet points covering: core definition/formula, why it works (intuition), and a common exam trap or boundary condition.

Respond ONLY with valid JSON:
{"markdown":"..."}`;

    const res = await callGroqJson<{ markdown?: string }>(
      systemPrompt,
      chunks[idx],
      2500
    );

    if (res.markdown && res.markdown.trim().length > 20) {
      outputs.push(res.markdown.trim());
    }
  }

  const merged = outputs.join('\n\n').trim();
  if (merged.length < 30) {
    throw new Error('Failed to generate structured Markdown.');
  }

  return { markdown: merged };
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
{"subTiles":[{"slug":"kebab-slug","title":"Sub-Concept Title","conceptScope":"One plain-English sentence."}]}`;

  const generated = await callGroqJson<{
    subTiles?: { slug: string; title: string; conceptScope: string }[];
  }>(
    systemPrompt,
    JSON.stringify({
      courseTitle: course?.title ?? '',
      parentTitle: targetBlock.title,
      parentScope: targetBlock.conceptScope,
      biomeName: targetBlock.biomeName,
      courseContext: (course?.sourceMarkdown ?? '').slice(0, 1800),
    }),
    1200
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

  for (let sIdx = 1; sIdx < subTiles.length; sIdx++) {
    let placed: { x: number; y: number } | null = null;

    for (const anchor of assignedCoords) {
      if (placed) break;
      for (const [dx, dy] of dirs) {
        const cx = anchor.x + dx;
        const cy = anchor.y + dy;
        if (occupied.has(`${cx},${cy}`)) continue;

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
      await sleep(3500);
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
