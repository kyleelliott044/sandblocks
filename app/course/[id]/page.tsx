import Link from 'next/link';
import { notFound } from 'next/navigation';
import { db, ensureTablesExist } from '@/db';
import { courses, blocks } from '@/db/schema';
import { asc, eq } from 'drizzle-orm';
import { ArrowLeft } from 'lucide-react';
import KnowledgeLandscape, { GridBlockItem } from '@/components/KnowledgeLandscape';

export const dynamic = 'force-dynamic';

export default async function CoursePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const courseId = Number(id);
  if (Number.isNaN(courseId)) notFound();

  await ensureTablesExist();

  const [course] = await db.select().from(courses).where(eq(courses.id, courseId));
  if (!course) notFound();

  const rawBlocks = await db
    .select()
    .from(blocks)
    .where(eq(blocks.courseId, courseId))
    .orderBy(asc(blocks.id));

  const gridBlocks: GridBlockItem[] = rawBlocks.map((b) => ({
    id: b.id,
    courseId: b.courseId,
    slug: b.slug,
    title: b.title,
    conceptScope: b.conceptScope || b.title,
    gridX: Number(b.gridX),
    gridY: Number(b.gridY),
    status: b.status || 'clouded',
    masteryScore: Number(b.masteryScore ?? 0),
  }));

  return (
    <main className="min-h-screen bg-white text-neutral-900">
      <header className="border-b-2 border-red-600 bg-white px-6 py-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-4">
            <Link
              href="/"
              className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-neutral-600 hover:text-red-600"
            >
              <ArrowLeft className="h-4 w-4" />
              Courses
            </Link>
            <span className="text-neutral-300">|</span>
            <div className="flex items-center gap-2 font-black tracking-tight">
              <span className="inline-block h-4 w-4 bg-red-600" />
              <span>{course.title}</span>
              <span className="ml-2 border border-neutral-300 bg-neutral-100 px-2 py-0.5 text-xs font-bold text-neutral-600">
                {gridBlocks.length} Tiles
              </span>
            </div>
          </div>
        </div>
      </header>

      <KnowledgeLandscape courseId={course.id} initialBlocks={gridBlocks} />
    </main>
  );
}
