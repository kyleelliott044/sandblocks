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
    return JSON.parse(slice.replace(/[\u0000-\u001F]+/g, ' '));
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
    const recentPrompts: string[] = Array.isArray(body?.recentPrompts)
      ? body.recentPrompts.slice(-15).map(String)
      : [];

    const [block] = await db.select().from(blocks).where(eq(blocks.id, bId));
    if (!block) {
      return NextResponse.json({ error: 'Block not found' }, { status: 404 });
    }

    const [course] = await db
      .select()
      .from(courses)
      .where(eq(courses.id, block.courseId));

    const systemPrompt = `You are generating an INFINITE PRACTICE drill set of 8 brand-new, high-signal exam questions for ONE narrow concept in Sandblocks.

Rules:
- Generate 8 fresh questions mixing "mcq" (4 options), "scenario_mcq" (4 options with realistic numbers/cases), and "true_false" (2 options: ["True", "False"]).
- Vary the numbers, wording, edge cases, and framing so every question feels genuinely new and tests deep retention rather than memorization.
- Do NOT repeat any question in "avoidPrompts".
- Because your output is parsed as JSON, always double-escape LaTeX backslashes (e.g., "\\alpha", "\\frac{a}{b}", "\\sqrt{x}").

Respond with ONLY raw valid JSON (no markdown fences):
{
  "questions": [
    {
      "type": "mcq",
      "prompt": "...",
      "options": ["Option A", "Option B", "Option C", "Option D"],
      "correctIndex": 0,
      "explanation": "Concise 1-2 sentence explanation"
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
        temperature: 0.45,
        max_completion_tokens: 4096,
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
        { error: `Groq practice generation error (${response.status}): ${detail}` },
        { status: 502 }
      );
    }

    const data = await response.json();
    const content = data.choices?.[0]?.message?.content || '';
    const parsed = parseModelJson(content) as { questions?: PracticeQuestion[] };

    const questions: PracticeQuestion[] = Array.isArray(parsed.questions)
      ? parsed.questions.map((q) => ({
          type: q.type || 'mcq',
          prompt: String(q.prompt || ''),
          options: Array.isArray(q.options) ? q.options.map(String) : ['True', 'False'],
          correctIndex: Number(q.correctIndex ?? 0),
          explanation: String(q.explanation || ''),
        }))
      : [];

    if (questions.length === 0) {
      throw new Error('No practice questions returned.');
    }

    return NextResponse.json({ questions });
  } catch (err: unknown) {
    const message =
      err instanceof Error ? err.message : 'Failed to generate infinite practice set';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
