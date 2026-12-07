'use client';

import { useState, useRef, useEffect, useCallback } from 'react';
import {
  Award,
  BookOpen,
  CheckCircle2,
  ZoomIn,
  ZoomOut,
  Compass,
  Trash2,
  Infinity as InfinityIcon,
  Shield,
  Waves,
  Crosshair,
} from 'lucide-react';
import FormattedText from '@/components/FormattedText';
import { deleteCourse } from '@/app/actions/deleteCourse';

export type GridBlockItem = {
  id: number;
  courseId: number;
  slug: string;
  title: string;
  conceptScope: string;
  tileType?: 'standard' | 'bridge';
  gridX: number;
  gridY: number;
  currentLevel?: number;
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

const FOCUS_ZOOM_SIZE = 124;

/** Custom Red-and-White Character Sprite rendered on the active tile */
function BoardCharacter({ type }: { type: CharacterId }) {
  return (
    <div
      className="animate-character-bob pointer-events-none absolute -top-5 left-1/2 z-30 -translate-x-1/2 drop-shadow-[0_6px_6px_rgba(0,0,0,0.35)]"
      title="Your Explorer"
    >
      <svg viewBox="0 0 64 64" className="h-12 w-12">
        <ellipse cx="32" cy="59" rx="14" ry="4" fill="rgba(10,10,10,0.35)" />

        {type === 'knight' && (
          <>
            <path d="M18 34 L10 52 L26 48 Z" fill="#dc2626" stroke="#0a0a0a" strokeWidth="2.5" />
            <rect x="20" y="30" width="24" height="22" rx="5" fill="#ffffff" stroke="#0a0a0a" strokeWidth="2.5" />
            <path d="M32 35 L36 41 L32 47 L28 41 Z" fill="#dc2626" />
            <circle cx="32" cy="21" r="13" fill="#ffffff" stroke="#0a0a0a" strokeWidth="2.5" />
            <path d="M30 8 C34 2, 46 4, 44 12 C39 11, 34 11, 30 8 Z" fill="#dc2626" stroke="#0a0a0a" strokeWidth="2" />
            <rect x="23" y="18" width="18" height="6" rx="2" fill="#dc2626" stroke="#0a0a0a" strokeWidth="2" />
          </>
        )}

        {type === 'fox' && (
          <>
            <polygon points="18,22 15,7 27,15" fill="#dc2626" stroke="#0a0a0a" strokeWidth="2.5" />
            <polygon points="46,22 49,7 37,15" fill="#dc2626" stroke="#0a0a0a" strokeWidth="2.5" />
            <rect x="21" y="32" width="22" height="20" rx="6" fill="#dc2626" stroke="#0a0a0a" strokeWidth="2.5" />
            <path d="M26 34 L38 34 L32 48 Z" fill="#ffffff" />
            <circle cx="32" cy="23" r="12" fill="#dc2626" stroke="#0a0a0a" strokeWidth="2.5" />
            <path d="M20 24 Q26 32 32 32 Q38 32 44 24 Q38 25 32 23 Q26 25 20 24 Z" fill="#ffffff" />
            <circle cx="27" cy="21" r="2" fill="#0a0a0a" />
            <circle cx="37" cy="21" r="2" fill="#0a0a0a" />
            <circle cx="32" cy="26" r="2.2" fill="#0a0a0a" />
          </>
        )}

        {type === 'owl' && (
          <>
            <rect x="19" y="26" width="26" height="26" rx="11" fill="#ffffff" stroke="#0a0a0a" strokeWidth="2.5" />
            <path d="M19 30 C13 35, 13 45, 19 49 Z" fill="#dc2626" stroke="#0a0a0a" strokeWidth="2" />
            <path d="M45 30 C51 35, 51 45, 45 49 Z" fill="#dc2626" stroke="#0a0a0a" strokeWidth="2" />
            <circle cx="26" cy="21" r="7" fill="#dc2626" stroke="#0a0a0a" strokeWidth="2" />
            <circle cx="38" cy="21" r="7" fill="#dc2626" stroke="#0a0a0a" strokeWidth="2" />
            <circle cx="26" cy="21" r="3" fill="#ffffff" />
            <circle cx="38" cy="21" r="3" fill="#ffffff" />
            <circle cx="26" cy="21" r="1.5" fill="#0a0a0a" />
            <circle cx="38" cy="21" r="1.5" fill="#0a0a0a" />
            <polygon points="30,25 34,25 32,30" fill="#f59e0b" stroke="#0a0a0a" strokeWidth="1.5" />
          </>
        )}

        {type === 'flame' && (
          <>
            <path
              d="M32 6 C44 19, 49 30, 46 42 C44 50, 38 54, 32 54 C26 54, 20 50, 18 42 C15 30, 20 19, 32 6 Z"
              fill="#dc2626"
              stroke="#0a0a0a"
              strokeWidth="2.5"
            />
            <path
              d="M32 22 C38 30, 40 37, 38 44 C37 49, 34 51, 32 51 C30 51, 27 49, 26 44 C24 37, 26 30, 32 22 Z"
              fill="#ffffff"
            />
            <circle cx="29" cy="40" r="2" fill="#0a0a0a" />
            <circle cx="35" cy="40" r="2" fill="#0a0a0a" />
          </>
        )}
      </svg>
    </div>
  );
}

/** Deterministic pseudo-random helper so organic cloud positions stay stable across renders */
function seededOffset(x: number, y: number, salt: number) {
  const n = Math.sin(x * 127.1 + y * 311.7 + salt * 74.7) * 43758.5453;
  return n - Math.floor(n); // 0..1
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
  const [tileSize, setTileSize] = useState<number>(106);
  const [character, setCharacter] = useState<CharacterId>('knight');
  const [deleting, setDeleting] = useState(false);

  const boardContainerRef = useRef<HTMLDivElement | null>(null);
  const boardInnerRef = useRef<HTMLDivElement | null>(null);
  const hasCenteredInitially = useRef(false);

  const activeBlock =
    initialBlocks.find((b) => b.id === selectedId) || startingBlock;

  const xs = initialBlocks.map((b) => b.gridX);
  const ys = initialBlocks.map((b) => b.gridY);
  const minX = Math.min(...xs) - 2;
  const maxX = Math.max(...xs) + 2;
  const minY = Math.min(...ys) - 2;
  const maxY = Math.max(...ys) + 2;

  const cols = maxX - minX + 1;
  const rows = maxY - minY + 1;
  const gap = 8;
  const pitch = tileSize + gap;

  /** Smoothly pans the scrollable viewport so targetBlock sits dead-center */
  const panToBlock = useCallback(
    (targetBlock: GridBlockItem, targetTileSize: number, smooth = true) => {
      const container = boardContainerRef.current;
      const inner = boardInnerRef.current;
      if (!container || !inner || !targetBlock) return;

      const targetPitch = targetTileSize + gap;
      const cIdx = targetBlock.gridX - minX;
      const rIdx = targetBlock.gridY - minY;

      // Board inner offset inside container (includes p-10 = 40px padding + any auto centering)
      const boardOffsetLeft = inner.offsetLeft;
      const boardOffsetTop = inner.offsetTop;

      const tileCenterX = boardOffsetLeft + cIdx * targetPitch + targetTileSize / 2;
      const tileCenterY = boardOffsetTop + rIdx * targetPitch + targetTileSize / 2;

      const targetScrollLeft = Math.max(0, tileCenterX - container.clientWidth / 2);
      const targetScrollTop = Math.max(0, tileCenterY - container.clientHeight / 2);

      container.scrollTo({
        left: targetScrollLeft,
        top: targetScrollTop,
        behavior: smooth ? 'smooth' : 'auto',
      });
    },
    [minX, minY]
  );

  // Center the camera whenever selectedId or tileSize changes
  useEffect(() => {
    if (!activeBlock) return;
    const smooth = hasCenteredInitially.current;
    // Wait one animation frame so DOM dimensions reflect the new tileSize before computing scroll offsets
    const frame = requestAnimationFrame(() => {
      panToBlock(activeBlock, tileSize, smooth);
      hasCenteredInitially.current = true;
    });
    return () => cancelAnimationFrame(frame);
  }, [activeBlock, tileSize, panToBlock]);

  if (!initialBlocks || initialBlocks.length === 0) {
    return (
      <div className="p-8 text-center text-sm font-semibold text-neutral-600">
        No blocks found for this course.
      </div>
    );
  }

  /** Clicking any tile selects it, zooms in to FOCUS_ZOOM_SIZE, and smoothly pans to center it */
  function handleSelectTile(block: GridBlockItem) {
    setSelectedId(block.id);
    setTileSize((prev) => Math.max(prev, FOCUS_ZOOM_SIZE));
  }

  // River runs vertically down column x = 2 whenever the map spans across x >= 2
  const hasRiver = Math.max(...xs) >= 2;
  const riverColIndex = 2 - minX;

  const isGoldStatus = (s: string) => s === 'gold' || s === 'mastered';
  const isClearedStatus = (s: string) => s === 'cleared' || s === 'small_cleared';
  const isBridgeTile = (b: GridBlockItem) => b.tileType === 'bridge' || b.gridX === 2;

  const activeIsBridge = isBridgeTile(activeBlock);
  const requiredLevelsForActive = activeIsBridge ? 3 : 5;

  const canPracticeInfinite =
    isClearedStatus(activeBlock.status) ||
    isGoldStatus(activeBlock.status) ||
    (activeBlock.currentLevel ?? 1) > requiredLevelsForActive;

  const goldCount = initialBlocks.filter((b) => isGoldStatus(b.status)).length;
  const clearedCount = initialBlocks.filter(
    (b) => isClearedStatus(b.status) || isGoldStatus(b.status)
  ).length;

  // Build organic cloud nodes for every clouded block + surrounding uncharted fog cells
  const fogNodes: {
    key: string;
    left: number;
    top: number;
    size: number;
    rotation: number;
    delay: number;
    isBorder: boolean;
  }[] = [];

  for (let rIdx = 0; rIdx < rows; rIdx++) {
    const y = minY + rIdx;
    for (let cIdx = 0; cIdx < cols; cIdx++) {
      const x = minX + cIdx;
      const block = initialBlocks.find((b) => b.gridX === x && b.gridY === y);
      const isRevealedOrBetter = block && block.status !== 'clouded';
      const isOpenRiverWater = hasRiver && x === 2 && !block;

      if (!isRevealedOrBetter && !isOpenRiverWater) {
        const jitterX = (seededOffset(x, y, 1) - 0.5) * (tileSize * 0.46);
        const jitterY = (seededOffset(x, y, 2) - 0.5) * (tileSize * 0.46);
        const scale = 1.65 + seededOffset(x, y, 3) * 0.52;
        const rotation = (seededOffset(x, y, 4) - 0.5) * 24;
        const delay = seededOffset(x, y, 5) * 4;

        fogNodes.push({
          key: `fog-${x}-${y}`,
          left: cIdx * pitch + tileSize / 2 + jitterX,
          top: rIdx * pitch + tileSize / 2 + jitterY,
          size: tileSize * scale,
          rotation,
          delay,
          isBorder: !block,
        });
      }
    }
  }

  async function handleDeleteCourse() {
    if (!confirm('Delete this course and all its tiles permanently?')) return;
    setDeleting(true);
    await deleteCourse(courseId);
  }

  return (
    <div className="grid min-h-[calc(100vh-66px)] lg:grid-cols-12">
      {/* LEFT: Open-Exploration Fog-of-War Strategy Board with River & Bridges */}
      <div className="flex flex-col justify-between border-b-2 border-neutral-200 bg-neutral-100 p-5 lg:col-span-8 lg:border-b-0 lg:border-r-2">
        {/* Legend + Avatar, Zoom & Delete Toolbar */}
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3.5 text-xs font-bold uppercase tracking-wider">
            <span className="flex items-center gap-1.5">
              <span className="inline-block h-3.5 w-3.5 border-2 border-neutral-900 bg-white" />
              Revealed
            </span>
            <span className="flex items-center gap-1.5">
              <span className="inline-block h-3.5 w-3.5 border-2 border-red-600 bg-red-100" />
              Cleared ({clearedCount}/{initialBlocks.length})
            </span>
            <span className="flex items-center gap-1.5">
              <span className="inline-block h-3.5 w-3.5 border-2 border-sky-700 bg-neutral-900" />
              River Bridge
            </span>
            <span className="flex items-center gap-1.5">
              <span className="inline-block h-3.5 w-3.5 border-2 border-amber-600 bg-amber-400" />
              Gold ({goldCount}/{initialBlocks.length})
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Center Camera on Selected Tile */}
            <button
              type="button"
              onClick={() => panToBlock(activeBlock, tileSize, true)}
              title="Center Camera on Selected Tile"
              className="flex items-center gap-1 border-2 border-neutral-900 bg-white px-2.5 py-1 text-xs font-bold text-neutral-900 hover:bg-neutral-100"
            >
              <Crosshair className="h-3.5 w-3.5 text-red-600" />
              Center
            </button>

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
                onClick={() => setTileSize((s) => Math.max(72, s - 14))}
                className="p-1.5 hover:bg-neutral-100"
                title="Zoom Out"
              >
                <ZoomOut className="h-3.5 w-3.5" />
              </button>
              <span className="px-2 text-[11px] font-black">{tileSize}px</span>
              <button
                type="button"
                onClick={() => setTileSize((s) => Math.min(144, s + 14))}
                className="p-1.5 hover:bg-neutral-100"
                title="Zoom In"
              >
                <ZoomIn className="h-3.5 w-3.5" />
              </button>
            </div>

            {/* Delete Course */}
            <button
              type="button"
              onClick={handleDeleteCourse}
              disabled={deleting}
              title="Delete Course"
              className="flex items-center gap-1 border-2 border-neutral-300 bg-white px-2.5 py-1 text-xs font-bold text-neutral-600 hover:border-red-600 hover:text-red-600 disabled:opacity-50"
            >
              <Trash2 className="h-3.5 w-3.5" />
              {deleting ? 'Deleting...' : 'Delete'}
            </button>
          </div>
        </div>

        {/* Scrollable Board with River Channel + Continuous Cloud Canopy */}
        <div
          ref={boardContainerRef}
          className="relative my-auto max-h-[75vh] overflow-auto scroll-smooth border-2 border-neutral-300 bg-neutral-200/70 p-16 shadow-inner"
        >
          <div
            ref={boardInnerRef}
            className="relative mx-auto transition-[width,height] duration-300 ease-out"
            style={{
              width: `${cols * pitch - gap}px`,
              height: `${rows * pitch - gap}px`,
            }}
          >
            {/* LAYER 0: River / Water Feature along gridX = 2 */}
            {hasRiver && riverColIndex >= 0 && riverColIndex < cols && (
              <div
                aria-hidden="true"
                style={{
                  position: 'absolute',
                  left: `${riverColIndex * pitch - gap / 2}px`,
                  top: 0,
                  width: `${tileSize + gap}px`,
                  height: '100%',
                }}
                className="pointer-events-none z-0 overflow-hidden border-x-4 border-sky-800/40 bg-gradient-to-b from-sky-500 via-cyan-600 to-sky-600 shadow-[inset_0_0_24px_rgba(3,105,161,0.55)] transition-all duration-300"
              >
                <svg className="h-full w-full opacity-35" xmlns="http://www.w3.org/2000/svg">
                  <defs>
                    <pattern
                      id="riverWaves"
                      width="48"
                      height="64"
                      patternUnits="userSpaceOnUse"
                    >
                      <path
                        d="M 8 12 Q 16 6, 24 12 T 40 12"
                        fill="none"
                        stroke="#e0f2fe"
                        strokeWidth="2.5"
                        strokeLinecap="round"
                      />
                      <path
                        d="M 4 36 Q 12 30, 20 36 T 36 36"
                        fill="none"
                        stroke="#bae6fd"
                        strokeWidth="2"
                        strokeLinecap="round"
                      />
                      <path
                        d="M 10 54 Q 18 48, 26 54 T 42 54"
                        fill="none"
                        stroke="#ffffff"
                        strokeWidth="1.8"
                        strokeLinecap="round"
                      />
                    </pattern>
                  </defs>
                  <rect width="100%" height="100%" fill="url(#riverWaves)" />
                </svg>
              </div>
            )}

            {/* LAYER 1: Underlying Square Tile Board */}
            <div
              className="relative z-10 grid transition-all duration-300 ease-out"
              style={{
                gap: `${gap}px`,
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

                  if (!block && hasRiver && x === 2) {
                    return (
                      <div
                        key={`river-${x},${y}`}
                        className="flex aspect-square items-center justify-center text-sky-100/50"
                      >
                        <Waves className="h-5 w-5" />
                      </div>
                    );
                  }

                  if (!block) {
                    return (
                      <div
                        key={`terrain-${x},${y}`}
                        className="aspect-square border border-neutral-300/40 bg-neutral-200/50"
                      />
                    );
                  }

                  const isClouded = block.status === 'clouded';
                  const isGold = isGoldStatus(block.status);
                  const isCleared = isClearedStatus(block.status);
                  const isBridge = isBridgeTile(block);
                  const isSelected = block.id === activeBlock.id;

                  if (isClouded) {
                    return (
                      <div
                        key={block.id}
                        className={`aspect-square ${
                          isBridge
                            ? 'border-2 border-dashed border-sky-950/60 bg-slate-800/40'
                            : 'border border-neutral-300/60 bg-neutral-200/80'
                        }`}
                      />
                    );
                  }

                  if (isBridge) {
                    return (
                      <button
                        key={block.id}
                        type="button"
                        onClick={() => handleSelectTile(block)}
                        style={{
                          width: `${tileSize + 14}px`,
                          marginLeft: '-7px',
                        }}
                        className={`relative flex aspect-square flex-col justify-between border-[3px] p-2 text-left transition-all duration-300 ${
                          isGold
                            ? 'border-amber-500 bg-gradient-to-br from-neutral-900 via-amber-950 to-neutral-900 text-amber-200 shadow-[0_6px_0_#d97706,0_10px_18px_rgba(0,0,0,0.45)]'
                            : isCleared
                            ? 'border-red-500 bg-neutral-900 text-white shadow-[0_6px_0_#dc2626,0_10px_18px_rgba(0,0,0,0.4)]'
                            : 'border-sky-300 bg-slate-900 text-white shadow-[0_6px_0_#0284c7,0_10px_18px_rgba(0,0,0,0.45)] hover:-translate-y-0.5 hover:border-red-500'
                        } ${isSelected ? 'z-20 scale-[1.08] ring-4 ring-red-500/60' : 'z-10'}`}
                      >
                        <span
                          aria-hidden="true"
                          className="pointer-events-none absolute inset-y-1 -left-1.5 w-1 bg-amber-500/80"
                        />
                        <span
                          aria-hidden="true"
                          className="pointer-events-none absolute inset-y-1 -right-1.5 w-1 bg-amber-500/80"
                        />

                        <div className="flex w-full items-center justify-between gap-1">
                          <span className="inline-flex items-center gap-0.5 bg-red-600 px-1 py-0.5 text-[8px] font-black uppercase tracking-wider text-white">
                            <Shield className="h-2.5 w-2.5" />
                            Bridge
                          </span>
                          {isGold ? (
                            <Award className="h-3.5 w-3.5 text-amber-400" />
                          ) : (
                            <span className="text-[8px] font-black text-sky-300">2–3 LV</span>
                          )}
                        </div>

                        <span className="line-clamp-3 text-[11px] font-black leading-tight tracking-tight">
                          {block.title}
                        </span>

                        {isSelected && <BoardCharacter type={character} />}
                      </button>
                    );
                  }

                  return (
                    <button
                      key={block.id}
                      type="button"
                      onClick={() => handleSelectTile(block)}
                      className={`relative flex aspect-square flex-col justify-between border-2 p-2 text-left transition-all duration-300 ${
                        isGold
                          ? 'border-amber-600 bg-gradient-to-br from-amber-300 via-amber-400 to-amber-500 text-neutral-950 shadow-[inset_0_0_0_2px_#fef3c7]'
                          : isCleared
                          ? 'border-red-600 bg-red-50 text-neutral-900 shadow-[0_2px_0_#dc2626]'
                          : 'border-neutral-900 bg-white text-neutral-900 shadow-[0_2px_0_#0a0a0a] hover:-translate-y-0.5 hover:border-red-600'
                      } ${isSelected ? 'z-20 scale-[1.07] ring-4 ring-red-600/40' : 'z-10'}`}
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

                      {isSelected && <BoardCharacter type={character} />}
                    </button>
                  );
                });
              })}
            </div>

            {/* LAYER 2: Continuous Organic Civilization-Style Cloud Canopy */}
            <div className="pointer-events-none absolute inset-0 z-20 overflow-visible">
              {fogNodes.map((node) => (
                <div
                  key={node.key}
                  style={{
                    position: 'absolute',
                    left: `${node.left}px`,
                    top: `${node.top}px`,
                    width: `${node.size}px`,
                    height: `${node.size}px`,
                    transform: `translate(-50%, -50%) rotate(${node.rotation}deg)`,
                  }}
                >
                  <svg
                    viewBox="0 0 200 200"
                    style={{ animationDelay: `${node.delay.toFixed(2)}s` }}
                    className="animate-cloud-drift h-full w-full overflow-visible drop-shadow-[0_10px_14px_rgba(23,23,23,0.16)]"
                  >
                    <circle
                      cx="100"
                      cy="104"
                      r="74"
                      fill={node.isBorder ? 'rgba(229,229,229,0.72)' : 'rgba(245,245,245,0.85)'}
                    />
                    <g fill="#ffffff">
                      <circle cx="74" cy="96" r="44" />
                      <circle cx="122" cy="92" r="48" />
                      <circle cx="98" cy="72" r="46" />
                      <circle cx="62" cy="118" r="36" />
                      <circle cx="136" cy="116" r="38" />
                      <circle cx="100" cy="122" r="42" />
                    </g>
                    <path
                      d="M46 132 Q100 154 154 132 Q132 146 100 146 Q68 146 46 132 Z"
                      fill="rgba(220, 38, 38, 0.08)"
                    />
                  </svg>
                </div>
              ))}
            </div>
          </div>
        </div>

        <p className="mt-3 text-center text-xs font-medium text-neutral-600">
          Click any tile to zoom in and center your explorer, then conquer{' '}
          <strong className="text-neutral-900">River Bridges</strong> (2–3 synthesis levels) to
          unlock advanced regions across the water.
        </p>
      </div>

      {/* RIGHT: Active Block Inspector & Launch Study Page */}
      <div className="flex flex-col justify-between bg-white p-6 lg:col-span-4 lg:p-8">
        <div className="space-y-5">
          <div className="border-b-2 border-neutral-900 pb-4">
            <div className="flex flex-wrap items-center gap-2">
              {activeIsBridge ? (
                <span className="inline-flex items-center gap-1 border border-neutral-900 bg-neutral-900 px-2 py-0.5 text-[10px] font-black uppercase text-white">
                  <Shield className="h-3 w-3 text-red-500" /> River Bridge Boss (2–3 Levels)
                </span>
              ) : (
                <span className="text-xs font-black uppercase tracking-wider text-red-600">
                  Tile ({activeBlock.gridX}, {activeBlock.gridY})
                </span>
              )}

              {isGoldStatus(activeBlock.status) && (
                <span className="inline-flex items-center gap-1 border border-amber-600 bg-amber-300 px-2 py-0.5 text-[10px] font-black uppercase text-amber-950">
                  <Award className="h-3 w-3" /> Gold Mastered
                </span>
              )}
              {isClearedStatus(activeBlock.status) && (
                <span className="inline-flex items-center gap-1 border border-red-600 bg-red-50 px-2 py-0.5 text-[10px] font-black uppercase text-red-700">
                  <CheckCircle2 className="h-3 w-3" /> Region Unlocked
                </span>
              )}
            </div>
            <h2 className="mt-2 text-2xl font-black tracking-tight">{activeBlock.title}</h2>
          </div>

          <div
            className={`border-2 p-4 ${
              activeIsBridge
                ? 'border-neutral-900 bg-slate-900 text-white'
                : 'border-neutral-200 bg-neutral-50 text-neutral-900'
            }`}
          >
            <div
              className={`mb-1 text-[11px] font-black uppercase tracking-wider ${
                activeIsBridge ? 'text-sky-300' : 'text-neutral-500'
              }`}
            >
              {activeIsBridge ? 'Bridge Synthesis Scope' : 'Concept Scope'}
            </div>
            <div className={activeIsBridge ? '[&_p]:text-neutral-100' : ''}>
              <FormattedText content={activeBlock.conceptScope || activeBlock.title} />
            </div>
          </div>

          <div className="space-y-2 text-xs text-neutral-600">
            <div className="flex items-center justify-between border-b border-neutral-200 py-2">
              <span className="font-bold text-neutral-800">Step 1: Inductive Progression</span>
              <span>{activeIsBridge ? '2–3 Synthesis Levels' : '5 Progressive Levels'}</span>
            </div>
            <div className="flex items-center justify-between border-b border-neutral-200 py-2">
              <span className="font-bold text-neutral-800">Step 2: Clear Frontier</span>
              <span>
                {activeIsBridge
                  ? 'Crosses river to East shore'
                  : 'Parts clouds on adjacent tiles'}
              </span>
            </div>
            <div className="flex items-center justify-between py-2">
              <span className="font-bold text-amber-700">Step 3: Feynman Gold Mastery</span>
              <span>Plain-English intuition check</span>
            </div>
          </div>
        </div>

        <div className="mt-6 space-y-3">
          <a
            href={`/course/${courseId}/block/${activeBlock.id}`}
            className={`flex w-full items-center justify-center gap-2 border-2 py-4 text-sm font-black uppercase tracking-wider text-white shadow-[4px_4px_0px_#0a0a0a] transition hover:-translate-y-0.5 ${
              activeIsBridge
                ? 'border-neutral-900 bg-neutral-900 hover:bg-red-600 hover:border-red-600'
                : 'border-red-600 bg-red-600 hover:bg-red-700'
            }`}
          >
            <BookOpen className="h-4 w-4" />
            {activeIsBridge ? 'Challenge River Bridge →' : 'Learn Block →'}
          </a>

          {canPracticeInfinite && (
            <a
              href={`/course/${courseId}/block/${activeBlock.id}?mode=practice`}
              className="flex w-full items-center justify-center gap-2 border-2 border-neutral-900 bg-white py-3.5 text-sm font-black uppercase tracking-wider text-neutral-900 shadow-[4px_4px_0px_#dc2626] transition hover:-translate-y-0.5 hover:bg-neutral-100"
            >
              <InfinityIcon className="h-4 w-4 text-red-600" />
              Practice
            </a>
          )}
        </div>
      </div>
    </div>
  );
}
