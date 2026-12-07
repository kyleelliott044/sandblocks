'use client';

import { useState } from 'react';
import { generateCourseFromMarkdown } from '@/app/actions/importCourse';
import type { CourseDomain } from '@/db/schema';
import { Square, Sparkles, ArrowLeft } from 'lucide-react';
import Link from 'next/link';

const DOMAIN_OPTIONS: {
  id: CourseDomain;
  label: string;
  hint: string;
}[] = [
  {
    id: 'math',
    label: 'Math',
    hint: 'Inductive 2×2 concrete examples generalizing to theorems, proof boundaries & symbolic blanks',
  },
  {
    id: 'econ',
    label: 'Econ',
    hint: 'Causal chains, comparative statics shifts, equilibrium tradeoffs & policy shocks',
  },
  {
    id: 'finance',
    label: 'Finance',
    hint: 'Cash-flow tables generalizing to pricing rules, risk sensitivities & instrument edge cases',
  },
  {
    id: 'misc',
    label: 'Miscellaneous',
    hint: 'First-principles mental models, concrete cases & plain-English synthesis',
  },
];

export default function ImportCoursePage() {
  const [markdown, setMarkdown] = useState('');
  const [domain, setDomain] = useState<CourseDomain>('math');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      await generateCourseFromMarkdown(markdown, domain);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to generate course.');
      setLoading(false);
    }
  }

  const activeOption = DOMAIN_OPTIONS.find((d) => d.id === domain)!;

  return (
    <main className="min-h-screen bg-white text-neutral-900">
      {/* Top Navbar */}
      <header className="border-b-2 border-red-600 bg-white px-6 py-4">
        <div className="mx-auto flex max-w-4xl items-center justify-between">
          <Link href="/" className="flex items-center gap-2.5 font-black tracking-tight text-xl">
            <span className="inline-block h-6 w-6 bg-red-600" />
            <span>SANDBLOCKS</span>
          </Link>
          <Link
            href="/"
            className="flex items-center gap-1.5 text-sm font-semibold text-neutral-600 hover:text-red-600"
          >
            <ArrowLeft className="h-4 w-4" />
            All Courses
          </Link>
        </div>
      </header>

      {/* Main Form */}
      <section className="mx-auto max-w-4xl px-6 py-12">
        <div className="mb-8">
          <div className="mb-2 inline-flex items-center gap-2 border border-red-200 bg-red-50 px-3 py-1 text-xs font-bold uppercase tracking-wider text-red-600">
            <Square className="h-3.5 w-3.5 fill-red-600" />
            Groq Course Builder
          </div>
          <h1 className="text-3xl font-black tracking-tight text-neutral-950">
            Import Raw Markdown into a Knowledge Grid
          </h1>
          <p className="mt-2 text-neutral-600">
            Select your subject lens and paste your Markdown curriculum. Groq will build an
            open-exploration map with river-crossing Bridge tiles tailored to that discipline.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-6">
          {/* Subject Lens Toggle */}
          <div>
            <label className="mb-2 block text-xs font-bold uppercase tracking-wider text-neutral-700">
              Subject Lens
            </label>
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              {DOMAIN_OPTIONS.map((opt) => {
                const selected = domain === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setDomain(opt.id)}
                    className={`border-2 px-4 py-3 text-left text-xs font-black uppercase tracking-wider transition ${
                      selected
                        ? 'border-red-600 bg-red-600 text-white shadow-[3px_3px_0px_#0a0a0a]'
                        : 'border-neutral-900 bg-white text-neutral-900 hover:bg-neutral-100'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
            <p className="mt-2 text-xs font-medium text-neutral-600">{activeOption.hint}</p>
          </div>

          <div>
            <label className="mb-2 block text-xs font-bold uppercase tracking-wider text-neutral-700">
              Raw Markdown Content
            </label>
            <textarea
              required
              rows={14}
              value={markdown}
              onChange={(e) => setMarkdown(e.target.value)}
              placeholder="# Unit 1: Orthogonal Projections&#10;&#10;## 1. Inner Products & Norm&#10;Paste your full Markdown curriculum here..."
              className="w-full border-2 border-neutral-300 bg-white p-4 font-mono text-sm text-neutral-900 focus:border-red-600 focus:outline-none"
            />
          </div>

          {error && (
            <div className="border-2 border-red-600 bg-red-50 p-4 text-sm font-medium text-red-700">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="inline-flex items-center gap-2 border-2 border-red-600 bg-red-600 px-6 py-3.5 text-sm font-bold uppercase tracking-wider text-white transition hover:bg-red-700 disabled:opacity-50"
          >
            <Sparkles className="h-4 w-4" />
            {loading ? 'Forging 2D Knowledge Grid...' : 'Generate Sandblocks Course'}
          </button>
        </form>
      </section>
    </main>
  );
}
