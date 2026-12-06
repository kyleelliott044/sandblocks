'use client';

import { useState } from 'react';
import Link from 'next/link';
import {
  Cloud,
  User,
  Award,
  BookOpen,
  CheckCircle2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import FormattedText from '@/components/FormattedText';

export type GridBlockItem = {
  id: number;
  courseId: number;
  slug: string;
  title: string;
  conceptScope: string;
  gridX: number;
  gridY: number;
  status: string;
  masteryScore: number;
};

export default function KnowledgeLandscape({
  courseId,
  initialBlocks,
}: {
  courseId: number;
  initialBlocks: GridBlockItem[];
}) {
  const startingBlock =
    initialBlocks.find((b) => b.status === 'revealed') ||
    initialBlocks.find((b) => b.gridX === 0 && b.gridY === 0) ||
    initialBlocks[0];

  const [selectedId, setSelectedId] = useState<number>(startingBlock?.id ?? 0);
  const [tileSize, setTileSize] = useState<number>(88);

  if (!initialBlocks || initialBlocks.length === 0) {
    return (
      <div className="p-8 text-center text-sm font-semibold text-neutral-600">
        No blocks found for this course.
      </div>
    );
  }

  const activeBlock =
    initialBlocks.find((b) => b.id === selectedId) || startingBlock;

  const xs = initialBlocks.map((b) => b.gridX);
  const ys = initialBlocks.map((b) => b.gridY);
  const minX = Math.min(...xs) - 1;
  const maxX = Math.max(...xs) + 1;
  const minY = Math.min(...ys) - 1;
  const maxY = Math.max(...ys) + 1;

  const cols = maxX - minX + 1;
  const rows = maxY - minY + 1;

  const isGoldStatus = (s: string) => s === 'gold' || s === 'mastered';
  const isClearedStatus = (s: string) => s === 'cleared' || s === 'small_cleared';

  const goldCount = initialBlocks.filter((b) => isGoldStatus(b.status)).length;
  const clearedCount = initialBlocks.filter(
    (b) => isClearedStatus(b.status) || isGoldStatus(b.status)
  ).length;

  return (
    <div className="grid min-h-[calc(100vh-66px)] lg:grid-cols-12">
      {/* LEFT: Zoomable 2D Knowledge Landscape */}
      <div className="flex flex-col justify-between border-b-2 border-neutral-200 bg-neutral-50 p-5 lg:col-span-8 lg:border-b-0 lg:border-r-2">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-4 text-xs font-bold uppercase tracking-wider">
            <span className="flex items-center gap-1.5">
              <span className="inline-block h-3.5 w-3.5 border-2 border-neutral-900 bg-white" />
              Revealed
            </span>
            <span className="flex items-center gap-1.5">
              <span className="inline-block h-3.5 w-3.5 border-2 border-red-600 bg-red-100" />
              Unlocked ({clearedCount}/{initialBlocks.length})
            </span>
            <span className="flex items-center gap-1.5">
              <span className="inline-block h-3.5 w-3.5 border-2 border-amber-600 bg-amber-400" />
              Gold ({goldCount}/{initialBlocks.length})
            </span>
          </div>

          {/* Map Zoom Controls */}
          <div className="flex items-center gap-1 border-2 border-neutral-900 bg-white p-0.5">
            <button
              type="button"
              onClick={() => setTileSize((s) => Math.max(58, s - 14))}
              className="p-1.5 hover:bg-neutral-100"
              title="Zoom Out"
            >
              <ZoomOut className="h-3.5 w-3.5" />
            </button>
            <span className="px-2 text-[11px] font-black">{tileSize}px</span>
            <button
              type="button"
              onClick={() => setTileSize((s) => Math.min(120, s + 14))}
              className="p-1.5 hover:bg-neutral-100"
              title="Zoom In"
            >
              <ZoomIn className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Scrollable Square Tile Canvas */}
        <div className="my-auto max-h-[72vh] overflow-auto border-2 border-neutral-200 bg-white p-6">
          <div
            className="mx-auto grid w-max gap-1.5"
            style={{
              gridTemplateColumns: `repeat(${cols}, ${tileSize}px)`,
            }}
          >
            {Array.from({ length: rows }).map((_, rIdx) => {
              const y = minY + rIdx;
              return Array.from({ length: cols }).map((__, cIdx) => {
                const x = minX + cIdx;
                const block = initialBlocks.find(
                  (b) => b.gridX === x && b.gridY === y
                );

                if (!block) {
                  return (
                    <div
                      key={`${x},${y}`}
                      className="flex aspect-square items-center justify-center border border-neutral-200/70 bg-neutral-100/70 text-neutral-300"
                    >
                      <Cloud className="h-4 w-4" />
                    </div>
                  );
                }

                const isClouded = block.status === 'clouded';
                const isGold = isGoldStatus(block.status);
                const isCleared = isClearedStatus(block.status);
                const isSelected = block.id === activeBlock.id;

                if (isClouded) {
                  return (
                    <div
                      key={block.id}
                      title="Prove understanding on an adjacent block to lift these clouds"
                      className="flex aspect-square flex-col items-center justify-center border-2 border-neutral-300 bg-neutral-200/90 p-1 text-neutral-500 select-none"
                    >
                      <Cloud className="h-5 w-5 fill-white text-neutral-400" />
                    </div>
                  );
                }

                return (
                  <button
                    key={block.id}
                    type="button"
                    onClick={() => setSelectedId(block.id)}
                    className={`relative flex aspect-square flex-col justify-between border-2 p-1.5 text-left transition-all ${
                      isGold
                        ? 'border-amber-600 bg-amber-400 text-neutral-950 shadow-[inset_0_0_0_2px_#fef3c7]'
                        : isCleared
                        ? 'border-red-600 bg-red-50 text-neutral-900'
                        : 'border-neutral-900 bg-white text-neutral-900 hover:border-red-600'
                    } ${isSelected ? 'z-10 scale-105 ring-4 ring-red-600/35' : ''}`}
                  >
                    <div className="flex w-full items-center justify-between">
                      <span
                        className={`text-[9px] font-black uppercase ${
                          isGold ? 'text-amber-900' : 'text-red-600'
                        }`}
                      >
                        {block.gridX},{block.gridY}
                      </span>
                      {isGold && <Award className="h-3.5 w-3.5 text-amber-950" />}
                    </div>

                    <span className="line-clamp-3 text-[11px] font-extrabold leading-tight">
                      {block.title}
                    </span>

                    {isSelected && (
                      <div
                        className="absolute -top-2.5 -right-2.5 flex h-7 w-7 items-center justify-center border-2 border-neutral-950 bg-white text-red-600 shadow-[2px_2px_0px_#0a0a0a]"
                        title="Your Character"
                      >
                        <User className="h-3.5 w-3.5 stroke-[2.75]" />
                      </div>
                    )}
                  </button>
                );
              });
            })}
          </div>
        </div>

        <p className="mt-3 text-center text-xs font-medium text-neutral-500">
          Click any unlocked square to move your character, then click{' '}
          <strong className="text-neutral-900">Learn Block</strong> to study and unlock neighbors.
        </p>
      </div>

      {/* RIGHT: Active Block Inspector & Launch Study Page */}
      <div className="flex flex-col justify-between bg-white p-6 lg:col-span-4 lg:p-8">
        <div className="space-y-5">
          <div className="border-b-2 border-neutral-900 pb-4">
            <div className="flex items-center gap-2">
              <span className="text-xs font-black uppercase tracking-wider text-red-600">
                Tile ({activeBlock.gridX}, {activeBlock.gridY})
              </span>
              {isGoldStatus(activeBlock.status) && (
                <span className="inline-flex items-center gap-1 border border-amber-600 bg-amber-300 px-2 py-0.5 text-[10px] font-black uppercase text-amber-950">
                  <Award className="h-3 w-3" /> Gold Mastered
                </span>
              )}
              {isClearedStatus(activeBlock.status) && (
                <span className="inline-flex items-center gap-1 border border-red-600 bg-red-50 px-2 py-0.5 text-[10px] font-black uppercase text-red-700">
                  <CheckCircle2 className="h-3 w-3" /> Neighbors Unlocked
                </span>
              )}
            </div>
            <h2 className="mt-1.5 text-2xl font-black tracking-tight">{activeBlock.title}</h2>
          </div>

          <div className="border-2 border-neutral-200 bg-neutral-50 p-4">
            <div className="mb-1 text-[11px] font-black uppercase tracking-wider text-neutral-500">
              Concept Scope
            </div>
            <FormattedText content={activeBlock.conceptScope || activeBlock.title} />
          </div>

          <div className="space-y-2 text-xs text-neutral-600">
            <div className="flex items-center justify-between border-b border-neutral-200 py-2">
              <span className="font-bold text-neutral-800">Step 1: Study &amp; Examples</span>
              <span>Lesson + Explained Simply</span>
            </div>
            <div className="flex items-center justify-between border-b border-neutral-200 py-2">
              <span className="font-bold text-neutral-800">Step 2: Prove Understanding</span>
              <span>Unlocks adjacent clouded tiles</span>
            </div>
            <div className="flex items-center justify-between py-2">
              <span className="font-bold text-amber-700">Step 3: Gold Mastery</span>
              <span>Turns this tile gold</span>
            </div>
          </div>
        </div>

        <Link
          href={`/course/${courseId}/block/${activeBlock.id}`}
          className="mt-6 flex w-full items-center justify-center gap-2 border-2 border-red-600 bg-red-600 py-4 text-sm font-black uppercase tracking-wider text-white shadow-[4px_4px_0px_#0a0a0a] transition hover:-translate-y-0.5 hover:bg-red-700"
        >
          <BookOpen className="h-4 w-4" />
          Learn Block →
        </Link>
      </div>
    </div>
  );
}
