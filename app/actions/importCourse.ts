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
      max_completion_tokens: 3800,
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
      return JSON.parse(extractJsonObject(content)) as BlueprintPayload;
    }

    const errJson = await response.json().catch(() => null);
    const detail = errJson?.error?.message || (await response.text());
    lastError = `Groq API error (${response.status}) on ${model}: ${detail}`;

    // Fall back on 429 rate-limit, 413 payload-too-large, 404 model-unavailable, or 5xx transient errors
    if (
      response.status === 429 ||
      response.status === 413 ||
      response.status === 404 ||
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
  const systemPrompt = `Curriculum architect for Sandblocks: decompose Markdown into an exhaustive, granular 2D archipelago & continent exploration map.
${getDomainGuidance(domain)}

Rules:
1. Scale tile count naturally to the exact scope of the Markdown—atomic 2-5 word titles, 1-sentence conceptScope, zero skipped sub-topics.
2. Assign every tile a whimsical, topic-themed "biomeName" (2-3 words) shared across neighboring tiles in the same sub-topic region.
3. Mainland vs. River vs. Application Islands:
   - West Mainland (gridX <= 1): Core theory, definitions, and theorems arranged in 3-4 branching fronts (spanning Y from -4 to +4 so starting hubs can scatter widely).
   - River Channel (gridX === 2): Reserve column gridX = 2 ONLY for 1-3 "bridge" tiles (2-3 synthesis levels) spanning the river into the East Mainland.
   - East Mainland (gridX >= 3 and gridX <= 6): Advanced synthesis and multi-concept theorems connected orthogonally to the bridges.
   - Offshore Application Islands (gridX >= 8): Create 1-2 standalone "island" clusters (2-5 tiles each with "tileType": "island") dedicated to applied case studies, proof drills, or real-world applications, separated from the mainland by open water at gridX = 7, with ONE "bridge" tile at gridX = 7 connecting each island to the mainland!
4. Every tile within a landmass must connect orthogonally (|x1-x2| + |y1-y2| === 1) with NO duplicate coordinates.

Respond ONLY with valid JSON:
{
  "title": "Course Title",
  "description": "1-2 sentence overview",
  "tiles": [
    {
      "slug": "kebab-slug",
      "title": "Atomic Concept",
      "conceptScope": "1-sentence scope",
      "biomeName": "Epsilon Swamp",
      "tileType": "standard",
      "gridX": 0,
      "gridY": 0,
      "prerequisiteSlugs": []
    }
  ]
}`;

  // Keep total prompt + completion reservation around ~6,000 tokens (well under Groq's 8,000 TPM cap)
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

  // Ensure at least one dedicated offshore Application Island cluster exists if the course has >= 8 tiles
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

    if (!hasExplicitIsland && rawTiles.length >= 8 && idx >= rawTiles.length - 3) {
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
      // Bridges sit on primary river (x = 2) or island strait (x = 7)
      x = x >= 5 ? 7 : 2;
    } else if (tileType === 'island') {
      if (x < 8) x = 8;
    } else {
      // Standard mainland tiles avoid water columns x = 2 and x = 7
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

  // If there are island tiles at x >= 8, guarantee a connecting bridge at x = 7 and mainland anchor at x = 6
  const islandTiles = workingTiles.filter((t) => t.tileType === 'island');
  if (islandTiles.length > 0) {
    const anchorY = islandTiles[0].gridY;
    const hasIslandBridge = workingTiles.some(
      (t) => t.tileType === 'bridge' && t.gridX === 7
    );
    if (!hasIslandBridge) {
      workingTiles.push({
        slug: 'application-strait-crossing',
        title: 'Applied Strait Crossing',
        conceptScope: 'Synthesize core theory before landing on the Application Island.',
        biomeName: 'Strait of Practice',
        tileType: 'bridge',
        gridX: 7,
        gridY: anchorY,
        prerequisiteSlugs: [],
      });
    }
  }

  const isAdjacentToExisting = (cx: number, cy: number) =>
    dirs.some(([dx, dy]) => usedCoords.has(`${cx + dx},${cy + dy}`));

  const sanitized: typeof workingTiles = [];

  for (let idx = 0; idx < workingTiles.length; idx++) {
    const t = workingTiles[idx];
    if (idx === 0) {
      usedCoords.add('0,0');
      sanitized.push({ ...t, gridX: 0, gridY: 0, tileType: 'standard' });
      continue;
    }

    let { gridX: x, gridY: y, tileType } = t;

    // For islands, allow the first island tile to establish its own offshore landmass at (8, y)
    const isFirstIslandSeed =
      tileType === 'island' && !sanitized.some((s) => s.tileType === 'island');

    if (isFirstIslandSeed) {
      x = 8;
      while (usedCoords.has(`${x},${y}`)) y += 1;
      usedCoords.add(`${x},${y}`);
      sanitized.push({ ...t, gridX: x, gridY: y, tileType: 'island' });
      continue;
    }

    if (usedCoords.has(`${x},${y}`) || !isAdjacentToExisting(x, y)) {
      let found = false;
      for (let radius = 1; radius <= 35 && !found; radius++) {
        for (let dx = -radius; dx <= radius && !found; dx++) {
          for (let dy = -radius; dy <= radius && !found; dy++) {
            const candidateX = tileType === 'island' ? 8 + Math.abs(dx % 4) : dx;
            const candidateY = dy;

            if (tileType === 'bridge' && candidateX !== 2 && candidateX !== 7) continue;
            if (tileType === 'standard' && (candidateX === 2 || candidateX >= 7)) continue;
            if (tileType === 'island' && candidateX < 8) continue;

            if (
              !usedCoords.has(`${candidateX},${candidateY}`) &&
              isAdjacentToExisting(candidateX, candidateY)
            ) {
              x = candidateX;
              y = candidateY;
              found = true;
            }
          }
        }
      }

      if (!found) {
        tileType = 'standard';
        for (let radius = 1; radius <= 35 && !found; radius++) {
          for (let dx = -radius; dx <= radius && !found; dx++) {
            for (let dy = -radius; dy <= radius && !found; dy++) {
              if (dx === 2 || dx >= 7) continue;
              if (!usedCoords.has(`${dx},${dy}`) && isAdjacentToExisting(dx, dy)) {
                x = dx;
                y = dy;
                found = true;
              }
            }
          }
        }
      }
    }

    usedCoords.add(`${x},${y}`);
    sanitized.push({ ...t, gridX: x, gridY: y, tileType });
  }

  return sanitized;
}

/** Selects 3-4 scattered starting hubs across the mainland so exploration begins on multiple fronts */
function pickScatteredSpawnIds<T extends { gridX: number; gridY: number; tileType?: BlockTileType }>(
  tiles: T[]
): Set<string> {
  const candidates = tiles.filter((t) => t.tileType !== 'bridge' && t.gridX <= 1);
  const pool = candidates.length >= 3 ? candidates : tiles.filter((t) => t.tileType !== 'bridge');
  const chosen: T[] = [];

  if (pool.length > 0) {
    // Always include (0,0) or first foundational tile as Spawn #1
    const origin = pool.find((t) => t.gridX === 0 && t.gridY === 0) || pool[0];
    chosen.push(origin);
  }

  // Greedily pick up to 3 more tiles maximizing Manhattan distance from already chosen spawns
  const targetSpawns = Math.min(4, Math.max(3, Math.floor(pool.length / 4)));
  while (chosen.length < targetSpawns && chosen.length < pool.length) {
    let bestTile: T | null = null;
    let bestMinDist = -1;

    for (const candidate of pool) {
      if (chosen.includes(candidate)) continue;
      const minDist = Math.min(
        ...chosen.map(
          (c) => Math.abs(c.gridX - candidate.gridX) + Math.abs(c.gridY - candidate.gridY)
        )
      );
      if (minDist > bestMinDist) {
        bestMinDist = minDist;
        bestTile = candidate;
      }
    }

    if (!bestTile || bestMinDist < 2) break;
    chosen.push(bestTile);
  }

  return new Set(chosen.map((t) => `${t.gridX},${t.gridY}`));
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

      const keepHydration =
        Boolean(match?.isHydrated) &&
        ((t.tileType === 'bridge' && (match?.smallHurdle?.levels?.length ?? 0) <= 3) ||
          (t.tileType !== 'bridge' && (match?.smallHurdle?.levels?.length ?? 0) >= 5));

      const status =
        match && match.status !== 'clouded'
          ? match.status
          : scatteredSpawns.has(`${t.gridX},${t.gridY}`)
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
        currentLevel: match?.currentLevel ?? 1,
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
      .filter((r) => r.status === 'cleared' || r.status === 'gold' || r.status === 'mastered')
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
