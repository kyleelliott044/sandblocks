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

function parseSafeBlueprint(raw: string): BlueprintPayload {
  const slice = extractJsonObject(raw);
  try {
    return JSON.parse(slice) as BlueprintPayload;
  } catch {
    const repaired = slice
      .replace(/\\([^"\\/bfnrtu])/g, '\\\\$1')
      .replace(/[\u0000-\u001F]+/g, ' ');
    return JSON.parse(repaired) as BlueprintPayload;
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

async function callGroqWithFallback(
  systemPrompt: string,
  userContent: string
): Promise<BlueprintPayload> {
  let lastError = 'Groq API request failed.';

  for (let i = 0; i < MODEL_FALLBACK_CHAIN.length; i++) {
    const model = MODEL_FALLBACK_CHAIN[i];
    const isGptOss = model.startsWith('openai/gpt-oss');

    const payload: Record<string, unknown> = {
      model,
      temperature: 0.25,
      max_completion_tokens: 4200,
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
      return parseSafeBlueprint(content);
    }

    const errJson = await response.json().catch(() => null);
    const failedGen = errJson?.error?.failed_generation;
    if (typeof failedGen === 'string' && failedGen.includes('"tiles"')) {
      try {
        return parseSafeBlueprint(failedGen);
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

async function generateBlueprintFromGroq(
  rawMarkdown: string,
  domain: CourseDomain
): Promise<BlueprintPayload> {
  const systemPrompt = `Curriculum architect for Sandblocks: decompose Markdown into a focused 2D archipelago & continent exploration map.
${getDomainGuidance(domain)}

Rules:
1. Generate 14 to 22 crisp, high-signal tiles covering all core concepts without exceeding 22 tiles so JSON never truncates. Keep titles 2-4 words and conceptScope 1 plain-English sentence (avoid backslashes in JSON strings).
2. Assign every tile a whimsical, topic-themed "biomeName" (2-3 words) shared across neighboring tiles in the same sub-topic region.
3. Mainland vs. River vs. Application Islands:
   - West Mainland (gridX <= 1): Core theory, definitions, and theorems arranged in 2-3 branching fronts (spanning Y from -3 to +3 so starting hubs scatter cleanly).
   - River Channel (gridX === 2): Reserve column gridX = 2 ONLY for 1-2 "bridge" tiles spanning the river into the East Mainland.
   - East Mainland (gridX >= 3 and gridX <= 6): Advanced synthesis and multi-concept theorems connected orthogonally to the bridges.
   - Offshore Application Islands (gridX >= 8): Create 1 standalone "island" cluster (2-4 tiles with "tileType": "island") for applied case studies/proof drills, separated from the mainland by water at gridX = 7, with ONE "bridge" tile at gridX = 7 connecting the island to the East Mainland.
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

  const boundedMarkdown = rawMarkdown.slice(0, 7500);
  return callGroqWithFallback(systemPrompt, boundedMarkdown);
}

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

    if (!hasExplicitIsland && rawTiles.length >= 10 && idx >= rawTiles.length - 3) {
      const islandOffset = idx - (rawTiles.length - 3);
      tileType = 'island';
      x = 8 + (islandOffset % 2);
      y = Math.floor(islandOffset / 2);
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

  // 1. Guarantee a balanced split: if the AI put almost all standard tiles on West (x <= 1),
  // promote ~38% of them to East Mainland (x = 3..6) and ensure at least 1 River Bridge (x = 2)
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

  const hasRiverBridge = workingTiles.some((t) => t.tileType === 'bridge' && t.gridX === 2);
  if (!hasRiverBridge && workingTiles.some((t) => t.gridX >= 3 && t.gridX <= 6)) {
    const candidate = workingTiles.find((t) => t.gridX === 3) || workingTiles[1];
    if (candidate && workingTiles.length >= 6) {
      candidate.tileType = 'bridge';
      candidate.gridX = 2;
    }
  }

  const hasStraitBridge = workingTiles.some((t) => t.tileType === 'bridge' && t.gridX === 7);
  const hasIsland = workingTiles.some((t) => t.tileType === 'island');
  if (hasIsland && !hasStraitBridge) {
    const islandCandidate = workingTiles.find((t) => t.tileType === 'island');
    if (islandCandidate) {
      islandCandidate.tileType = 'bridge';
      islandCandidate.gridX = 7;
    }
  }

  // Sort strictly by geographic progression:
  // 0: Origin (0,0) -> 1: West Mainland (x <= 1) -> 2: River Bridges (x = 2)
  // -> 3: East Mainland (x = 3..6) -> 4: Strait Bridges (x = 7) -> 5: Islands (x >= 8)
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

  for (let idx = 0; idx < workingTiles.length; idx++) {
    const t = workingTiles[idx];
    if (idx === 0) {
      usedCoords.add('0,0');
      sanitized.push({ ...t, gridX: 0, gridY: 0, tileType: 'standard' });
      continue;
    }

    let { gridX: x, gridY: y, tileType } = t;

    // ZONE 2 & 4: Bridges at x = 2 or x = 7
    if (tileType === 'bridge') {
      const bridgeX = x === 7 ? 7 : 2;
      const anchorX = bridgeX === 7 ? 6 : 1;

      let validYs = sanitized
        .filter((s) => s.gridX === anchorX && !usedCoords.has(`${bridgeX},${s.gridY}`))
        .map((s) => s.gridY);

      // If West Mainland hasn't reached x = 1 yet for a river bridge, extend a stepping-stone tile to x = 1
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

      // If East Mainland hasn't reached x = 6 yet for a strait bridge, extend stepping-stone tiles across x = 3..6
      if (validYs.length === 0 && bridgeX === 7) {
        const eastTiles = sanitized.filter((s) => s.gridX >= 3 && s.gridX <= 5);
        const seedY = eastTiles[0]?.gridY ?? 0;
        for (let stepX = 3; stepX <= 6; stepX++) {
          if (!usedCoords.has(`${stepX},${seedY}`)) {
            usedCoords.add(`${stepX},${seedY}`);
            sanitized.push({
              slug: `east-approach-${stepX}`,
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

    // ZONE 3: First East Mainland tile MUST attach directly to the right of a River Bridge (x = 3, y = bridgeY)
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

    // ZONE 5: First Island tile MUST attach directly to the right of the Strait Bridge (x = 8, y = straitBridgeY)
    if (tileType === 'island' && !sanitized.some((s) => s.tileType === 'island')) {
      const straitBridge = sanitized.find((s) => s.tileType === 'bridge' && s.gridX === 7);
      x = 8;
      y = straitBridge ? straitBridge.gridY : y;
      while (usedCoords.has(`${x},${y}`)) y += 1;
      usedCoords.add(`${x},${y}`);
      sanitized.push({ ...t, gridX: x, gridY: y, tileType: 'island' });
      continue;
    }

    // Zone-constrained spiral placement so East tiles stay in x = 3..6 and West tiles stay in x <= 1
    const inTargetZone = (cx: number) => {
      if (tileType === 'island') return cx >= 8;
      if (isEastMainland) return cx >= 3 && cx <= 6;
      return cx <= 1;
    };

    const zoneAdjacencyFilter = (s: (typeof workingTiles)[number]) => {
      if (tileType === 'island') return s.gridX >= 8;
      if (isEastMainland) return s.gridX >= 3 && s.gridX <= 6;
      return s.gridX <= 1;
    };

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

    const finalType: BlockTileType =
      x === 2 || x === 7 ? 'bridge' : x >= 8 ? 'island' : 'standard';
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

    const parsed = await generateBlueprintFromGroq(
      effectiveMarkdown,
      (course.domain as CourseDomain) || 'misc'
    );
    const sanitizedTiles = sanitizeBlueprintTiles(parsed.tiles || []);
    if (sanitizedTiles.length === 0) continue;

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
        courseId: course.id,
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

    await db.delete(blocks).where(eq(blocks.courseId, course.id));
    for (let i = 0; i < rebuiltRows.length; i += 100) {
      await db.insert(blocks).values(rebuiltRows.slice(i, i + 100));
    }

    refreshedCount += 1;
    totalNewTiles += rebuiltRows.length;
  }

  revalidatePath('/');
  return { refreshedCount, totalNewTiles };
}
