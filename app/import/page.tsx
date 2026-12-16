'use client';

import { useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, Sparkles, Wand2, Layers, Loader2 } from 'lucide-react';
import {
  generateCourseFromMarkdown,
  synthesizeStructuredMarkdown,
} from '@/app/actions/importCourse';
import { CourseDomain } from '@/db/schema';

const DOMAINS: { id: CourseDomain; label: string; hint: string }[] = [
  { id: 'math', label: 'Mathematics', hint: 'Proofs, theorems, computations & edge cases' },
  { id: 'econ', label: 'Economics', hint: 'Causal chains, curves & equilibrium shifts' },
  { id: 'finance', label: 'Finance', hint: 'Cash flows, valuation & risk sensitivities' },
  { id: 'misc', label: 'General / Other', hint: 'Mental models, mechanisms & synthesis' },
];

export default function ImportCoursePage() {
  const [domain, setDomain] = useState<CourseDomain>('math');
  const [rawNotes, setRawNotes] = useState('');
  const [markdown, setMarkdown] = useState('');
  const [structuring, setStructuring] = useState(false);
  const [forging, setForging] = useState(false);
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

  async function handleSynthesizeMarkdown() {
    if (!rawNotes.trim()) return;
    setStructuring(true);
    setError(null);
    try {
      const res = await synthesizeStructuredMarkdown(rawNotes, domain, 'structure');
      setMarkdown(res.markdown);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to structure notes.');
    } finally {
      setStructuring(false);
    }
  }

  async function handleForgeCourse(e: React.FormEvent) {
    e.preventDefault();
    if (!markdown.trim() || forging) return;
    setForging(true);
    setError(null);
    try {
      await generateCourseFromMarkdown(markdown, domain);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to generate course.');
      setForging(false);
    }
  }

  return (
    <main className="min-h-screen bg-neutral-50/70 text-neutral-900">
      <header className="border-b border-red-200 bg-white px-6 py-4">
        <div className="mx-auto flex max-w-5xl items-center justify-between">
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-neutral-600 hover:text-red-600"
          >
            <ArrowLeft className="h-4 w-4" />
            Back to Courses
          </Link>
          <div className="flex items-center gap-2 font-black tracking-tight">
            <span className="inline-block h-4 w-4 rounded-sm bg-red-600" />
            <span>FORGE NEW SANDBLOCKS COURSE</span>
          </div>
        </div>
      </header>

      <div className="mx-auto max-w-5xl space-y-8 px-6 py-10">
        {error && (
          <div className="rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-sm font-semibold text-red-800">
            {error}
          </div>
        )}

        {/* Step 1: Domain Selector */}
        <section className="rounded-2xl border border-neutral-200 bg-white p-6 shadow-sm">
          <div className="mb-3 text-xs font-black uppercase tracking-wider text-red-600">
            Step 1 • Choose Subject Pedagogy
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {DOMAINS.map((d) => (
              <button
                key={d.id}
                type="button"
                onClick={() => setDomain(d.id)}
                className={`rounded-xl border-2 p-3.5 text-left transition ${
                  domain === d.id
                    ? 'border-red-600 bg-red-50/70 shadow-sm'
                    : 'border-neutral-200 bg-white hover:border-neutral-400'
                }`}
              >
                <div className="text-sm font-black text-neutral-900">{d.label}</div>
                <div className="mt-1 text-xs text-neutral-600">{d.hint}</div>
              </button>
            ))}
          </div>
        </section>

        {/* Step 2: Optional Raw Notes -> Structured Course Markdown Synthesizer */}
        <section className="rounded-2xl border border-neutral-200 bg-white p-6 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-xs font-black uppercase tracking-wider text-red-600">
                Step 2 (Optional) • Synthesize Raw Notes into Course Markdown
              </div>
              <p className="mt-1 text-xs text-neutral-600">
                Paste messy lecture notes, textbook chapters, or syllabus bullet points and let AI organize them into atomic <code className="rounded bg-neutral-100 px-1 font-mono">###</code> tile sections first.
              </p>
            </div>
            <button
              type="button"
              onClick={handleSynthesizeMarkdown}
              disabled={structuring || rawNotes.trim().length < 15}
              className="inline-flex items-center gap-2 rounded-xl bg-neutral-900 px-4 py-2.5 text-xs font-bold uppercase tracking-wider text-white shadow-sm transition hover:bg-red-600 disabled:opacity-40"
            >
              {structuring ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Structuring Markdown...
                </>
              ) : (
                <>
                  <Wand2 className="h-3.5 w-3.5 text-red-400" />
                  Structure into Course Markdown
                </>
              )}
            </button>
          </div>

          <textarea
            value={rawNotes}
            onChange={(e) => setRawNotes(e.target.value)}
            rows={5}
            placeholder="Paste raw lecture transcript, syllabus outline, or unformatted notes here..."
            className="mt-3 w-full rounded-xl border border-neutral-300 bg-neutral-50 p-3.5 text-sm leading-relaxed text-neutral-900 focus:border-red-600 focus:bg-white focus:outline-none"
          />
        </section>

        {/* Step 3: Review / Edit Canonical Course Markdown & Forge Map */}
        <form
          onSubmit={handleForgeCourse}
          className="rounded-2xl border border-neutral-200 bg-white p-6 shadow-sm"
        >
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-xs font-black uppercase tracking-wider text-red-600">
                Step 3 • Review Course Markdown &amp; Forge Map
              </div>
              <p className="mt-1 text-xs text-neutral-600">
                Each <code className="rounded bg-neutral-100 px-1 font-mono">###</code> section maps directly to a tile on your board. Add or split headings to scale up to 80+ tiles.
              </p>
            </div>

            <div className="flex items-center gap-2 text-xs font-bold">
              <span className="inline-flex items-center gap-1 rounded-full bg-neutral-100 px-3 py-1 text-neutral-800">
                <Layers className="h-3.5 w-3.5 text-red-600" />
                {headingCount} Sections • {wordCount} Words
              </span>
              <span
                className={`rounded-full px-3 py-1 ${
                  estimatedWaves > 1
                    ? 'bg-amber-100 text-amber-900'
                    : 'bg-emerald-50 text-emerald-900'
                }`}
              >
                {estimatedWaves > 1
                  ? `${estimatedWaves}-Wave Archipelago (~${estimatedMinTiles}–${estimatedMaxTiles} Tiles)`
                  : 'Standard Archipelago (~14–20 Tiles)'}
              </span>
            </div>
          </div>

          <textarea
            value={markdown}
            onChange={(e) => setMarkdown(e.target.value)}
            rows={14}
            required
            placeholder={`# Linear Algebra: Orthogonality & Spectral Theory\n\n## Unit 1: Inner Products & Projections\n### Inner Product Properties\n- Linearity, symmetry, and positive-definiteness...\n\n### Orthogonal Projections\n- Projection matrix P = A(A^T A)^-1 A^T...`}
            className="w-full rounded-xl border border-neutral-300 bg-white p-4 font-mono text-xs leading-relaxed text-neutral-900 focus:border-red-600 focus:outline-none"
          />

          <div className="mt-5 flex justify-end">
            <button
              type="submit"
              disabled={forging || markdown.trim().length < 20}
              className="inline-flex items-center gap-2 rounded-xl bg-red-600 px-6 py-3.5 text-xs font-black uppercase tracking-wider text-white shadow-md transition hover:-translate-y-0.5 hover:bg-red-700 disabled:opacity-50"
            >
              {forging ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Forging Archipelago Map...
                </>
              ) : (
                <>
                  <Sparkles className="h-4 w-4" />
                  Forge Course Map →
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </main>
  );
}
