'use server';

import { db, ensureTablesExist } from '@/db';
import { courses, blocks } from '@/db/schema';
import { redirect } from 'next/navigation';

interface BlueprintTile {
  slug: string;
  title: string;
  conceptScope: string;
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

export async function generateCourseFromMarkdown(rawMarkdown: string) {
  if (!rawMarkdown || rawMarkdown.trim().length < 20) {
    throw new Error('Please paste more detailed Markdown course content.');
  }

  await ensureTablesExist();

  const systemPrompt = `You are the curriculum architect for Sandblocks, a mastery learning game set on an expansive 2D square tile grid.

Decompose the user's raw Markdown into an EXHAUSTIVE, GRANULAR 2D tile blueprint covering EVERY single definition, theorem, formula, edge case, and technique in the material.
- Do NOT artificially cap the tile count. Generate as many narrow, atomic concept tiles as needed to properly teach the entire subject with zero skipped sub-topics.
- Each tile must represent ONE razor-sharp atomic concept (2-5 word title) with a 1-sentence "conceptScope" describing the exact definition/skill that tile covers.
- Start at gridX: 0, gridY: 0 for the foundational prerequisite.
- Pack tiles outward across positive and negative X and Y coordinates so EVERY tile connects orthogonally (|x1-x2| + |y1-y2| === 1) to at least one neighboring tile, forming a contiguous 2D knowledge landscape with NO duplicate (gridX, gridY) coordinates.

Respond with ONLY raw valid JSON (no markdown fences, no commentary):
{
  "title": "Course Title",
  "description": "1-2 sentence overview",
  "tiles": [
    {
      "slug": "unique-kebab-slug",
      "title": "Narrow Concept Name",
      "conceptScope": "Exact scope of this atomic block",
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
  const parsed: BlueprintPayload = JSON.parse(extractJsonObject(content));

  const usedCoords = new Set<string>();
  const dirs = [
    [1, 0],
    [0, 1],
    [-1, 0],
    [0, -1],
  ];

  const sanitizedTiles = parsed.tiles.map((t, idx) => {
    if (idx === 0) {
      usedCoords.add('0,0');
      return { ...t, gridX: 0, gridY: 0 };
    }

    let x = Number(t.gridX) || 0;
    let y = Number(t.gridY) || 0;

    const isAdjacentToExisting = (cx: number, cy: number) =>
      dirs.some(([dx, dy]) => usedCoords.has(`${cx + dx},${cy + dy}`));

    if (usedCoords.has(`${x},${y}`) || !isAdjacentToExisting(x, y)) {
      let found = false;
      for (let radius = 1; radius <= 30 && !found; radius++) {
        for (let dx = -radius; dx <= radius && !found; dx++) {
          for (let dy = -radius; dy <= radius && !found; dy++) {
            if (!usedCoords.has(`${dx},${dy}`) && isAdjacentToExisting(dx, dy)) {
              x = dx;
              y = dy;
              found = true;
            }
          }
        }
      }
    }

    usedCoords.add(`${x},${y}`);
    return { ...t, gridX: x, gridY: y };
  });

  const [newCourse] = await db
    .insert(courses)
    .values({
      title: parsed.title || 'Untitled Sandblocks Course',
      description: parsed.description || 'AI-generated mastery course.',
      sourceMarkdown: rawMarkdown,
    })
    .returning();

  const rowsToInsert = sanitizedTiles.map((t) => ({
    courseId: newCourse.id,
    slug: t.slug,
    title: t.title,
    conceptScope: t.conceptScope || t.title,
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
    status: t.gridX === 0 && t.gridY === 0 ? 'revealed' : 'clouded',
  }));

  for (let i = 0; i < rowsToInsert.length; i += 100) {
    await db.insert(blocks).values(rowsToInsert.slice(i, i + 100));
  }

  redirect(`/course/${newCourse.id}`);
}
