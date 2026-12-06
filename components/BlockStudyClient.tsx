'use client';

import { useState, useEffect } from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  Lightbulb,
  BookOpen,
  CheckCircle2,
  XCircle,
  Award,
  Sparkles,
  ShieldAlert,
  Unlock,
  Loader2,
} from 'lucide-react';
import FormattedText from '@/components/FormattedText';
import { proveBlockUnderstanding, evaluateGoldMastery } from '@/app/actions/hurdles';
import type { PracticeSetData, GoldMasteryData } from '@/db/schema';

export type HydratedBlockData = {
  id: number;
  courseId: number;
  title: string;
  gridX: number;
  gridY: number;
  lessonMarkdown: string;
  examples: string[];
  explainedSimply: string;
  smallHurdle: PracticeSetData;
  largeHurdle: GoldMasteryData;
  status: string;
  masteryScore: number;
  lastFeedback: string | null;
};

export default function BlockStudyClient({
  courseTitle,
  block: initialBlock,
  initialNeedsHydration = false,
}: {
  courseTitle: string;
  block: HydratedBlockData;
  initialNeedsHydration?: boolean;
}) {
  const [block, setBlock] = useState<HydratedBlockData>(initialBlock);
  const [hydrating, setHydrating] = useState<boolean>(initialNeedsHydration);
  const [hydrateError, setHydrateError] = useState<string | null>(null);

  useEffect(() => {
    if (!initialNeedsHydration) return;
    let cancelled = false;

    async function runHydration() {
      try {
        setHydrating(true);
        setHydrateError(null);
        const res = await fetch(`/api/blocks/${initialBlock.id}/hydrate`, {
          method: 'POST',
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || 'Failed to generate study material');
        }
        if (!cancelled && data.block) {
          setBlock(data.block);
        }
      } catch (err: unknown) {
        if (!cancelled) {
          setHydrateError(
            err instanceof Error ? err.message : 'Failed to load study block'
          );
        }
      } finally {
        if (!cancelled) setHydrating(false);
      }
    }

    runHydration();
    return () => {
      cancelled = true;
    };
  }, [initialBlock.id, initialNeedsHydration]);

  const questions = block.smallHurdle?.questions ?? [];

  const [selectedAnswers, setSelectedAnswers] = useState<Record<number, number>>({});
  const [checkedQuestions, setCheckedQuestions] = useState(false);
  const [unlocking, setUnlocking] = useState(false);
  const [unlockedToast, setUnlockedToast] = useState(false);

  const [masteryResponse, setMasteryResponse] = useState('');
  const [gradingGold, setGradingGold] = useState(false);
  const [goldResult, setGoldResult] = useState<{
    passed: boolean;
    score: number;
    feedback: string;
    missingGaps: string[];
  } | null>(null);

  if (hydrating) {
    return (
      <main className="flex min-h-screen flex-col items-center justify-center bg-white p-8 text-neutral-900">
        <div className="max-w-md border-2 border-neutral-900 bg-white p-8 text-center shadow-[6px_6px_0px_#dc2626]">
          <Loader2 className="mx-auto h-8 w-8 animate-spin text-red-600" />
          <h1 className="mt-4 text-xl font-black tracking-tight">
            Forging Concept Module...
          </h1>
          <p className="mt-2 text-xs text-neutral-600">
            Generating worked examples, <strong>Explained Simply</strong> intuition, and
            practice questions for <strong>{block.title}</strong>.
          </p>
        </div>
      </main>
    );
  }

  if (hydrateError) {
    return (
      <main className="min-h-screen bg-white p-8 text-neutral-900">
        <div className="mx-auto max-w-xl border-2 border-red-600 bg-red-50 p-6">
          <h1 className="text-lg font-black text-red-700">Block Generation Error</h1>
          <p className="mt-2 font-mono text-xs break-words text-red-950">{hydrateError}</p>
          <div className="mt-5 flex gap-3">
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="border-2 border-red-600 bg-red-600 px-4 py-2 text-xs font-black uppercase text-white"
            >
              Retry
            </button>
            <Link
              href={`/course/${block.courseId}`}
              className="border-2 border-neutral-900 bg-white px-4 py-2 text-xs font-black uppercase text-neutral-900"
            >
              ← Back to Grid
            </Link>
          </div>
        </div>
      </main>
    );
  }

  const isGold =
    block.status === 'gold' || block.status === 'mastered' || goldResult?.passed === true;
  const isUnlocked =
    isGold ||
    block.status === 'cleared' ||
    block.status === 'small_cleared' ||
    unlockedToast;

  const correctCount = questions.filter(
    (q, idx) => selectedAnswers[idx] === q.correctIndex
  ).length;
  const passingThreshold = Math.max(1, Math.ceil(questions.length * 0.8)); // 80%+ required

  async function handleCheckAndUnlock() {
    setCheckedQuestions(true);
    if (correctCount >= passingThreshold && !isUnlocked) {
      setUnlocking(true);
      try {
        await proveBlockUnderstanding(block.courseId, block.id);
        setUnlockedToast(true);
      } finally {
        setUnlocking(false);
      }
    }
  }

  async function handleGoldSubmit() {
    if (masteryResponse.trim().length < 15) return;
    setGradingGold(true);
    try {
      const res = await evaluateGoldMastery(block.courseId, block.id, masteryResponse);
      setGoldResult(res);
    } finally {
      setGradingGold(false);
    }
  }

  return (
    <main className="min-h-screen bg-white text-neutral-900">
      {/* Top Bar */}
      <header className="sticky top-0 z-20 border-b-2 border-red-600 bg-white px-6 py-4">
        <div className="mx-auto flex max-w-4xl items-center justify-between">
          <Link
            href={`/course/${block.courseId}`}
            className="flex items-center gap-2 text-xs font-black uppercase tracking-wider text-neutral-700 hover:text-red-600"
          >
            <ArrowLeft className="h-4 w-4" />
            Back to {courseTitle} Grid
          </Link>

          <div className="flex items-center gap-2">
            {isGold ? (
              <span className="inline-flex items-center gap-1.5 border-2 border-amber-600 bg-amber-400 px-3 py-1 text-xs font-black uppercase text-amber-950">
                <Award className="h-4 w-4" /> Gold Tile Earned
              </span>
            ) : isUnlocked ? (
              <span className="inline-flex items-center gap-1.5 border-2 border-red-600 bg-red-50 px-3 py-1 text-xs font-black uppercase text-red-700">
                <Unlock className="h-3.5 w-3.5" /> Neighbors Unlocked
              </span>
            ) : (
              <span className="text-xs font-bold uppercase tracking-wider text-neutral-500">
                Tile ({block.gridX}, {block.gridY})
              </span>
            )}
          </div>
        </div>
      </header>

      <div className="mx-auto max-w-4xl space-y-10 px-6 py-10">
        {/* 1. LESSON HEADER & CORE EXPLANATION */}
        <section className="space-y-4">
          <div className="inline-flex items-center gap-2 border border-red-200 bg-red-50 px-3 py-1 text-xs font-black uppercase tracking-wider text-red-600">
            <BookOpen className="h-3.5 w-3.5" />
            Concept Study
          </div>
          <h1 className="text-3xl font-black tracking-tight text-neutral-950 sm:text-4xl">
            {block.title}
          </h1>
          <div className="border-l-4 border-red-600 pl-5">
            <FormattedText content={block.lessonMarkdown} />
          </div>
        </section>

        {/* 2. EXPLAINED SIMPLY BOX */}
        {block.explainedSimply && (
          <section className="border-2 border-neutral-900 bg-red-50/60 p-6 shadow-[4px_4px_0px_#dc2626]">
            <div className="mb-2 flex items-center gap-2 text-xs font-black uppercase tracking-wider text-red-600">
              <Lightbulb className="h-4 w-4" />
              Explained Simply
            </div>
            <FormattedText content={block.explainedSimply} />
          </section>
        )}

        {/* 3. WORKED EXAMPLES */}
        {block.examples && block.examples.length > 0 && (
          <section className="space-y-4">
            <h2 className="text-lg font-black uppercase tracking-wider text-neutral-900">
              Worked Examples
            </h2>
            <div className="grid gap-4 md:grid-cols-2">
              {block.examples.map((ex, idx) => (
                <div
                  key={idx}
                  className="border-2 border-neutral-300 bg-neutral-50 p-5"
                >
                  <div className="mb-2 text-xs font-black uppercase tracking-wider text-red-600">
                    Example {idx + 1}
                  </div>
                  <FormattedText content={ex} />
                </div>
              ))}
            </div>
          </section>
        )}

        {/* 4. PRACTICE QUESTIONS (Unlock Connecting Tiles) */}
        <section className="space-y-6 border-t-2 border-neutral-900 pt-8">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div>
              <span className="text-xs font-black uppercase tracking-wider text-red-600">
                Stage 1 • Expand the Map
              </span>
              <h2 className="text-2xl font-black tracking-tight">
                Practice Check ({questions.length} Questions)
              </h2>
              <p className="mt-1 text-sm text-neutral-600">
                Score at least {passingThreshold}/{questions.length} (80%) to prove solid
                understanding and lift the clouds on connecting tiles.
              </p>
            </div>
          </div>

          <div className="space-y-5">
            {questions.map((q, qIdx) => {
              const userChoice = selectedAnswers[qIdx];
              const isCorrect = userChoice === q.correctIndex;

              return (
                <div
                  key={qIdx}
                  className="space-y-3 border-2 border-neutral-300 bg-white p-5"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-black uppercase tracking-wider text-neutral-400">
                      Question {qIdx + 1} •{' '}
                      {q.type === 'true_false'
                        ? 'True / False'
                        : q.type === 'scenario_mcq'
                        ? 'Applied Scenario'
                        : 'Concept Check'}
                    </span>
                    {checkedQuestions &&
                      (isCorrect ? (
                        <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-700">
                          <CheckCircle2 className="h-4 w-4" /> Correct
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-xs font-bold text-red-600">
                          <XCircle className="h-4 w-4" /> Review
                        </span>
                      ))}
                  </div>

                  <div className="text-sm font-bold text-neutral-950">
                    <FormattedText content={q.prompt} />
                  </div>

                  <div className="grid gap-2 sm:grid-cols-2">
                    {q.options.map((opt, optIdx) => {
                      const selected = userChoice === optIdx;
                      const showRight = checkedQuestions && optIdx === q.correctIndex;
                      const showWrong =
                        checkedQuestions && selected && optIdx !== q.correctIndex;

                      return (
                        <button
                          key={optIdx}
                          type="button"
                          onClick={() => {
                            setCheckedQuestions(false);
                            setSelectedAnswers((prev) => ({ ...prev, [qIdx]: optIdx }));
                          }}
                          className={`border-2 px-4 py-2.5 text-left text-xs font-semibold transition ${
                            showRight
                              ? 'border-emerald-600 bg-emerald-50 text-emerald-900'
                              : showWrong
                              ? 'border-red-600 bg-red-50 text-red-800'
                              : selected
                              ? 'border-red-600 bg-red-50 text-red-700'
                              : 'border-neutral-300 bg-white hover:border-neutral-900'
                          }`}
                        >
                          {opt}
                        </button>
                      );
                    })}
                  </div>

                  {checkedQuestions && q.explanation && (
                    <div className="border-t border-neutral-200 pt-2.5 text-xs text-neutral-600">
                      <strong className="text-neutral-900">Why: </strong>
                      {q.explanation}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {checkedQuestions && (
            <div
              className={`border-2 p-4 text-sm font-bold ${
                correctCount >= passingThreshold
                  ? 'border-red-600 bg-red-50 text-red-800'
                  : 'border-neutral-900 bg-neutral-100 text-neutral-900'
              }`}
            >
              Score: {correctCount} / {questions.length}.{' '}
              {correctCount >= passingThreshold
                ? 'Connecting tiles are now unlocked on your grid!'
                : `You need ${passingThreshold} correct to unlock adjacent tiles—adjust your answers and check again.`}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-4">
            <button
              type="button"
              onClick={handleCheckAndUnlock}
              disabled={
                unlocking || Object.keys(selectedAnswers).length < questions.length
              }
              className="border-2 border-red-600 bg-red-600 px-6 py-3.5 text-xs font-black uppercase tracking-wider text-white hover:bg-red-700 disabled:opacity-40"
            >
              {unlocking ? 'Unlocking Neighbors...' : 'Submit Answers & Unlock Neighbors'}
            </button>

            {isUnlocked && (
              <Link
                href={`/course/${block.courseId}`}
                className="border-2 border-neutral-900 bg-white px-5 py-3.5 text-xs font-black uppercase tracking-wider text-neutral-900 hover:bg-neutral-100"
              >
                Return to Grid →
              </Link>
            )}
          </div>
        </section>

        {/* 5. GOLD MASTERY CHALLENGE */}
        <section className="space-y-5 border-2 border-amber-500 bg-amber-50/40 p-6 sm:p-8">
          <div className="flex items-center gap-2 text-xs font-black uppercase tracking-wider text-amber-800">
            <Award className="h-5 w-5 text-amber-600" />
            Stage 2 • Gold Tile Mastery
          </div>
          <h2 className="text-2xl font-black tracking-tight text-neutral-950">
            Turn This Tile Gold
          </h2>
          <p className="text-sm text-neutral-700">
            Prove this concept is ingrained in your head with zero gaps. Groq will check your
            explanation against every technical requirement.
          </p>

          <div className="border-2 border-neutral-900 bg-white p-4">
            <div className="mb-1 text-[11px] font-black uppercase tracking-wider text-red-600">
              Mastery Challenge
            </div>
            <FormattedText content={block.largeHurdle?.scenarioPrompt || ''} />
          </div>

          <textarea
            rows={6}
            value={masteryResponse}
            onChange={(e) => setMasteryResponse(e.target.value)}
            placeholder="Explain your complete solution clearly, covering every step, condition, and edge case..."
            className="w-full border-2 border-neutral-300 bg-white p-4 text-sm focus:border-amber-600 focus:outline-none"
          />

          <button
            type="button"
            onClick={handleGoldSubmit}
            disabled={gradingGold || masteryResponse.trim().length < 15}
            className="inline-flex items-center gap-2 border-2 border-amber-600 bg-amber-400 px-6 py-3.5 text-xs font-black uppercase tracking-wider text-amber-950 shadow-[3px_3px_0px_#0a0a0a] transition hover:bg-amber-300 disabled:opacity-40"
          >
            <Sparkles className="h-4 w-4" />
            {gradingGold ? 'Verifying Zero Gaps...' : 'Claim Gold Tile'}
          </button>

          {goldResult && (
            <div
              className={`border-2 p-5 text-xs ${
                goldResult.passed
                  ? 'border-amber-600 bg-amber-400 text-amber-950'
                  : 'border-neutral-900 bg-white text-neutral-900'
              }`}
            >
              <div className="mb-1.5 flex items-center gap-2 font-black uppercase tracking-wider">
                {goldResult.passed ? (
                  <>
                    <Award className="h-4 w-4" />
                    Gold Tile Unlocked ({goldResult.score}%)
                  </>
                ) : (
                  <>
                    <ShieldAlert className="h-4 w-4 text-red-600" />
                    Knowledge Gaps Remaining ({goldResult.score}%)
                  </>
                )}
              </div>
              <p className="text-sm leading-relaxed">{goldResult.feedback}</p>
              {!goldResult.passed && goldResult.missingGaps?.length > 0 && (
                <ul className="mt-3 list-disc space-y-1 pl-5 font-bold text-red-700">
                  {goldResult.missingGaps.map((gap, i) => (
                    <li key={i}>{gap}</li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
