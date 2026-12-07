import Link from 'next/link';
import { db, ensureTablesExist } from '@/db';
import { courses, blocks } from '@/db/schema';
import { desc, eq } from 'drizzle-orm';
import { Plus, Grid } from 'lucide-react';
import RefreshCoursesButton from '@/components/RefreshCoursesButton';

export const dynamic = 'force-dynamic';

const DOMAIN_LABELS: Record<string, string> = {
  math: 'Math',
  econ: 'Econ',
  finance: 'Finance',
  misc: 'Misc',
};

export default async function HomePage() {
  await ensureTablesExist();
  const allCourses = await db.select().from(courses).orderBy(desc(courses.createdAt));

  const coursesWithStats = await Promise.all(
    allCourses.map(async (course) => {
      const courseBlocks = await db.select().from(blocks).where(eq(blocks.courseId, course.id));
      const masteredCount = courseBlocks.filter(
        (b) => b.status === 'gold' || b.status === 'mastered'
      ).length;
      const bridgeCount = courseBlocks.filter((b) => b.tileType === 'bridge').length;
      return {
        ...course,
        totalBlocks: courseBlocks.length,
        bridgeCount,
        masteredCount,
      };
    })
  );

  return (
    <main className="min-h-screen bg-white text-neutral-900">
      <header className="border-b-2 border-red-600 bg-white px-6 py-4">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 font-black tracking-tight text-xl">
            <span className="inline-block h-6 w-6 bg-red-600" />
            <span>SANDBLOCKS</span>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            {coursesWithStats.length > 0 && <RefreshCoursesButton />}
            <Link
              href="/import"
              className="inline-flex items-center gap-2 border-2 border-red-600 bg-red-600 px-4 py-2 text-xs font-bold uppercase tracking-wider text-white transition hover:bg-red-700"
            >
              <Plus className="h-4 w-4" />
              New Markdown Course
            </Link>
          </div>
        </div>
      </header>

      <section className="mx-auto max-w-5xl px-6 py-12">
        <div className="mb-8 border-b border-neutral-200 pb-4">
          <h1 className="text-3xl font-black tracking-tight">Your Knowledge Landscapes</h1>
          <p className="mt-1 text-sm text-neutral-600">
            Choose your own path across each map, cross river bridges, and master every tile.
          </p>
        </div>

        {coursesWithStats.length === 0 ? (
          <div className="border-2 border-dashed border-neutral-300 bg-neutral-50 p-12 text-center">
            <Grid className="mx-auto mb-3 h-10 w-10 text-red-600" />
            <h2 className="text-lg font-bold">No courses forged yet</h2>
            <p className="mx-auto mt-1 max-w-md text-sm text-neutral-600">
              Paste raw Markdown notes to generate your first 2D tile grid and start exploring.
            </p>
            <Link
              href="/import"
              className="mt-5 inline-flex items-center gap-2 bg-red-600 px-5 py-2.5 text-xs font-bold uppercase tracking-wider text-white hover:bg-red-700"
            >
              <Plus className="h-4 w-4" />
              Import First Course
            </Link>
          </div>
        ) : (
          <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {coursesWithStats.map((c) => {
              const pct = c.totalBlocks > 0 ? Math.round((c.masteredCount / c.totalBlocks) * 100) : 0;
              const domainLabel = DOMAIN_LABELS[c.domain] || 'Misc';
              return (
                <Link
                  key={c.id}
                  href={`/course/${c.id}`}
                  className="group flex flex-col justify-between border-2 border-neutral-900 bg-white p-6 transition hover:-translate-y-1 hover:border-red-600 hover:shadow-[4px_4px_0px_#dc2626]"
                >
                  <div>
                    <div className="mb-3 flex items-center justify-between gap-2 text-xs font-bold uppercase tracking-wider">
                      <span className="border border-neutral-900 bg-neutral-100 px-2 py-0.5 text-[10px] font-black text-neutral-900">
                        {domainLabel}
                      </span>
                      <span className="text-red-600">
                        {c.totalBlocks} Tiles • {pct}% Gold
                      </span>
                    </div>
                    <h2 className="text-xl font-black tracking-tight group-hover:text-red-600">
                      {c.title}
                    </h2>
                    <p className="mt-2 line-clamp-3 text-sm text-neutral-600">{c.description}</p>
                  </div>

                  <div className="mt-6">
                    <div className="h-2.5 w-full border border-neutral-300 bg-neutral-100">
                      <div
                        className="h-full bg-red-600 transition-all"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                </Link>
              );
            })}
          </div>
        )}
      </section>
    </main>
  );
}
