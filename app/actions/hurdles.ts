'use server';

import { db } from '@/db';
import { blocks } from '@/db/schema';
import { and, eq, or } from 'drizzle-orm';
import { revalidatePath } from 'next/cache';

export async function completeSmallHurdle(courseId: number, blockId: number) {
  const [block] = await db
    .select()
    .from(blocks)
    .where(and(eq(blocks.id, blockId), eq(blocks.courseId, courseId)));

  if (!block) throw new Error('Block not found');

  // Upgrade status to small_cleared (unless already mastered)
  if (block.status === 'revealed' || block.status === 'clouded') {
    await db
      .update(blocks)
      .set({ status: 'small_cleared' })
      .where(eq(blocks.id, blockId));
  }

  // Reveal orthogonally adjacent clouded blocks (N, S, E, W)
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
  return { success: true };
}

export async function evaluateLargeHurdle(
  courseId: number,
  blockId: number,
  userResponse: string
) {
  const [block] = await db
    .select()
    .from(blocks)
    .where(and(eq(blocks.id, blockId), eq(blocks.courseId, courseId)));

  if (!block) throw new Error('Block not found');

  const systemPrompt = `You are a strict mastery examiner for Sandblocks. Your job is to verify that the student has ZERO knowledge gaps on this concept before granting mastery.

Evaluate the student's response against EVERY item in the Rubric Criteria.
- Be rigorous: if a criterion is vague, skipped, or inaccurate, mark passed = false and list the exact missing concept(s) clearly so the student can fix their answer.
- Only set passed = true when 100% of the rubric criteria are convincingly demonstrated.

Return ONLY valid JSON:
{
  "passed": boolean,
  "score": number (0-100),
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
      model: 'llama-3.3-70b-versatile',
      response_format: { type: 'json_object' },
      temperature: 0.1,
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
    throw new Error(`Groq evaluation failed (${response.status})`);
  }

  const data = await response.json();
  const result: {
    passed: boolean;
    score: number;
    feedback: string;
    missingGaps: string[];
  } = JSON.parse(data.choices[0].message.content);

  await db
    .update(blocks)
    .set({
      status: result.passed ? 'mastered' : block.status,
      masteryScore: Math.max(block.masteryScore, result.score || 0),
      lastFeedback: result.feedback,
    })
    .where(eq(blocks.id, blockId));

  revalidatePath(`/course/${courseId}`);
  return result;
}
