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

function extractJsonObject(raw: string): string {
  const cleaned = raw.replace(/```json\s*/gi, '').replace(/```\s*/g, '').trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start === -1 || end === -1 || end <= start) {
    throw new Error('Model response did not contain a valid JSON object.');
  }
  return cleaned.slice(start, end + 1);
}

function getDomainGuidance(domain: CourseDomain): string {
  switch (domain) {
    case 'math':
      return `Domain Lens — MATHEMATICS:
- Decompose into atomic definitions, foundational lemmas, concrete 2x2 / low-dimensional computational tiles, general theorems, proof mechanisms, and edge-case counterexample tiles.
- Make Bridge/Boss tiles synthesize two intersecting mathematical branches (e.g., combining Orthogonality + Projections into Least Squares, or Eigenvalues + Symmetry into Spectral Decomposition).`;
    case 'econ':
      return `Domain Lens — ECONOMICS:
- Decompose into atomic intuition tiles, ceteris paribus mechanisms, comparative statics shifts, equilibrium conditions, elasticity/welfare tradeoffs, and policy shock scenarios.
- Make Bridge/Boss tiles synthesize multi-market or macro/micro interactions (e.g., Goods Market + Money Market -> IS-LM Equilibrium, or Supply Shocks + Monetary Policy).`;
    case 'finance':
      return `Domain Lens — FINANCE:
- Decompose into atomic instrument mechanics, cash-flow timing, valuation formulas, risk sensitivities (duration, convexity, Greeks, beta), arbitrage bounds, and market structure edge cases.
- Make Bridge/Boss tiles synthesize multi-factor valuation or risk scenarios (e.g., Duration + Convexity -> Yield Shock P&L, or Spot + Forward + Rates -> Covered Interest Parity).`;
    default:
      return `Domain Lens — GENERAL / MISCELLANEOUS:
- Decompose into atomic mental models, core mechanisms, concrete examples, structural frameworks, edge cases, and cross-topic synthesis tiles.
- Make Bridge/Boss tiles synthesize two distinct sub-topics into a unified real-world application.`;
  }
}

async function generateBlueprintFromGroq(
  rawMarkdown: string,
  domain: CourseDomain
): Promise<BlueprintPayload> {
  const systemPrompt = `You are the curriculum architect for Sandblocks, an open-world 2D mastery learning map set on an expansive square tile grid divided by a river.

Decompose the user's raw Markdown into an EXHAUSTIVE, GRANULAR 2D open-exploration tile blueprint covering EVERY single definition, theorem, formula, mechanism, edge case, and technique in the material.

${getDomainGuidance(domain)}

Map Architecture Rules (CRITICAL):
1. Scale naturally to the exact scope of the pasted Markdown—never artificially cap or pad the tile count. Break broad sections into narrow, atomic 2–5 word concept tiles so zero sub-topics are skipped.
2. Open-Exploration Layout ("Choose Your Own Adventure"):
   - Place the primary foundational hub at (gridX: 0, gridY: 0) AND branch outward immediately into 2–4 distinct exploration directions on the West/Main shore (gridX <= 1) so the learner can choose which branch to explore first.
   - Carve a vertical River Channel along column gridX = 2 (leaving gridX = 2 empty EXCEPT for 2 to 4 strategic "bridge" tiles that span the river!).
   - Place intermediate & advanced synthesis regions on the East shore (gridX >= 3) that connect orthogonally to the river-crossing "bridge" tiles at gridX = 2.
   - For small scopes (under 10 tiles total), use 1–2 bridge tiles at gridX = 2; for larger scopes, place 2–4 bridge tiles at different gridY rows along gridX = 2 where major branches cross into advanced synthesis territory.
3. Tile Types:
   - "standard": Regular atomic concept tile (5 levels).
   - "bridge": Boss/synthesis tile spanning the river at gridX = 2 (2–3 intensive cross-concept levels) that merges concepts from the West shore and unlocks the East shore region.
4. Contiguous Grid Integrity:
   - Every tile must connect orthogonally (|x1 - x2| + |y1 - y2| === 1) to at least one neighboring tile, forming a single connected landmass + river bridges with NO duplicate (gridX, gridY) coordinates.

Respond with ONLY raw valid JSON (no markdown fences, no commentary):
{
  "title": "Course Title",
  "description": "1-2 sentence overview",
  "tiles": [
    {
      "slug": "unique-kebab-slug",
      "title": "Narrow Concept Name",
      "conceptScope": "Exact 1-sentence scope of this atomic block",
      "tileType": "standard",
      "gridX": 0,
      "gridY": 0,
      "prerequisiteSlugs": []
    }
  ]
}`;

  const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${process.env.GROQ_API_KEY}`,
    },
    body: JSON.stringify({
      model: 'openai/gpt-oss-120b',
      temperature: 0.2,
      max_completion_tokens: 16384,
      reasoning_effort: 'low',
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: rawMarkdown },
      ],
    }),
  });

  if (!response.ok) {
    const errJson = await response.json().catch(() => null);
    const detail = errJson?.error?.message || (await response.text());
    throw new Error(`Groq API error (${response.status}): ${detail}`);
  }

  const data = await response.json();
  const content = data.choices?.[0]?.message?.content || '';
  return JSON.parse(extractJsonObject(content)) as BlueprintPayload;
}

function sanitizeBlueprintTiles(rawTiles: BlueprintTile[]) {
  const usedCoords = new Set<string>();
  const dirs = [
    [1, 0],
    [0, 1],
    [-1, 0],
    [0, -1],
  ];

  // Ensure river column x = 2 only holds bridge tiles (and at least one bridge exists if grid reaches x >= 2)
  const normalized = rawTiles.map((t, idx) => {
    let x = Number(t.gridX) || 0;
    let y = Number(t.gridY) || 0;
    let tileType: BlockTileType = t.tileType === 'bridge' ? 'bridge' : 'standard';

    if (idx === 0) {
      x = 0;
      y = 0;
      tileType = 'standard';
    } else if (x === 2 && tileType !== 'bridge') {
      // Shift accidental non-bridge river tiles onto the West shore (x = 1)
      x = 1;
    } else if (tileType === 'bridge' && x !== 2) {
      // Snap bridge tiles to the river column x = 2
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
            // Keep river column x=2 reserved strictly for bridge tiles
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

      // Fallback if a bridge couldn't find an adjacent x=2 slot yet: place on available shore spot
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

  // Open-exploration start: reveal (0,0) AND its immediate West-shore neighbors so you can choose your own path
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

/**
 * Admin Action: Re-generates the map blueprint for every existing course using its saved
 * sourceMarkdown & domain so courses expand with new tiles and river bridges while preserving
 * existing cleared/gold progress on matching concepts.
 */
export async function refreshAllCourses() {
  await ensureTablesExist();
  const allCourses = await db.select().from(courses);

  let refreshedCount = 0;
  let totalNewTiles = 0;

  for (const course of allCourses) {
    const existingBlocks = await db
      .select()
      .from(blocks)
      .where(eq(blocks.courseId, course.id));

    // Build fallback markdown from existing tiles if sourceMarkdown was empty on an older course
    const effectiveMarkdown =
      course.sourceMarkdown && course.sourceMarkdown.trim().length >= 20
        ? course.sourceMarkdown
        : `# ${course.title}\n${course.description}\n\n` +
          existingBlocks
            .map((b) => `## ${b.title}\n${b.conceptScope || b.lessonMarkdown}`)
            .join('\n\n');

    if (effectiveMarkdown.trim().length < 20) continue;

    // Index prior user progress by normalized title & slug so no progress is lost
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

      // Keep cached hydration only if tileType matches (so newly converted bridge tiles re-hydrate as 2-3 level bridges)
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

    // Reveal orthogonal neighbors of any already-cleared or gold tiles so fog of war stays consistent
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
