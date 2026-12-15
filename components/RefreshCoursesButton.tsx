'use client';

import { useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { refreshAllCourses } from '@/app/actions/importCourse';

export default function RefreshCoursesButton() {
  const [loading, setLoading] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  async function handleRefresh() {
    if (loading) return;
    setLoading(true);
    setStatusMsg(null);
    try {
      const res = await refreshAllCourses();
      setStatusMsg(
        `Refreshed ${res.refreshedCount} ${
          res.refreshedCount === 1 ? 'course' : 'courses'
        } (${res.totalNewTiles} tiles)`
      );
    } catch (err: unknown) {
      setStatusMsg(
        err instanceof Error ? err.message : 'Failed to refresh courses.'
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      {statusMsg && (
        <span className="rounded-full border border-neutral-200 bg-neutral-100 px-3 py-1 text-xs font-semibold text-neutral-700">
          {statusMsg}
        </span>
      )}
      <button
        type="button"
        onClick={handleRefresh}
        disabled={loading}
        className="inline-flex items-center gap-2 rounded-xl border border-neutral-300 bg-white px-4 py-2 text-xs font-bold uppercase tracking-wider text-neutral-800 shadow-sm transition hover:border-red-600 hover:text-red-600 disabled:opacity-50"
      >
        <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin text-red-600' : ''}`} />
        {loading ? 'Refreshing Maps...' : 'Refresh Courses'}
      </button>
    </div>
  );
}
