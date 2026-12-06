import { db } from '@/db';
import { blocks, courses, PracticeSetData, GoldMasteryData } from '@/db/schema';
import { and, eq } from 'drizzle-orm';

function parseModelJson(raw: string) {
  const cleaned = raw.replace(/```json\s*/gi, '').replace(/```\s*/g, '').trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start === -1 || end === -1 || end <= start) {
    throw new Error('Groq did not return a JSON object.');
  }
  const slice = cleaned.slice(start, end + 1);
  try {
    return JSON.parse(slice);
  } catch {
    const sanitized = slice.replace(/[\u0000-\u001F]+/g, ' ');
    return JSON.parse(sanitized);
  }
}

export async function getOrHydrateBlock(courseId: number, blockId: number) {
  const [block] = await db
    .select()
    .from(blocks)
    .where(and(eq(blocks.id, blockId), eq(blocks.courseId, courseId)));

  if (!block) return null;

  const existingSmall =
    typeof block.smallHurdle === 'string'
      ? JSON.parse(block.smallHurdle)
      : block.smallHurdle;

  // Only skip generation if both lessonMarkdown AND practice questions exist
  if (
    block.isHydrated &&
    block.lessonMarkdown.trim().length > 0 &&
    Array.isArray(existingSmall?.questions) &&
    existingSmall.questions.length > 0
  ) {
    return block;
  }

  const [course] = await db.select().from(courses).where(eq(courses.id, courseId));

  const systemPrompt = `You are a master educator creating a crystal-clear study module for ONE narrow concept tile inside Sandblocks.

Generate rich learning material for this specific concept:
1. "lessonMarkdown": Clear, focused explanation (2-3 concise paragraphs or bullet points). Escape newlines as \\n inside JSON strings.
2. "examples": Array of 2 concrete worked examples (step-by-step calculations, real-world scenarios, or counterexamples).
3. "explainedSimply": A 2-3 sentence plain-English intuition ("Explained Simply") explaining the core idea clearly.
4. "practiceSet": { "questions": [ 5 varied questions mixing "mcq" (4 options), "true_false" (2 options: ["True", "False"]), and "scenario_mcq" (4 options) ] }. Each question has { "type", "prompt", "options", "correctIndex", "explanation" }.
5. "goldMastery": { "scenarioPrompt": "A synthesis challenge requiring complete mastery with zero knowledge gaps", "rubricCriteria": ["3 exact technical points required for Gold Mastery"], "referenceSolution": "Complete ideal solution" }.

Respond with ONLY raw valid JSON matching those exact keys (no markdown fences).`;

  const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${process.env.GROQ_API_KEY}`,
    },
    body: JSON.stringify({
      model: 'openai/gpt-oss-120b',
      temperature: 0.2,
      max_completion_tokens: 6000,
      reasoning_effort: 'low',
      messages: [
        { role: 'system', content: systemPrompt },
        {
          role: 'user',
          content: JSON.stringify({
            courseTitle: course?.title ?? '',
            blockTitle: block.title,
            conceptScope: block.conceptScope,
            referenceContext: (course?.sourceMarkdown ?? '').slice(0, 4000),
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
  const generated = parseModelJson(content) as {
    lessonMarkdown?: string;
    examples?: string[];
    explainedSimply?: string;
    practiceSet?: PracticeSetData;
    goldMastery?: GoldMasteryData;
  };

  const safeExamples = Array.isArray(generated.examples)
    ? generated.examples.map(String)
    : [];

  const safePracticeSet: PracticeSetData = {
    questions: Array.isArray(generated.practiceSet?.questions)
      ? generated.practiceSet.questions.map((q) => ({
          type: q.type || 'mcq',
          prompt: String(q.prompt || ''),
          options: Array.isArray(q.options) ? q.options.map(String) : ['True', 'False'],
          correctIndex: Number(q.correctIndex ?? 0),
          explanation: String(q.explanation || ''),
        }))
      : [],
  };

  const safeGoldMastery: GoldMasteryData = {
    scenarioPrompt: String(generated.goldMastery?.scenarioPrompt || ''),
    rubricCriteria: Array.isArray(generated.goldMastery?.rubricCriteria)
      ? generated.goldMastery.rubricCriteria.map(String)
      : [],
    referenceSolution: String(generated.goldMastery?.referenceSolution || ''),
  };

  const [updated] = await db
    .update(blocks)
    .set({
      isHydrated: true,
      lessonMarkdown: String(generated.lessonMarkdown || block.conceptScope),
      examples: safeExamples,
      explainedSimply: String(generated.explainedSimply || ''),
      smallHurdle: safePracticeSet,
      largeHurdle: safeGoldMastery,
    })
    .where(eq(blocks.id, blockId))
    .returning();

  return updated;
}
