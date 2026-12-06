'use client';

import { useState } from 'react';
import Link from 'next/link';
import {
  Award,
  BookOpen,
  CheckCircle2,
  ZoomIn,
  ZoomOut,
  Compass,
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

type CharacterId = 'knight' | 'fox' | 'owl' | 'flame';

const CHARACTERS: { id: CharacterId; label: string }[] = [
  { id: 'knight', label: 'Crimson Knight' },
  { id: 'fox', label: 'Red Fox' },
  { id: 'owl', label: 'Scholar Owl' },
  { id: 'flame', label: 'Torchbearer' },
];

/** Multi-puff illustrated cloud graphic covering locked tiles */
function GraphicCloudTile({
  variant = 0,
  isBorderFog = false,
}: {
  variant?: number;
  isBorderFog?: boolean;
}) {
  const delayClass =
    variant % 3 === 0
      ? '[animation-delay:0s]'
      : variant % 3 === 1
      ? '[animation-delay:1.4s]'
      : '[animation-delay:2.7s]';

  return (
    <div
      className={`relative flex aspect-square items-center justify-center overflow-hidden select-none ${
        isBorderFog
          ? 'border border-neutral-200/70 bg-neutral-100/80'
          : 'border-2 border-neutral-300 bg-gradient-to-b from-neutral-100 to-neutral-200/90 shadow-inner'
      }`}
    >
      {/* Subtle grid texture underneath the fog */}
      <div className="pointer-events-none absolute inset-0 opacity-25 [background-image:radial-gradient(#a3a3a3_1px,transparent_1px)] [background-size:8px_8px]" />

      {/* Layered SVG Cloud Bank */}
      <svg
        viewBox="0 0 120 100"
        className={`animate-cloud-drift ${delayClass} ${
          isBorderFog ? 'h-[82%] w-[82%] opacity-60' : 'h-[94%] w-[94%] drop-shadow-[0_3px_3px_rgba(0,0,0,0.14)]'
        }`}
        aria-hidden="true"
      >
        {/* Back shadow puff */}
        <path
          d="M24 76h72c11 0 19-8 19-18 0-9-7-17-16-18-3-14-15-24-30-24-12 0-22 7-27 17-3-1-6-2-9-2-11 0-20 9-20 20 0 2 0 4 1 6-6 2-10 8-10 14 0 8 7 15 16 15z"
          fill="#e5e5e5"
        />
        {/* Crisp white foreground cloud */}
        <path
          d="M22 71h74c10 0 18-7 18-17 0-9-6-16-15-17-3-13-14-23-28-23-11 0-21 6-26 16-3-1-6-2-9-2-10 0-19 8-19 19 0 2 0 4 1 5-6 2-10 7-10 13 0 8 6 14 14 14z"
          fill="#ffffff"
          stroke="#d4d4d4"
          strokeWidth="2.5"
        />
        {/* Subtle crimson rim highlight on playable clouded tiles */}
        {!isBorderFog && (
          <path
            d="M34 32c5-9 14-14 25-14 12 0 22 8 25 19"
            fill="none"
            stroke="#fecaca"
            strokeWidth="2.5"
            strokeLinecap="round"
          />
        )}
      </svg>
    </div>
  );
}

/** Custom Red-and-White Character Sprite rendered on the active tile */
function BoardCharacter({ type }: { type: CharacterId }) {
  return (
    <div
      className="animate-character-bob pointer-events-none absolute -top-4 left-1/2 z-20 -translate-x-1/2 drop-shadow-[0_4px_4px_rgba(0,0,0,0.3)]"
      title="Your Explorer"
    >
      <svg viewBox="0 0 64 64" className="h-11 w-11">
        {/* Ground shadow */}
        <ellipse cx="32" cy="59" rx="14" ry="4" fill="rgba(10,10,10,0.35)" />

        {type === 'knight' && (
          <>
            {/* Flowing crimson cape */}
            <path d="M18 34 L10 52 L26 48 Z" fill="#dc2626" stroke="#0a0a0a" strokeWidth="2.5" />
            {/* White armor body */}
            <rect x="20" y="30" width="24" height="22" rx="5" fill="#ffffff" stroke="#0a0a0a" strokeWidth="2.5" />
            {/* Red chest emblem */}
            <path d="M32 35 L36 41 L32 47 L28 41 Z" fill="#dc2626" />
            {/* Helmet */}
            <circle cx="32" cy="21" r="13" fill="#ffffff" stroke="#0a0a0a" strokeWidth="2.5" />
            {/* Red plume */}
            <path d="M30 8 C34 2, 46 4, 44 12 C39 11, 34 11, 30 8 Z" fill="#dc2626" stroke="#0a0a0a" strokeWidth="2" />
            {/* Crimson visor */}
            <rect x="23" y="18" width="18" height="6" rx="2" fill="#dc2626" stroke="#0a0a0a" strokeWidth="2" />
          </>
        )}

        {type === 'fox' && (
          <>
            {/* Ears */}
            <polygon points="18,22 15,7 27,15" fill="#dc2626" stroke="#0a0a0a" strokeWidth="2.5" />
            <polygon points="46,22 49,7 37,15" fill="#dc2626" stroke="#0a0a0a" strokeWidth="2.5" />
            {/* Body */}
            <rect x="21" y="32" width="22" height="20" rx="6" fill="#dc2626" stroke="#0a0a0a" strokeWidth="2.5" />
            <path d="M26 34 L38 34 L32 48 Z" fill="#ffffff" />
            {/* Head */}
            <circle cx="32" cy="23" r="12" fill="#dc2626" stroke="#0a0a0a" strokeWidth="2.5" />
            {/* White cheeks */}
            <path d="M20 24 Q26 32 32 32 Q38 32 44 24 Q38 25 32 23 Q26 25 20 24 Z" fill="#ffffff" />
            {/* Eyes & nose */}
            <circle cx="27" cy="21" r="2" fill="#0a0a0a" />
            <circle cx="37" cy="21" r="2" fill="#0a0a0a" />
            <circle cx="32" cy="26" r="2.2" fill="#0a0a0a" />
          </>
        )}

        {type === 'owl' && (
          <>
            {/* Body */}
            <rect x="19" y="26" width="26" height="26" rx="11" fill="#ffffff" stroke="#0a0a0a" strokeWidth="2.5" />
            {/* Crimson wings */}
            <path d="M19 30 C13 35, 13 45, 19 49 Z" fill="#dc2626" stroke="#0a0a0a" strokeWidth="2" />
            <path d="M45 30 C51 35, 51 45, 45 49 Z" fill="#dc2626" stroke="#0a0a0a" strokeWidth="2" />
            {/* Red mask */}
            <circle cx="26" cy="21" r="7" fill="#dc2626" stroke="#0a0a0a" strokeWidth="2" />
            <circle cx="38" cy="21" r="7" fill="#dc2626" stroke="#0a0a0a" strokeWidth="2" />
            <circle cx="26" cy="21" r="3" fill="#ffffff" />
            <circle cx="38" cy="21" r="3" fill="#ffffff" />
            <circle cx="26" cy="21" r="1.5" fill="#0a0a0a" />
            <circle cx="38" cy="21" r="1.5" fill="#0a0a0a" />
            {/* Beak */}
            <polygon points="30,25 34,25 32,30" fill="#f59e0b" stroke="#0a0a0a" strokeWidth="1.5" />
          </>
        )}

        {type === 'flame' && (
          <>
            {/* Outer crimson flame */}
            <path
              d="M32 6 C44 19, 49 30, 46 42 C44 50, 38 54, 32 54 C26 54, 20 50, 18 42 C15 30, 20 19, 32 6 Z"
              fill="#dc2626"
              stroke="#0a0a0a"
              strokeWidth="2.5"
            />
            {/* Inner white core */}
            <path
              d="M32 22 C38 30, 40 37, 38 44 C37 49, 34 51, 32 51 C30 51, 27 49, 26 44 C24 37, 26 30, 32 22 Z"
              fill="#ffffff"
            />
            {/* Eyes */}
            <circle cx="29" cy="40" r="2" fill="#0a0a0a" />
            <circle cx="35" cy="40" r="2" fill="#0a0a0a" />
          </>
        )}
      </svg>
    </div>
  );
}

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
  const [tileSize, setTileSize] = useState<number>(92);
  const [character, setCharacter] = useState<CharacterId>('knight');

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
      {/* LEFT: Immersive 2D Knowledge Landscape */}
      <div className="flex flex-col justify-between border-b-2 border-neutral-200 bg-neutral-100 p-5 lg:col-span-8 lg:border-b-0 lg:border-r-2">
        {/* Legend + Avatar & Zoom Toolbar */}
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

          <div className="flex flex-wrap items-center gap-2">
            {/* Character Switcher */}
            <div className="flex items-center gap-1.5 border-2 border-neutral-900 bg-white px-2.5 py-1 text-xs font-bold">
              <Compass className="h-3.5 w-3.5 text-red-600" />
              <select
                value={character}
                onChange={(e) => setCharacter(e.target.value as CharacterId)}
                aria-label="Choose Board Character"
                className="bg-transparent font-extrabold text-neutral-900 focus:outline-none"
              >
                {CHARACTERS.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>

            {/* Map Zoom Controls */}
            <div className="flex items-center gap-1 border-2 border-neutral-900 bg-white p-0.5">
              <button
                type="button"
                onClick={() => setTileSize((s) => Math.max(64, s - 14))}
                className="p-1.5 hover:bg-neutral-100"
                title="Zoom Out"
              >
                <ZoomOut className="h-3.5 w-3.5" />
              </button>
              <span className="px-2 text-[11px] font-black">{tileSize}px</span>
              <button
                type="button"
                onClick={() => setTileSize((s) => Math.min(126, s + 14))}
                className="p-1.5 hover:bg-neutral-100"
                title="Zoom In"
              >
                <ZoomIn className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>

        {/* Scrollable Square Tile World */}
        <div className="my-auto max-h-[73vh] overflow-auto border-2 border-neutral-300 bg-neutral-200/60 p-8 shadow-inner">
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

                // Outer perimeter fog clouds
                if (!block) {
                  return (
                    <GraphicCloudTile
                      key={`${x},${y}`}
                      variant={Math.abs(x + y)}
                      isBorderFog
                    />
                  );
                }

                const isClouded = block.status === 'clouded';
                const isGold = isGoldStatus(block.status);
                const isCleared = isClearedStatus(block.status);
                const isSelected = block.id === activeBlock.id;

                // Unexplored concept tile covered by graphic cloud bank
                if (isClouded) {
                  return (
                    <div
                      key={block.id}
                      title="Prove understanding on an adjacent block to part these clouds"
                    >
                      <GraphicCloudTile variant={block.id} />
                    </div>
                  );
                }

                return (
                  <button
                    key={block.id}
                    type="button"
                    onClick={() => setSelectedId(block.id)}
                    className={`relative flex aspect-square flex-col justify-between border-2 p-2 text-left transition-all duration-200 ${
                      isGold
                        ? 'border-amber-600 bg-gradient-to-br from-amber-300 via-amber-400 to-amber-500 text-neutral-950 shadow-[inset_0_0_0_2px_#fef3c7]'
                        : isCleared
                        ? 'border-red-600 bg-red-50 text-neutral-900 shadow-[0_2px_0_#dc2626]'
                        : 'border-neutral-900 bg-white text-neutral-900 shadow-[0_2px_0_#0a0a0a] hover:-translate-y-0.5 hover:border-red-600'
                    } ${isSelected ? 'z-10 scale-[1.06] ring-4 ring-red-600/40' : ''}`}
                  >
                    <div className="flex w-full items-center justify-between">
                      <span
                        className={`text-[9px] font-black uppercase ${
                          isGold ? 'text-amber-950' : 'text-red-600'
                        }`}
                      >
                        {block.gridX},{block.gridY}
                      </span>
                      {isGold && <Award className="h-3.5 w-3.5 text-amber-950" />}
                    </div>

                    <span className="line-clamp-3 text-[11px] font-extrabold leading-tight">
                      {block.title}
                    </span>

                    {/* Standing Character Token */}
                    {isSelected && <BoardCharacter type={character} />}
                  </button>
                );
              });
            })}
          </div>
        </div>

        <p className="mt-3 text-center text-xs font-medium text-neutral-600">
          Click any revealed tile to move your character across the board, then click{' '}
          <strong className="text-neutral-900">Learn Block</strong> to part surrounding clouds.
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
              <span>Parts clouds on adjacent tiles</span>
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
