'use server';

import { db } from '@/db';
import { blocks, courses } from '@/db/schema';
import { and, eq } from 'drizzle-orm';
import { revalidatePath } from 'next/cache';

const MODEL_FALLBACK_CHAIN = [
  'openai/gpt-oss-120b',
  'openai/gpt-oss-20b',
  'llama-3.1-8b-instant',
  'openai/gpt-oss-20b',
];

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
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

export async function recordBlockActivity(courseId: number, blockId: number) {
  await db
    .update(blocks)
    .set({ lastStudiedAt: new Date() })
    .where(and(eq(blocks.id, blockId), eq(blocks.courseId, courseId)));

  revalidatePath('/');
}

export async function proveBlockUnderstanding(courseId: number, blockId: number) {
  const [block] = await db
    .select()
    .from(blocks)
    .where(and(eq(blocks.id, blockId), eq(blocks.courseId, courseId)));

  if (!block) throw new Error('Block not found');

  await db
    .update(blocks)
    .set({
      status: block.status !== 'gold' && block.status !== 'mastered' ? 'cleared' : block.status,
      lastStudiedAt: new Date(),
    })
    .where(eq(blocks.id, blockId));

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

  revalidatePath('/');
  revalidatePath(`/course/${courseId}`);
  revalidatePath(`/course/${courseId}/block/${blockId}`);
  return { success: true };
}

export async function advanceBlockLevel(
  courseId: number,
  blockId: number,
  completedLevel: number,
  totalLevels = 5
) {
  const [block] = await db
    .select()
    .from(blocks)
    .where(and(eq(blocks.id, blockId), eq(blocks.courseId, courseId)));

  if (!block) throw new Error('Block not found');

  const isBridge = block.tileType === 'bridge' || block.gridX === 2;
  const maxLevels = isBridge ? Math.min(3, Math.max(2, totalLevels)) : 5;
  const nextLevel = Math.max(Number(block.currentLevel ?? 1), completedLevel + 1);
  const finishedAllLevels = completedLevel >= maxLevels;

  await db
    .update(blocks)
    .set({
      currentLevel: nextLevel,
      lastStudiedAt: new Date(),
      status:
        finishedAllLevels && block.status !== 'gold' && block.status !== 'mastered'
          ? 'cleared'
          : block.status,
    })
    .where(eq(blocks.id, blockId));

  if (finishedAllLevels) {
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

  revalidatePath('/');
  revalidatePath(`/course/${courseId}`);
  revalidatePath(`/course/${courseId}/block/${blockId}`);
  return { nextLevel, unlockedNeighbors: finishedAllLevels, maxLevels };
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

  const [course] = await db
    .select()
    .from(courses)
    .where(eq(courses.id, courseId));

  const domain = course?.domain || 'misc';

  const systemPrompt = `You are a strict Feynman mastery examiner for Sandblocks (subject domain: ${domain.toUpperCase()}). Your job is to verify that the student has ZERO knowledge gaps AND can explain the intuition clearly in plain English before awarding a Gold Mastery tile.

Evaluate the student's response against:
1. Plain-English Causal Intuition: Did they explain *why* the mechanism/theorem works in clear, intuitive English rather than merely parroting symbols or buzzwords?
2. Formal & Technical Accuracy: Are the conditions, formulas, or mechanisms accurate for ${domain.toUpperCase()}?
3. Rubric & Edge-Case Coverage: Does the answer satisfy EVERY item in the Rubric Criteria, including what breaks when a key assumption fails?

Rules:
- If any rubric criterion or the plain-English intuition is vague, skipped, or inaccurate, set passed = false and list the exact missing gap(s) clearly so the student can close them.
- Only set passed = true when 100% of the rubric criteria and plain-English intuition are convincingly demonstrated.

Respond with ONLY raw valid JSON (no markdown fences, no commentary):
{
  "passed": boolean,
  "score": number,
  "feedback": "Concise, direct critique explaining what was strong and any exact intuition or technical gaps remaining",
  "missingGaps": ["string"]
}`;

  const userPayload = JSON.stringify({
    domain,
    tileType: block.tileType,
    conceptTitle: block.title,
    scenarioPrompt: block.largeHurdle.scenarioPrompt,
    rubricCriteria: block.largeHurdle.rubricCriteria,
    referenceSolution: block.largeHurdle.referenceSolution,
    studentAnswer: userResponse,
  });

  let parsedResult: {
    passed: boolean;
    score: number;
    feedback: string;
    missingGaps: string[];
  } | null = null;
  let lastError = 'Groq evaluation failed.';

  for (let i = 0; i < MODEL_FALLBACK_CHAIN.length; i++) {
    const model = MODEL_FALLBACK_CHAIN[i];
    const isGptOss = model.startsWith('openai/gpt-oss');

    const payload: Record<string, unknown> = {
      model,
      temperature: 0.1,
      max_completion_tokens: 2048,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPayload },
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
      parsedResult = JSON.parse(extractJsonObject(content));
      break;
    }

    const errJson = await response.json().catch(() => null);
    const detail = errJson?.error?.message || (await response.text());
    lastError = `Groq evaluation failed (${response.status}) on ${model}: ${detail}`;

    if (response.status === 429 || response.status === 404 || response.status >= 500) {
      await sleep(600 * (i + 1));
      continue;
    }

    throw new Error(lastError);
  }

  if (!parsedResult) {
    throw new Error(lastError);
  }

  await db
    .update(blocks)
    .set({
      status: parsedResult.passed ? 'gold' : block.status,
      masteryScore: Math.max(block.masteryScore, parsedResult.score || 0),
      lastFeedback: parsedResult.feedback,
      lastStudiedAt: new Date(),
    })
    .where(eq(blocks.id, blockId));

  revalidatePath('/');
  revalidatePath(`/course/${courseId}`);
  revalidatePath(`/course/${courseId}/block/${blockId}`);
  return parsedResult;
}
