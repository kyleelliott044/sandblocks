'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { refreshAllCourses } from '@/app/actions/importCourse';
import { RefreshCw } from 'lucide-react';

export default function RefreshCoursesButton() {
  const router = useRouter();
  const [refreshing, setRefreshing] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  async function handleRefresh() {
    if (refreshing) return;
    setRefreshing(true);
    setStatusMsg(null);
    try {
      const res = await refreshAllCourses();
      setStatusMsg(
        `Refreshed ${res.refreshedCount} course${res.refreshedCount === 1 ? '' : 's'} (${res.totalNewTiles} tiles)`
      );
      router.refresh();
    } catch (err: unknown) {
      setStatusMsg(err instanceof Error ? err.message : 'Refresh failed');
    } finally {
      setRefreshing(false);
    }
  }

  return (
    <div className="flex items-center gap-2">
      {statusMsg && (
        <span className="hidden border border-neutral-300 bg-neutral-50 px-2.5 py-1 text-[11px] font-bold text-neutral-700 sm:inline-block">
          {statusMsg}
        </span>
      )}
      <button
        type="button"
        disabled={refreshing}
        onClick={handleRefresh}
        title="Admin: Rebuild all course maps with expanded tiles & river bridges while preserving progress"
        className="inline-flex items-center gap-1.5 border-2 border-neutral-900 bg-white px-3.5 py-2 text-xs font-bold uppercase tracking-wider text-neutral-900 transition hover:bg-neutral-100 disabled:opacity-50"
      >
        <RefreshCw className={`h-3.5 w-3.5 text-red-600 ${refreshing ? 'animate-spin' : ''}`} />
        {refreshing ? 'Refreshing Maps...' : 'Refresh All Courses'}
      </button>
    </div>
  );
}
