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
      return `Subject Lens — MATHEMATICS (Concrete-to-Abstract Induction):
- Level 1 MUST start with a small, concrete numerical instance (e.g., a 2x2 matrix or 2D/3D vectors with simple integers) before generalizing upward to abstract symbols in Level 2.
- Emphasize hypothesis boundaries (what fails if symmetry, independence, or invertibility is dropped) and symbolic precision.`;
    case 'econ':
      return `Subject Lens — ECONOMICS (Causal Chains & Comparative Statics):
- Level 1 MUST start with a concrete 2-agent or 2-good scenario before generalizing upward to formal curves, elasticities, or equilibrium conditions in Level 2.
- Emphasize step-by-step causal chains (Shock -> Mechanism -> Equilibrium), distinguishing shifts vs. movements along curves, and policy tradeoffs.`;
    case 'finance':
      return `Subject Lens — FINANCE (Cash Flows & Risk Sensitivities):
- Level 1 MUST start with a concrete dollar/cash-flow example (e.g., a 2-period bond, single option payoff, or simple balance sheet) before generalizing upward to pricing formulas and Greeks/risk metrics in Level 2.
- Emphasize directional sensitivity ("if rates/vol move by X, what happens to value and why?") and no-arbitrage boundaries.`;
    default:
      return `Subject Lens — GENERAL / MISCELLANEOUS (First-Principles Induction):
- Level 1 MUST start with a vivid, concrete real-world case before generalizing upward to the broader mental model or framework in Level 2.
- Emphasize plain-English causal intuition, structural edge cases, and real-world failure modes.`;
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

    // Return cached curriculum if already hydrated for the right tile type
    if (
      block.isHydrated &&
      Array.isArray(existingSmall?.levels) &&
      existingSmall.levels.length >= expectedMinLevels &&
      (!isBridge || existingSmall.levels.length <= 3) &&
      (existingSmall.levels[0]?.questions?.length ?? 0) >= 6
    ) {
      return NextResponse.json({
        block: {
          id: block.id,
          courseId: block.courseId,
          title: block.title,
          tileType: isBridge ? 'bridge' : 'standard',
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

    // Gather neighboring blocks so Bridge tiles explicitly synthesize their connected shore concepts
    const allCourseBlocks = await db
      .select()
      .from(blocks)
      .where(eq(blocks.courseId, block.courseId));

    const adjacentConcepts = allCourseBlocks
      .filter(
        (b) =>
          Math.abs(b.gridX - block.gridX) + Math.abs(b.gridY - block.gridY) === 1
      )
      .map((b) => `${b.title} (${b.conceptScope})`);

    const levelInstructions = isBridge
      ? `3. "levels": Exactly 3 intensive BRIDGE / BOSS synthesis rounds (6–7 questions per level) that unite the West-shore concepts into the East-shore frontier:
  - Level 1 ("Cross-Concept Connection" — Open Reference): 3-sentence synthesis bridging the adjacent West-shore concepts + 6 scenario questions testing how they interact.
  - Level 2 ("Multi-Variable Stress Test" — Closed Book): Micro-lesson on combined mechanics + 7 multi-step analytical questions without the reference sheet.
  - Level 3 ("River Crossing Boss Gauntlet" — Closed Book): Brief recap + 7 synthesis questions where at least 4 MUST be "fill_in_blank" questions (with "_____" in the prompt, "options": [], "correctIndex": 0, "placeholder": "Short answer...", and "acceptedAnswers": ["exact answer", "equivalent form"]) and 2–3 tough "scenario_mcq" questions.`
      : `3. "levels": Exactly 5 progressive rounds. EVERY level MUST contain 7 to 8 distinct, high-signal questions (35-40 questions total across the 5 levels) following an inductive concrete-to-abstract arc:
  - Level 1 ("Concrete Anchor & Intuition" — Open Reference): Start with a concrete small-scale numerical/real-world example (generalizing upward) + 7 baseline MCQs & True/False checks gauging intuition.
  - Level 2 ("Generalization, Rules & Formulas" — Open Reference): Generalize from Level 1's concrete case to the formal theorem/rule/formula + 7 questions testing definitions, thresholds, and direct calculations.
  - Level 3 ("Worked Examples & Application" — Closed Book): Step-by-step worked example in the lesson card + 8 scenario questions applying the concept from pure memory.
  - Level 4 ("Edge Cases & Exam Traps" — Closed Book): Micro-lesson on subtle distinctions and broken assumptions + 8 tricky exam-style MCQs.
  - Level 5 ("Full Mastery Sprint" — Closed Book): Brief recap + 8 synthesis questions where at least 5 MUST be "fill_in_blank" questions (with a clear "_____" blank in the prompt, "options": [], "correctIndex": 0, "placeholder": "Short answer...", and "acceptedAnswers": ["exact answer", "equivalent form"]) and 2–3 tough "scenario_mcq" questions.`;

    const systemPrompt = `You are designing a rigorous, inductive mastery curriculum for ONE concept tile in Sandblocks (${
      isBridge ? 'RIVER BRIDGE / BOSS TILE (3 Levels)' : 'STANDARD CONCEPT TILE (5 Levels)'
    }).

${getDomainPedagogy(domain)}

Generate:
1. "explainedSimply": 2-sentence ultra-clear summary of what this concept means in plain English (no jargon walls).
2. "referenceSheet": A quick-reference cheat sheet shown during Levels 1-2 (and locked during Levels 3+):
  - "formulas": Array of 2-4 exact formulas, equations, thresholds, or formal rule definitions.
  - "keyFacts": Array of 3-5 essential facts, causal links, or conditions to remember.
  - "watchOuts": Array of 2-3 classic exam traps or broken-assumption pitfalls.
${levelInstructions}
4. "goldMastery": { "scenarioPrompt": "Feynman synthesis prompt asking the student to explain WHY the mechanism works in plain English and what breaks if a key condition fails", "rubricCriteria": ["Plain-English causal intuition", "Technical/formal accuracy", "Edge-case failure awareness"], "referenceSolution": "Complete ideal plain-English + formal solution" }.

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
      "stageTitle": "...",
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
              domain,
              tileType: isBridge ? 'bridge' : 'standard',
              blockTitle: block.title,
              conceptScope: block.conceptScope,
              connectedNeighborConcepts: adjacentConcepts,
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
        tileType: isBridge ? 'bridge' : 'standard',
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
