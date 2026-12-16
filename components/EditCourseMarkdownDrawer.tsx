'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { FileEdit, X, Wand2, Sparkles, Loader2, Layers } from 'lucide-react';
import {
  synthesizeStructuredMarkdown,
  updateCourseMarkdownAndRebuild,
} from '@/app/actions/importCourse';
import { CourseDomain } from '@/db/schema';

export default function EditCourseMarkdownDrawer({
  courseId,
  courseTitle,
  domain,
  initialMarkdown,
}: {
  courseId: number;
  courseTitle: string;
  domain: CourseDomain;
  initialMarkdown: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [markdown, setMarkdown] = useState(initialMarkdown);
  const [expandingText, setExpandingText] = useState(false);
  const [rebuilding, setRebuilding] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const headingCount = (markdown.match(/^#{1,4}\s+.+/gm) || []).length;
  const wordCount = markdown.trim() ? markdown.trim().split(/\s+/).length : 0;
  const estimatedWaves = Math.min(
    6,
    Math.max(
      headingCount >= 18 || wordCount >= 800 ? 2 : 1,
      Math.ceil(markdown.trim().length / 4600)
    )
  );
  const estimatedMinTiles = Math.max(12, Math.max(headingCount, estimatedWaves * 14));
  const estimatedMaxTiles = Math.max(estimatedMinTiles + 6, estimatedWaves * 18);

  async function handleAutoExpandSections() {
    if (expandingText || !markdown.trim()) return;
    setExpandingText(true);
    setError(null);
    try {
      const res = await synthesizeStructuredMarkdown(markdown, domain, 'expand');
      setMarkdown(res.markdown);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to expand Markdown sections.');
    } finally {
      setExpandingText(false);
    }
  }

  async function handleSaveAndRebuild() {
    if (rebuilding || markdown.trim().length < 20) return;
    setRebuilding(true);
    setError(null);
    try {
      await updateCourseMarkdownAndRebuild(courseId, markdown);
      setOpen(false);
      router.refresh();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to rebuild map.');
    } finally {
      setRebuilding(false);
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setMarkdown(initialMarkdown);
          setError(null);
          setOpen(true);
        }}
        className="inline-flex items-center gap-1.5 rounded-xl border border-neutral-300 bg-white px-3.5 py-2 text-xs font-bold uppercase tracking-wider text-neutral-800 shadow-sm transition hover:border-red-600 hover:text-red-600"
      >
        <FileEdit className="h-3.5 w-3.5 text-red-600" />
        Edit Source Markdown
      </button>

      {open && (
        <div className="fixed inset-0 z-50 flex justify-end bg-neutral-950/50 backdrop-blur-xs">
          <div className="flex h-full w-full max-w-2xl flex-col bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-neutral-200 px-6 py-4">
              <div>
                <div className="text-[11px] font-black uppercase tracking-wider text-red-600">
                  Course Blueprint Editor
                </div>
                <h2 className="text-lg font-black tracking-tight">{courseTitle}</h2>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="rounded-lg p-1.5 text-neutral-500 hover:bg-neutral-100 hover:text-neutral-900"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex flex-1 flex-col gap-4 overflow-y-auto p-6">
              {error && (
                <div className="rounded-xl border border-red-300 bg-red-50 px-4 py-2.5 text-xs font-semibold text-red-800">
                  {error}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-neutral-200 bg-neutral-50 p-3">
                <div className="flex flex-wrap items-center gap-2 text-xs font-bold">
                  <span className="inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-1 text-neutral-800 shadow-2xs">
                    <Layers className="h-3.5 w-3.5 text-red-600" />
                    {headingCount} Sections • {wordCount} Words
                  </span>
                  <span
                    className={`rounded-full px-2.5 py-1 ${
                      estimatedWaves > 1
                        ? 'bg-amber-100 text-amber-900'
                        : 'bg-emerald-100 text-emerald-900'
                    }`}
                  >
                    {estimatedWaves > 1
                      ? `${estimatedWaves}-Wave Archipelago (~${estimatedMinTiles}–${estimatedMaxTiles} Tiles)`
                      : '1-Wave Archipelago (~14–20 Tiles)'}
                  </span>
                </div>

                <button
                  type="button"
                  onClick={handleAutoExpandSections}
                  disabled={expandingText}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-neutral-900 px-3 py-1.5 text-[11px] font-bold uppercase tracking-wider text-white transition hover:bg-red-600 disabled:opacity-50"
                >
                  {expandingText ? (
                    <>
                      <Loader2 className="h-3 w-3 animate-spin" />
                      Splitting Dense Sections...
                    </>
                  ) : (
                    <>
                      <Wand2 className="h-3 w-3 text-red-400" />
                      Auto-Expand Dense Sections
                    </>
                  )}
                </button>
              </div>

              <textarea
                value={markdown}
                onChange={(e) => setMarkdown(e.target.value)}
                className="min-h-[380px] flex-1 w-full rounded-xl border border-neutral-300 p-4 font-mono text-xs leading-relaxed text-neutral-900 focus:border-red-600 focus:outline-none"
              />
            </div>

            <div className="flex items-center justify-between border-t border-neutral-200 bg-neutral-50 px-6 py-4">
              <span className="text-xs text-neutral-500">
                Existing Gold, Cleared &amp; Level progress is preserved on matching tiles.
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  className="rounded-xl border border-neutral-300 bg-white px-4 py-2 text-xs font-bold uppercase tracking-wider text-neutral-700 hover:bg-neutral-100"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleSaveAndRebuild}
                  disabled={rebuilding || markdown.trim().length < 20}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-red-600 px-5 py-2.5 text-xs font-black uppercase tracking-wider text-white shadow-sm transition hover:bg-red-700 disabled:opacity-50"
                >
                  {rebuilding ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      Rebuilding Map...
                    </>
                  ) : (
                    <>
                      <Sparkles className="h-3.5 w-3.5" />
                      Save &amp; Rebuild Map
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
