'use client';

import { useState } from 'react';
import { motion } from 'framer-motion';
import ReactMarkdown from 'react-markdown';
import {
  Cloud,
  CheckCircle2,
  ShieldAlert,
  Sparkles,
  Lock,
  User,
  Flame,
} from 'lucide-react';
import { completeSmallHurdle, evaluateLargeHurdle } from '@/app/actions/hurdles';
import type { SmallHurdleData, LargeHurdleData } from '@/db/schema';

export type BlockItem = {
  id: number;
  courseId: number;
  slug: string;
  title: string;
  gridX: number;
  gridY: number;
  lessonMarkdown: string;
  smallHurdle: SmallHurdleData;
  largeHurdle: LargeHurdleData;
  status: string;
  masteryScore: number;
  lastFeedback: string | null;
};

export default function KnowledgeLandscape({
  courseId,
  initialBlocks,
}: {
  courseId: number;
  initialBlocks: BlockItem[];
}) {
  // Default character position to the first revealed/cleared block or (0,0)
  const startingBlock =
    initialBlocks.find((b) => b.status === 'revealed') ||
    initialBlocks.find((b) => b.gridX === 0 && b.gridY === 0) ||
    initialBlocks[0];

  const [selectedId, setSelectedId] = useState<number>(startingBlock.id);
  const [activeTab, setActiveTab] = useState<'learn' | 'small' | 'large'>('learn');

  // Small Hurdle state
  const [answers, setAnswers] = useState<Record<number, number>>({});
  const [smallError, setSmallError] = useState<string | null>(null);
  const [submittingSmall, setSubmittingSmall] = useState(false);

  // Large Hurdle state
  const [masteryText, setMasteryText] = useState('');
  const [evaluatingLarge, setEvaluatingLarge] = useState(false);
  const [evalResult, setEvalResult] = useState<{
    passed: boolean;
    score: number;
    feedback: string;
    missingGaps: string[];
  } | null>(null);

  const activeBlock =
    initialBlocks.find((b) => b.id === selectedId) || startingBlock;

  // Compute bounding box for the 2D square tile grid (with 1-tile cloud border)
  const xs = initialBlocks.map((b) => b.gridX);
  const ys = initialBlocks.map((b) => b.gridY);
  const minX = Math.min(...xs) - 1;
  const maxX = Math.max(...xs) + 1;
  const minY = Math.min(...ys) - 1;
  const maxY = Math.max(...ys) + 1;

  const cols = maxX - minX + 1;
  const rows = maxY - minY + 1;

  function handleSelectTile(block: BlockItem) {
    if (block.status === 'clouded') return;
    setSelectedId(block.id);
    setActiveTab('learn');
    setAnswers({});
    setSmallError(null);
    setMasteryText('');
    setEvalResult(null);
  }

  async function handleSmallSubmit() {
    const qs = activeBlock.smallHurdle.questions;
    const allCorrect = qs.every((q, idx) => answers[idx] === q.correctIndex);

    if (!allCorrect) {
      setSmallError('One or more answers are incorrect. Review the block notes and retry.');
      return;
    }

    setSmallError(null);
    setSubmittingSmall(true);
    try {
      await completeSmallHurdle(courseId, activeBlock.id);
      setActiveTab('large');
    } finally {
      setSubmittingSmall(false);
    }
  }

  async function handleLargeSubmit() {
    if (masteryText.trim().length < 15) return;
    setEvaluatingLarge(true);
    try {
      const res = await evaluateLargeHurdle(courseId, activeBlock.id, masteryText);
      setEvalResult(res);
    } finally {
      setEvaluatingLarge(false);
    }
  }

  const masteredCount = initialBlocks.filter((b) => b.status === 'mastered').length;

  return (
    <div className="grid min-h-[calc(100vh-66px)] lg:grid-cols-12">
      {/* LEFT: 2D Knowledge Landscape Grid */}
      <div className="flex flex-col justify-between border-b-2 border-neutral-200 bg-neutral-50 p-6 lg:col-span-7 lg:border-b-0 lg:border-r-2">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-4 text-xs font-bold uppercase tracking-wider">
            <span className="flex items-center gap-1.5">
              <span className="inline-block h-3.5 w-3.5 border-2 border-red-600 bg-white" />
              Unlocked
            </span>
            <span className="flex items-center gap-1.5">
              <span className="inline-block h-3.5 w-3.5 border-2 border-red-600 bg-red-100" />
              Clouds Cleared
            </span>
            <span className="flex items-center gap-1.5">
              <span className="inline-block h-3.5 w-3.5 bg-red-600" />
              Mastered ({masteredCount}/{initialBlocks.length})
            </span>
          </div>
        </div>

        {/* Square Tile Map */}
        <div className="my-auto flex items-center justify-center overflow-auto py-4">
          <div
            className="grid gap-2"
            style={{
              gridTemplateColumns: `repeat(${cols}, minmax(88px, 108px))`,
            }}
          >
            {Array.from({ length: rows }).map((_, rIdx) => {
              const y = minY + rIdx;
              return Array.from({ length: cols }).map((__, cIdx) => {
                const x = minX + cIdx;
                const block = initialBlocks.find(
                  (b) => b.gridX === x && b.gridY === y
                );

                // Empty fog space outside concept blocks
                if (!block) {
                  return (
                    <div
                      key={`${x},${y}`}
                      className="flex aspect-square items-center justify-center border border-neutral-200 bg-neutral-100/80 text-neutral-300"
                    >
                      <Cloud className="h-6 w-6" />
                    </div>
                  );
                }

                const isClouded = block.status === 'clouded';
                const isMastered = block.status === 'mastered';
                const isSmallCleared = block.status === 'small_cleared';
                const isSelected = block.id === activeBlock.id;

                if (isClouded) {
                  return (
                    <div
                      key={block.id}
                      title="Clear adjacent block's Small Hurdle to lift these clouds"
                      className="relative flex aspect-square flex-col items-center justify-center border-2 border-neutral-300 bg-neutral-200/90 p-2 text-neutral-500 select-none"
                    >
                      <Cloud className="h-7 w-7 fill-white text-neutral-400" />
                      <span className="mt-1 text-[10px] font-bold uppercase tracking-wider">
                        Clouded
                      </span>
                    </div>
                  );
                }

                return (
                  <button
                    key={block.id}
                    onClick={() => handleSelectTile(block)}
                    className={`relative flex aspect-square flex-col justify-between border-2 p-2.5 text-left transition ${
                      isMastered
                        ? 'border-red-700 bg-red-600 text-white'
                        : isSmallCleared
                        ? 'border-red-600 bg-red-50 text-neutral-900'
                        : 'border-neutral-900 bg-white text-neutral-900 hover:border-red-600'
                    } ${isSelected ? 'ring-4 ring-red-600/30' : ''}`}
                  >
                    <div className="flex w-full items-center justify-between">
                      <span
                        className={`text-[10px] font-black uppercase ${
                          isMastered ? 'text-red-100' : 'text-red-600'
                        }`}
                      >
                        ({block.gridX},{block.gridY})
                      </span>
                      {isMastered && <Flame className="h-3.5 w-3.5 fill-white" />}
                    </div>

                    <span className="line-clamp-3 text-xs font-extrabold leading-tight">
                      {block.title}
                    </span>

                    {/* Animated Game Character Token */}
                    {isSelected && (
                      <motion.div
                        layoutId="sandblocks-character"
                        transition={{ type: 'spring', stiffness: 350, damping: 28 }}
                        className="absolute -top-3 -right-3 flex h-8 w-8 items-center justify-center border-2 border-neutral-950 bg-white text-red-600 shadow-[2px_2px_0px_#0a0a0a]"
                        title="Your Character"
                      >
                        <User className="h-4 w-4 stroke-[2.75]" />
                      </motion.div>
                    )}
                  </button>
                );
              });
            })}
          </div>
        </div>

        <p className="text-center text-xs font-medium text-neutral-500">
          Click any unlocked square to move your character. Pass the Small Hurdle to push back
          neighboring clouds.
        </p>
      </div>

      {/* RIGHT: Active Concept Block Study & Hurdles Panel */}
      <div className="flex flex-col bg-white p-6 lg:col-span-5 lg:p-8">
        <div className="mb-4 flex items-center justify-between border-b-2 border-neutral-900 pb-4">
          <div>
            <span className="text-xs font-black uppercase tracking-wider text-red-600">
              Block ({activeBlock.gridX}, {activeBlock.gridY}) •{' '}
              {activeBlock.status.replace('_', ' ')}
            </span>
            <h2 className="mt-0.5 text-2xl font-black tracking-tight">{activeBlock.title}</h2>
          </div>
        </div>

        {/* 3-Stage Progression Tabs */}
        <div className="mb-6 grid grid-cols-3 border-2 border-neutral-900 text-xs font-bold uppercase tracking-wider">
          <button
            onClick={() => setActiveTab('learn')}
            className={`py-2.5 text-center transition ${
              activeTab === 'learn'
                ? 'bg-red-600 text-white'
                : 'bg-white text-neutral-700 hover:bg-neutral-100'
            }`}
          >
            1. Learn
          </button>
          <button
            onClick={() => setActiveTab('small')}
            className={`border-x-2 border-neutral-900 py-2.5 text-center transition ${
              activeTab === 'small'
                ? 'bg-red-600 text-white'
                : 'bg-white text-neutral-700 hover:bg-neutral-100'
            }`}
          >
            2. Small Hurdle
          </button>
          <button
            onClick={() => setActiveTab('large')}
            className={`flex items-center justify-center gap-1 py-2.5 text-center transition ${
              activeTab === 'large'
                ? 'bg-red-600 text-white'
                : 'bg-white text-neutral-700 hover:bg-neutral-100'
            }`}
          >
            {activeBlock.status === 'revealed' && <Lock className="h-3 w-3" />}
            3. Mastery
          </button>
        </div>

        {/* TAB 1: LEARN */}
        {activeTab === 'learn' && (
          <div className="flex flex-1 flex-col justify-between space-y-6">
            <div className="prose prose-neutral max-w-none text-sm leading-relaxed">
              <ReactMarkdown>{activeBlock.lessonMarkdown}</ReactMarkdown>
            </div>
            <button
              onClick={() => setActiveTab('small')}
              className="w-full border-2 border-red-600 bg-red-600 py-3 text-xs font-bold uppercase tracking-wider text-white hover:bg-red-700"
            >
              Proceed to Small Hurdle →
            </button>
          </div>
        )}

        {/* TAB 2: SMALL HURDLE (Clears Neighboring Clouds) */}
        {activeTab === 'small' && (
          <div className="space-y-6">
            <p className="text-xs font-semibold text-neutral-600">
              Clear this checkpoint to lift the fog on adjacent blocks.
            </p>

            {activeBlock.smallHurdle.questions.map((q, qIdx) => (
              <div key={qIdx} className="space-y-2.5 border-2 border-neutral-200 p-4">
                <p className="text-sm font-bold text-neutral-900">
                  {qIdx + 1}. {q.prompt}
                </p>
                <div className="space-y-2">
                  {q.options.map((opt, optIdx) => {
                    const selected = answers[qIdx] === optIdx;
                    return (
                      <button
                        key={optIdx}
                        type="button"
                        onClick={() => setAnswers((prev) => ({ ...prev, [qIdx]: optIdx }))}
                        className={`w-full border-2 px-3.5 py-2 text-left text-xs font-semibold transition ${
                          selected
                            ? 'border-red-600 bg-red-50 text-red-700'
                            : 'border-neutral-300 bg-white hover:border-neutral-900'
                        }`}
                      >
                        {opt}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}

            {smallError && (
              <div className="border-2 border-red-600 bg-red-50 p-3 text-xs font-bold text-red-700">
                {smallError}
              </div>
            )}

            <button
              onClick={handleSmallSubmit}
              disabled={submittingSmall}
              className="w-full border-2 border-red-600 bg-red-600 py-3 text-xs font-bold uppercase tracking-wider text-white hover:bg-red-700 disabled:opacity-50"
            >
              {submittingSmall ? 'Clearing Clouds...' : 'Clear Hurdle & Unlock Neighbors'}
            </button>
          </div>
        )}

        {/* TAB 3: LARGE HURDLE (Zero-Gap Mastery) */}
        {activeTab === 'large' && (
          <div className="space-y-5">
            {activeBlock.status === 'revealed' ? (
              <div className="border-2 border-neutral-300 bg-neutral-50 p-6 text-center">
                <Lock className="mx-auto mb-2 h-6 w-6 text-red-600" />
                <p className="text-sm font-bold">Pass the Small Hurdle First</p>
                <p className="mt-1 text-xs text-neutral-600">
                  Complete Step 2 to unlock the applied Mastery challenge.
                </p>
              </div>
            ) : (
              <>
                <div className="border-2 border-red-600 bg-red-50/60 p-4">
                  <div className="mb-1 text-[11px] font-black uppercase tracking-wider text-red-600">
                    Applied Mastery Scenario
                  </div>
                  <p className="text-sm font-semibold text-neutral-900">
                    {activeBlock.largeHurdle.scenarioPrompt}
                  </p>
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-neutral-700">
                    Your Complete Solution (Zero Knowledge Gaps)
                  </label>
                  <textarea
                    rows={7}
                    value={masteryText}
                    onChange={(e) => setMasteryText(e.target.value)}
                    placeholder="Demonstrate full command of every mechanism, edge case, and application..."
                    className="w-full border-2 border-neutral-300 p-3 text-sm focus:border-red-600 focus:outline-none"
                  />
                </div>

                <button
                  onClick={handleLargeSubmit}
                  disabled={evaluatingLarge || masteryText.trim().length < 15}
                  className="inline-flex w-full items-center justify-center gap-2 border-2 border-red-600 bg-red-600 py-3 text-xs font-bold uppercase tracking-wider text-white hover:bg-red-700 disabled:opacity-50"
                >
                  <Sparkles className="h-4 w-4" />
                  {evaluatingLarge ? 'Groq Checking for Gaps...' : 'Verify Complete Mastery'}
                </button>

                {evalResult && (
                  <div
                    className={`border-2 p-4 text-xs ${
                      evalResult.passed
                        ? 'border-red-600 bg-red-600 text-white'
                        : 'border-neutral-900 bg-neutral-50 text-neutral-900'
                    }`}
                  >
                    <div className="mb-1.5 flex items-center gap-2 font-black uppercase tracking-wider">
                      {evalResult.passed ? (
                        <>
                          <CheckCircle2 className="h-4 w-4" />
                          Block Mastered ({evalResult.score}%)
                        </>
                      ) : (
                        <>
                          <ShieldAlert className="h-4 w-4 text-red-600" />
                          Knowledge Gaps Detected ({evalResult.score}%)
                        </>
                      )}
                    </div>
                    <p className="leading-relaxed">{evalResult.feedback}</p>
                    {!evalResult.passed && evalResult.missingGaps?.length > 0 && (
                      <ul className="mt-2 list-disc space-y-1 pl-4 font-semibold text-red-700">
                        {evalResult.missingGaps.map((gap, i) => (
                          <li key={i}>{gap}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
