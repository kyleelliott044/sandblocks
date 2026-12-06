'use server';

import { db } from '@/db';
import { blocks, courses, PracticeSetData, GoldMasteryData } from '@/db/schema';
import { and, eq } from 'drizzle-orm';

function extractJsonObject(raw: string): string {
  const cleaned = raw.replace(/```json\s*/gi, '').replace(/```\s*/g, '').trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start === -1 || end === -1 || end <= start) {
    throw new Error('Model response did not contain a valid JSON object.');
  }
  return cleaned.slice(start, end + 1);
}

export async function ensureBlockHydrated(courseId: number, blockId: number) {
  const [block] = await db
    .select()
    .from(blocks)
    .where(and(eq(blocks.id, blockId), eq(blocks.courseId, courseId)));

  if (!block) throw new Error('Block not found');
  if (block.isHydrated && block.lessonMarkdown.trim().length > 0) {
    return block;
  }

  const [course] = await db.select().from(courses).where(eq(courses.id, courseId));

  const systemPrompt = `You are a master educator creating a deep, crystal-clear study module for ONE narrow concept tile inside Sandblocks.

Generate rich learning material for this specific concept:
1. "lessonMarkdown": Clear, focused explanation (2-4 concise paragraphs or bullet points). Use **bold** sparingly for key terms—never leave unclosed asterisks.
2. "examples": Array of 2 concrete worked examples (step-by-step calculations, real-world scenarios, or counterexamples) that make the mechanics unmistakable.
3. "explainedSimply": A 2-3 sentence plain-English intuition / mental model ("Explained Simply") explaining the core idea as if to a sharp beginner.
4. "practiceSet": { "questions": [ 6 varied questions mixing "mcq" (4 options), "true_false" (2 options: ["True", "False"]), and "scenario_mcq" (4 options testing applied judgment and edge cases) ] }. Every question must have { "type", "prompt", "options", "correctIndex", "explanation" }.
5. "goldMastery": { "scenarioPrompt": "A rigorous synthesis challenge requiring the student to prove complete mastery without any knowledge gaps", "rubricCriteria": ["3-4 exact technical points required to earn Gold Mastery"], "referenceSolution": "Complete ideal solution" }.

Respond with ONLY raw valid JSON matching those exact keys (no markdown fences, no commentary).`;

  const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${process.env.GROQ_API_KEY}`,
    },
    body: JSON.stringify({
      model: 'openai/gpt-oss-120b',
      temperature: 0.2,
      max_completion_tokens: 8192,
      reasoning_effort: 'low',
      messages: [
        { role: 'system', content: systemPrompt },
        {
          role: 'user',
          content: JSON.stringify({
            courseTitle: course?.title ?? '',
            blockTitle: block.title,
            conceptScope: block.conceptScope,
            referenceContext: (course?.sourceMarkdown ?? '').slice(0, 6000),
          }),
        },
      ],
    }),
  });

  if (!response.ok) {
    const errJson = await response.json().catch(() => null);
    const detail = errJson?.error?.message || (await response.text());
    throw new Error(`Groq block generation error (${response.status}): ${detail}`);
  }

  const data = await response.json();
  const content = data.choices?.[0]?.message?.content || '';
  const generated: {
    lessonMarkdown: string;
    examples: string[];
    explainedSimply: string;
    practiceSet: PracticeSetData;
    goldMastery: GoldMasteryData;
  } = JSON.parse(extractJsonObject(content));

  const [updated] = await db
    .update(blocks)
    .set({
      isHydrated: true,
      lessonMarkdown: generated.lessonMarkdown || block.conceptScope,
      examples: Array.isArray(generated.examples) ? generated.examples : [],
      explainedSimply: generated.explainedSimply || '',
      smallHurdle: generated.practiceSet || { questions: [] },
      largeHurdle: generated.goldMastery || {
        scenarioPrompt: '',
        rubricCriteria: [],
        referenceSolution: '',
      },
    })
    .where(eq(blocks.id, blockId))
    .returning();

  return updated;
}
