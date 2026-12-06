'use server';

import { db, ensureTablesExist } from '@/db';
import { courses, blocks, SmallHurdleData, LargeHurdleData } from '@/db/schema';
import { redirect } from 'next/navigation';

interface GeneratedBlock {
  slug: string;
  title: string;
  gridX: number;
  gridY: number;
  prerequisiteSlugs: string[];
  lessonMarkdown: string;
  smallHurdle: SmallHurdleData;
  largeHurdle: LargeHurdleData;
}

interface GeneratedCoursePayload {
  title: string;
  description: string;
  blocks: GeneratedBlock[];
}

export async function generateCourseFromMarkdown(rawMarkdown: string) {
  if (!rawMarkdown || rawMarkdown.trim().length < 20) {
    throw new Error('Please paste more detailed Markdown course content.');
  }

  await ensureTablesExist();

  const systemPrompt = `You are the curriculum architect for Sandblocks, a mastery-based learning game set on a 2D square tile grid.
Convert the user's raw Markdown notes into a structured course JSON object.

STRICT GRID & DESIGN RULES:
1. Break the material into 5 to 12 atomic, sequential concept blocks.
2. Place the foundational starting block at exact coordinates gridX: 0, gridY: 0.
3. Every subsequent block MUST connect orthogonally (up, down, left, or right: i.e., |x1-x2| + |y1-y2| === 1) to at least one earlier block, forming a contiguous 2D knowledge landscape with NO duplicate (gridX, gridY) coordinates.
4. For each block:
   - "lessonMarkdown": Clear, crisp explanation in Markdown (2-4 short paragraphs or bullets).
   - "smallHurdle": 2 quick multiple-choice questions testing immediate comprehension ("questions": [{ "prompt", "options": [4 strings], "correctIndex": 0-3, "explanation" }]).
   - "largeHurdle": A deep, applied mastery challenge ("scenarioPrompt": a realistic problem/scenario requiring synthesis, "rubricCriteria": 3-4 specific technical points the user MUST prove so zero knowledge gaps remain, "referenceSolution": complete ideal answer).

Return ONLY valid JSON matching this exact structure:
{
  "title": "Course Title",
  "description": "1-2 sentence overview",
  "blocks": [
    {
      "slug": "kebab-case-id",
      "title": "Short Block Title",
      "gridX": 0,
      "gridY": 0,
      "prerequisiteSlugs": [],
      "lessonMarkdown": "...",
      "smallHurdle": { "questions": [...] },
      "largeHurdle": { "scenarioPrompt": "...", "rubricCriteria": [...], "referenceSolution": "..." }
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
      model: 'llama-3.3-70b-versatile',
      response_format: { type: 'json_object' },
      temperature: 0.2,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: rawMarkdown },
      ],
    }),
  });

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`Groq API error (${response.status}): ${errText}`);
  }

  const data = await response.json();
  const parsed: GeneratedCoursePayload = JSON.parse(data.choices[0].message.content);

  // Deduplicate coordinates just in case the LLM overlapped any tile
  const usedCoords = new Set<string>();
  const sanitizedBlocks = parsed.blocks.map((b, idx) => {
    let x = idx === 0 ? 0 : b.gridX;
    let y = idx === 0 ? 0 : b.gridY;
    while (usedCoords.has(`${x},${y}`)) {
      x += 1;
    }
    usedCoords.add(`${x},${y}`);
    return { ...b, gridX: x, gridY: y };
  });

  // Insert Course
  const [newCourse] = await db
    .insert(courses)
    .values({
      title: parsed.title || 'Untitled Sandblocks Course',
      description: parsed.description || 'AI-generated mastery course.',
    })
    .returning();

  // Insert Blocks: (0,0) starts 'revealed', all others start 'clouded'
  await db.insert(blocks).values(
    sanitizedBlocks.map((b) => ({
      courseId: newCourse.id,
      slug: b.slug,
      title: b.title,
      gridX: b.gridX,
      gridY: b.gridY,
      prerequisiteSlugs: b.prerequisiteSlugs || [],
      lessonMarkdown: b.lessonMarkdown,
      smallHurdle: b.smallHurdle,
      largeHurdle: b.largeHurdle,
      status: b.gridX === 0 && b.gridY === 0 ? 'revealed' : 'clouded',
    }))
  );

  redirect(`/course/${newCourse.id}`);
}
