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
  CourseDomain,
} from '@/db/schema';
import { eq } from 'drizzle-orm';

export const dynamic = 'force-dynamic';

const MODEL_FALLBACK_CHAIN = [
  'openai/gpt-oss-120b',
  'openai/gpt-oss-20b',
  'llama-3.1-8b-instant',
  'openai/gpt-oss-20b', // Second pass after cooldown if all buckets were briefly TPM-saturated
];

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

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

function getDomainPedagogy(domain: CourseDomain): string {
  switch (domain) {
    case 'math':
      return 'MATH: Level 1 starts with a small concrete numerical example (e.g. 2x2 matrix or 2D/3D vectors) before generalizing upward to formal theorems in Level 2. Test hypothesis boundaries and symbolic precision.';
    case 'econ':
      return 'ECON: Level 1 starts with a concrete 2-agent/2-good case before generalizing to curves and equilibrium conditions in Level 2. Test causal chains (Shock -> Mechanism -> Equilibrium) and curve shifts vs movements.';
    case 'finance':
      return 'FINANCE: Level 1 starts with a concrete cash-flow/dollar example before generalizing to valuation formulas and risk sensitivities in Level 2. Test directional sensitivity and no-arbitrage bounds.';
    default:
      return 'GENERAL: Level 1 starts with a concrete real-world example before generalizing to the core mental model in Level 2. Test plain-English causal intuition and failure modes.';
  }
}

async function callGroqWithFallback(systemPrompt: string, userContent: string) {
  let lastError = 'Groq API request failed.';

  for (let i = 0; i < MODEL_FALLBACK_CHAIN.length; i++) {
    const model = MODEL_FALLBACK_CHAIN[i];
    const isGptOss = model.startsWith('openai/gpt-oss');

    const payload: Record<string, unknown> = {
      model,
      temperature: 0.25,
      max_completion_tokens: 4800,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userContent },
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
      return parseModelJson(content);
    }

    const errJson = await response.json().catch(() => null);
    const detail = errJson?.error?.message || (await response.text());
    lastError = `Groq API error (${response.status}) on ${model}: ${detail}`;

    if (response.status === 429 || response.status === 404 || response.status >= 500) {
      const retryAfterSec = Number(response.headers.get('retry-after'));
      const waitMs =
        i >= 2 && !Number.isNaN(retryAfterSec) && retryAfterSec > 0
          ? Math.min(retryAfterSec * 1000 + 250, 15000)
          : 600 * (i + 1);
      await sleep(waitMs);
      continue;
    }

    throw new Error(lastError);
  }

  throw new Error(lastError);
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

    const isBridge = block.tileType === 'bridge' || block.gridX === 2;
    const expectedMinLevels = isBridge ? 2 : 5;

    const existingSmall =
      typeof block.smallHurdle === 'string'
        ? JSON.parse(block.smallHurdle)
        : block.smallHurdle;

    const existingLarge =
      typeof block.largeHurdle === 'string'
        ? JSON.parse(block.largeHurdle)
        : block.largeHurdle;

    if (
      block.isHydrated &&
      Array.isArray(existingSmall?.levels) &&
      existingSmall.levels.length >= expectedMinLevels &&
      (!isBridge || existingSmall.levels.length <= 3) &&
      (existingSmall.levels[0]?.questions?.length ?? 0) >= 5
    ) {
      return NextResponse.json({
        block: {
          id: block.id,
          courseId: block.courseId,
          title: block.title,
          tileType: isBridge ? 'bridge' : 'standard',
          biomeName: block.biomeName || '',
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

    const domain = (course?.domain as CourseDomain) || 'misc';

    const allCourseBlocks = await db
      .select()
      .from(blocks)
      .where(eq(blocks.courseId, block.courseId));

    const adjacentConcepts = allCourseBlocks
      .filter(
        (b) =>
          Math.abs(b.gridX - block.gridX) + Math.abs(b.gridY - block.gridY) === 1
      )
      .map((b) => `${b.title}: ${b.conceptScope}`);

    const levelInstructions = isBridge
      ? `3. "levels": Exactly 3 BRIDGE/BOSS synthesis rounds (5-6 questions per level) uniting West-shore concepts into the East-shore frontier:
- Level 1 ("Cross-Concept Connection" — Open Reference): 3-sentence synthesis + 5 scenario questions.
- Level 2 ("Multi-Variable Stress Test" — Closed Book): Micro-lesson + 5 multi-step questions.
- Level 3 ("River Crossing Boss Gauntlet" — Closed Book): Brief recap + 6 synthesis questions where at least 3 MUST be "fill_in_blank" ("_____" in prompt, "options": [], "correctIndex": 0, "placeholder": "Enter exact value or expression...", "acceptedAnswers") and 2-3 "scenario_mcq".`
      : `3. "levels": Exactly 5 progressive rounds (5-6 distinct questions per level; 25-30 total):
- Level 1 ("Concrete Anchor & Intuition" — Open Reference): Concrete small-scale example + 5 baseline MCQs & True/False checks.
- Level 2 ("Generalization, Rules & Formulas" — Open Reference): Generalize Level 1's example to the formal rule/formula + 5 direct questions.
- Level 3 ("Worked Examples & Application" — Closed Book): Step-by-step worked example + 5 scenario questions.
- Level 4 ("Edge Cases & Exam Traps" — Closed Book): Subtle distinctions & broken assumptions + 5 tricky MCQs.
- Level 5 ("Full Mastery Sprint" — Closed Book): Brief recap + 6 synthesis questions where at least 4 MUST be "fill_in_blank" ("_____" in prompt, "options": [], "correctIndex": 0, "placeholder": "Enter exact value or expression...", "acceptedAnswers") and 2 "scenario_mcq".`;

    const systemPrompt = `Design an inductive mastery curriculum for ONE concept tile in Sandblocks (${
      isBridge ? 'RIVER BRIDGE / BOSS TILE (3 Levels)' : 'STANDARD CONCEPT TILE (5 Levels)'
    }).
${getDomainPedagogy(domain)}

Generate valid JSON with:
1. "explainedSimply": 2-sentence plain-English summary.
2. "referenceSheet": { "formulas": [2-4 rules/formulas], "keyFacts": [3-4 key facts], "watchOuts": [2-3 exam traps] }.
${levelInstructions}
4. "goldMastery": { "scenarioPrompt": "Feynman synthesis prompt asking WHY the mechanism works in plain English and what breaks if a key condition fails", "rubricCriteria": ["Plain-English causal intuition", "Formal accuracy", "Edge-case awareness"], "referenceSolution": "Complete ideal plain-English + formal solution" }.

Rules:
- Output "explanation" BEFORE "correctIndex" and "acceptedAnswers" in every question object so arithmetic is verified first.
- Wrap math in $...$ and double-escape LaTeX backslashes in JSON (e.g. "\\\\alpha", "\\\\frac{a}{b}").
- For "fill_in_blank" questions, set "placeholder": "Enter exact value or expression..." — NEVER put the answer or an example of the answer in "placeholder".
- All 4 MCQ options MUST be distinct and mathematically inequivalent (never repeat the same option or put both "$3$" and "$\\\\sqrt{9}$" as separate choices). Always wrap math in options with $...$ (e.g. "$\\\\sqrt{9}$", not "\\\\sqrt{9}").
- Include a compact "pixelArt" object on every question for a 64x64 red-block pixel diagram (coordinates 0..63; color c: 1=black, 2=crimson red, 3=light rose): { "caption": "2-WORD LABEL", "primitives": [{ "op": "axes" }, { "op": "curve", "points": [[10,48],[32,26],[54,12]], "c": 2 }] } using ops "axes", "rect", "line", "circle", "dot", "bars", or "curve".

Respond ONLY with valid JSON:
{
  "explainedSimply": "...",
  "referenceSheet": { "formulas": ["..."], "keyFacts": ["..."], "watchOuts": ["..."] },
  "levels": [
    {
      "levelNumber": 1,
      "stageTitle": "...",
      "biteSizedLesson": "...",
      "keyTakeaway": "...",
      "questions": [
        {
          "type": "mcq",
          "prompt": "...",
          "options": ["Option A", "Option B", "Option C", "Option D"],
          "explanation": "...",
          "correctIndex": 0,
          "pixelArt": {
            "caption": "2-WORD LABEL",
            "primitives": [{ "op": "axes" }, { "op": "dot", "x": 32, "y": 24, "r": 2, "c": 2 }]
          }
        }
      ]
    }
  ],
  "goldMastery": { "scenarioPrompt": "...", "rubricCriteria": ["..."], "referenceSolution": "..." }
}`;

    const generated = (await callGroqWithFallback(
      systemPrompt,
      JSON.stringify({
        courseTitle: course?.title ?? '',
        domain,
        tileType: isBridge ? 'bridge' : 'standard',
        blockTitle: block.title,
        conceptScope: block.conceptScope,
        connectedNeighborConcepts: adjacentConcepts,
        referenceContext: (course?.sourceMarkdown ?? '').slice(0, 1800),
      })
    )) as {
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

    const maxAllowedLevels = isBridge ? 3 : 5;
    const finalLevelForBlanks = isBridge ? 3 : 5;

    const safeLevels: LessonLevel[] = Array.isArray(generated.levels)
      ? generated.levels.slice(0, maxAllowedLevels).map((lvl, idx) => {
          const levelNum = idx + 1;
          return {
            levelNumber: levelNum,
            stageTitle: String(lvl.stageTitle || `Level ${levelNum}`),
            biteSizedLesson: String(lvl.biteSizedLesson || ''),
            keyTakeaway: String(lvl.keyTakeaway || ''),
            questions: Array.isArray(lvl.questions)
              ? lvl.questions.map((q: PracticeQuestion) => {
                  const isFillBlank =
                    levelNum === finalLevelForBlanks &&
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
                    placeholder: isFillBlank
                      ? 'Enter exact value or expression...'
                      : undefined,
                    explanation: String(q.explanation || ''),
                    pixelArt:
                      q.pixelArt && Array.isArray(q.pixelArt.primitives)
                        ? q.pixelArt
                        : undefined,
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
        lastStudiedAt: new Date(),
      })
      .where(eq(blocks.id, bId))
      .returning();

    return NextResponse.json({
      block: {
        id: updated.id,
        courseId: updated.courseId,
        title: updated.title,
        tileType: isBridge ? 'bridge' : 'standard',
        biomeName: updated.biomeName || '',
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
