'use client';

import { useState, useEffect } from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  Lightbulb,
  CheckCircle2,
  XCircle,
  Award,
  Sparkles,
  ShieldAlert,
  Loader2,
  Flame,
  Target,
  ChevronRight,
  RotateCcw,
  Lock,
  BookMarked,
  Eye,
  EyeOff,
} from 'lucide-react';
import FormattedText from '@/components/FormattedText';
import { advanceBlockLevel, evaluateGoldMastery } from '@/app/actions/hurdles';
import type { PracticeSetData, GoldMasteryData, PracticeQuestion } from '@/db/schema';

export type HydratedBlockData = {
  id: number;
  courseId: number;
  title: string;
  gridX: number;
  gridY: number;
  currentLevel?: number;
  lessonMarkdown?: string;
  examples?: string[];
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

  const [activeLevelNum, setActiveLevelNum] = useState<number>(
    Math.min(5, Math.max(1, initialBlock.currentLevel ?? 1))
  );
  const [phase, setPhase] = useState<'lesson' | 'quiz' | 'round_complete' | 'gold'>('lesson');
  const [showLessonDrawer, setShowLessonDrawer] = useState<boolean>(false);

  const [questionQueue, setQuestionQueue] = useState<PracticeQuestion[]>([]);
  const [queueIdx, setQueueIdx] = useState<number>(0);
  const [selectedOption, setSelectedOption] = useState<number | null>(null);
  const [answered, setAnswered] = useState<boolean>(false);
  const [firstTryCorrect, setFirstTryCorrect] = useState<number>(0);
  const [totalAttempts, setTotalAttempts] = useState<number>(0);
  const [savingProgress, setSavingProgress] = useState<boolean>(false);

  const [masteryResponse, setMasteryResponse] = useState('');
  const [gradingGold, setGradingGold] = useState(false);
  const [goldResult, setGoldResult] = useState<{
    passed: boolean;
    score: number;
    feedback: string;
    missingGaps: string[];
  } | null>(null);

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
          throw new Error(data.error || 'Failed to generate study progression');
        }
        if (!cancelled && data.block) {
          setBlock(data.block);
          const lvl = Math.min(5, Math.max(1, Number(data.block.currentLevel ?? 1)));
          setActiveLevelNum(lvl);
          if ((data.block.currentLevel ?? 1) > 5) {
            setPhase('gold');
          }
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

  if (hydrating) {
    return (
      <main className="flex min-h-screen flex-col items-center justify-center bg-white p-8 text-neutral-900">
        <div className="max-w-md border-2 border-neutral-900 bg-white p-8 text-center shadow-[6px_6px_0px_#dc2626]">
          <Loader2 className="mx-auto h-8 w-8 animate-spin text-red-600" />
          <h1 className="mt-4 text-xl font-black tracking-tight">
            Building 5-Level Mastery Climb...
          </h1>
          <p className="mt-2 text-xs text-neutral-600">
            Generating your Reference Sheet and 35+ progressive practice questions for{' '}
            <strong>{block.title}</strong>.
          </p>
        </div>
      </main>
    );
  }

  if (hydrateError) {
    return (
      <main className="min-h-screen bg-white p-8 text-neutral-900">
        <div className="mx-auto max-w-xl border-2 border-red-600 bg-red-50 p-6">
          <h1 className="text-lg font-black text-red-700">Block Load Error</h1>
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

  const levels = block.smallHurdle?.levels ?? [];
  const refSheet = block.smallHurdle?.referenceSheet;
  const currentLevelObj =
    levels.find((l) => l.levelNumber === activeLevelNum) || levels[0];
  const unlockedUpTo = Number(block.currentLevel ?? 1);
  const allFiveDone =
    unlockedUpTo > 5 ||
    block.status === 'cleared' ||
    block.status === 'gold' ||
    block.status === 'mastered';
  const isGold =
    block.status === 'gold' || block.status === 'mastered' || goldResult?.passed === true;

  // Reference panel is visible on Levels 1-2, locked on Levels 3-5 & Gold Mastery
  const isReferenceAllowed = phase !== 'gold' && activeLevelNum <= 2;

  function startRoundQuiz() {
    const qs = currentLevelObj?.questions ?? [];
    setQuestionQueue(qs);
    setQueueIdx(0);
    setSelectedOption(null);
    setAnswered(false);
    setFirstTryCorrect(0);
    setTotalAttempts(0);
    setShowLessonDrawer(false);
    setPhase('quiz');
  }

  function handleCheckAnswer() {
    if (selectedOption === null || answered) return;
    const currentQ = questionQueue[queueIdx];
    const isCorrect = selectedOption === currentQ.correctIndex;

    setAnswered(true);
    setTotalAttempts((t) => t + 1);

    if (isCorrect) {
      setFirstTryCorrect((c) => c + 1);
    } else {
      setQuestionQueue((prev) => [...prev, currentQ]);
    }
  }

  async function handleNextQuestion() {
    if (queueIdx + 1 < questionQueue.length) {
      setQueueIdx((i) => i + 1);
      setSelectedOption(null);
      setAnswered(false);
      return;
    }

    setSavingProgress(true);
    try {
      const res = await advanceBlockLevel(block.courseId, block.id, activeLevelNum);
      setBlock((prev) => ({
        ...prev,
        currentLevel: res.nextLevel,
        status: res.unlockedNeighbors && prev.status !== 'gold' ? 'cleared' : prev.status,
      }));
      setPhase('round_complete');
    } finally {
      setSavingProgress(false);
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

  const accuracyPct =
    totalAttempts > 0 ? Math.round((firstTryCorrect / totalAttempts) * 100) : 100;
  const activeQuestion = questionQueue[queueIdx];

  return (
    <main className="min-h-screen bg-neutral-50 text-neutral-900">
      {/* Sticky Top Header + 5-Level Stepper */}
      <header className="sticky top-0 z-20 border-b-2 border-red-600 bg-white px-4 py-3.5 sm:px-6">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3">
          <Link
            href={`/course/${block.courseId}`}
            className="flex items-center gap-1.5 text-xs font-black uppercase tracking-wider text-neutral-700 hover:text-red-600"
          >
            <ArrowLeft className="h-4 w-4" />
            {courseTitle} Grid
          </Link>

          {/* 5-Level Progression Pills + Gold Crown */}
          <div className="flex items-center gap-1.5">
            {[1, 2, 3, 4, 5].map((lvl) => {
              const completed = unlockedUpTo > lvl || allFiveDone;
              const unlocked = lvl <= unlockedUpTo || allFiveDone;
              const isCurrent = phase !== 'gold' && activeLevelNum === lvl;

              return (
                <button
                  key={lvl}
                  type="button"
                  disabled={!unlocked}
                  onClick={() => {
                    setActiveLevelNum(lvl);
                    setShowLessonDrawer(false);
                    setPhase('lesson');
                  }}
                  className={`flex h-8 w-8 items-center justify-center border-2 text-xs font-black transition ${
                    isCurrent
                      ? 'scale-110 border-red-600 bg-red-600 text-white'
                      : completed
                      ? 'border-red-600 bg-red-100 text-red-700'
                      : unlocked
                      ? 'border-neutral-900 bg-white text-neutral-900'
                      : 'border-neutral-300 bg-neutral-100 text-neutral-400 cursor-not-allowed'
                  }`}
                  title={lvl <= 2 ? `Level ${lvl} (Open Reference)` : `Level ${lvl} (Closed Book)`}
                >
                  {lvl}
                </button>
              );
            })}

            <button
              type="button"
              disabled={!allFiveDone}
              onClick={() => setPhase('gold')}
              className={`ml-1 flex items-center gap-1 border-2 px-2.5 py-1 text-xs font-black uppercase transition ${
                isGold
                  ? 'border-amber-600 bg-amber-400 text-amber-950'
                  : allFiveDone
                  ? 'border-amber-500 bg-amber-50 text-amber-900 hover:bg-amber-200'
                  : 'border-neutral-300 bg-neutral-100 text-neutral-400 cursor-not-allowed'
              }`}
              title="Gold Mastery Challenge (Unlocks after Level 5)"
            >
              {allFiveDone ? <Award className="h-3.5 w-3.5" /> : <Lock className="h-3 w-3" />}
              Gold
            </button>
          </div>
        </div>
      </header>

      {/* Two-Column Workspace: Left Active Progression + Right Fading Reference Sheet */}
      <div className="mx-auto grid max-w-6xl gap-8 px-4 py-8 sm:px-6 lg:grid-cols-12">
        {/* LEFT COLUMN (7 cols): Lesson Card / Active Recall Drill */}
        <div className="lg:col-span-7">
          <div className="mb-5">
            <div className="flex flex-wrap items-center gap-2 text-xs font-black uppercase tracking-wider text-red-600">
              <Flame className="h-3.5 w-3.5" />
              <span>{block.title}</span>
              <span className="border border-neutral-300 bg-white px-2 py-0.5 text-[10px] text-neutral-700">
                {isReferenceAllowed ? 'Open Reference (Levels 1–2)' : 'Closed-Book Recall (Levels 3–5)'}
              </span>
            </div>
            {phase !== 'gold' && currentLevelObj && (
              <h1 className="mt-1.5 text-2xl font-black tracking-tight text-neutral-950">
                Level {activeLevelNum} of 5: {currentLevelObj.stageTitle}
              </h1>
            )}
          </div>

          {/* PHASE A: BITE-SIZED LESSON CARD */}
          {phase === 'lesson' && currentLevelObj && (
            <div className="space-y-6 border-2 border-neutral-900 bg-white p-6 shadow-[6px_6px_0px_#0a0a0a] sm:p-8">
              {activeLevelNum === 1 && block.explainedSimply && (
                <div className="border-2 border-red-200 bg-red-50/70 p-4">
                  <div className="mb-1 flex items-center gap-1.5 text-[11px] font-black uppercase tracking-wider text-red-600">
                    <Lightbulb className="h-3.5 w-3.5" />
                    In Plain English
                  </div>
                  <FormattedText content={block.explainedSimply} />
                </div>
              )}

              <div className="space-y-3">
                <div className="text-[11px] font-black uppercase tracking-wider text-neutral-400">
                  Micro-Lesson • Step {activeLevelNum}/5
                </div>
                <FormattedText content={currentLevelObj.biteSizedLesson} />
              </div>

              {currentLevelObj.keyTakeaway && (
                <div className="border-l-4 border-red-600 bg-neutral-50 py-2.5 pl-4 pr-3 text-xs font-bold text-neutral-800">
                  <span className="uppercase text-red-600">Key Takeaway: </span>
                  {currentLevelObj.keyTakeaway}
                </div>
              )}

              <button
                type="button"
                onClick={startRoundQuiz}
                className="flex w-full items-center justify-center gap-2 border-2 border-red-600 bg-red-600 py-4 text-xs font-black uppercase tracking-wider text-white shadow-[4px_4px_0px_#0a0a0a] transition hover:-translate-y-0.5 hover:bg-red-700"
              >
                Start Level {activeLevelNum} Drill ({currentLevelObj.questions?.length ?? 0} Questions)
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          )}

          {/* PHASE B: ONE-QUESTION-AT-A-TIME ACTIVE RECALL DRILL */}
          {phase === 'quiz' && activeQuestion && (
            <div className="space-y-6 border-2 border-neutral-900 bg-white p-6 shadow-[6px_6px_0px_#0a0a0a] sm:p-8">
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs font-black uppercase tracking-wider">
                  <span className="text-neutral-500">
                    Question {queueIdx + 1} of {questionQueue.length}
                  </span>
                  <span className="flex items-center gap-1 text-red-600">
                    <Target className="h-3.5 w-3.5" />
                    Accuracy: {accuracyPct}%
                  </span>
                </div>
                <div className="h-2.5 w-full border border-neutral-900 bg-neutral-100">
                  <div
                    className="h-full bg-red-600 transition-all duration-300"
                    style={{
                      width: `${Math.round(
                        ((queueIdx + (answered ? 1 : 0)) / questionQueue.length) * 100
                      )}%`,
                    }}
                  />
                </div>
              </div>

              {/* Collapsible Level Lesson / Worked Example Reference */}
              {currentLevelObj?.biteSizedLesson && (
                <div className="border border-neutral-300 bg-neutral-50">
                  <button
                    type="button"
                    onClick={() => setShowLessonDrawer((prev) => !prev)}
                    className="flex w-full items-center justify-between px-3.5 py-2.5 text-left text-xs font-black uppercase tracking-wider text-neutral-700 hover:bg-neutral-100"
                  >
                    <span className="flex items-center gap-1.5">
                      <Lightbulb className="h-3.5 w-3.5 text-red-600" />
                      {showLessonDrawer
                        ? `Hide Level ${activeLevelNum} Lesson & Example`
                        : `View Level ${activeLevelNum} Lesson & Example`}
                    </span>
                    <span className="text-red-600">{showLessonDrawer ? '−' : '+'}</span>
                  </button>

                  {showLessonDrawer && (
                    <div className="space-y-2 border-t border-neutral-200 bg-white p-4 text-xs">
                      <FormattedText content={currentLevelObj.biteSizedLesson} />
                      {currentLevelObj.keyTakeaway && (
                        <div className="border-l-2 border-red-600 pl-3 font-bold text-neutral-800">
                          <span className="uppercase text-red-600">Key Takeaway: </span>
                          {currentLevelObj.keyTakeaway}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              <div className="text-base font-extrabold text-neutral-950">
                <FormattedText content={activeQuestion.prompt} />
              </div>

              <div className="space-y-2.5">
                {activeQuestion.options.map((opt, idx) => {
                  const isSelected = selectedOption === idx;
                  const isCorrect = idx === activeQuestion.correctIndex;

                  let btnClass =
                    'border-neutral-300 bg-white text-neutral-900 hover:border-neutral-900';
                  if (answered) {
                    if (isCorrect) {
                      btnClass = 'border-emerald-600 bg-emerald-50 text-emerald-950 font-bold';
                    } else if (isSelected) {
                      btnClass = 'border-red-600 bg-red-50 text-red-900';
                    } else {
                      btnClass = 'border-neutral-200 bg-neutral-50 text-neutral-400';
                    }
                  } else if (isSelected) {
                    btnClass = 'border-red-600 bg-red-50 text-red-800 font-bold';
                  }

                  return (
                    <button
                      key={idx}
                      type="button"
                      disabled={answered}
                      onClick={() => setSelectedOption(idx)}
                      className={`flex w-full items-center justify-between border-2 px-4 py-3.5 text-left text-sm transition ${btnClass}`}
                    >
                      <span>{opt}</span>
                      {answered && isCorrect && (
                        <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600" />
                      )}
                      {answered && isSelected && !isCorrect && (
                        <XCircle className="h-5 w-5 shrink-0 text-red-600" />
                      )}
                    </button>
                  );
                })}
              </div>

              {answered && (
                <div
                  className={`border-2 p-4 text-xs ${
                    selectedOption === activeQuestion.correctIndex
                      ? 'border-emerald-600 bg-emerald-50 text-emerald-950'
                      : 'border-red-600 bg-red-50 text-red-950'
                  }`}
                >
                  <div className="mb-1 flex items-center gap-1.5 font-black uppercase">
                    {selectedOption === activeQuestion.correctIndex ? (
                      <>
                        <CheckCircle2 className="h-4 w-4 text-emerald-600" /> Sharp!
                      </>
                    ) : (
                      <>
                        <RotateCcw className="h-4 w-4 text-red-600" /> Missed — Re-queued at the
                        end of this round
                      </>
                    )}
                  </div>
                  <p className="leading-relaxed">{activeQuestion.explanation}</p>
                </div>
              )}

              {!answered ? (
                <button
                  type="button"
                  disabled={selectedOption === null}
                  onClick={handleCheckAnswer}
                  className="w-full border-2 border-neutral-900 bg-neutral-900 py-3.5 text-xs font-black uppercase tracking-wider text-white hover:bg-neutral-800 disabled:opacity-40"
                >
                  Check Answer
                </button>
              ) : (
                <button
                  type="button"
                  disabled={savingProgress}
                  onClick={handleNextQuestion}
                  className="flex w-full items-center justify-center gap-2 border-2 border-red-600 bg-red-600 py-3.5 text-xs font-black uppercase tracking-wider text-white hover:bg-red-700"
                >
                  {savingProgress
                    ? 'Saving Progress...'
                    : queueIdx + 1 < questionQueue.length
                    ? 'Continue →'
                    : `Complete Level ${activeLevelNum} →`}
                </button>
              )}
            </div>
          )}

          {/* PHASE C: ROUND COMPLETE SUMMARY */}
          {phase === 'round_complete' && (
            <div className="space-y-6 border-2 border-neutral-900 bg-white p-8 text-center shadow-[6px_6px_0px_#dc2626]">
              <div className="mx-auto flex h-14 w-14 items-center justify-center border-2 border-red-600 bg-red-50 text-red-600">
                <CheckCircle2 className="h-8 w-8" />
              </div>

              <div>
                <span className="text-xs font-black uppercase tracking-wider text-red-600">
                  Level {activeLevelNum} of 5 Complete
                </span>
                <h2 className="mt-1 text-2xl font-black">
                  {activeLevelNum >= 5
                    ? 'Connecting Tiles Unlocked!'
                    : activeLevelNum === 2
                    ? 'Open-Book Phase Complete — Entering Closed-Book Recall!'
                    : 'Concept Step Cleared!'}
                </h2>
                <p className="mt-2 text-sm text-neutral-600">
                  First-Try Accuracy: <strong className="text-neutral-950">{accuracyPct}%</strong>
                  {activeLevelNum === 2 &&
                    ' — Starting in Level 3, the Reference Sheet locks so you test pure memory.'}
                  {activeLevelNum >= 5 &&
                    ' — Adjacent clouded tiles on your board are now revealed, and Gold Mastery is unlocked.'}
                </p>
              </div>

              <div className="flex flex-col gap-3 sm:flex-row sm:justify-center">
                {activeLevelNum < 5 ? (
                  <button
                    type="button"
                    onClick={() => {
                      setActiveLevelNum((n) => n + 1);
                      setShowLessonDrawer(false);
                      setPhase('lesson');
                    }}
                    className="border-2 border-red-600 bg-red-600 px-6 py-3.5 text-xs font-black uppercase tracking-wider text-white hover:bg-red-700"
                  >
                    Start Level {activeLevelNum + 1} →
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => setPhase('gold')}
                      className="inline-flex items-center justify-center gap-2 border-2 border-amber-600 bg-amber-400 px-6 py-3.5 text-xs font-black uppercase tracking-wider text-amber-950 hover:bg-amber-300"
                    >
                      <Award className="h-4 w-4" />
                      Attempt Gold Tile Mastery
                    </button>
                    <Link
                      href={`/course/${block.courseId}`}
                      className="border-2 border-neutral-900 bg-white px-6 py-3.5 text-xs font-black uppercase tracking-wider text-neutral-900 hover:bg-neutral-100"
                    >
                      Explore New Tiles on Grid →
                    </Link>
                  </>
                )}
              </div>
            </div>
          )}

          {/* PHASE D: GOLD MASTERY SYNTHESIS CHALLENGE */}
          {phase === 'gold' && (
            <div className="space-y-5 border-2 border-amber-500 bg-white p-6 shadow-[6px_6px_0px_#f59e0b] sm:p-8">
              <div className="flex items-center gap-2 text-xs font-black uppercase tracking-wider text-amber-800">
                <Award className="h-5 w-5 text-amber-600" />
                Final Crown • Gold Tile Mastery
              </div>
              <h2 className="text-2xl font-black tracking-tight text-neutral-950">
                Turn This Tile Gold
              </h2>
              <p className="text-sm text-neutral-700">
                You cleared all 5 progressive rounds. Now prove zero knowledge gaps from pure
                memory to turn your tile gold on the map.
              </p>

              <div className="border-2 border-neutral-900 bg-amber-50/50 p-4">
                <div className="mb-1 text-[11px] font-black uppercase tracking-wider text-red-600">
                  Mastery Synthesis Prompt
                </div>
                <FormattedText content={block.largeHurdle?.scenarioPrompt || ''} />
              </div>

              <textarea
                rows={6}
                value={masteryResponse}
                onChange={(e) => setMasteryResponse(e.target.value)}
                placeholder="Write a thorough, crystal-clear explanation covering every step, condition, and edge case..."
                className="w-full border-2 border-neutral-300 bg-white p-4 text-sm focus:border-amber-600 focus:outline-none"
              />

              <button
                type="button"
                onClick={handleGoldSubmit}
                disabled={gradingGold || masteryResponse.trim().length < 15}
                className="inline-flex w-full items-center justify-center gap-2 border-2 border-amber-600 bg-amber-400 py-4 text-xs font-black uppercase tracking-wider text-amber-950 shadow-[3px_3px_0px_#0a0a0a] transition hover:bg-amber-300 disabled:opacity-40"
              >
                <Sparkles className="h-4 w-4" />
                {gradingGold ? 'Verifying Zero Gaps...' : 'Claim Gold Tile'}
              </button>

              {goldResult && (
                <div
                  className={`border-2 p-5 text-xs ${
                    goldResult.passed
                      ? 'border-amber-600 bg-amber-400 text-amber-950'
                      : 'border-neutral-900 bg-neutral-50 text-neutral-900'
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
            </div>
          )}
        </div>

        {/* RIGHT COLUMN (5 cols): FADING REFERENCE SHEET SIDE PANEL */}
        <aside className="lg:col-span-5">
          <div className="sticky top-24 border-2 border-neutral-900 bg-white p-5 shadow-[4px_4px_0px_#0a0a0a]">
            <div className="mb-4 flex items-center justify-between border-b-2 border-neutral-200 pb-3">
              <div className="flex items-center gap-2 text-xs font-black uppercase tracking-wider text-neutral-900">
                <BookMarked className="h-4 w-4 text-red-600" />
                Concept Reference Sheet
              </div>
              {isReferenceAllowed ? (
                <span className="inline-flex items-center gap-1 border border-emerald-600 bg-emerald-50 px-2 py-0.5 text-[10px] font-black uppercase text-emerald-800">
                  <Eye className="h-3 w-3" /> Open (Lv 1–2)
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 border border-red-600 bg-red-50 px-2 py-0.5 text-[10px] font-black uppercase text-red-700">
                  <EyeOff className="h-3 w-3" /> Locked (Lv 3+)
                </span>
              )}
            </div>

            {isReferenceAllowed ? (
              <div className="space-y-5 text-xs">
                {refSheet?.formulas && refSheet.formulas.length > 0 && (
                  <div>
                    <div className="mb-1.5 text-[11px] font-black uppercase tracking-wider text-red-600">
                      Formulas &amp; Formal Rules
                    </div>
                    <ul className="space-y-1.5">
                      {refSheet.formulas.map((item, i) => (
                        <li
                          key={i}
                          className="border-l-2 border-red-600 bg-neutral-50 px-3 py-2 font-semibold text-neutral-900"
                        >
                          <FormattedText content={item} />
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {refSheet?.keyFacts && refSheet.keyFacts.length > 0 && (
                  <div>
                    <div className="mb-1.5 text-[11px] font-black uppercase tracking-wider text-neutral-500">
                      Key Facts &amp; Thresholds
                    </div>
                    <ul className="space-y-1.5">
                      {refSheet.keyFacts.map((fact, i) => (
                        <li key={i} className="flex items-start gap-2 text-neutral-800">
                          <span className="mt-1.5 h-1.5 w-1.5 shrink-0 bg-neutral-900" />
                          <span>
                            <FormattedText content={fact} />
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {refSheet?.watchOuts && refSheet.watchOuts.length > 0 && (
                  <div>
                    <div className="mb-1.5 text-[11px] font-black uppercase tracking-wider text-amber-700">
                      Common Traps
                    </div>
                    <ul className="space-y-1.5">
                      {refSheet.watchOuts.map((trap, i) => (
                        <li
                          key={i}
                          className="border border-amber-300 bg-amber-50/70 px-3 py-2 text-neutral-800"
                        >
                          <FormattedText content={trap} />
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-5">
                {activeLevelNum === 3 &&
                  phase === 'quiz' &&
                  currentLevelObj?.biteSizedLesson && (
                    <div className="border-2 border-neutral-900 bg-neutral-50 p-4 text-xs">
                      <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-black uppercase tracking-wider text-red-600">
                        <Lightbulb className="h-3.5 w-3.5" />
                        Level 3 Worked Example
                      </div>
                      <FormattedText content={currentLevelObj.biteSizedLesson} />
                    </div>
                  )}

                <div className="relative overflow-hidden py-6 text-center">
                  <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center border-2 border-neutral-900 bg-neutral-100 text-red-600">
                    <Lock className="h-6 w-6" />
                  </div>
                  <h3 className="text-sm font-black uppercase tracking-tight text-neutral-900">
                    Closed-Book Recall Mode
                  </h3>
                  <p className="mt-1.5 px-2 text-xs leading-relaxed text-neutral-600">
                    The Reference Sheet is hidden during <strong>Levels 3–5</strong> and{' '}
                    <strong>Gold Mastery</strong> so you retrieve formulas and rules from pure
                    memory.
                  </p>
                  <p className="mt-3 text-[11px] font-bold text-red-600">
                    Tip: Click Level 1 or 2 in the top bar anytime if you want to review the
                    sheet before continuing.
                  </p>
                </div>
              </div>
            )}
          </div>
        </aside>
      </div>
    </main>
  );
}
