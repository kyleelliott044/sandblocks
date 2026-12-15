import Link from 'next/link';
import { db, ensureTablesExist } from '@/db';
import { courses, blocks } from '@/db/schema';
import { desc, eq } from 'drizzle-orm';
import { Plus, Grid, Play, Compass, Award, Shield, Sparkles } from 'lucide-react';
import RefreshCoursesButton from '@/components/RefreshCoursesButton';

export const dynamic = 'force-dynamic';

const DOMAIN_LABELS: Record<string, string> = {
  math: 'Math',
  econ: 'Econ',
  finance: 'Finance',
  misc: 'Misc',
};

function formatRelativeTime(date: Date | null): string {
  if (!date) return '';
  const diffMs = Date.now() - new Date(date).getTime();
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  return `${days}d ago`;
}

export default async function HomePage() {
  await ensureTablesExist();
  const allCourses = await db.select().from(courses).orderBy(desc(courses.createdAt));

  const courseMap = new Map(allCourses.map((c) => [c.id, c]));
  const allBlocks = allCourses.length > 0 ? await db.select().from(blocks) : [];

  const isGold = (s: string) => s === 'gold' || s === 'mastered';
  const isCleared = (s: string) => s === 'cleared' || s === 'small_cleared';

  // 1. Find any tile currently in-progress (most recently studied non-gold tile, or revealed tile with level > 1)
  const inProgressCandidates = allBlocks
    .filter(
      (b) =>
        !isGold(b.status) &&
        b.status !== 'clouded' &&
        (b.lastStudiedAt !== null || b.currentLevel > 1 || isCleared(b.status))
    )
    .sort((a, b) => {
      const timeA = a.lastStudiedAt ? new Date(a.lastStudiedAt).getTime() : 0;
      const timeB = b.lastStudiedAt ? new Date(b.lastStudiedAt).getTime() : 0;
      if (timeB !== timeA) return timeB - timeA;
      return b.currentLevel - a.currentLevel;
    });

  // 2. Otherwise recommend the best revealed frontier tile (prioritizing River Bridges, then lowest grid distance)
  const recommendedCandidates = allBlocks
    .filter((b) => b.status === 'revealed')
    .sort((a, b) => {
      const aBridge = a.tileType === 'bridge' ? 1 : 0;
      const bBridge = b.tileType === 'bridge' ? 1 : 0;
      if (bBridge !== aBridge) return bBridge - aBridge;
      const distA = Math.abs(a.gridX) + Math.abs(a.gridY);
      const distB = Math.abs(b.gridX) + Math.abs(b.gridY);
      return distA - distB;
    });

  const resumeTarget = inProgressCandidates[0] || null;
  const recommendedTarget = !resumeTarget ? recommendedCandidates[0] || null : null;
  const spotlightBlock = resumeTarget || recommendedTarget;
  const spotlightCourse = spotlightBlock ? courseMap.get(spotlightBlock.courseId) : null;

  const coursesWithStats = allCourses.map((course) => {
    const courseBlocks = allBlocks.filter((b) => b.courseId === course.id);
    const masteredCount = courseBlocks.filter((b) => isGold(b.status)).length;
    const clearedCount = courseBlocks.filter(
      (b) => isCleared(b.status) || isGold(b.status)
    ).length;
    const bridgeCount = courseBlocks.filter((b) => b.tileType === 'bridge').length;
    return {
      ...course,
      totalBlocks: courseBlocks.length,
      clearedCount,
      bridgeCount,
      masteredCount,
    };
  });

  return (
    <main className="min-h-screen bg-neutral-50/70 text-neutral-900">
      <header className="border-b border-red-200 bg-white/90 px-6 py-4 backdrop-blur-sm">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-xl font-black tracking-tight">
            <span className="inline-block h-6 w-6 rounded-md bg-red-600 shadow-sm" />
            <span>SANDBLOCKS</span>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            {coursesWithStats.length > 0 && <RefreshCoursesButton />}
            <Link
              href="/import"
              className="inline-flex items-center gap-2 rounded-xl bg-red-600 px-4 py-2 text-xs font-bold uppercase tracking-wider text-white shadow-sm transition hover:bg-red-700 hover:shadow"
            >
              <Plus className="h-4 w-4" />
              New Markdown Course
            </Link>
          </div>
        </div>
      </header>

      <section className="mx-auto max-w-5xl px-6 py-10">
        {/* PICK UP WHERE YOU LEFT OFF / RECOMMENDED FRONTIER HERO */}
        {spotlightBlock && spotlightCourse && (
          <div className="mb-10 rounded-2xl border border-neutral-200/90 bg-white p-6 shadow-md ring-1 ring-red-600/10 transition-all sm:p-7">
            <div className="flex flex-col justify-between gap-6 md:flex-row md:items-center">
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  {resumeTarget ? (
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-red-600 px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-white">
                      <Play className="h-3 w-3 fill-current" />
                      Pick Up Where You Left Off
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-neutral-900 px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-white">
                      <Sparkles className="h-3 w-3 text-amber-400" />
                      Recommended Next Frontier
                    </span>
                  )}

                  <span className="rounded-full border border-neutral-200 bg-neutral-100 px-2.5 py-0.5 text-[11px] font-bold text-neutral-800">
                    {spotlightCourse.title}
                  </span>

                  {spotlightBlock.tileType === 'bridge' && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-slate-900 px-2.5 py-0.5 text-[10px] font-bold uppercase text-white">
                      <Shield className="h-3 w-3 text-red-400" /> River Bridge
                    </span>
                  )}

                  {spotlightBlock.lastStudiedAt && (
                    <span className="text-xs font-medium text-neutral-500">
                      • Active {formatRelativeTime(spotlightBlock.lastStudiedAt)}
                    </span>
                  )}
                </div>

                <div>
                  <h2 className="text-2xl font-black tracking-tight text-neutral-950">
                    {spotlightBlock.title}
                  </h2>
                  <p className="mt-1 max-w-2xl text-sm leading-relaxed text-neutral-600">
                    {spotlightBlock.conceptScope || spotlightCourse.description}
                  </p>
                </div>

                {/* Progress status pill */}
                <div className="flex flex-wrap items-center gap-3 pt-1 text-xs font-semibold">
                  {isCleared(spotlightBlock.status) ? (
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-300 bg-amber-50 px-3 py-1 text-amber-900">
                      <Award className="h-3.5 w-3.5 text-amber-600" />
                      Levels Cleared — Ready for Feynman Gold Mastery
                    </span>
                  ) : (
                    <span className="rounded-full border border-neutral-200 bg-neutral-50 px-3 py-1 text-neutral-700">
                      Stage:{' '}
                      <span className="font-bold text-red-600">
                        Level{' '}
                        {Math.min(
                          spotlightBlock.currentLevel,
                          spotlightBlock.tileType === 'bridge' ? 3 : 5
                        )}{' '}
                        of {spotlightBlock.tileType === 'bridge' ? 3 : 5}
                      </span>
                    </span>
                  )}
                  {spotlightBlock.biomeName && (
                    <span className="text-neutral-500">
                      Region: <strong className="text-neutral-800">{spotlightBlock.biomeName}</strong>
                    </span>
                  )}
                </div>
              </div>

              <div className="flex shrink-0 flex-col gap-2.5 sm:flex-row md:flex-col">
                <Link
                  href={`/course/${spotlightCourse.id}/block/${spotlightBlock.id}`}
                  className="inline-flex items-center justify-center gap-2 rounded-xl bg-red-600 px-6 py-3.5 text-xs font-bold uppercase tracking-wider text-white shadow-sm transition hover:-translate-y-0.5 hover:bg-red-700 hover:shadow"
                >
                  <Play className="h-4 w-4 fill-current" />
                  {resumeTarget ? 'Resume Tile →' : 'Start Recommended Tile →'}
                </Link>
                <Link
                  href={`/course/${spotlightCourse.id}`}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-neutral-300 bg-white px-4 py-2 text-[11px] font-bold uppercase tracking-wider text-neutral-800 transition hover:border-neutral-400 hover:bg-neutral-50"
                >
                  <Compass className="h-3.5 w-3.5 text-red-600" />
                  View Course Map
                </Link>
              </div>
            </div>
          </div>
        )}

        <div className="mb-8 border-b border-neutral-200 pb-4">
          <h1 className="text-3xl font-black tracking-tight">Your Knowledge Landscapes</h1>
          <p className="mt-1 text-sm text-neutral-600">
            Choose your own path across each map, cross river bridges, and master every tile.
          </p>
        </div>

        {coursesWithStats.length === 0 ? (
          <div className="rounded-2xl border-2 border-dashed border-neutral-300 bg-white p-12 text-center shadow-sm">
            <Grid className="mx-auto mb-3 h-10 w-10 text-red-600" />
            <h2 className="text-lg font-bold">No courses forged yet</h2>
            <p className="mx-auto mt-1 max-w-md text-sm text-neutral-600">
              Paste raw Markdown notes to generate your first 2D tile grid and start exploring.
            </p>
            <Link
              href="/import"
              className="mt-5 inline-flex items-center gap-2 rounded-xl bg-red-600 px-5 py-2.5 text-xs font-bold uppercase tracking-wider text-white shadow-sm hover:bg-red-700"
            >
              <Plus className="h-4 w-4" />
              Import First Course
            </Link>
          </div>
        ) : (
          <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {coursesWithStats.map((c) => {
              const pct =
                c.totalBlocks > 0 ? Math.round((c.masteredCount / c.totalBlocks) * 100) : 0;
              const unlockedPct =
                c.totalBlocks > 0 ? Math.round((c.clearedCount / c.totalBlocks) * 100) : 0;
              const domainLabel = DOMAIN_LABELS[c.domain] || 'Misc';
              return (
                <Link
                  key={c.id}
                  href={`/course/${c.id}`}
                  className="group flex flex-col justify-between rounded-2xl border border-neutral-200 bg-white p-6 shadow-sm transition duration-200 hover:-translate-y-1 hover:border-red-300 hover:shadow-lg hover:shadow-red-600/5"
                >
                  <div>
                    <div className="mb-3 flex items-center justify-between gap-2 text-xs font-bold uppercase tracking-wider">
                      <span className="rounded-full bg-neutral-100 px-2.5 py-0.5 text-[10px] font-bold text-neutral-800">
                        {domainLabel}
                      </span>
                      <span className="text-red-600">
                        {c.totalBlocks} Tiles • {pct}% Gold
                      </span>
                    </div>
                    <h2 className="text-xl font-black tracking-tight transition-colors group-hover:text-red-600">
                      {c.title}
                    </h2>
                    <p className="mt-2 line-clamp-3 text-sm leading-relaxed text-neutral-600">
                      {c.description}
                    </p>
                  </div>

                  <div className="mt-6 space-y-2">
                    <div className="flex justify-between text-[11px] font-semibold text-neutral-500">
                      <span>
                        {c.clearedCount}/{c.totalBlocks} Cleared
                      </span>
                      <span>{c.masteredCount} Gold</span>
                    </div>
                    <div className="relative h-2.5 w-full overflow-hidden rounded-full bg-neutral-100">
                      <div
                        className="absolute inset-y-0 left-0 rounded-full bg-red-200 transition-all duration-300"
                        style={{ width: `${unlockedPct}%` }}
                      />
                      <div
                        className="relative h-full rounded-full bg-red-600 transition-all duration-300"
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
