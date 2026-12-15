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
  'openai/gpt-oss-20b', // Second pass after cooldown if all buckets were briefly TPM-saturated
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
      return 'MATH: Decompose into definitions, small concrete computational tiles, general theorems, proof mechanisms, and counterexample edge cases. Bridges merge intersecting branches.';
    case 'econ':
      return 'ECON: Decompose into intuition, causal mechanisms, comparative statics shifts, equilibrium conditions, welfare tradeoffs, and policy shocks. Bridges synthesize multi-market interactions.';
    case 'finance':
      return 'FINANCE: Decompose into instrument mechanics, cash-flow timing, valuation formulas, risk sensitivities (duration, convexity, Greeks), arbitrage bounds, and edge cases. Bridges merge multi-factor valuation/risk.';
    default:
      return 'GENERAL: Decompose into mental models, mechanisms, concrete examples, frameworks, edge cases, and synthesis tiles. Bridges merge distinct sub-topics.';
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
      temperature: 0.2,
      max_completion_tokens: 5500,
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

    // Fall back on 429 rate-limit, 404 model-unavailable, or 5xx transient errors
    if (response.status === 429 || response.status === 404 || response.status >= 500) {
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
  const systemPrompt = `Curriculum architect for Sandblocks: decompose Markdown into an exhaustive, granular 2D open-exploration tile map divided by a river.
${getDomainGuidance(domain)}

Rules:
1. Scale tile count naturally to the exact scope of the Markdown—atomic 2-5 word titles, 1-sentence conceptScope, zero skipped sub-topics.
2. Start at (gridX: 0, gridY: 0) with 2-4 open branches on the West shore (gridX <= 1).
3. Reserve column gridX = 2 as a vertical River Channel containing ONLY 1-4 "bridge" tiles (2-3 synthesis levels each) spanning the water at major branch intersections, unlocking East shore synthesis tiles (gridX >= 3).
4. Every tile must connect orthogonally (|x1-x2| + |y1-y2| === 1) with NO duplicate coordinates.

Respond ONLY with valid JSON:
{
  "title": "Course Title",
  "description": "1-2 sentence overview",
  "tiles": [
    {
      "slug": "kebab-slug",
      "title": "Atomic Concept",
      "conceptScope": "1-sentence scope",
      "tileType": "standard",
      "gridX": 0,
      "gridY": 0,
      "prerequisiteSlugs": []
    }
  ]
}`;

  // Cap input context to ~12,000 chars so prompt tokens stay well below the 8,000 TPM ceiling
  const boundedMarkdown = rawMarkdown.slice(0, 12000);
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

  const normalized = rawTiles.map((t, idx) => {
    let x = Number(t.gridX) || 0;
    let y = Number(t.gridY) || 0;
    let tileType: BlockTileType = t.tileType === 'bridge' ? 'bridge' : 'standard';

    if (idx === 0) {
      x = 0;
      y = 0;
      tileType = 'standard';
    } else if (x === 2 && tileType !== 'bridge') {
      x = 1;
    } else if (tileType === 'bridge' && x !== 2) {
      x = 2;
    }

    return {
      ...t,
      gridX: x,
      gridY: y,
      tileType,
    };
  });

  const isAdjacentToExisting = (cx: number, cy: number) =>
    dirs.some(([dx, dy]) => usedCoords.has(`${cx + dx},${cy + dy}`));

  return normalized.map((t, idx) => {
    if (idx === 0) {
      usedCoords.add('0,0');
      return { ...t, gridX: 0, gridY: 0, tileType: 'standard' as BlockTileType };
    }

    let { gridX: x, gridY: y, tileType } = t;

    if (usedCoords.has(`${x},${y}`) || !isAdjacentToExisting(x, y)) {
      let found = false;
      for (let radius = 1; radius <= 35 && !found; radius++) {
        for (let dx = -radius; dx <= radius && !found; dx++) {
          for (let dy = -radius; dy <= radius && !found; dy++) {
            if (dx === 2 && tileType !== 'bridge') continue;
            if (tileType === 'bridge' && dx !== 2) continue;

            if (!usedCoords.has(`${dx},${dy}`) && isAdjacentToExisting(dx, dy)) {
              x = dx;
              y = dy;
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
              if (dx === 2) continue;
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
    return { ...t, gridX: x, gridY: y, tileType };
  });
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

  const [newCourse] = await db
    .insert(courses)
    .values({
      title: parsed.title || 'Untitled Sandblocks Course',
      description: parsed.description || 'AI-generated mastery course.',
      domain,
      sourceMarkdown: rawMarkdown,
    })
    .returning();

  const startNeighbors = new Set(['0,0', '1,0', '0,1', '0,-1', '-1,0']);

  const rowsToInsert = sanitizedTiles.map((t) => ({
    courseId: newCourse.id,
    slug: t.slug,
    title: t.title,
    conceptScope: t.conceptScope || t.title,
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
    status: startNeighbors.has(`${t.gridX},${t.gridY}`) ? 'revealed' : 'clouded',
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

    const startNeighbors = new Set(['0,0', '1,0', '0,1', '0,-1', '-1,0']);

    const rebuiltRows = sanitizedTiles.map((t) => {
      const match =
        progressByKey.get(t.slug.toLowerCase().trim()) ||
        progressByKey.get(t.title.toLowerCase().trim());

      const keepHydration =
        Boolean(match?.isHydrated) &&
        ((t.tileType === 'bridge' && (match?.smallHurdle?.levels?.length ?? 0) <= 3) ||
          (t.tileType === 'standard' && (match?.smallHurdle?.levels?.length ?? 0) >= 5));

      const status =
        match && match.status !== 'clouded'
          ? match.status
          : startNeighbors.has(`${t.gridX},${t.gridY}`)
          ? 'revealed'
          : 'clouded';

      return {
        courseId: course.id,
        slug: t.slug,
        title: t.title,
        conceptScope: t.conceptScope || t.title,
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
