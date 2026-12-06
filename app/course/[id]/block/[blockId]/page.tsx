import Link from 'next/link';
import { db } from '@/db';
import { courses, blocks } from '@/db/schema';
import { and, eq } from 'drizzle-orm';
import BlockStudyClient from '@/components/BlockStudyClient';

export const dynamic = 'force-dynamic';

export default async function BlockStudyPage({
  params,
}: {
  params: Promise<{ id: string; blockId: string }>;
}) {
  const { id, blockId } = await params;
  const courseId = Number(id);
  const bId = Number(blockId);

  if (Number.isNaN(courseId) || Number.isNaN(bId)) {
    return (
      <main className="p-8">
        <p className="font-bold text-red-600">Invalid URL parameters.</p>
      </main>
    );
  }

  const [course] = await db.select().from(courses).where(eq(courses.id, courseId));
  const [block] = await db
    .select()
    .from(blocks)
    .where(and(eq(blocks.id, bId), eq(blocks.courseId, courseId)));

  if (!course || !block) {
    return (
      <main className="p-8">
        <p className="font-bold text-red-600">Block not found.</p>
        <Link href="/" className="mt-4 inline-block underline">
          Back Home
        </Link>
      </main>
    );
  }

  const parsedExamples =
    typeof block.examples === 'string'
      ? JSON.parse(block.examples)
      : Array.isArray(block.examples)
      ? block.examples
      : [];

  const parsedSmall =
    typeof block.smallHurdle === 'string'
      ? JSON.parse(block.smallHurdle)
      : block.smallHurdle || { questions: [] };

  const parsedLarge =
    typeof block.largeHurdle === 'string'
      ? JSON.parse(block.largeHurdle)
      : block.largeHurdle || {
          scenarioPrompt: '',
          rubricCriteria: [],
          referenceSolution: '',
        };

  return (
    <BlockStudyClient
      courseTitle={course.title}
      initialNeedsHydration={
        !block.isHydrated ||
        !block.lessonMarkdown ||
        !Array.isArray(parsedSmall?.questions) ||
        parsedSmall.questions.length === 0
      }
      block={{
        id: block.id,
        courseId: block.courseId,
        title: block.title,
        gridX: Number(block.gridX),
        gridY: Number(block.gridY),
        lessonMarkdown: String(block.lessonMarkdown || ''),
        examples: parsedExamples,
        explainedSimply: String(block.explainedSimply || ''),
        smallHurdle: parsedSmall,
        largeHurdle: parsedLarge,
        status: block.status,
        masteryScore: Number(block.masteryScore ?? 0),
        lastFeedback: block.lastFeedback ?? null,
      }}
    />
  );
}
