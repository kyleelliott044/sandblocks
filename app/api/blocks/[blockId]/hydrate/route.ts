import { NextResponse } from 'next/server';
import { db } from '@/db';
import { blocks, courses, PracticeSetData, GoldMasteryData, LessonLevel } from '@/db/schema';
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

    const existingSmall =
      typeof block.smallHurdle === 'string'
        ? JSON.parse(block.smallHurdle)
        : block.smallHurdle;

    const existingLarge =
      typeof block.largeHurdle === 'string'
        ? JSON.parse(block.largeHurdle)
        : block.largeHurdle;

    // Return cached 5-level curriculum immediately if already hydrated
    if (
      block.isHydrated &&
      Array.isArray(existingSmall?.levels) &&
      existingSmall.levels.length >= 5
    ) {
      return NextResponse.json({
        block: {
          id: block.id,
          courseId: block.courseId,
          title: block.title,
          gridX: Number(block.gridX),
          gridY: Number(block.gridY),
          currentLevel: Number(block.currentLevel ?? 1),
          explainedSimply: block.explainedSimply || '',
          smallHurdle: existingSmall,
          largeHurdle: existingLarge || {
            scenarioPrompt: '',
            rubricCriteria: [],
            referenceSolution: '',
          },
          status: block.status,
          masteryScore: Number(block.masteryScore ?? 0),
          lastFeedback: block.lastFeedback ?? null,
        },
      });
    }

    const [course] = await db
      .select()
      .from(courses)
      .where(eq(courses.id, block.courseId));

    const systemPrompt = `You are designing a Duolingo-style 5-level micro-learning progression for ONE narrow, atomic concept in Sandblocks.

Instead of dumping a wall of text, slice this single concept into 5 progressive, bite-sized rounds:
- Level 1 ("Core Intuition & Baseline"): Brief 2-sentence plain-English summary of what the concept means + 3 preliminary MCQs gauging baseline intuition.
- Level 2 ("Mechanics & Rules"): Short 3-4 sentence micro-lesson introducing the core rule/formula + 3 targeted MCQs/True-False checks.
- Level 3 ("Worked Example Walkthrough"): Concrete numerical or real-world example broken down step by step + 3 scenario questions testing the steps.
- Level 4 ("Edge Cases & Traps"): Common exam traps, exceptions, or comparisons + 3 tricky MCQs.
- Level 5 ("Full Concept Sprint"): 1-sentence recap + 4 rapid-fire mixed questions covering everything in Levels 1-4.

Return ONLY raw valid JSON matching this exact structure (no markdown fences):
{
  "explainedSimply": "2-sentence ultra-clear summary of what this concept means in plain English",
  "levels": [
    {
      "levelNumber": 1,
      "stageTitle": "Core Intuition & Baseline",
      "biteSizedLesson": "Short 2-4 sentence bite-sized card (never a wall of text)",
      "keyTakeaway": "1-sentence rule of thumb",
      "questions": [
        {
          "type": "mcq",
          "prompt": "Clear question",
          "options": ["Option A", "Option B", "Option C", "Option D"],
          "correctIndex": 0,
          "explanation": "1-2 sentence explanation of why this is right"
        }
      ]
    }
  ],
  "goldMastery": {
    "scenarioPrompt": "Demanding synthesis challenge unlocked after Level 5 to prove zero knowledge gaps",
    "rubricCriteria": ["Point 1", "Point 2", "Point 3"],
    "referenceSolution": "Complete ideal explanation"
  }
}`;

    const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${process.env.GROQ_API_KEY}`,
      },
      body: JSON.stringify({
        model: 'openai/gpt-oss-20b',
        temperature: 0.2,
        max_completion_tokens: 6500,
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
      explainedSimply?: string;
      levels?: LessonLevel[];
      goldMastery?: GoldMasteryData;
    };

    const safeLevels: LessonLevel[] = Array.isArray(generated.levels)
      ? generated.levels.slice(0, 5).map((lvl, idx) => ({
          levelNumber: idx + 1,
          stageTitle: String(lvl.stageTitle || `Level ${idx + 1}`),
          biteSizedLesson: String(lvl.biteSizedLesson || ''),
          keyTakeaway: String(lvl.keyTakeaway || ''),
          questions: Array.isArray(lvl.questions)
            ? lvl.questions.map((q) => ({
                type: q.type || 'mcq',
                prompt: String(q.prompt || ''),
                options: Array.isArray(q.options) ? q.options.map(String) : ['True', 'False'],
                correctIndex: Number(q.correctIndex ?? 0),
                explanation: String(q.explanation || ''),
              }))
            : [],
        }))
      : [];

    const safePracticeSet: PracticeSetData = { levels: safeLevels };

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
        lessonMarkdown: safeLevels.map((l) => l.biteSizedLesson).join('\n\n'),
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
        currentLevel: Number(updated.currentLevel ?? 1),
        explainedSimply: updated.explainedSimply,
        smallHurdle: safePracticeSet,
        largeHurdle: safeGoldMastery,
        status: updated.status,
        masteryScore: Number(updated.masteryScore ?? 0),
        lastFeedback: updated.lastFeedback ?? null,
      },
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Failed to generate block progression';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
