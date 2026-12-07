'use server';

import { db } from '@/db';
import { blocks } from '@/db/schema';
import { and, eq } from 'drizzle-orm';
import { revalidatePath } from 'next/cache';

function extractJsonObject(raw: string): string {
  const cleaned = raw.replace(/```json\s*/gi, '').replace(/```\s*/g, '').trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start === -1 || end === -1 || end <= start) {
    throw new Error('Model response did not contain a valid JSON object.');
  }
  return cleaned.slice(start, end + 1);
}

export async function proveBlockUnderstanding(courseId: number, blockId: number) {
  const [block] = await db
    .select()
    .from(blocks)
    .where(and(eq(blocks.id, blockId), eq(blocks.courseId, courseId)));

  if (!block) throw new Error('Block not found');

  if (block.status !== 'gold' && block.status !== 'mastered') {
    await db
      .update(blocks)
      .set({ status: 'cleared' })
      .where(eq(blocks.id, blockId));
  }

  export async function advanceBlockLevel(
  courseId: number,
  blockId: number,
  completedLevel: number
) {
  const [block] = await db
    .select()
    .from(blocks)
    .where(and(eq(blocks.id, blockId), eq(blocks.courseId, courseId)));

  if (!block) throw new Error('Block not found');

  const nextLevel = Math.max(Number(block.currentLevel ?? 1), completedLevel + 1);
  const finishedAllFive = completedLevel >= 5;

  await db
    .update(blocks)
    .set({
      currentLevel: nextLevel,
      status:
        finishedAllFive && block.status !== 'gold' && block.status !== 'mastered'
          ? 'cleared'
          : block.status,
    })
    .where(eq(blocks.id, blockId));

  // Unlock adjacent clouded tiles on the grid once all 5 levels are cleared
  if (finishedAllFive) {
    const neighbors = [
      { x: block.gridX + 1, y: block.gridY },
      { x: block.gridX - 1, y: block.gridY },
      { x: block.gridX, y: block.gridY + 1 },
      { x: block.gridX, y: block.gridY - 1 },
    ];

    const allCourseBlocks = await db
      .select()
      .from(blocks)
      .where(eq(blocks.courseId, courseId));

    for (const n of neighbors) {
      const target = allCourseBlocks.find(
        (b) => b.gridX === n.x && b.gridY === n.y && b.status === 'clouded'
      );
      if (target) {
        await db
          .update(blocks)
          .set({ status: 'revealed' })
          .where(eq(blocks.id, target.id));
      }
    }
  }

  revalidatePath(`/course/${courseId}`);
  revalidatePath(`/course/${courseId}/block/${blockId}`);
  return { nextLevel, unlockedNeighbors: finishedAllFive };
}

  const neighbors = [
    { x: block.gridX + 1, y: block.gridY },
    { x: block.gridX - 1, y: block.gridY },
    { x: block.gridX, y: block.gridY + 1 },
    { x: block.gridX, y: block.gridY - 1 },
  ];

  const allCourseBlocks = await db
    .select()
    .from(blocks)
    .where(eq(blocks.courseId, courseId));

  for (const n of neighbors) {
    const target = allCourseBlocks.find(
      (b) => b.gridX === n.x && b.gridY === n.y && b.status === 'clouded'
    );
    if (target) {
      await db
        .update(blocks)
        .set({ status: 'revealed' })
        .where(eq(blocks.id, target.id));
    }
  }

  revalidatePath(`/course/${courseId}`);
  revalidatePath(`/course/${courseId}/block/${blockId}`);
  return { success: true };
}

export async function evaluateGoldMastery(
  courseId: number,
  blockId: number,
  userResponse: string
) {
  const [block] = await db
    .select()
    .from(blocks)
    .where(and(eq(blocks.id, blockId), eq(blocks.courseId, courseId)));

  if (!block) throw new Error('Block not found');

  const systemPrompt = `You are a strict mastery examiner for Sandblocks. Your job is to verify that the student has ZERO knowledge gaps on this narrow concept before awarding a Gold Mastery tile.

Evaluate the student's response against EVERY item in the Rubric Criteria:
- If any criterion is vague, skipped, or inaccurate, set passed = false and list the exact missing concept(s) clearly so the student can close the gap.
- Only set passed = true when 100% of the rubric criteria are convincingly demonstrated.

Respond with ONLY raw valid JSON (no markdown fences, no commentary):
{
  "passed": boolean,
  "score": number,
  "feedback": "Concise, direct critique explaining what was strong and any exact knowledge gaps remaining",
  "missingGaps": ["string"]
}`;

  const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${process.env.GROQ_API_KEY}`,
    },
    body: JSON.stringify({
      model: 'openai/gpt-oss-120b',
      temperature: 0.1,
      max_completion_tokens: 4096,
      reasoning_effort: 'low',
      messages: [
        { role: 'system', content: systemPrompt },
        {
          role: 'user',
          content: JSON.stringify({
            conceptTitle: block.title,
            scenarioPrompt: block.largeHurdle.scenarioPrompt,
            rubricCriteria: block.largeHurdle.rubricCriteria,
            referenceSolution: block.largeHurdle.referenceSolution,
            studentAnswer: userResponse,
          }),
        },
      ],
    }),
  });

  if (!response.ok) {
    const errJson = await response.json().catch(() => null);
    const detail = errJson?.error?.message || (await response.text());
    throw new Error(`Groq evaluation failed (${response.status}): ${detail}`);
  }

  const data = await response.json();
  const content = data.choices?.[0]?.message?.content || '';
  const result: {
    passed: boolean;
    score: number;
    feedback: string;
    missingGaps: string[];
  } = JSON.parse(extractJsonObject(content));

  await db
    .update(blocks)
    .set({
      status: result.passed ? 'gold' : block.status,
      masteryScore: Math.max(block.masteryScore, result.score || 0),
      lastFeedback: result.feedback,
    })
    .where(eq(blocks.id, blockId));

  revalidatePath(`/course/${courseId}`);
  revalidatePath(`/course/${courseId}/block/${blockId}`);
  return result;
}
