'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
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
  Infinity as InfinityIcon,
  Flag,
  Shield,
} from 'lucide-react';
import FormattedText from '@/components/FormattedText';
import PixelArtCanvas from '@/components/PixelArtCanvas';
import {
  advanceBlockLevel,
  evaluateGoldMastery,
  recordBlockActivity,
} from '@/app/actions/hurdles';
import type {
  PracticeSetData,
  GoldMasteryData,
  PracticeQuestion,
  CourseDomain,
  BlockTileType,
} from '@/db/schema';

export type HydratedBlockData = {
  id: number;
  courseId: number;
  title: string;
  tileType?: BlockTileType;
  biomeName?: string;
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

const DOMAIN_LABELS: Record<CourseDomain, string> = {
  math: 'Math',
  econ: 'Econ',
  finance: 'Finance',
  misc: 'Miscellaneous',
};

function normalizeBlankAnswer(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/\$/g, '')
    .replace(/\\cdot/g, '*')
    .replace(/·/g, '*')
    .replace(/\\times/g, '*')
    .replace(/×/g, '*')
    .replace(/\\perp/g, 'perp')
    .replace(/⊥/g, 'perp')
    .replace(/\\alpha/g, 'alpha')
    .replace(/α/g, 'alpha')
    .replace(/\\beta/g, 'beta')
    .replace(/β/g, 'beta')
    .replace(/\\lambda/g, 'lambda')
    .replace(/λ/g, 'lambda')
    .replace(/\\theta/g, 'theta')
    .replace(/θ/g, 'theta')
    .replace(/\\sqrt\{([^}]+)\}/g, 'sqrt($1)')
    .replace(/√\(([^)]+)\)/g, 'sqrt($1)')
    .replace(/√([0-9a-zA-Z]+)/g, 'sqrt($1)')
    .replace(/\\frac\{([^}]+)\}\{([^}]+)\}/g, '($1)/($2)')
    .replace(/\s+/g, '');
}

function checkFillBlankMatch(userInput: string, q: PracticeQuestion): boolean {
  const cleanedUser = normalizeBlankAnswer(userInput);
  if (!cleanedUser) return false;

  const candidates = [
    ...(q.acceptedAnswers ?? []),
    ...(q.options ?? []),
  ].filter(Boolean);

  return candidates.some((ans) => normalizeBlankAnswer(ans) === cleanedUser);
}

export default function BlockStudyClient({
  courseTitle,
  courseDomain = 'misc',
  block: initialBlock,
  initialNeedsHydration = false,
}: {
  courseTitle: string;
  courseDomain?: CourseDomain;
  block: HydratedBlockData;
  initialNeedsHydration?: boolean;
}) {
  const searchParams = useSearchParams();
  const wantsPracticeOnLoad = searchParams?.get('mode') === 'practice';

  const [block, setBlock] = useState<HydratedBlockData>(initialBlock);
  const [hydrating, setHydrating] = useState<boolean>(initialNeedsHydration);
  const [hydrateError, setHydrateError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const isBridge = block.tileType === 'bridge' || block.gridX === 2 || block.gridX === 7;
  const loadedLevels = block.smallHurdle?.levels ?? [];
  const totalLevels = loadedLevels.length > 0 ? loadedLevels.length : isBridge ? 3 : 5;

  const [activeLevelNum, setActiveLevelNum] = useState<number>(
    Math.min(totalLevels, Math.max(1, initialBlock.currentLevel ?? 1))
  );
  const [phase, setPhase] = useState<
    'lesson' | 'quiz' | 'round_complete' | 'gold' | 'infinite_practice'
  >('lesson');

  // Guard against Server Action revalidation or Enter key-repeat skipping the round_complete screen
  const didRunInitialHydrationRef = useRef(false);
  const lastPhaseTransitionRef = useRef<number>(0);

  // Standard level quiz state
  const [questionQueue, setQuestionQueue] = useState<PracticeQuestion[]>([]);
  const [queueIdx, setQueueIdx] = useState<number>(0);
  const [selectedOption, setSelectedOption] = useState<number | null>(null);
  const [blankInput, setBlankInput] = useState<string>('');
  const [answered, setAnswered] = useState<boolean>(false);
  const [lastAnswerCorrect, setLastAnswerCorrect] = useState<boolean>(false);
  const [firstTryCorrect, setFirstTryCorrect] = useState<number>(0);
  const [totalAttempts, setTotalAttempts] = useState<number>(0);
  const [savingProgress, setSavingProgress] = useState<boolean>(false);
  const [replacingQuestion, setReplacingQuestion] = useState<boolean>(false);
  const [queuingTwin, setQueuingTwin] = useState<boolean>(false);

  // Infinite Practice state
  const [infiniteQueue, setInfiniteQueue] = useState<PracticeQuestion[]>([]);
  const [infiniteIdx, setInfiniteIdx] = useState<number>(0);
  const [infiniteSelected, setInfiniteSelected] = useState<number | null>(null);
  const [infiniteAnswered, setInfiniteAnswered] = useState<boolean>(false);
  const [infiniteCorrect, setInfiniteCorrect] = useState<number>(0);
  const [infiniteAttempts, setInfiniteAttempts] = useState<number>(0);
  const [infiniteStreak, setInfiniteStreak] = useState<number>(0);
  const [loadingMorePractice, setLoadingMorePractice] = useState<boolean>(false);
  const [practiceError, setPracticeError] = useState<string | null>(null);
  const [seenPrompts, setSeenPrompts] = useState<string[]>([]);

  // Gold Mastery state
  const [masteryResponse, setMasteryResponse] = useState('');
  const [gradingGold, setGradingGold] = useState(false);
  const [goldResult, setGoldResult] = useState<{
    passed: boolean;
    score: number;
    feedback: string;
    missingGaps: string[];
  } | null>(null);

  useEffect(() => {
    void recordBlockActivity(initialBlock.courseId, initialBlock.id).catch(() => {});
  }, [initialBlock.courseId, initialBlock.id]);

  async function fetchInfinitePracticeBatch(
    targetBlockId: number,
    existingPrompts: string[],
    resetStats = false
  ) {
    setLoadingMorePractice(true);
    setPracticeError(null);
    setPhase('infinite_practice');
    try {
      const res = await fetch(`/api/blocks/${targetBlockId}/practice`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ count: 8, recentPrompts: existingPrompts }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to generate infinite practice questions');
      }
      const newQs: PracticeQuestion[] = data.questions || [];
      setInfiniteQueue(newQs);
      setInfiniteIdx(0);
      setInfiniteSelected(null);
      setInfiniteAnswered(false);
      setSeenPrompts((prev) => [...prev, ...newQs.map((q) => q.prompt)]);
      if (resetStats) {
        setInfiniteCorrect(0);
        setInfiniteAttempts(0);
        setInfiniteStreak(0);
      }
    } catch (err: unknown) {
      setPracticeError(
        err instanceof Error ? err.message : 'Could not load practice batch'
      );
    } finally {
      setLoadingMorePractice(false);
    }
  }

  const needsRehydrate =
    initialNeedsHydration ||
    !initialBlock.smallHurdle?.levels ||
    initialBlock.smallHurdle.levels.length === 0 ||
    (initialBlock.smallHurdle.levels[0]?.questions?.length ?? 0) < 3;

  useEffect(() => {
    if (!needsRehydrate || didRunInitialHydrationRef.current) return;
    didRunInitialHydrationRef.current = true;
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
          const hydratedCount =
            data.block.smallHurdle?.levels?.length || (isBridge ? 3 : 5);
          const finished =
            (data.block.currentLevel ?? 1) > hydratedCount ||
            data.block.status === 'cleared' ||
            data.block.status === 'small_cleared' ||
            data.block.status === 'gold' ||
            data.block.status === 'mastered';

          if (wantsPracticeOnLoad && finished) {
            await fetchInfinitePracticeBatch(data.block.id, [], true);
          } else {
            const lvl = Math.min(
              hydratedCount,
              Math.max(1, Number(data.block.currentLevel ?? 1))
            );
            setActiveLevelNum(lvl);
            if ((data.block.currentLevel ?? 1) > hydratedCount) {
              setPhase('gold');
            }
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
  }, [initialBlock.id, needsRehydrate, wantsPracticeOnLoad, isBridge]);

  const levels = block.smallHurdle?.levels ?? [];
  const refSheet = block.smallHurdle?.referenceSheet;
  const effectiveTotalLevels = levels.length > 0 ? levels.length : isBridge ? 3 : 5;
  const currentLevelObj =
    levels.find((l) => Number(l.levelNumber) === activeLevelNum) ||
    levels[activeLevelNum - 1] ||
    levels[0];
  const unlockedUpTo = Number(block.currentLevel ?? 1);
  const allLevelsDone =
    unlockedUpTo > effectiveTotalLevels ||
    block.status === 'cleared' ||
    block.status === 'small_cleared' ||
    block.status === 'gold' ||
    block.status === 'mastered';
  const isGold =
    block.status === 'gold' || block.status === 'mastered' || goldResult?.passed === true;

  const openReferenceMaxLevel = isBridge ? 1 : 2;
  const isReferenceAllowed =
    phase !== 'gold' &&
    phase !== 'infinite_practice' &&
    activeLevelNum <= openReferenceMaxLevel;

  const isFillBlankQuestion = useCallback(
    (q?: PracticeQuestion): boolean => {
      if (!q) return false;
      return (
        activeLevelNum === effectiveTotalLevels &&
        (q.type === 'fill_in_blank' || !q.options || q.options.length === 0)
      );
    },
    [activeLevelNum, effectiveTotalLevels]
  );

  const enqueueTwinProblem = useCallback(
    async (
      missedQ: PracticeQuestion,
      targetQueue: 'level' | 'infinite',
      isFinalFillBlank: boolean
    ) => {
      setQueuingTwin(true);
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 8000);
      try {
        const res = await fetch(`/api/blocks/${block.id}/practice`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            count: 1,
            levelNumber: targetQueue === 'level' ? activeLevelNum : null,
            preferredType: isFinalFillBlank ? 'fill_in_blank' : 'mcq',
            twinForPrompt: missedQ.prompt,
            twinExplanation: missedQ.explanation,
            recentPrompts:
              targetQueue === 'level'
                ? questionQueue.map((q) => q.prompt)
                : seenPrompts,
          }),
        });
        const data = await res.json();
        const twin: PracticeQuestion | undefined = data.questions?.[0];
        const nextItem = twin || missedQ;

        if (targetQueue === 'level') {
          setQuestionQueue((prev) => [...prev, nextItem]);
        } else {
          setInfiniteQueue((prev) => [...prev, nextItem]);
          if (twin) setSeenPrompts((prev) => [...prev, twin.prompt]);
        }
      } catch {
        if (targetQueue === 'level') {
          setQuestionQueue((prev) => [...prev, missedQ]);
        } else {
          setInfiniteQueue((prev) => [...prev, missedQ]);
        }
      } finally {
        clearTimeout(timeout);
        setQueuingTwin(false);
      }
    },
    [block.id, activeLevelNum, questionQueue, seenPrompts]
  );

  function startRoundQuiz() {
    setActionError(null);
    const qs = Array.isArray(currentLevelObj?.questions)
      ? [...currentLevelObj.questions]
      : [];
    setQuestionQueue(qs);
    setQueueIdx(0);
    setSelectedOption(null);
    setBlankInput('');
    setAnswered(false);
    setLastAnswerCorrect(false);
    setFirstTryCorrect(0);
    setTotalAttempts(0);
    lastPhaseTransitionRef.current = Date.now();
    setPhase('quiz');
  }

  const handleCheckAnswer = useCallback(() => {
    if (answered) return;
    const currentQ = questionQueue[queueIdx];
    if (!currentQ) return;
    const isBlank = isFillBlankQuestion(currentQ);

    if (isBlank) {
      if (!blankInput.trim()) return;
    } else if (selectedOption === null) {
      return;
    }

    const isCorrect = isBlank
      ? checkFillBlankMatch(blankInput, currentQ)
      : selectedOption === Number(currentQ.correctIndex ?? 0);

    setAnswered(true);
    setLastAnswerCorrect(isCorrect);
    setTotalAttempts((t) => t + 1);
    lastPhaseTransitionRef.current = Date.now();

    if (isCorrect) {
      setFirstTryCorrect((c) => c + 1);
    } else {
      void enqueueTwinProblem(currentQ, 'level', isBlank);
    }
  }, [
    answered,
    questionQueue,
    queueIdx,
    isFillBlankQuestion,
    blankInput,
    selectedOption,
    enqueueTwinProblem,
  ]);

  const handleNextQuestion = useCallback(async () => {
    if (savingProgress || replacingQuestion) return;
    setActionError(null);

    if (queueIdx + 1 < questionQueue.length) {
      setQueueIdx((i) => i + 1);
      setSelectedOption(null);
      setBlankInput('');
      setAnswered(false);
      setLastAnswerCorrect(false);
      return;
    }

    if (queuingTwin) return;

    setSavingProgress(true);
    try {
      const res = await advanceBlockLevel(
        block.courseId,
        block.id,
        activeLevelNum,
        effectiveTotalLevels
      );
      setBlock((prev) => ({
        ...prev,
        currentLevel: res.nextLevel,
        status: res.unlockedNeighbors && prev.status !== 'gold' ? 'cleared' : prev.status,
      }));
      lastPhaseTransitionRef.current = Date.now();
      setPhase('round_complete');
    } catch (err: unknown) {
      setActionError(
        err instanceof Error
          ? err.message
          : 'Failed to save level progress. Please try again.'
      );
    } finally {
      setSavingProgress(false);
    }
  }, [
    savingProgress,
    replacingQuestion,
    queuingTwin,
    queueIdx,
    questionQueue.length,
    block.courseId,
    block.id,
    activeLevelNum,
    effectiveTotalLevels,
  ]);

  async function handleFlagAndReplaceLevelQuestion() {
    const badQ = questionQueue[queueIdx];
    if (!badQ || replacingQuestion) return;

    setReplacingQuestion(true);
    try {
      const res = await fetch(`/api/blocks/${block.id}/practice`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          count: 1,
          levelNumber: activeLevelNum,
          preferredType: isFillBlankQuestion(badQ) ? 'fill_in_blank' : 'mcq',
          flaggedPrompt: badQ.prompt,
          recentPrompts: questionQueue.map((q) => q.prompt),
        }),
      });
      const data = await res.json();
      const replacement: PracticeQuestion | undefined = data.questions?.[0];

      if (answered) {
        setTotalAttempts((t) => Math.max(0, t - 1));
        if (lastAnswerCorrect) {
          setFirstTryCorrect((c) => Math.max(0, c - 1));
        }
      }

      setQuestionQueue((prev) => {
        const trimmed =
          answered && !lastAnswerCorrect && prev.length > queueIdx + 1
            ? prev.slice(0, -1)
            : [...prev];
        if (replacement) {
          trimmed[queueIdx] = replacement;
          return trimmed;
        }
        trimmed.splice(queueIdx, 1);
        return trimmed;
      });

      setSelectedOption(null);
      setBlankInput('');
      setAnswered(false);
      setLastAnswerCorrect(false);
    } finally {
      setReplacingQuestion(false);
    }
  }

  const handleCheckInfiniteAnswer = useCallback(() => {
    if (infiniteSelected === null || infiniteAnswered) return;
    const q = infiniteQueue[infiniteIdx];
    if (!q) return;
    const isCorrect = infiniteSelected === Number(q.correctIndex ?? 0);

    setInfiniteAnswered(true);
    setInfiniteAttempts((a) => a + 1);
    lastPhaseTransitionRef.current = Date.now();
    if (isCorrect) {
      setInfiniteCorrect((c) => c + 1);
      setInfiniteStreak((s) => s + 1);
    } else {
      setInfiniteStreak(0);
      void enqueueTwinProblem(q, 'infinite', false);
    }
  }, [
    infiniteSelected,
    infiniteAnswered,
    infiniteQueue,
    infiniteIdx,
    enqueueTwinProblem,
  ]);

  async function handleFlagAndReplaceInfiniteQuestion() {
    const badQ = infiniteQueue[infiniteIdx];
    if (!badQ || replacingQuestion) return;

    setReplacingQuestion(true);
    try {
      const res = await fetch(`/api/blocks/${block.id}/practice`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          count: 1,
          flaggedPrompt: badQ.prompt,
          recentPrompts: seenPrompts,
        }),
      });
      const data = await res.json();
      const replacement: PracticeQuestion | undefined = data.questions?.[0];
      const wasRight = infiniteSelected === Number(badQ.correctIndex ?? 0);

      if (infiniteAnswered) {
        setInfiniteAttempts((a) => Math.max(0, a - 1));
        if (wasRight) {
          setInfiniteCorrect((c) => Math.max(0, c - 1));
        }
      }

      setInfiniteQueue((prev) => {
        const trimmed =
          infiniteAnswered && !wasRight && prev.length > infiniteIdx + 1
            ? prev.slice(0, -1)
            : [...prev];
        if (replacement) {
          trimmed[infiniteIdx] = replacement;
          return trimmed;
        }
        trimmed.splice(infiniteIdx, 1);
        return trimmed;
      });

      if (replacement) {
        setSeenPrompts((prev) => [...prev, replacement.prompt]);
      }
      setInfiniteSelected(null);
      setInfiniteAnswered(false);
    } finally {
      setReplacingQuestion(false);
    }
  }

  const handleNextInfiniteQuestion = useCallback(() => {
    if (replacingQuestion) return;
    if (infiniteIdx + 1 < infiniteQueue.length) {
      setInfiniteIdx((i) => i + 1);
      setInfiniteSelected(null);
      setInfiniteAnswered(false);
    } else if (!queuingTwin) {
      void fetchInfinitePracticeBatch(block.id, seenPrompts, false);
    }
  }, [
    replacingQuestion,
    queuingTwin,
    infiniteIdx,
    infiniteQueue.length,
    block.id,
    seenPrompts,
  ]);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key !== 'Enter' || e.shiftKey || e.repeat) return;
      const target = e.target as HTMLElement | null;
      if (target && target.tagName === 'TEXTAREA') return;

      // Ignore Enter keystrokes within 350ms of a state transition to prevent double-advancing
      if (Date.now() - lastPhaseTransitionRef.current < 350) return;

      if (phase === 'quiz') {
        e.preventDefault();
        if (!answered) {
          handleCheckAnswer();
        } else {
          void handleNextQuestion();
        }
      } else if (phase === 'infinite_practice' && !loadingMorePractice) {
        e.preventDefault();
        if (!infiniteAnswered) {
          handleCheckInfiniteAnswer();
        } else {
          handleNextInfiniteQuestion();
        }
      }
    }

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    phase,
    answered,
    handleCheckAnswer,
    handleNextQuestion,
    loadingMorePractice,
    infiniteAnswered,
    handleCheckInfiniteAnswer,
    handleNextInfiniteQuestion,
  ]);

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

  if (hydrating) {
    return (
      <main className="flex min-h-screen flex-col items-center justify-center bg-white p-8 text-neutral-900">
        <div className="max-w-md rounded-2xl border-2 border-neutral-900 bg-white p-8 text-center shadow-lg">
          <Loader2 className="mx-auto h-8 w-8 animate-spin text-red-600" />
          <h1 className="mt-4 text-xl font-black tracking-tight">
            {isBridge ? 'Forging River Bridge Challenge...' : 'Loading Concept Module...'}
          </h1>
          <p className="mt-2 text-xs text-neutral-600">
            Preparing your {DOMAIN_LABELS[courseDomain]} curriculum and drills for{' '}
            <strong>{block.title}</strong>.
          </p>
        </div>
      </main>
    );
  }

  if (hydrateError) {
    return (
      <main className="min-h-screen bg-white p-8 text-neutral-900">
        <div className="mx-auto max-w-xl rounded-2xl border-2 border-red-600 bg-red-50 p-6">
          <h1 className="text-lg font-black text-red-700">Block Load Error</h1>
          <p className="mt-2 break-words font-mono text-xs text-red-950">{hydrateError}</p>
          <div className="mt-5 flex gap-3">
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="rounded-xl border-2 border-red-600 bg-red-600 px-4 py-2 text-xs font-black uppercase text-white"
            >
              Retry
            </button>
            <Link
              href={`/course/${block.courseId}`}
              className="rounded-xl border-2 border-neutral-900 bg-white px-4 py-2 text-xs font-black uppercase text-neutral-900"
            >
              ← Back to Grid
            </Link>
          </div>
        </div>
      </main>
    );
  }

  const accuracyPct =
    totalAttempts > 0 ? Math.round((firstTryCorrect / totalAttempts) * 100) : 100;
  const infiniteAccuracyPct =
    infiniteAttempts > 0 ? Math.round((infiniteCorrect / infiniteAttempts) * 100) : 100;
  const activeQuestion = questionQueue[queueIdx];
  const activeInfiniteQuestion = infiniteQueue[infiniteIdx];
  const currentIsFillBlank = isFillBlankQuestion(activeQuestion);

  const levelNumbers = Array.from({ length: effectiveTotalLevels }, (_, i) => i + 1);
  const hasMoreInQueue = queueIdx + 1 < questionQueue.length;
  const isNextButtonDisabled =
    savingProgress || replacingQuestion || (!hasMoreInQueue && queuingTwin);

  return (
    <main className="min-h-screen bg-neutral-50 text-neutral-900">
      {/* Sticky Top Header + Progression Stepper + Infinite Practice & Gold */}
      <header className="sticky top-0 z-20 border-b-2 border-red-600 bg-white px-4 py-3.5 sm:px-6">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3">
          <Link
            href={`/course/${block.courseId}`}
            className="flex items-center gap-1.5 text-xs font-black uppercase tracking-wider text-neutral-700 transition hover:text-red-600"
          >
            <ArrowLeft className="h-4 w-4" />
            {courseTitle} Grid
          </Link>

          <div className="flex flex-wrap items-center gap-1.5">
            {levelNumbers.map((lvl) => {
              const completed = unlockedUpTo > lvl || allLevelsDone;
              const unlocked = lvl <= unlockedUpTo || allLevelsDone;
              const isCurrent =
                phase !== 'gold' && phase !== 'infinite_practice' && activeLevelNum === lvl;

              return (
                <button
                  key={lvl}
                  type="button"
                  disabled={!unlocked}
                  onClick={() => {
                    setActiveLevelNum(lvl);
                    setPhase('lesson');
                  }}
                  className={`flex h-8 w-8 items-center justify-center rounded-lg border-2 text-xs font-black transition-all duration-200 ${
                    isCurrent
                      ? 'scale-110 border-red-600 bg-red-600 text-white'
                      : completed
                      ? 'border-red-600 bg-red-100 text-red-700'
                      : unlocked
                      ? 'border-neutral-900 bg-white text-neutral-900'
                      : 'cursor-not-allowed border-neutral-300 bg-neutral-100 text-neutral-400'
                  }`}
                  title={
                    lvl <= openReferenceMaxLevel
                      ? `Level ${lvl} Lesson & Drill (Open Reference)`
                      : `Level ${lvl} Lesson & Drill (Closed Book)`
                  }
                >
                  {lvl}
                </button>
              );
            })}

            <button
              type="button"
              disabled={!allLevelsDone}
              onClick={() => {
                if (infiniteQueue.length > 0) {
                  setPhase('infinite_practice');
                } else {
                  fetchInfinitePracticeBatch(block.id, seenPrompts, true);
                }
              }}
              className={`ml-1 flex items-center gap-1 rounded-lg border-2 px-2.5 py-1 text-xs font-black uppercase transition-all duration-200 ${
                phase === 'infinite_practice'
                  ? 'border-neutral-900 bg-neutral-900 text-white'
                  : allLevelsDone
                  ? 'border-neutral-900 bg-white text-neutral-900 hover:bg-neutral-100'
                  : 'cursor-not-allowed border-neutral-300 bg-neutral-100 text-neutral-400'
              }`}
              title={`Infinite Practice (Unlocks after Level ${effectiveTotalLevels})`}
            >
              {allLevelsDone ? (
                <InfinityIcon className="h-3.5 w-3.5 text-red-600" />
              ) : (
                <Lock className="h-3 w-3" />
              )}
              Practice
            </button>

            <button
              type="button"
              disabled={!allLevelsDone}
              onClick={() => setPhase('gold')}
              className={`flex items-center gap-1 rounded-lg border-2 px-2.5 py-1 text-xs font-black uppercase transition-all duration-200 ${
                isGold
                  ? 'border-amber-600 bg-amber-400 text-amber-950'
                  : allLevelsDone
                  ? 'border-amber-500 bg-amber-50 text-amber-900 hover:bg-amber-200'
                  : 'cursor-not-allowed border-neutral-300 bg-neutral-100 text-neutral-400'
              }`}
              title={`Gold Mastery Challenge (Unlocks after Level ${effectiveTotalLevels})`}
            >
              {allLevelsDone ? <Award className="h-3.5 w-3.5" /> : <Lock className="h-3 w-3" />}
              Gold
            </button>
          </div>
        </div>
      </header>

      {/* Two-Column Workspace */}
      <div className="mx-auto grid max-w-6xl gap-8 px-4 py-8 sm:px-6 lg:grid-cols-12">
        {/* LEFT COLUMN (7 cols) */}
        <div className="min-w-0 lg:col-span-7">
          {actionError && (
            <div className="mb-4 rounded-xl border-2 border-red-600 bg-red-50 p-3 text-xs font-bold text-red-900">
              Error: {actionError}
            </div>
          )}

          <div className="mb-5">
            <div className="flex flex-wrap items-center gap-2 text-xs font-black uppercase tracking-wider text-red-600">
              {isBridge ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-neutral-900 px-2.5 py-0.5 text-[10px] text-white">
                  <Shield className="h-3 w-3 text-red-500" /> River Bridge Boss
                </span>
              ) : (
                <Flame className="h-3.5 w-3.5" />
              )}
              <span>{block.title}</span>
              <span className="rounded-full border border-neutral-900 bg-white px-2.5 py-0.5 text-[10px] text-neutral-900">
                {DOMAIN_LABELS[courseDomain]}
              </span>
              <span className="rounded-full border border-neutral-300 bg-white px-2.5 py-0.5 text-[10px] text-neutral-700">
                {phase === 'infinite_practice'
                  ? 'Infinite Practice (Closed Book)'
                  : isReferenceAllowed
                  ? `Open Reference (Lv 1${openReferenceMaxLevel > 1 ? '–2' : ''})`
                  : 'Closed-Book Recall'}
              </span>
            </div>
            {phase === 'infinite_practice' ? (
              <h1 className="mt-1.5 flex items-center gap-2 text-2xl font-black tracking-tight text-neutral-950">
                <InfinityIcon className="h-6 w-6 text-red-600" />
                Infinite Practice Drill
              </h1>
            ) : (
              phase !== 'gold' &&
              currentLevelObj && (
                <h1 className="mt-1.5 text-2xl font-black tracking-tight text-neutral-950">
                  Level {activeLevelNum} of {effectiveTotalLevels}: {currentLevelObj.stageTitle}
                </h1>
              )
            )}
          </div>

          {/* PHASE A: BITE-SIZED LESSON CARD */}
          {phase === 'lesson' && currentLevelObj && (
            <div className="space-y-6 rounded-2xl border-2 border-neutral-900 bg-white p-6 shadow-md transition-all duration-300 sm:p-8">
              {activeLevelNum === 1 && block.explainedSimply && (
                <div className="rounded-xl border border-red-200 bg-red-50/70 p-4">
                  <div className="mb-1 flex items-center gap-1.5 text-[11px] font-black uppercase tracking-wider text-red-600">
                    <Lightbulb className="h-3.5 w-3.5" />
                    In Plain English
                  </div>
                  <FormattedText content={block.explainedSimply} />
                </div>
              )}

              <div className="space-y-3">
                <div className="text-[11px] font-black uppercase tracking-wider text-neutral-400">
                  Micro-Lesson • Step {activeLevelNum}/{effectiveTotalLevels}
                </div>
                <FormattedText content={currentLevelObj.biteSizedLesson} />
              </div>

              {currentLevelObj.keyTakeaway && (
                <div className="rounded-r-xl border-l-4 border-red-600 bg-neutral-50 py-2.5 pl-4 pr-3 text-xs font-bold text-neutral-800">
                  <span className="uppercase text-red-600">Key Takeaway: </span>
                  {currentLevelObj.keyTakeaway}
                </div>
              )}

              <button
                type="button"
                onClick={startRoundQuiz}
                className="flex w-full items-center justify-center gap-2 rounded-xl border-2 border-red-600 bg-red-600 py-4 text-xs font-black uppercase tracking-wider text-white shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:bg-red-700"
              >
                Start Level {activeLevelNum} Drill ({currentLevelObj.questions?.length ?? 0} Questions)
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          )}

          {/* PHASE B: ACTIVE RECALL DRILL */}
          {phase === 'quiz' && activeQuestion && (
            <div className="space-y-6 overflow-hidden rounded-2xl border-2 border-neutral-900 bg-white p-6 shadow-md transition-all duration-300 sm:p-8">
              {currentLevelObj && (
                <details className="overflow-hidden rounded-xl border-2 border-neutral-900 bg-neutral-50">
                  <summary className="cursor-pointer select-none px-4 py-2.5 text-xs font-black uppercase tracking-wider text-neutral-900 transition hover:bg-neutral-100">
                    View Level {activeLevelNum} Lesson &amp; Example
                  </summary>
                  <div className="space-y-3 border-t-2 border-neutral-200 bg-white p-4 text-xs">
                    {activeLevelNum === 1 && block.explainedSimply && (
                      <div className="rounded-lg border border-red-200 bg-red-50/70 p-3">
                        <div className="mb-1 text-[10px] font-black uppercase tracking-wider text-red-600">
                          In Plain English
                        </div>
                        <FormattedText content={block.explainedSimply} />
                      </div>
                    )}
                    <FormattedText content={currentLevelObj.biteSizedLesson} />
                    {currentLevelObj.keyTakeaway && (
                      <div className="rounded-r-lg border-l-4 border-red-600 bg-neutral-50 py-2 pl-3 pr-2 font-bold text-neutral-800">
                        <span className="uppercase text-red-600">Key Takeaway: </span>
                        {currentLevelObj.keyTakeaway}
                      </div>
                    )}
                  </div>
                </details>
              )}

              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs font-black uppercase tracking-wider">
                  <span className="text-neutral-500">
                    Question {queueIdx + 1} of {questionQueue.length}
                    {currentIsFillBlank && (
                      <span className="ml-2 rounded border border-neutral-900 bg-neutral-100 px-1.5 py-0.5 text-[10px] text-neutral-900">
                        Fill in the Blank
                      </span>
                    )}
                  </span>
                  <span className="flex items-center gap-1 text-red-600">
                    <Target className="h-3.5 w-3.5" />
                    Accuracy: {accuracyPct}%
                  </span>
                </div>
                <div className="h-2.5 w-full overflow-hidden rounded-full border border-neutral-900 bg-neutral-100">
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

              <div className="flex flex-col items-start justify-between gap-4 sm:flex-row">
                <div className="min-w-0 flex-1 break-words text-base font-extrabold text-neutral-950">
                  <FormattedText content={activeQuestion.prompt} />
                </div>
                <div className="shrink-0 self-center sm:self-start">
                  <PixelArtCanvas
                    spec={activeQuestion.pixelArt}
                    seedText={`${block.title}-${activeQuestion.prompt}`}
                    domain={courseDomain}
                    answered={answered}
                    isCorrect={lastAnswerCorrect}
                  />
                </div>
              </div>

              {currentIsFillBlank ? (
                <div className="space-y-2">
                  <label className="block text-[11px] font-black uppercase tracking-wider text-neutral-500">
                    Your Answer (Press Enter to submit)
                  </label>
                  <input
                    type="text"
                    autoFocus
                    disabled={answered}
                    value={blankInput}
                    onChange={(e) => setBlankInput(e.target.value)}
                    placeholder="Type your answer and press Enter..."
                    className={`w-full rounded-xl border-2 px-4 py-3.5 font-mono text-sm transition-colors duration-200 focus:outline-none ${
                      answered
                        ? lastAnswerCorrect
                          ? 'border-emerald-600 bg-emerald-50 font-bold text-emerald-950'
                          : 'border-red-600 bg-red-50 font-bold text-red-950'
                        : 'border-neutral-900 bg-white text-neutral-950 focus:border-red-600'
                    }`}
                  />
                  {answered && !lastAnswerCorrect && (
                    <div className="text-xs font-bold text-emerald-800">
                      Accepted answer:{' '}
                      <span className="font-mono">
                        {activeQuestion.acceptedAnswers?.[0] ||
                          activeQuestion.options?.[0] ||
                          ''}
                      </span>
                    </div>
                  )}
                </div>
              ) : (
                <div className="space-y-2.5">
                  {activeQuestion.options.map((opt, idx) => {
                    const isSelected = selectedOption === idx;
                    const isCorrect = idx === Number(activeQuestion.correctIndex ?? 0);

                    let btnClass =
                      'border-neutral-300 bg-white text-neutral-900 hover:border-neutral-900 hover:translate-x-0.5';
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
                        className={`flex w-full items-center justify-between gap-3 rounded-xl border-2 px-4 py-3.5 text-left text-sm transition-all duration-150 ${btnClass}`}
                      >
                        <div className="min-w-0 flex-1 break-words">
                          <FormattedText content={opt} inline />
                        </div>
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
              )}

              {answered && (
                <div
                  className={`rounded-xl border-2 p-4 text-xs transition-all duration-200 ${
                    lastAnswerCorrect
                      ? 'border-emerald-600 bg-emerald-50 text-emerald-950'
                      : 'border-red-600 bg-red-50 text-red-950'
                  }`}
                >
                  <div className="mb-1 flex items-center gap-1.5 font-black uppercase">
                    {lastAnswerCorrect ? (
                      <>
                        <CheckCircle2 className="h-4 w-4 text-emerald-600" /> Sharp!
                      </>
                    ) : (
                      <>
                        <RotateCcw className="h-4 w-4 text-red-600" /> Missed — Twin problem
                        queued at the end of this round
                      </>
                    )}
                  </div>
                  <div className="leading-relaxed">
                    <FormattedText content={activeQuestion.explanation} />
                  </div>
                </div>
              )}

              {!answered ? (
                <button
                  type="button"
                  disabled={
                    currentIsFillBlank ? !blankInput.trim() : selectedOption === null
                  }
                  onClick={handleCheckAnswer}
                  className="w-full rounded-xl border-2 border-neutral-900 bg-neutral-900 py-3.5 text-xs font-black uppercase tracking-wider text-white transition hover:bg-neutral-800 disabled:opacity-40"
                >
                  Check Answer (Enter)
                </button>
              ) : (
                <div className="flex flex-col gap-2.5 sm:flex-row">
                  <button
                    type="button"
                    disabled={isNextButtonDisabled}
                    onClick={() => void handleNextQuestion()}
                    className="flex flex-1 items-center justify-center gap-2 rounded-xl border-2 border-red-600 bg-red-600 py-3.5 text-xs font-black uppercase tracking-wider text-white transition hover:bg-red-700 disabled:opacity-50"
                  >
                    {!hasMoreInQueue && queuingTwin
                      ? 'Forging Twin Problem...'
                      : savingProgress
                      ? 'Saving Progress...'
                      : hasMoreInQueue
                      ? 'Continue (Enter) →'
                      : `Complete Level ${activeLevelNum} (Enter) →`}
                  </button>

                  <button
                    type="button"
                    disabled={replacingQuestion || savingProgress}
                    onClick={handleFlagAndReplaceLevelQuestion}
                    title="Discard a flawed or hallucinated question and swap in a new one"
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl border-2 border-neutral-900 bg-white px-4 py-3.5 text-xs font-black uppercase tracking-wider text-neutral-800 transition hover:bg-neutral-100 disabled:opacity-50"
                  >
                    {replacingQuestion ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin text-red-600" />
                        Replacing...
                      </>
                    ) : (
                      <>
                        <Flag className="h-3.5 w-3.5 text-red-600" />
                        Flag / Replace
                      </>
                    )}
                  </button>
                </div>
              )}
            </div>
          )}

          {/* PHASE C: ROUND COMPLETE SUMMARY */}
          {phase === 'round_complete' && (
            <div className="space-y-6 rounded-2xl border-2 border-neutral-900 bg-white p-8 text-center shadow-md transition-all duration-300">
              <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border-2 border-red-600 bg-red-50 text-red-600">
                <CheckCircle2 className="h-8 w-8" />
              </div>

              <div>
                <span className="text-xs font-black uppercase tracking-wider text-red-600">
                  Level {activeLevelNum} of {effectiveTotalLevels} Complete
                </span>
                <h2 className="mt-1 text-2xl font-black">
                  {activeLevelNum >= effectiveTotalLevels
                    ? isBridge
                      ? 'River Bridge Conquered — New Region Unlocked!'
                      : 'Connecting Tiles & Infinite Practice Unlocked!'
                    : activeLevelNum === openReferenceMaxLevel
                    ? 'Open-Book Phase Complete — Entering Closed-Book Recall!'
                    : 'Concept Step Cleared!'}
                </h2>
                <p className="mt-2 text-sm text-neutral-600">
                  First-Try Accuracy: <strong className="text-neutral-950">{accuracyPct}%</strong>
                  {activeLevelNum === openReferenceMaxLevel &&
                    ` — Starting in Level ${openReferenceMaxLevel + 1}, the Reference Sheet locks so you retrieve from pure memory.`}
                  {activeLevelNum >= effectiveTotalLevels &&
                    ' — Adjacent clouded tiles on your map are now revealed, and both Infinite Practice ∞ and Gold Mastery are unlocked.'}
                </p>
              </div>

              <div className="flex flex-wrap justify-center gap-3">
                {activeLevelNum < effectiveTotalLevels ? (
                  <button
                    type="button"
                    onClick={() => {
                      setActiveLevelNum((n) => n + 1);
                      setPhase('lesson');
                    }}
                    className="rounded-xl border-2 border-red-600 bg-red-600 px-6 py-3.5 text-xs font-black uppercase tracking-wider text-white transition hover:-translate-y-0.5 hover:bg-red-700"
                  >
                    Start Level {activeLevelNum + 1} →
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => fetchInfinitePracticeBatch(block.id, seenPrompts, true)}
                      className="inline-flex items-center justify-center gap-2 rounded-xl border-2 border-neutral-900 bg-white px-5 py-3.5 text-xs font-black uppercase tracking-wider text-neutral-900 transition hover:bg-neutral-100"
                    >
                      <InfinityIcon className="h-4 w-4 text-red-600" />
                      Practice
                    </button>
                    <button
                      type="button"
                      onClick={() => setPhase('gold')}
                      className="inline-flex items-center justify-center gap-2 rounded-xl border-2 border-amber-600 bg-amber-400 px-5 py-3.5 text-xs font-black uppercase tracking-wider text-amber-950 transition hover:bg-amber-300"
                    >
                      <Award className="h-4 w-4" />
                      Attempt Gold Tile Mastery
                    </button>
                    <Link
                      href={`/course/${block.courseId}`}
                      className="rounded-xl border-2 border-red-600 bg-red-600 px-5 py-3.5 text-xs font-black uppercase tracking-wider text-white transition hover:bg-red-700"
                    >
                      Explore New Tiles →
                    </Link>
                  </>
                )}
              </div>
            </div>
          )}

          {/* PHASE E: INFINITE PRACTICE MODE */}
          {phase === 'infinite_practice' && (
            <div className="space-y-6 overflow-hidden rounded-2xl border-2 border-neutral-900 bg-white p-6 shadow-md transition-all duration-300 sm:p-8">
              {loadingMorePractice ? (
                <div className="py-12 text-center">
                  <Loader2 className="mx-auto h-8 w-8 animate-spin text-red-600" />
                  <h2 className="mt-4 text-lg font-black">
                    Generating Fresh Practice Questions...
                  </h2>
                  <p className="mt-1 text-xs text-neutral-600">
                    Creating 8 brand-new questions on <strong>{block.title}</strong>.
                  </p>
                </div>
              ) : practiceError ? (
                <div className="rounded-xl border-2 border-red-600 bg-red-50 p-5 text-xs">
                  <p className="font-bold text-red-800">{practiceError}</p>
                  <button
                    type="button"
                    onClick={() => fetchInfinitePracticeBatch(block.id, seenPrompts, false)}
                    className="mt-3 rounded-lg border-2 border-red-600 bg-red-600 px-4 py-2 font-black uppercase text-white"
                  >
                    Retry Generation
                  </button>
                </div>
              ) : (
                activeInfiniteQuestion && (
                  <>
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-neutral-200 pb-3 text-xs font-black uppercase tracking-wider">
                      <span className="text-neutral-500">
                        Batch Q{infiniteIdx + 1} / {infiniteQueue.length} • Total Answered:{' '}
                        {infiniteAttempts}
                      </span>
                      <div className="flex items-center gap-3">
                        <span className="text-amber-700">Streak: {infiniteStreak}</span>
                        <span className="flex items-center gap-1 text-red-600">
                          <Target className="h-3.5 w-3.5" />
                          Accuracy: {infiniteAccuracyPct}%
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-col items-start justify-between gap-4 sm:flex-row">
                      <div className="min-w-0 flex-1 break-words text-base font-extrabold text-neutral-950">
                        <FormattedText content={activeInfiniteQuestion.prompt} />
                      </div>
                      <div className="shrink-0 self-center sm:self-start">
                        <PixelArtCanvas
                          spec={activeInfiniteQuestion.pixelArt}
                          seedText={`${block.title}-${activeInfiniteQuestion.prompt}`}
                          domain={courseDomain}
                          answered={infiniteAnswered}
                          isCorrect={
                            infiniteSelected ===
                            Number(activeInfiniteQuestion.correctIndex ?? 0)
                          }
                        />
                      </div>
                    </div>

                    <div className="space-y-2.5">
                      {activeInfiniteQuestion.options.map((opt, idx) => {
                        const isSelected = infiniteSelected === idx;
                        const isCorrect =
                          idx === Number(activeInfiniteQuestion.correctIndex ?? 0);

                        let btnClass =
                          'border-neutral-300 bg-white text-neutral-900 hover:border-neutral-900 hover:translate-x-0.5';
                        if (infiniteAnswered) {
                          if (isCorrect) {
                            btnClass =
                              'border-emerald-600 bg-emerald-50 text-emerald-950 font-bold';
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
                            disabled={infiniteAnswered}
                            onClick={() => setInfiniteSelected(idx)}
                            className={`flex w-full items-center justify-between gap-3 rounded-xl border-2 px-4 py-3.5 text-left text-sm transition-all duration-150 ${btnClass}`}
                          >
                            <div className="min-w-0 flex-1 break-words">
                              <FormattedText content={opt} inline />
                            </div>
                            {infiniteAnswered && isCorrect && (
                              <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600" />
                            )}
                            {infiniteAnswered && isSelected && !isCorrect && (
                              <XCircle className="h-5 w-5 shrink-0 text-red-600" />
                            )}
                          </button>
                        );
                      })}
                    </div>

                    {infiniteAnswered && (
                      <div
                        className={`rounded-xl border-2 p-4 text-xs transition-all duration-200 ${
                          infiniteSelected ===
                          Number(activeInfiniteQuestion.correctIndex ?? 0)
                            ? 'border-emerald-600 bg-emerald-50 text-emerald-950'
                            : 'border-red-600 bg-red-50 text-red-950'
                        }`}
                      >
                        <div className="mb-1 flex items-center gap-1.5 font-black uppercase">
                          {infiniteSelected ===
                          Number(activeInfiniteQuestion.correctIndex ?? 0) ? (
                            <>
                              <CheckCircle2 className="h-4 w-4 text-emerald-600" /> Correct!
                            </>
                          ) : (
                            <>
                              <RotateCcw className="h-4 w-4 text-red-600" /> Missed — Twin
                              problem queued in this set
                            </>
                          )}
                        </div>
                        <div className="leading-relaxed">
                          <FormattedText content={activeInfiniteQuestion.explanation} />
                        </div>
                      </div>
                    )}

                    <div className="flex flex-col gap-2.5 sm:flex-row">
                      {!infiniteAnswered ? (
                        <button
                          type="button"
                          disabled={infiniteSelected === null}
                          onClick={handleCheckInfiniteAnswer}
                          className="flex-1 rounded-xl border-2 border-neutral-900 bg-neutral-900 py-3.5 text-xs font-black uppercase tracking-wider text-white transition hover:bg-neutral-800 disabled:opacity-40"
                        >
                          Check Answer (Enter)
                        </button>
                      ) : (
                        <>
                          <button
                            type="button"
                            disabled={
                              replacingQuestion ||
                              (infiniteIdx + 1 >= infiniteQueue.length && queuingTwin)
                            }
                            onClick={handleNextInfiniteQuestion}
                            className="flex flex-1 items-center justify-center gap-2 rounded-xl border-2 border-red-600 bg-red-600 py-3.5 text-xs font-black uppercase tracking-wider text-white transition hover:bg-red-700 disabled:opacity-50"
                          >
                            {infiniteIdx + 1 >= infiniteQueue.length && queuingTwin ? (
                              'Forging Twin Problem...'
                            ) : infiniteIdx + 1 < infiniteQueue.length ? (
                              'Next Question (Enter) →'
                            ) : (
                              <>
                                <InfinityIcon className="h-4 w-4" />
                                Generate 8 More Questions →
                              </>
                            )}
                          </button>

                          <button
                            type="button"
                            disabled={replacingQuestion}
                            onClick={handleFlagAndReplaceInfiniteQuestion}
                            title="Discard a flawed or hallucinated question and swap in a new one"
                            className="inline-flex items-center justify-center gap-1.5 rounded-xl border-2 border-neutral-900 bg-white px-4 py-3.5 text-xs font-black uppercase tracking-wider text-neutral-800 transition hover:bg-neutral-100 disabled:opacity-50"
                          >
                            {replacingQuestion ? (
                              <>
                                <Loader2 className="h-3.5 w-3.5 animate-spin text-red-600" />
                                Replacing...
                              </>
                            ) : (
                              <>
                                <Flag className="h-3.5 w-3.5 text-red-600" />
                                Flag / Replace
                              </>
                            )}
                          </button>
                        </>
                      )}
                    </div>
                  </>
                )
              )}
            </div>
          )}

          {/* PHASE D: FEYNMAN GOLD MASTERY SYNTHESIS CHALLENGE */}
          {phase === 'gold' && (
            <div className="space-y-5 rounded-2xl border-2 border-amber-500 bg-white p-6 shadow-md transition-all duration-300 sm:p-8">
              <div className="flex items-center gap-2 text-xs font-black uppercase tracking-wider text-amber-800">
                <Award className="h-5 w-5 text-amber-600" />
                Feynman Stress-Test • Gold Tile Mastery
              </div>
              <h2 className="text-2xl font-black tracking-tight text-neutral-950">
                Turn This Tile Gold
              </h2>
              <p className="text-sm text-neutral-700">
                You cleared all {effectiveTotalLevels} rounds. Explain <strong>why</strong> this
                mechanism works in plain English—and what breaks when a key assumption fails—from
                pure memory.
              </p>

              <div className="rounded-xl border-2 border-neutral-900 bg-amber-50/50 p-4">
                <div className="mb-1 text-[11px] font-black uppercase tracking-wider text-red-600">
                  Mastery Synthesis Prompt
                </div>
                <FormattedText content={block.largeHurdle?.scenarioPrompt || ''} />
              </div>

              <textarea
                rows={6}
                value={masteryResponse}
                onChange={(e) => setMasteryResponse(e.target.value)}
                placeholder="Explain the intuition in plain English, show the formal mechanics, and identify what breaks at the edge cases..."
                className="w-full rounded-xl border-2 border-neutral-300 bg-white p-4 text-sm transition focus:border-amber-600 focus:outline-none"
              />

              <button
                type="button"
                onClick={handleGoldSubmit}
                disabled={gradingGold || masteryResponse.trim().length < 15}
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl border-2 border-amber-600 bg-amber-400 py-4 text-xs font-black uppercase tracking-wider text-amber-950 shadow-sm transition hover:-translate-y-0.5 hover:bg-amber-300 disabled:opacity-40"
              >
                <Sparkles className="h-4 w-4" />
                {gradingGold ? 'Verifying Intuition & Zero Gaps...' : 'Claim Gold Tile'}
              </button>

              {goldResult && (
                <div
                  className={`rounded-xl border-2 p-5 text-xs ${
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
        <aside className="min-w-0 lg:col-span-5">
          <div className="sticky top-24 rounded-2xl border-2 border-neutral-900 bg-white p-5 shadow-md">
            <div className="mb-4 flex items-center justify-between border-b-2 border-neutral-200 pb-3">
              <div className="flex items-center gap-2 text-xs font-black uppercase tracking-wider text-neutral-900">
                <BookMarked className="h-4 w-4 text-red-600" />
                Concept Reference Sheet
              </div>
              {isReferenceAllowed ? (
                <span className="inline-flex items-center gap-1 rounded-full border border-emerald-600 bg-emerald-50 px-2.5 py-0.5 text-[10px] font-black uppercase text-emerald-800">
                  <Eye className="h-3 w-3" /> Open (Lv 1
                  {openReferenceMaxLevel > 1 ? '–2' : ''})
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 rounded-full border border-red-600 bg-red-50 px-2.5 py-0.5 text-[10px] font-black uppercase text-red-700">
                  <EyeOff className="h-3 w-3" /> Locked (Lv {openReferenceMaxLevel + 1}+)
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
                          className="rounded-r-lg border-l-2 border-red-600 bg-neutral-50 px-3 py-2 font-semibold text-neutral-900"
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
                          <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-neutral-900" />
                          <span className="min-w-0 flex-1 break-words">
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
                          className="rounded-lg border border-amber-300 bg-amber-50/70 px-3 py-2 text-neutral-800"
                        >
                          <FormattedText content={trap} />
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            ) : (
              <div className="relative overflow-hidden py-8 text-center">
                <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-xl border-2 border-neutral-900 bg-neutral-100 text-red-600">
                  <Lock className="h-6 w-6" />
                </div>
                <h3 className="text-sm font-black uppercase tracking-tight text-neutral-900">
                  Zero-Hint Closed-Book Recall
                </h3>
                <p className="mt-1.5 px-2 text-xs leading-relaxed text-neutral-600">
                  The Reference Sheet is locked during{' '}
                  <strong>
                    Levels {openReferenceMaxLevel + 1}–{effectiveTotalLevels}
                  </strong>
                  , <strong>Infinite Practice</strong>, and <strong>Gold Mastery</strong> so
                  you retrieve from pure memory.
                </p>
                <p className="mt-3 text-[11px] font-bold text-red-600">
                  Tip: Click Level 1 in the top bar anytime to review the inductive anchor and
                  reference sheet.
                </p>
              </div>
            )}
          </div>
        </aside>
      </div>
    </main>
  );
}
