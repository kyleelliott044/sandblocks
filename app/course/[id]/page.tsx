import Link from 'next/link';
import { notFound } from 'next/navigation';
import { db, ensureTablesExist } from '@/db';
import { courses, blocks, CourseDomain } from '@/db/schema';
import { asc, eq } from 'drizzle-orm';
import { ArrowLeft } from 'lucide-react';
import KnowledgeLandscape, { GridBlockItem } from '@/components/KnowledgeLandscape';
import EditCourseMarkdownDrawer from '@/components/EditCourseMarkdownDrawer';

export const dynamic = 'force-dynamic';

const DOMAIN_LABELS: Record<string, string> = {
  math: 'Math',
  econ: 'Econ',
  finance: 'Finance',
  misc: 'Misc',
};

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
    biomeName: b.biomeName || '',
    tileType: (b.tileType as 'standard' | 'bridge' | 'island') || 'standard',
    gridX: Number(b.gridX),
    gridY: Number(b.gridY),
    currentLevel: Number(b.currentLevel ?? 1),
    status: b.status || 'clouded',
    masteryScore: Number(b.masteryScore ?? 0),
  }));

  const bridgeCount = gridBlocks.filter((b) => b.tileType === 'bridge').length;
  const islandCount = gridBlocks.filter((b) => b.tileType === 'island').length;
  const domainLabel = DOMAIN_LABELS[course.domain] || 'Misc';

  const fallbackMarkdown =
    course.sourceMarkdown && course.sourceMarkdown.trim().length > 0
      ? course.sourceMarkdown
      : `# ${course.title}\n${course.description}\n\n` +
        rawBlocks
          .map((b) => `### ${b.title}\n- ${b.conceptScope || b.title}`)
          .join('\n\n');

  return (
    <main className="min-h-screen bg-white text-neutral-900">
      <header className="border-b-2 border-red-600 bg-white px-6 py-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <Link
              href="/"
              className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-neutral-600 hover:text-red-600"
            >
              <ArrowLeft className="h-4 w-4" />
              Courses
            </Link>
            <span className="text-neutral-300">|</span>
            <div className="flex flex-wrap items-center gap-2 font-black tracking-tight">
              <span className="inline-block h-4 w-4 rounded-sm bg-red-600" />
              <span>{course.title}</span>
              <span className="rounded-full border border-neutral-900 bg-neutral-100 px-2.5 py-0.5 text-[11px] font-black uppercase text-neutral-900">
                {domainLabel}
              </span>
              <span className="rounded-full border border-neutral-300 bg-neutral-100 px-2.5 py-0.5 text-xs font-bold text-neutral-600">
                {gridBlocks.length} Tiles
              </span>
              {bridgeCount > 0 && (
                <span className="rounded-full border border-sky-700 bg-sky-50 px-2.5 py-0.5 text-xs font-bold text-sky-900">
                  {bridgeCount} {bridgeCount === 1 ? 'Bridge' : 'Bridges'}
                </span>
              )}
              {islandCount > 0 && (
                <span className="rounded-full border border-teal-700 bg-teal-50 px-2.5 py-0.5 text-xs font-bold text-teal-900">
                  {islandCount} Island {islandCount === 1 ? 'Tile' : 'Tiles'}
                </span>
              )}
            </div>
          </div>

          <EditCourseMarkdownDrawer
            courseId={course.id}
            courseTitle={course.title}
            domain={(course.domain as CourseDomain) || 'misc'}
            initialMarkdown={fallbackMarkdown}
          />
        </div>
      </header>

      <KnowledgeLandscape
        key={gridBlocks.map((b) => b.id).join('-')}
        courseId={course.id}
        initialBlocks={gridBlocks}
      />
    </main>
  );
}
