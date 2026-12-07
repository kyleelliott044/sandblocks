import { NextResponse } from 'next/server';
import { db } from '@/db';
import { blocks, courses, PracticeQuestion } from '@/db/schema';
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
    const recentPrompts: string[] = Array.isArray(body?.recentPrompts)
      ? body.recentPrompts.slice(-20).map(String)
      : [];

    if (flaggedPrompt) {
      recentPrompts.push(flaggedPrompt);
    }

    const [block] = await db.select().from(blocks).where(eq(blocks.id, bId));
    if (!block) {
      return NextResponse.json({ error: 'Block not found' }, { status: 404 });
    }

    const [course] = await db
      .select()
      .from(courses)
      .where(eq(courses.id, block.courseId));

    const isLevel5FillBlank = levelNumber === 5 && preferredType === 'fill_in_blank';

    const systemPrompt = `You are generating ${count} brand-new, high-signal exam question(s) for ONE narrow concept in Sandblocks.

Rules:
- ${
      isLevel5FillBlank
        ? `Generate ONLY "fill_in_blank" question(s) appropriate for Level 5 synthesis mastery. Include "_____" in the prompt, set "options": [], "correctIndex": 0, "placeholder": "Short answer...", and "acceptedAnswers" with all concise equivalent forms of the exact answer.`
        : `Mix "mcq" (4 options), "scenario_mcq" (4 options with realistic numbers/cases), and "true_false" (2 options: ["True", "False"]).`
    }
- Output "explanation" BEFORE "correctIndex" and "acceptedAnswers" in every question object so you compute the exact arithmetic first and verify the answer matches your explanation 100%.
- Double-escape all LaTeX backslashes in JSON strings (e.g. "\\\\alpha", "\\\\frac{1}{2}").
- Do NOT repeat or paraphrase any question in "avoidPrompts".

Respond with ONLY raw valid JSON:
{
  "questions": [
    {
      "type": "${isLevel5FillBlank ? 'fill_in_blank' : 'mcq'}",
      "prompt": "...",
      "options": ${isLevel5FillBlank ? '[]' : '["Option A", "Option B", "Option C", "Option D"]'},
      "explanation": "Step-by-step verification",
      "correctIndex": 0,
      "acceptedAnswers": ${isLevel5FillBlank ? '["exact answer", "alternate equivalent"]' : '[]'},
      "placeholder": ${isLevel5FillBlank ? '"Type exact value or expression..."' : '""'}
    }
  ]
}`;

    const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${process.env.GROQ_API_KEY}`,
      },
      body: JSON.stringify({
        model: 'openai/gpt-oss-120b',
        temperature: 0.4,
        max_completion_tokens: count === 1 ? 1024 : 4096,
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
              levelNumber,
              flaggedQuestionToReplace: flaggedPrompt,
              lessonSummary: (block.lessonMarkdown || '').slice(0, 2000),
              avoidPrompts: recentPrompts,
            }),
          },
        ],
      }),
    });

    if (!response.ok) {
      const errJson = await response.json().catch(() => null);
      const detail = errJson?.error?.message || (await response.text());
      return NextResponse.json(
        { error: `Groq generation error (${response.status}): ${detail}` },
        { status: 502 }
      );
    }

    const data = await response.json();
    const content = data.choices?.[0]?.message?.content || '';
    const parsed = parseModelJson(content) as { questions?: PracticeQuestion[] };

    const questions: PracticeQuestion[] = Array.isArray(parsed.questions)
      ? parsed.questions.map((q) => ({
          type: q.type || (isLevel5FillBlank ? 'fill_in_blank' : 'mcq'),
          prompt: String(q.prompt || ''),
          options: Array.isArray(q.options) ? q.options.map(String) : [],
          correctIndex: Number(q.correctIndex ?? 0),
          acceptedAnswers: Array.isArray(q.acceptedAnswers)
            ? q.acceptedAnswers.map(String)
            : [],
          placeholder: q.placeholder ? String(q.placeholder) : undefined,
          explanation: String(q.explanation || ''),
        }))
      : [];

    if (questions.length === 0) {
      throw new Error('No practice questions returned.');
    }

    return NextResponse.json({ questions });
  } catch (err: unknown) {
    const message =
      err instanceof Error ? err.message : 'Failed to generate replacement question';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
