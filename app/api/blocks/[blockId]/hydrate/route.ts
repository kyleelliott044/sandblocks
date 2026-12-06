import { NextResponse } from 'next/server';
import { db } from '@/db';
import { blocks, courses, PracticeSetData, GoldMasteryData } from '@/db/schema';
import { eq } from 'drizzle-orm';

export const dynamic = 'force-dynamic';

function parseModelJson(raw: string) {
  const cleaned = raw.replace(/```json\s*/gi, '').replace(/```\s*/g, '').trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start === -1 || end === -1 || end <= start) {
    throw new Error('Model response did not contain a valid JSON object.');
  }
  const slice = cleaned.slice(start, end + 1);
  try {
    return JSON.parse(slice);
  } catch {
    return JSON.parse(slice.replace(/[\u0000-\u001F]+/g, ' '));
  }
}

export async function POST(
  _req: Request,
  { params }: { params: Promise<{ blockId: string }> }
) {
  try {
    const { blockId } = await params;
    const bId = Number(blockId);
    if (Number.isNaN(bId)) {
      return NextResponse.json({ error: 'Invalid block ID' }, { status: 400 });
    }

    const [block] = await db.select().from(blocks).where(eq(blocks.id, bId));
    if (!block) {
      return NextResponse.json({ error: 'Block not found' }, { status: 404 });
    }

    const [course] = await db
      .select()
      .from(courses)
      .where(eq(courses.id, block.courseId));

    const systemPrompt = `You are a master educator creating a concise, crystal-clear study module for ONE narrow concept tile in Sandblocks.

Return ONLY raw valid JSON with these exact keys (no markdown fences):
{
  "lessonMarkdown": "2-3 crisp paragraphs or bullet points explaining the concept clearly. Escape newlines as \\n.",
  "examples": ["Concrete worked example 1", "Concrete worked example 2"],
  "explainedSimply": "2-3 sentence plain-English mental model making the concept click intuitively.",
  "practiceSet": {
    "questions": [
      {
        "type": "mcq",
        "prompt": "Question text",
        "options": ["Option A", "Option B", "Option C", "Option D"],
        "correctIndex": 0,
        "explanation": "Why this answer is right"
      }
    ]
  },
  "goldMastery": {
    "scenarioPrompt": "Applied synthesis question requiring complete command of this concept",
    "rubricCriteria": ["Point 1", "Point 2", "Point 3"],
    "referenceSolution": "Complete ideal explanation"
  }
}
Include 5 varied questions in practiceSet.questions mixing "mcq", "true_false" (2 options: ["True", "False"]), and "scenario_mcq".`;

    const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${process.env.GROQ_API_KEY}`,
      },
      body: JSON.stringify({
        model: 'openai/gpt-oss-20b',
        temperature: 0.2,
        max_completion_tokens: 4096,
        reasoning_effort: 'low',
        messages: [
          { role: 'system', content: systemPrompt },
          {
            role: 'user',
            content: JSON.stringify({
              courseTitle: course?.title ?? '',
              blockTitle: block.title,
              conceptScope: block.conceptScope,
              referenceContext: (course?.sourceMarkdown ?? '').slice(0, 3500),
            }),
          },
        ],
      }),
    });

    if (!response.ok) {
      const errJson = await response.json().catch(() => null);
      const detail = errJson?.error?.message || (await response.text());
      return NextResponse.json(
        { error: `Groq API error (${response.status}): ${detail}` },
        { status: 502 }
      );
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
      .where(eq(blocks.id, bId))
      .returning();

    return NextResponse.json({
      block: {
        id: updated.id,
        courseId: updated.courseId,
        title: updated.title,
        gridX: Number(updated.gridX),
        gridY: Number(updated.gridY),
        lessonMarkdown: updated.lessonMarkdown,
        examples: safeExamples,
        explainedSimply: updated.explainedSimply,
        smallHurdle: safePracticeSet,
        largeHurdle: safeGoldMastery,
        status: updated.status,
        masteryScore: Number(updated.masteryScore ?? 0),
        lastFeedback: updated.lastFeedback ?? null,
      },
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Failed to generate block content';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
