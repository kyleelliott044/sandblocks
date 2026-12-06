import Link from 'next/link';
import { notFound } from 'next/navigation';
import { db } from '@/db';
import { courses, blocks } from '@/db/schema';
import { asc, eq } from 'drizzle-orm';
import { ArrowLeft } from 'lucide-react';
import KnowledgeLandscape from '@/components/KnowledgeLandscape';

export const dynamic = 'force-dynamic';

export default async function CoursePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const courseId = Number(id);
  if (Number.isNaN(courseId)) notFound();

  const [course] = await db.select().from(courses).where(eq(courses.id, courseId));
  if (!course) notFound();

  const courseBlocks = await db
    .select()
    .from(blocks)
    .where(eq(blocks.courseId, courseId))
    .orderBy(asc(blocks.id));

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
            </div>
          </div>
        </div>
      </header>

      <KnowledgeLandscape courseId={course.id} initialBlocks={courseBlocks} />
    </main>
  );
}
