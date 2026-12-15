import { NextResponse } from 'next/server';
import { db } from '@/db';
import { blocks, courses, PracticeQuestion } from '@/db/schema';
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

async function callGroqWithFallback(
  systemPrompt: string,
  userContent: string,
  maxTokens: number
) {
  let lastError = 'Groq API request failed.';

  for (let i = 0; i < MODEL_FALLBACK_CHAIN.length; i++) {
    const model = MODEL_FALLBACK_CHAIN[i];
    const isGptOss = model.startsWith('openai/gpt-oss');

    const payload: Record<string, unknown> = {
      model,
      temperature: 0.4,
      max_completion_tokens: maxTokens,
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
    lastError = `Groq generation error (${response.status}) on ${model}: ${detail}`;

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
  req: Request,
  { params }: { params: Promise<{ blockId: string }> }
) {
  try {
    const { blockId } = await params;
    const bId = Number(blockId);
    if (Number.isNaN(bId)) {
      return NextResponse.json({ error: 'Invalid block ID' }, { status: 400 });
    }

    const body = await req.json().catch(() => ({}));
    const count = Math.min(8, Math.max(1, Number(body?.count ?? 8)));
    const levelNumber = body?.levelNumber ? Number(body.levelNumber) : null;
    const preferredType = body?.preferredType ? String(body.preferredType) : null;
    const flaggedPrompt = body?.flaggedPrompt ? String(body.flaggedPrompt) : null;
    const twinForPrompt = body?.twinForPrompt ? String(body.twinForPrompt) : null;
    const twinExplanation = body?.twinExplanation ? String(body.twinExplanation) : null;
    const recentPrompts: string[] = Array.isArray(body?.recentPrompts)
      ? body.recentPrompts.slice(-20).map(String)
      : [];

    if (flaggedPrompt) recentPrompts.push(flaggedPrompt);
    if (twinForPrompt) recentPrompts.push(twinForPrompt);

    const [block] = await db.select().from(blocks).where(eq(blocks.id, bId));
    if (!block) {
      return NextResponse.json({ error: 'Block not found' }, { status: 404 });
    }

    const [course] = await db
      .select()
      .from(courses)
      .where(eq(courses.id, block.courseId));

    const domain = course?.domain || 'misc';
    const isFillBlank = preferredType === 'fill_in_blank';
    const isTwinMode = Boolean(twinForPrompt);

    const taskInstruction = isTwinMode
      ? `Generate 1 TWIN PROBLEM that tests the EXACT SAME underlying concept, theorem boundary, or trap as "twinSourceQuestion", but with brand-new numbers, variables, or scenario framing so the learner proves they fixed the misconception rather than memorizing the previous option letter.`
      : `Generate ${count} brand-new, high-signal exam question(s) for ONE narrow concept in Sandblocks (subject domain: ${domain.toUpperCase()}).`;

    const systemPrompt = `${taskInstruction}

Rules:
- ${
      isFillBlank
        ? `Generate ONLY "fill_in_blank" question(s). Include "_____" in the prompt, set "options": [], "correctIndex": 0, "placeholder": "Enter exact value or expression...", and "acceptedAnswers" with all concise equivalent forms of the exact answer. NEVER put the answer or an example of the answer in "placeholder".`
        : `Use "mcq" (4 options), "scenario_mcq" (4 options with realistic numbers/cases), or "true_false" (2 options: ["True", "False"]).`
    }
- Output "explanation" BEFORE "correctIndex" and "acceptedAnswers" in every question object so you compute the exact arithmetic first and verify the answer matches your explanation 100%.
- Wrap math in $...$ and double-escape all LaTeX backslashes in JSON strings (e.g. "\\\\alpha", "\\\\frac{1}{2}").
- Do NOT repeat or copy any question in "avoidPrompts".
- All 4 MCQ options MUST be distinct and mathematically inequivalent (never repeat the same option or put both "$3$" and "$\\\\sqrt{9}$" as separate choices). Always wrap math in options with $...$ (e.g. "$\\\\sqrt{9}$", not "\\\\sqrt{9}").
- Include a compact "pixelArt" object on every question for a 64x64 red-block pixel diagram (coordinates 0..63; color c: 1=black, 2=crimson red, 3=light rose): { "caption": "2-WORD LABEL", "primitives": [{ "op": "axes" }, { "op": "curve", "points": [[10,48],[32,26],[54,12]], "c": 2 }] } using ops "axes", "rect", "line", "circle", "dot", "bars", or "curve".

Respond with ONLY raw valid JSON:
{
  "questions": [
    {
      "type": "${isFillBlank ? 'fill_in_blank' : 'mcq'}",
      "prompt": "...",
      "options": ${isFillBlank ? '[]' : '["Option A", "Option B", "Option C", "Option D"]'},
      "explanation": "Step-by-step verification",
      "correctIndex": 0,
      "acceptedAnswers": ${isFillBlank ? '["exact answer", "alternate equivalent"]' : '[]'},
      "placeholder": ${isFillBlank ? '"Enter exact value or expression..."' : '""'},
      "pixelArt": {
        "caption": "2-WORD LABEL",
        "primitives": [{ "op": "axes" }, { "op": "dot", "x": 32, "y": 24, "r": 2, "c": 2 }]
      }
    }
  ]
}`;

    const userPayload = JSON.stringify({
      courseTitle: course?.title ?? '',
      domain,
      blockTitle: block.title,
      conceptScope: block.conceptScope,
      levelNumber,
      flaggedQuestionToReplace: flaggedPrompt,
      twinSourceQuestion: twinForPrompt,
      twinSourceExplanation: twinExplanation,
      lessonSummary: (block.lessonMarkdown || '').slice(0, 1500),
      avoidPrompts: recentPrompts,
    });

    const parsed = (await callGroqWithFallback(
      systemPrompt,
      userPayload,
      count === 1 ? 1200 : 3500
    )) as { questions?: PracticeQuestion[] };

    const questions: PracticeQuestion[] = Array.isArray(parsed.questions)
      ? parsed.questions.map((q) => ({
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
            : [],
          placeholder: isFillBlank ? 'Enter exact value or expression...' : undefined,
          explanation: String(q.explanation || ''),
          pixelArt:
            q.pixelArt && Array.isArray(q.pixelArt.primitives)
              ? q.pixelArt
              : undefined,
        }))
      : [];

    if (questions.length === 0) {
      throw new Error('No practice questions returned.');
    }

    return NextResponse.json({ questions });
  } catch (err: unknown) {
    const message =
      err instanceof Error ? err.message : 'Failed to generate question';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
