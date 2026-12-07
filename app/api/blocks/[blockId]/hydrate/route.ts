import { NextResponse } from 'next/server';
import { db } from '@/db';
import {
  blocks,
  courses,
  PracticeSetData,
  GoldMasteryData,
  LessonLevel,
  ReferenceSheetData,
  PracticeQuestion,
} from '@/db/schema';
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
    const repaired = slice
      .replace(
        /\\(frac|beta|bar|binom|neq|nabla|nu|rho|rightarrow|Rightarrow|theta|tau|times|to|text)/g,
        '\\\\$1'
      )
      .replace(/\\([^"\\/bfnrtu])/g, '\\\\$1')
      .replace(/[\u0000-\u001F]+/g, ' ');

    return JSON.parse(repaired);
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

    // Return cached 5-level curriculum if it already has 5 levels with 6+ questions per level
    if (
      block.isHydrated &&
      Array.isArray(existingSmall?.levels) &&
      existingSmall.levels.length >= 5 &&
      (existingSmall.levels[0]?.questions?.length ?? 0) >= 6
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

    const systemPrompt = `You are designing a thorough, Duolingo-style 5-level micro-learning curriculum for ONE narrow, atomic concept in Sandblocks.

Generate:
1. "explainedSimply": 2-sentence ultra-clear summary of what this concept means in plain English.
2. "referenceSheet": A quick-reference cheat sheet shown during Levels 1-2 (and locked during Levels 3-5):
  - "formulas": Array of 2-4 exact formulas, equations, thresholds, or rule definitions (if non-mathematical, list formal rule definitions).
  - "keyFacts": Array of 3-5 essential facts, numbers, or conditions to remember.
  - "watchOuts": Array of 2-3 classic exam traps or common misconceptions.
3. "levels": Exactly 5 progressive rounds. EVERY level MUST contain 7 to 8 distinct, high-signal questions (35-40 questions total across the 5 levels) so the learner genuinely masters the concept:
  - Level 1 ("Core Intuition & Baseline" — Open Reference): 2-3 sentence plain-English intro + 7 baseline MCQs & True/False checks gauging initial understanding.
  - Level 2 ("Rules, Formulas & Mechanics" — Open Reference): 3-4 sentence micro-lesson on exact rules/formulas + 7 questions testing definitions, thresholds, and direct calculations.
  - Level 3 ("Worked Examples & Application" — Closed Book): Step-by-step worked example in the lesson card + 8 scenario questions applying the concept without the reference sheet.
  - Level 4 ("Edge Cases & Exam Traps" — Closed Book): Micro-lesson on subtle distinctions and exceptions + 8 tricky exam-style MCQs.
  - Level 5 ("Full Mastery Sprint" — Closed Book): Brief recap + 8 synthesis questions where at least 5 MUST be "fill_in_blank" questions (with a clear "_____" blank in the prompt, "options": [], "correctIndex": 0, "placeholder": "Short answer...", and "acceptedAnswers": ["exact answer", "equivalent form"]) and 2-3 tough "scenario_mcq" questions.
4. "goldMastery": { "scenarioPrompt": "Demanding synthesis challenge unlocked after Level 5", "rubricCriteria": ["Point 1", "Point 2", "Point 3"], "referenceSolution": "Complete ideal solution" }.

Question Integrity & Math Formatting Rules:
- Always output "explanation" BEFORE "correctIndex" and "acceptedAnswers" in every question object so you compute the exact arithmetic first and verify that options[correctIndex] or acceptedAnswers matches your explanation 100%.
- Wrap mathematical expressions in $...$ (e.g., $\\alpha \\cdot \\beta = \\sum_{i=1}^{n} \\alpha_i \\beta_i = \\alpha^T \\beta$, $\\|\\alpha\\| = \\sqrt{\\alpha \\cdot \\alpha}$, $\\cos\\theta = \\frac{\\alpha \\cdot \\beta}{\\|\\alpha\\|\\|\\beta\\|}$). Never write raw un-delimited ASCII like _{i=1}^n or ||a||||b||.
- Because your output is parsed as JSON, always double-escape LaTeX backslashes (e.g., "\\\\alpha", "\\\\frac{a}{b}", "\\\\sqrt{x}").

Respond with ONLY raw valid JSON (no markdown fences):
{
  "explainedSimply": "...",
  "referenceSheet": {
    "formulas": ["..."],
    "keyFacts": ["..."],
    "watchOuts": ["..."]
  },
  "levels": [
    {
      "levelNumber": 1,
      "stageTitle": "Core Intuition & Baseline",
      "biteSizedLesson": "...",
      "keyTakeaway": "...",
      "questions": [
        {
          "type": "mcq",
          "prompt": "...",
          "options": ["Option A", "Option B", "Option C", "Option D"],
          "explanation": "Step-by-step verification",
          "correctIndex": 0
        }
      ]
    },
    {
      "levelNumber": 5,
      "stageTitle": "Full Mastery Sprint",
      "biteSizedLesson": "...",
      "keyTakeaway": "...",
      "questions": [
        {
          "type": "fill_in_blank",
          "prompt": "If $A$ is orthogonal, then $A^{-1} = $ _____.",
          "options": [],
          "explanation": "By definition of an orthogonal matrix, $A^T A = I$, so $A^{-1} = A^T$.",
          "correctIndex": 0,
          "acceptedAnswers": ["A^T", "A transpose"],
          "placeholder": "e.g. A^T"
        }
      ]
    }
  ],
  "goldMastery": {
    "scenarioPrompt": "...",
    "rubricCriteria": ["..."],
    "referenceSolution": "..."
  }
}`;

    const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${process.env.GROQ_API_KEY}`,
      },
      body: JSON.stringify({
        model: 'openai/gpt-oss-120b',
        temperature: 0.25,
        max_completion_tokens: 14000,
        reasoning_effort: 'low',
        response_format: { type: 'json_object' },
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
      referenceSheet?: ReferenceSheetData;
      levels?: LessonLevel[];
      goldMastery?: GoldMasteryData;
    };

    const safeReferenceSheet: ReferenceSheetData = {
      formulas: Array.isArray(generated.referenceSheet?.formulas)
        ? generated.referenceSheet.formulas.map(String)
        : [],
      keyFacts: Array.isArray(generated.referenceSheet?.keyFacts)
        ? generated.referenceSheet.keyFacts.map(String)
        : [],
      watchOuts: Array.isArray(generated.referenceSheet?.watchOuts)
        ? generated.referenceSheet.watchOuts.map(String)
        : [],
    };

    const safeLevels: LessonLevel[] = Array.isArray(generated.levels)
      ? generated.levels.slice(0, 5).map((lvl, idx) => {
          const levelNum = idx + 1;
          return {
            levelNumber: levelNum,
            stageTitle: String(lvl.stageTitle || `Level ${levelNum}`),
            biteSizedLesson: String(lvl.biteSizedLesson || ''),
            keyTakeaway: String(lvl.keyTakeaway || ''),
            questions: Array.isArray(lvl.questions)
              ? lvl.questions.map((q: PracticeQuestion) => {
                  const isFillBlank =
                    levelNum === 5 &&
                    (q.type === 'fill_in_blank' ||
                      (Array.isArray(q.acceptedAnswers) && q.acceptedAnswers.length > 0));

                  return {
                    type: isFillBlank ? 'fill_in_blank' : q.type || 'mcq',
                    prompt: String(q.prompt || ''),
                    options: isFillBlank
                      ? []
                      : Array.isArray(q.options) && q.options.length > 0
                      ? q.options.map(String)
                      : ['True', 'False'],
                    correctIndex: Number(q.correctIndex ?? 0),
                    acceptedAnswers: Array.isArray(q.acceptedAnswers)
                      ? q.acceptedAnswers.map(String)
                      : undefined,
                    placeholder: q.placeholder ? String(q.placeholder) : undefined,
                    explanation: String(q.explanation || ''),
                  };
                })
              : [],
          };
        })
      : [];

    const safePracticeSet: PracticeSetData = {
      referenceSheet: safeReferenceSheet,
      levels: safeLevels,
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
