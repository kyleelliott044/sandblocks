import Link from 'next/link';
import { db, ensureTablesExist } from '@/db';
import { courses } from '@/db/schema';
import { eq } from 'drizzle-orm';
import { getOrHydrateBlock } from '@/lib/hydrateBlock';
import BlockStudyClient from '@/components/BlockStudyClient';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export default async function BlockStudyPage({
  params,
}: {
  params: Promise<{ id: string; blockId: string }>;
}) {
  const { id, blockId } = await params;
  const courseId = Number(id);
  const bId = Number(blockId);

  try {
    if (Number.isNaN(courseId) || Number.isNaN(bId)) {
      throw new Error(`Invalid route parameters: courseId=${id}, blockId=${blockId}`);
    }

    await ensureTablesExist();

    const [course] = await db.select().from(courses).where(eq(courses.id, courseId));
    if (!course) {
      throw new Error(`Course #${courseId} was not found.`);
    }

    const hydrated = await getOrHydrateBlock(courseId, bId);
    if (!hydrated) {
      throw new Error(`Block #${bId} was not found in Course #${courseId}.`);
    }

    const parsedExamples =
      typeof hydrated.examples === 'string'
        ? JSON.parse(hydrated.examples)
        : Array.isArray(hydrated.examples)
        ? hydrated.examples
        : [];

    const parsedSmall =
      typeof hydrated.smallHurdle === 'string'
        ? JSON.parse(hydrated.smallHurdle)
        : hydrated.smallHurdle || { questions: [] };

    const parsedLarge =
      typeof hydrated.largeHurdle === 'string'
        ? JSON.parse(hydrated.largeHurdle)
        : hydrated.largeHurdle || {
            scenarioPrompt: '',
            rubricCriteria: [],
            referenceSolution: '',
          };

    return (
      <BlockStudyClient
        courseTitle={course.title}
        block={{
          id: hydrated.id,
          courseId: hydrated.courseId,
          title: hydrated.title,
          gridX: Number(hydrated.gridX),
          gridY: Number(hydrated.gridY),
          lessonMarkdown: String(hydrated.lessonMarkdown || ''),
          examples: parsedExamples,
          explainedSimply: String(hydrated.explainedSimply || ''),
          smallHurdle: parsedSmall,
          largeHurdle: parsedLarge,
          status: hydrated.status,
          masteryScore: Number(hydrated.masteryScore ?? 0),
          lastFeedback: hydrated.lastFeedback ?? null,
        }}
      />
    );
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Unknown error loading block';
    return (
      <main className="min-h-screen bg-white p-8 text-neutral-900">
        <div className="mx-auto max-w-xl border-2 border-red-600 bg-red-50 p-6">
          <h1 className="text-lg font-black text-red-700">Block Load Error</h1>
          <p className="mt-2 font-mono text-xs break-words text-red-950">{message}</p>
          <div className="mt-5 flex gap-3">
            <Link
              href={`/course/${courseId}/block/${bId}`}
              className="border-2 border-red-600 bg-red-600 px-4 py-2 text-xs font-black uppercase text-white"
            >
              Retry
            </Link>
            <Link
              href={`/course/${courseId}`}
              className="border-2 border-neutral-900 bg-white px-4 py-2 text-xs font-black uppercase text-neutral-900"
            >
              ← Back to Grid
            </Link>
          </div>
        </div>
      </main>
    );
  }
}
