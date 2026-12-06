import { notFound } from 'next/navigation';
import { db, ensureTablesExist } from '@/db';
import { courses, blocks } from '@/db/schema';
import { and, eq } from 'drizzle-orm';
import { ensureBlockHydrated } from '@/app/actions/hydrateBlock';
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

  if (Number.isNaN(courseId) || Number.isNaN(bId)) notFound();

  await ensureTablesExist();

  const [course] = await db.select().from(courses).where(eq(courses.id, courseId));
  if (!course) notFound();

  const [existingBlock] = await db
    .select()
    .from(blocks)
    .where(and(eq(blocks.id, bId), eq(blocks.courseId, courseId)));

  if (!existingBlock || existingBlock.status === 'clouded') notFound();

  const hydrated = await ensureBlockHydrated(courseId, bId);

  return (
    <BlockStudyClient
      courseTitle={course.title}
      block={{
        id: hydrated.id,
        courseId: hydrated.courseId,
        title: hydrated.title,
        gridX: hydrated.gridX,
        gridY: hydrated.gridY,
        lessonMarkdown: hydrated.lessonMarkdown,
        examples: Array.isArray(hydrated.examples) ? hydrated.examples : [],
        explainedSimply: hydrated.explainedSimply || '',
        smallHurdle:
          typeof hydrated.smallHurdle === 'string'
            ? JSON.parse(hydrated.smallHurdle)
            : hydrated.smallHurdle,
        largeHurdle:
          typeof hydrated.largeHurdle === 'string'
            ? JSON.parse(hydrated.largeHurdle)
            : hydrated.largeHurdle,
        status: hydrated.status,
        masteryScore: hydrated.masteryScore,
        lastFeedback: hydrated.lastFeedback,
      }}
    />
  );
}
