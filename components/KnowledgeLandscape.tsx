'use client';

import React, { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import { useRouter } from 'next/navigation';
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
  Anchor,
  MapPin,
  Eye,
  EyeOff,
  Scissors,
  Loader2,
} from 'lucide-react';
import FormattedText from '@/components/FormattedText';
import { deleteCourse } from '@/app/actions/deleteCourse';
import { splitBlockInPlace } from '@/app/actions/importCourse';

export type GridBlockItem = {
  id: number;
  courseId: number;
  slug: string;
  title: string;
  conceptScope: string;
  biomeName?: string;
  tileType?: 'standard' | 'bridge' | 'island';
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

const BIOME_PALETTES = [
  { bg: 'bg-emerald-50', border: 'border-emerald-400', badge: 'bg-emerald-950 text-emerald-100' },
  { bg: 'bg-amber-50', border: 'border-amber-400', badge: 'bg-amber-950 text-amber-100' },
  { bg: 'bg-rose-50', border: 'border-rose-400', badge: 'bg-rose-950 text-rose-100' },
  { bg: 'bg-violet-50', border: 'border-violet-400', badge: 'bg-violet-950 text-violet-100' },
  { bg: 'bg-stone-100', border: 'border-stone-400', badge: 'bg-stone-900 text-stone-100' },
];

function getBiomePalette(biomeName?: string) {
  if (!biomeName) return BIOME_PALETTES[0];
  let hash = 0;
  for (let i = 0; i < biomeName.length; i++) {
    hash = (hash * 31 + biomeName.charCodeAt(i)) >>> 0;
  }
  return BIOME_PALETTES[hash % BIOME_PALETTES.length];
}

/** Compact top-right segmented level progress graphic (3 bars for bridges, 5 for standard/atoll tiles) */
function TileLevelBars({
  currentLevel = 1,
  totalLevels,
  isGold,
  isCleared,
  isBridge = false,
}: {
  currentLevel?: number;
  totalLevels: number;
  isGold: boolean;
  isCleared: boolean;
  isBridge?: boolean;
}) {
  const safeLevel = Math.max(1, Number(currentLevel || 1));
  const completedCount =
    isGold || isCleared || safeLevel > totalLevels
      ? totalLevels
      : Math.min(totalLevels, safeLevel - 1);
  const activeIdx =
    isGold || isCleared || safeLevel > totalLevels ? -1 : safeLevel - 1;

  return (
    <div
      className="flex shrink-0 items-center gap-[2px]"
      title={
        isGold
          ? `Gold Mastered (${totalLevels}/${totalLevels})`
          : isCleared || safeLevel > totalLevels
          ? `Completed (${totalLevels}/${totalLevels})`
          : `Level ${safeLevel} of ${totalLevels}`
      }
      aria-label={`Level ${Math.min(safeLevel, totalLevels)} of ${totalLevels}`}
    >
      {Array.from({ length: totalLevels }).map((_, idx) => {
        const done = idx < completedCount;
        const isCurrent = idx === activeIdx;

        let barStyle = isBridge
          ? 'bg-slate-700 border-slate-500/60'
          : 'bg-neutral-300/70 border-neutral-400/50';

        if (isGold) {
          barStyle = 'bg-amber-950 border-amber-950';
        } else if (done) {
          barStyle = isBridge
            ? 'bg-red-500 border-red-400'
            : 'bg-red-600 border-red-700';
        } else if (isCurrent) {
          barStyle = isBridge
            ? 'bg-amber-300 border-amber-200'
            : 'bg-red-300 border-red-600';
        }

        return (
          <span
            key={idx}
            className={`h-2.5 w-[3.5px] rounded-[1px] border transition-colors ${barStyle}`}
          />
        );
      })}
    </div>
  );
}

function BoardCharacter({ type }: { type: CharacterId }) {
  return (
    <div
      className="animate-character-bob pointer-events-none absolute -top-5 left-1/2 z-30 -translate-x-1/2 drop-shadow-[0_6px_6px_rgba(0,0,0,0.45)]"
      title="Your Explorer"
    >
      <svg viewBox="0 0 64 64" className="h-12 w-12">
        <ellipse cx="32" cy="59" rx="14" ry="4" fill="rgba(10,10,10,0.4)" />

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

function seededOffset(x: number, y: number, salt: number) {
  const n = Math.sin(x * 127.1 + y * 311.7 + salt * 74.7) * 43758.5453;
  return n - Math.floor(n);
}

export default function KnowledgeLandscape({
  courseId,
  initialBlocks,
}: {
  courseId: number;
  initialBlocks: GridBlockItem[];
}) {
  const router = useRouter();
  const startingBlock =
    initialBlocks.find((b) => b.status === 'revealed') ||
    initialBlocks.find((b) => b.gridX === 0 && b.gridY === 0) ||
    initialBlocks[0];

  const [selectedId, setSelectedId] = useState<number>(startingBlock?.id ?? 0);
  const [tileSize, setTileSize] = useState<number>(106);
  const [character, setCharacter] = useState<CharacterId>('knight');
  const [deleting, setDeleting] = useState(false);
  const [splitting, setSplitting] = useState(false);
  const [splitError, setSplitError] = useState<string | null>(null);
  const [adminPeek, setAdminPeek] = useState(false);

  const boardContainerRef = useRef<HTMLDivElement | null>(null);
  const boardInnerRef = useRef<HTMLDivElement | null>(null);
  const hasCenteredInitially = useRef(false);
  const isDraggingRef = useRef(false);
  const dragMovedRef = useRef(false);
  const dragStartRef = useRef({ x: 0, y: 0, scrollLeft: 0, scrollTop: 0 });
  const [viewportRect, setViewportRect] = useState({
    left: 0,
    top: 0,
    width: 1,
    height: 1,
  });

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

  const blockByCoord = useMemo(() => {
    const map = new Map<string, GridBlockItem>();
    for (const b of initialBlocks) {
      map.set(`${b.gridX},${b.gridY}`, b);
    }
    return map;
  }, [initialBlocks]);

  const updateViewportRect = useCallback(() => {
    const container = boardContainerRef.current;
    if (!container) return;
    const totalW = Math.max(1, container.scrollWidth);
    const totalH = Math.max(1, container.scrollHeight);
    setViewportRect({
      left: container.scrollLeft / totalW,
      top: container.scrollTop / totalH,
      width: Math.min(1, container.clientWidth / totalW),
      height: Math.min(1, container.clientHeight / totalH),
    });
  }, []);

  const panToBlock = useCallback(
    (targetBlock: GridBlockItem, targetTileSize: number, smooth = true) => {
      const container = boardContainerRef.current;
      const inner = boardInnerRef.current;
      if (!container || !inner || !targetBlock) return;

      const targetPitch = targetTileSize + gap;
      const cIdx = targetBlock.gridX - minX;
      const rIdx = targetBlock.gridY - minY;

      const tileCenterX = inner.offsetLeft + cIdx * targetPitch + targetTileSize / 2;
      const tileCenterY = inner.offsetTop + rIdx * targetPitch + targetTileSize / 2;

      const targetScrollLeft = Math.max(0, tileCenterX - container.clientWidth / 2);
      const targetScrollTop = Math.max(0, tileCenterY - container.clientHeight / 2);

      container.scrollTo({
        left: targetScrollLeft,
        top: targetScrollTop,
        behavior: smooth ? 'smooth' : 'auto',
      });
      requestAnimationFrame(updateViewportRect);
    },
    [minX, minY, updateViewportRect]
  );

  useEffect(() => {
    if (!activeBlock) return;
    const smooth = hasCenteredInitially.current;
    const frame = requestAnimationFrame(() => {
      panToBlock(activeBlock, tileSize, smooth);
      hasCenteredInitially.current = true;
    });
    return () => cancelAnimationFrame(frame);
  }, [activeBlock, tileSize, panToBlock]);

  const biomeBanners = useMemo(() => {
    const grouped = new Map<
      string,
      { name: string; minX: number; maxX: number; minY: number; count: number }
    >();

    for (const b of initialBlocks) {
      if ((!adminPeek && b.status === 'clouded') || !b.biomeName) continue;
      const existing = grouped.get(b.biomeName);
      if (!existing) {
        grouped.set(b.biomeName, {
          name: b.biomeName,
          minX: b.gridX,
          maxX: b.gridX,
          minY: b.gridY,
          count: 1,
        });
      } else {
        existing.minX = Math.min(existing.minX, b.gridX);
        existing.maxX = Math.max(existing.maxX, b.gridX);
        existing.minY = Math.min(existing.minY, b.gridY);
        existing.count += 1;
      }
    }

    return Array.from(grouped.values()).map((g) => ({
      ...g,
      centerX: ((g.minX + g.maxX) / 2 - minX) * pitch + tileSize / 2,
      topY: (g.minY - minY) * pitch - 14,
      palette: getBiomePalette(g.name),
    }));
  }, [initialBlocks, adminPeek, minX, minY, pitch, tileSize]);

  if (!initialBlocks || initialBlocks.length === 0) {
    return (
      <div className="p-8 text-center text-sm font-semibold text-neutral-600">
        No blocks found for this course.
      </div>
    );
  }

  function handleSelectTile(block: GridBlockItem) {
    if (dragMovedRef.current) return;
    setSplitError(null);
    setSelectedId(block.id);
    setTileSize((prev) => Math.max(prev, FOCUS_ZOOM_SIZE));
  }

  function handleMouseDown(e: React.MouseEvent<HTMLDivElement>) {
    if (e.button !== 0) return;
    const container = boardContainerRef.current;
    if (!container) return;
    isDraggingRef.current = true;
    dragMovedRef.current = false;
    dragStartRef.current = {
      x: e.clientX,
      y: e.clientY,
      scrollLeft: container.scrollLeft,
      scrollTop: container.scrollTop,
    };
  }

  function handleMouseMove(e: React.MouseEvent<HTMLDivElement>) {
    if (!isDraggingRef.current) return;
    const container = boardContainerRef.current;
    if (!container) return;
    const dx = e.clientX - dragStartRef.current.x;
    const dy = e.clientY - dragStartRef.current.y;
    if (Math.abs(dx) > 4 || Math.abs(dy) > 4) {
      dragMovedRef.current = true;
    }
    container.scrollLeft = dragStartRef.current.scrollLeft - dx;
    container.scrollTop = dragStartRef.current.scrollTop - dy;
    updateViewportRect();
  }

  function handleMouseUp() {
    isDraggingRef.current = false;
    setTimeout(() => {
      dragMovedRef.current = false;
    }, 40);
  }

  const isGoldStatus = (s: string) => s === 'gold' || s === 'mastered';
  const isClearedStatus = (s: string) => s === 'cleared' || s === 'small_cleared';

  const isBridgeTile = (b: GridBlockItem) => b.tileType === 'bridge';
  const isIslandTile = (b: GridBlockItem) => b.tileType === 'island';

  const activeIsBridge = isBridgeTile(activeBlock);
  const activeIsIsland = isIslandTile(activeBlock);
  const requiredLevelsForActive = activeIsBridge ? 3 : 5;

  const canPracticeInfinite =
    isClearedStatus(activeBlock.status) ||
    isGoldStatus(activeBlock.status) ||
    (activeBlock.currentLevel ?? 1) > requiredLevelsForActive;

  const goldCount = initialBlocks.filter((b) => isGoldStatus(b.status)).length;
  const clearedCount = initialBlocks.filter(
    (b) => isClearedStatus(b.status) || isGoldStatus(b.status)
  ).length;

  const fogNodes: {
    key: string;
    left: number;
    top: number;
    size: number;
    rotation: number;
    delay: number;
    isEdgeHaze: boolean;
  }[] = [];

  if (!adminPeek) {
    const cloudedCoords = initialBlocks.filter((b) => b.status === 'clouded');
    const fogCellSet = new Set<string>();

    for (const cb of cloudedCoords) {
      fogCellSet.add(`${cb.gridX},${cb.gridY}`);
      for (const [dx, dy] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]) {
        const nx = cb.gridX + dx;
        const ny = cb.gridY + dy;
        if (!blockByCoord.has(`${nx},${ny}`)) {
          fogCellSet.add(`${nx},${ny}`);
        }
      }
    }

    for (const key of fogCellSet) {
      const [x, y] = key.split(',').map(Number);
      const cIdx = x - minX;
      const rIdx = y - minY;
      if (cIdx < 0 || cIdx >= cols || rIdx < 0 || rIdx >= rows) continue;

      const isDirectTile = blockByCoord.has(key);
      const jitterX = (seededOffset(x, y, 1) - 0.5) * (tileSize * 0.42);
      const jitterY = (seededOffset(x, y, 2) - 0.5) * (tileSize * 0.42);
      const scale = isDirectTile
        ? 1.7 + seededOffset(x, y, 3) * 0.45
        : 1.25 + seededOffset(x, y, 3) * 0.35;
      const rotation = (seededOffset(x, y, 4) - 0.5) * 24;
      const delay = seededOffset(x, y, 5) * 4;

      fogNodes.push({
        key: `fog-${x}-${y}`,
        left: cIdx * pitch + tileSize / 2 + jitterX,
        top: rIdx * pitch + tileSize / 2 + jitterY,
        size: tileSize * scale,
        rotation,
        delay,
        isEdgeHaze: !isDirectTile,
      });
    }
  }

  async function handleSplitActiveBlock() {
    if (splitting || activeIsBridge) return;
    setSplitting(true);
    setSplitError(null);
    try {
      await splitBlockInPlace(activeBlock.id);
      router.refresh();
    } catch (err: unknown) {
      setSplitError(err instanceof Error ? err.message : 'Failed to split block.');
    } finally {
      setSplitting(false);
    }
  }

  async function handleDeleteCourse() {
    if (!confirm('Delete this course and all its tiles permanently?')) return;
    setDeleting(true);
    await deleteCourse(courseId);
  }

  return (
    <div className="grid min-h-[calc(100vh-66px)] lg:grid-cols-12">
      {/* LEFT: Open-Ocean Archipelago Strategy Board */}
      <div className="relative flex flex-col justify-between border-b-2 border-neutral-200 bg-neutral-100 p-5 lg:col-span-8 lg:border-b-0 lg:border-r-2">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3 text-xs font-bold uppercase tracking-wider">
            <span className="flex items-center gap-1.5">
              <span className="inline-block h-3.5 w-3.5 rounded-sm border-2 border-neutral-900 bg-white" />
              Revealed
            </span>
            <span className="flex items-center gap-1.5">
              <span className="inline-block h-3.5 w-3.5 rounded-sm border-2 border-red-600 bg-red-100" />
              Cleared ({clearedCount}/{initialBlocks.length})
            </span>
            <span className="flex items-center gap-1.5">
              <span className="inline-block h-3.5 w-3.5 rounded-sm border-2 border-amber-500 bg-neutral-900" />
              Sea Bridge
            </span>
            <span className="flex items-center gap-1.5">
              <span className="inline-block h-3.5 w-3.5 rounded-sm border-2 border-teal-700 bg-amber-50" />
              App Island
            </span>
            <span className="flex items-center gap-1.5">
              <span className="inline-block h-3.5 w-3.5 rounded-sm border-2 border-amber-600 bg-amber-400" />
              Gold ({goldCount}/{initialBlocks.length})
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setAdminPeek((p) => !p)}
              title="Admin Setting: Temporarily lift clouds to inspect the full archipelago"
              className={`flex items-center gap-1.5 rounded-lg border-2 px-2.5 py-1 text-xs font-black uppercase tracking-wider transition ${
                adminPeek
                  ? 'border-red-600 bg-red-600 text-white shadow-sm'
                  : 'border-neutral-900 bg-white text-neutral-900 hover:bg-neutral-100'
              }`}
            >
              {adminPeek ? (
                <>
                  <EyeOff className="h-3.5 w-3.5" />
                  Admin: Hide Fog Off
                </>
              ) : (
                <>
                  <Eye className="h-3.5 w-3.5 text-red-600" />
                  Admin: Peek Map
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => panToBlock(activeBlock, tileSize, true)}
              title="Center Camera on Selected Tile"
              className="flex items-center gap-1 rounded-lg border-2 border-neutral-900 bg-white px-2.5 py-1 text-xs font-bold text-neutral-900 transition hover:bg-neutral-100"
            >
              <Crosshair className="h-3.5 w-3.5 text-red-600" />
              Center
            </button>

            <div className="flex items-center gap-1.5 rounded-lg border-2 border-neutral-900 bg-white px-2.5 py-1 text-xs font-bold">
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

            <div className="flex items-center gap-1 rounded-lg border-2 border-neutral-900 bg-white p-0.5">
              <button
                type="button"
                onClick={() => setTileSize((s) => Math.max(72, s - 14))}
                className="rounded p-1.5 hover:bg-neutral-100"
                title="Zoom Out"
              >
                <ZoomOut className="h-3.5 w-3.5" />
              </button>
              <span className="px-2 text-[11px] font-black">{tileSize}px</span>
              <button
                type="button"
                onClick={() => setTileSize((s) => Math.min(144, s + 14))}
                className="rounded p-1.5 hover:bg-neutral-100"
                title="Zoom In"
              >
                <ZoomIn className="h-3.5 w-3.5" />
              </button>
            </div>

            <button
              type="button"
              onClick={handleDeleteCourse}
              disabled={deleting}
              title="Delete Course"
              className="flex items-center gap-1 rounded-lg border-2 border-neutral-300 bg-white px-2.5 py-1 text-xs font-bold text-neutral-600 hover:border-red-600 hover:text-red-600 disabled:opacity-50"
            >
              <Trash2 className="h-3.5 w-3.5" />
              {deleting ? 'Deleting...' : 'Delete'}
            </button>
          </div>
        </div>

        {adminPeek && (
          <div className="mb-3 flex items-center justify-between rounded-xl border border-red-300 bg-red-50 px-4 py-2 text-xs font-bold text-red-900">
            <span>
              Admin Map Preview Active — All clouded islands and bridges are visible without altering saved progress.
            </span>
            <button
              type="button"
              onClick={() => setAdminPeek(false)}
              className="ml-3 shrink-0 underline hover:text-red-600"
            >
              Restore Fog
            </button>
          </div>
        )}

        {/* Scrollable & Draggable Open-Ocean Board */}
        <div className="relative my-auto">
          <div
            ref={boardContainerRef}
            onMouseDown={handleMouseDown}
            onMouseMove={handleMouseMove}
            onMouseUp={handleMouseUp}
            onMouseLeave={handleMouseUp}
            onScroll={updateViewportRect}
            className="relative max-h-[75vh] cursor-grab overflow-auto rounded-2xl border-2 border-sky-900/40 bg-gradient-to-br from-sky-500 via-cyan-600 to-sky-700 p-16 shadow-[inset_0_0_48px_rgba(7,89,133,0.65)] active:cursor-grabbing"
          >
            {/* Full-Ocean Animated Wave Pattern */}
            <svg
              aria-hidden="true"
              className="pointer-events-none fixed inset-0 h-full w-full opacity-25"
              xmlns="http://www.w3.org/2000/svg"
            >
              <defs>
                <pattern
                  id="archipelagoWaves"
                  width="64"
                  height="64"
                  patternUnits="userSpaceOnUse"
                >
                  <path
                    d="M 8 16 Q 18 10, 28 16 T 48 16"
                    fill="none"
                    stroke="#e0f2fe"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                  />
                  <path
                    d="M 16 44 Q 26 38, 36 44 T 56 44"
                    fill="none"
                    stroke="#bae6fd"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                  />
                </pattern>
              </defs>
              <rect width="100%" height="100%" fill="url(#archipelagoWaves)" />
            </svg>

            <div
              ref={boardInnerRef}
              className="relative mx-auto select-none transition-[width,height] duration-300 ease-out"
              style={{
                width: `${cols * pitch - gap}px`,
                height: `${rows * pitch - gap}px`,
              }}
            >
              {/* LAYER 1: Underlying Archipelago Grid */}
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
                    const block = blockByCoord.get(`${x},${y}`);

                    if (!block) {
                      const showRipple = (x + y) % 3 === 0;
                      return (
                        <div
                          key={`ocean-${x},${y}`}
                          className="flex aspect-square items-center justify-center text-sky-100/30"
                        >
                          {showRipple && <Waves className="h-4 w-4" />}
                        </div>
                      );
                    }

                    const isActuallyClouded = block.status === 'clouded';
                    const isHiddenByFog = isActuallyClouded && !adminPeek;
                    const isGold = isGoldStatus(block.status);
                    const isCleared = isClearedStatus(block.status);
                    const isBridge = isBridgeTile(block);
                    const isIsland = isIslandTile(block);
                    const isSelected = block.id === activeBlock.id;
                    const biomePalette = getBiomePalette(block.biomeName);

                    if (isHiddenByFog) {
                      return (
                        <div
                          key={block.id}
                          className="aspect-square rounded-2xl border border-sky-200/30 bg-sky-100/20"
                        />
                      );
                    }

                    if (isBridge) {
                      const hasNorthOrSouth =
                        blockByCoord.has(`${x},${y - 1}`) ||
                        blockByCoord.has(`${x},${y + 1}`);
                      const hasEastOrWest =
                        blockByCoord.has(`${x - 1},${y}`) ||
                        blockByCoord.has(`${x + 1},${y}`);
                      const isVerticalBridge = hasNorthOrSouth && !hasEastOrWest;

                      return (
                        <button
                          key={block.id}
                          type="button"
                          onClick={() => handleSelectTile(block)}
                          style={
                            isVerticalBridge
                              ? { height: `${tileSize + 14}px`, marginTop: '-7px' }
                              : { width: `${tileSize + 14}px`, marginLeft: '-7px' }
                          }
                          className={`animate-tile-pop relative flex aspect-square flex-col justify-between rounded-xl border-[3px] p-2 text-left transition-all duration-300 ${
                            isActuallyClouded ? 'border-dashed opacity-85' : ''
                          } ${
                            isGold
                              ? 'border-amber-500 bg-gradient-to-br from-neutral-900 via-amber-950 to-neutral-900 text-amber-200 shadow-[0_6px_0_#d97706,0_12px_20px_rgba(3,105,161,0.55)]'
                              : isCleared
                              ? 'border-red-500 bg-neutral-900 text-white shadow-[0_6px_0_#dc2626,0_12px_20px_rgba(3,105,161,0.5)]'
                              : 'border-amber-400 bg-slate-900 text-white shadow-[0_6px_0_#b45309,0_12px_20px_rgba(3,105,161,0.55)] hover:-translate-y-0.5 hover:border-red-500'
                          } ${isSelected ? 'z-20 scale-[1.08] ring-4 ring-red-500/70' : 'z-10'}`}
                        >
                          {isVerticalBridge ? (
                            <>
                              <span
                                aria-hidden="true"
                                className="pointer-events-none absolute inset-x-1.5 -top-1.5 h-1 rounded-full bg-amber-400"
                              />
                              <span
                                aria-hidden="true"
                                className="pointer-events-none absolute inset-x-1.5 -bottom-1.5 h-1 rounded-full bg-amber-400"
                              />
                            </>
                          ) : (
                            <>
                              <span
                                aria-hidden="true"
                                className="pointer-events-none absolute inset-y-1.5 -left-1.5 w-1 rounded-full bg-amber-400"
                              />
                              <span
                                aria-hidden="true"
                                className="pointer-events-none absolute inset-y-1.5 -right-1.5 w-1 rounded-full bg-amber-400"
                              />
                            </>
                          )}

                          <div className="flex w-full items-center justify-between gap-1">
                            <span className="inline-flex items-center gap-0.5 rounded bg-red-600 px-1 py-0.5 text-[8px] font-black uppercase tracking-wider text-white">
                              <Shield className="h-2.5 w-2.5" />
                              Bridge
                            </span>
                            <div className="flex items-center gap-1">
                              {isGold && <Award className="h-3 w-3 text-amber-400" />}
                              <TileLevelBars
                                currentLevel={block.currentLevel}
                                totalLevels={3}
                                isGold={isGold}
                                isCleared={isCleared}
                                isBridge
                              />
                            </div>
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
                        className={`animate-tile-pop relative flex aspect-square flex-col justify-between rounded-xl border-2 p-2 text-left transition-all duration-300 ${
                          isActuallyClouded ? 'border-dashed opacity-85' : ''
                        } ${
                          isGold
                            ? 'border-amber-600 bg-gradient-to-br from-amber-300 via-amber-400 to-amber-500 text-neutral-950 shadow-[0_4px_0_#b45309,0_0_0_4px_rgba(224,242,254,0.65)]'
                            : isCleared
                            ? 'border-red-600 bg-red-50 text-neutral-900 shadow-[0_4px_0_#dc2626,0_0_0_4px_rgba(224,242,254,0.6)]'
                            : isIsland
                            ? 'border-amber-700 bg-amber-50 text-neutral-950 shadow-[0_4px_0_#0f766e,0_0_0_5px_rgba(254,243,199,0.75)] hover:-translate-y-0.5 hover:border-red-600'
                            : `border-neutral-900 ${biomePalette.bg} text-neutral-900 shadow-[0_4px_0_#0a0a0a,0_0_0_4px_rgba(224,242,254,0.55)] hover:-translate-y-0.5 hover:border-red-600`
                        } ${isSelected ? 'z-20 scale-[1.07] ring-4 ring-red-500/70' : 'z-10'}`}
                      >
                        <div className="flex w-full items-center justify-between gap-1">
                          {isIsland ? (
                            <span className="inline-flex items-center gap-0.5 rounded bg-teal-800 px-1 py-0.2 text-[8px] font-black uppercase text-white">
                              <Anchor className="h-2 w-2" /> Atoll
                            </span>
                          ) : (
                            <span
                              className={`text-[9px] font-black uppercase ${
                                isGold ? 'text-amber-950' : 'text-red-600'
                              }`}
                            >
                              {block.gridX},{block.gridY}
                            </span>
                          )}

                          <div className="flex items-center gap-1">
                            {isActuallyClouded ? (
                              <span className="rounded bg-neutral-800 px-1 text-[7px] font-bold uppercase text-white">
                                Fog
                              </span>
                            ) : (
                              isGold && <Award className="h-3 w-3 text-amber-950" />
                            )}
                            <TileLevelBars
                              currentLevel={block.currentLevel}
                              totalLevels={5}
                              isGold={isGold}
                              isCleared={isCleared}
                            />
                          </div>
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

              {/* LAYER 1.5: Floating Island Biome Banners */}
              <div className="pointer-events-none absolute inset-0 z-15">
                {biomeBanners.map((b) => (
                  <div
                    key={b.name}
                    style={{
                      position: 'absolute',
                      left: `${b.centerX}px`,
                      top: `${b.topY}px`,
                      transform: 'translate(-50%, -100%)',
                    }}
                    className={`whitespace-nowrap rounded-full border border-white/80 px-2.5 py-0.5 text-[9px] font-black uppercase tracking-wider shadow-md ${b.palette.badge}`}
                  >
                    {b.name}
                  </div>
                ))}
              </div>

              {/* LAYER 2: Organic Cloud Canopy over Unexplored Islands */}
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
                      opacity: node.isEdgeHaze ? 0.78 : 0.96,
                    }}
                  >
                    <svg
                      viewBox="0 0 200 200"
                      style={{ animationDelay: `${node.delay.toFixed(2)}s` }}
                      className="animate-cloud-drift h-full w-full overflow-visible drop-shadow-[0_12px_16px_rgba(7,89,133,0.35)]"
                    >
                      <circle cx="100" cy="104" r="74" fill="rgba(241,245,249,0.88)" />
                      <g fill="#ffffff">
                        <circle cx="74" cy="96" r="44" />
                        <circle cx="122" cy="92" r="48" />
                        <circle cx="98" cy="72" r="46" />
                        <circle cx="62" cy="118" r="36" />
                        <circle cx="136" cy="116" r="38" />
                        <circle cx="100" cy="122" r="42" />
                      </g>
                    </svg>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* CORNER RADAR MINIMAP (Blue Ocean Background) */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute bottom-3 left-3 z-30 hidden rounded-xl border-2 border-neutral-900 bg-white/95 p-1.5 shadow-md sm:block"
          >
            <div className="mb-1 flex items-center justify-between text-[8px] font-black uppercase tracking-wider text-neutral-500">
              <span>Chart</span>
              <span className="text-red-600">{clearedCount}/{initialBlocks.length}</span>
            </div>
            <div className="relative h-20 w-28 overflow-hidden rounded bg-sky-600">
              {initialBlocks.map((b) => {
                const leftPct = ((b.gridX - minX) / Math.max(1, cols)) * 100;
                const topPct = ((b.gridY - minY) / Math.max(1, rows)) * 100;
                const dotColor =
                  b.id === activeBlock.id
                    ? 'bg-red-600 ring-2 ring-white z-10'
                    : isGoldStatus(b.status)
                    ? 'bg-amber-300'
                    : isClearedStatus(b.status)
                    ? 'bg-red-300'
                    : b.status === 'revealed' || adminPeek
                    ? 'bg-emerald-100'
                    : 'bg-sky-200/40';
                return (
                  <span
                    key={b.id}
                    style={{ left: `${leftPct}%`, top: `${topPct}%` }}
                    className={`absolute h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-xs ${dotColor}`}
                  />
                );
              })}
              <div
                style={{
                  left: `${viewportRect.left * 100}%`,
                  top: `${viewportRect.top * 100}%`,
                  width: `${viewportRect.width * 100}%`,
                  height: `${viewportRect.height * 100}%`,
                }}
                className="absolute border border-white bg-white/15"
              />
            </div>
          </div>
        </div>

        <p className="mt-3 text-center text-xs font-medium text-neutral-600">
          Drag or click any island tile to pan and zoom in. Conquer{' '}
          <strong className="text-neutral-900">Sea Bridges</strong> to cross open ocean channels
          and unlock neighboring islands and <strong className="text-teal-800">Application Atolls</strong>.
        </p>
      </div>

      {/* RIGHT: Active Block Inspector & Launch Study Page */}
      <div className="flex flex-col justify-between bg-white p-6 lg:col-span-4 lg:p-8">
        <div className="space-y-5">
          <div className="border-b-2 border-neutral-900 pb-4">
            <div className="flex flex-wrap items-center gap-2">
              {activeIsBridge ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-neutral-900 px-2.5 py-0.5 text-[10px] font-black uppercase text-white">
                  <Shield className="h-3 w-3 text-amber-400" /> Sea Bridge Crossing (2–3 Levels)
                </span>
              ) : activeIsIsland ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-teal-800 px-2.5 py-0.5 text-[10px] font-black uppercase text-white">
                  <Anchor className="h-3 w-3" /> Application Atoll ({activeBlock.gridX},{' '}
                  {activeBlock.gridY})
                </span>
              ) : (
                <span className="text-xs font-black uppercase tracking-wider text-red-600">
                  Island Tile ({activeBlock.gridX}, {activeBlock.gridY})
                </span>
              )}

              {activeBlock.biomeName && (
                <span className="inline-flex items-center gap-1 rounded-full border border-neutral-300 bg-neutral-100 px-2.5 py-0.5 text-[10px] font-black uppercase text-neutral-900">
                  <MapPin className="h-2.5 w-2.5 text-red-600" />
                  {activeBlock.biomeName}
                </span>
              )}

              {activeBlock.status === 'clouded' && (
                <span className="inline-flex items-center gap-1 rounded-full bg-neutral-800 px-2.5 py-0.5 text-[10px] font-black uppercase text-white">
                  Clouded (Admin Peek)
                </span>
              )}

              {isGoldStatus(activeBlock.status) && (
                <span className="inline-flex items-center gap-1 rounded-full border border-amber-600 bg-amber-300 px-2.5 py-0.5 text-[10px] font-black uppercase text-amber-950">
                  <Award className="h-3 w-3" /> Gold Mastered
                </span>
              )}
              {isClearedStatus(activeBlock.status) && (
                <span className="inline-flex items-center gap-1 rounded-full border border-red-600 bg-red-50 px-2.5 py-0.5 text-[10px] font-black uppercase text-red-700">
                  <CheckCircle2 className="h-3 w-3" /> Region Unlocked
                </span>
              )}
            </div>
            <h2 className="mt-2 text-2xl font-black tracking-tight">{activeBlock.title}</h2>
          </div>

          <div
            className={`rounded-xl border-2 p-4 ${
              activeIsBridge
                ? 'border-neutral-900 bg-slate-900 text-white'
                : activeIsIsland
                ? 'border-teal-800 bg-teal-50/70 text-neutral-950'
                : 'border-neutral-200 bg-neutral-50 text-neutral-900'
            }`}
          >
            <div
              className={`mb-1 text-[11px] font-black uppercase tracking-wider ${
                activeIsBridge
                  ? 'text-amber-300'
                  : activeIsIsland
                  ? 'text-teal-800'
                  : 'text-neutral-500'
              }`}
            >
              {activeIsBridge
                ? 'Bridge Synthesis Scope'
                : activeIsIsland
                ? 'Applied Case-Study Scope'
                : 'Concept Scope'}
            </div>
            <div className={activeIsBridge ? '[&_p]:text-neutral-100' : ''}>
              <FormattedText content={activeBlock.conceptScope || activeBlock.title} />
            </div>
          </div>

          <div className="space-y-2 text-xs text-neutral-600">
            <div className="flex items-center justify-between border-b border-neutral-200 py-2">
              <span className="font-bold text-neutral-800">Step 1: Inductive Progression</span>
              <span>
                {canPracticeInfinite
                  ? `Completed (${requiredLevelsForActive}/${requiredLevelsForActive})`
                  : `Level ${Math.min(activeBlock.currentLevel ?? 1, requiredLevelsForActive)} of ${requiredLevelsForActive}`}
              </span>
            </div>
            <div className="flex items-center justify-between border-b border-neutral-200 py-2">
              <span className="font-bold text-neutral-800">Step 2: Clear Frontier</span>
              <span>
                {activeIsBridge
                  ? 'Crosses open water to unlock next island'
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
          {splitError && (
            <div className="rounded-xl border border-red-300 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">
              {splitError}
            </div>
          )}

          <a
            href={`/course/${courseId}/block/${activeBlock.id}`}
            className={`flex w-full items-center justify-center gap-2 rounded-xl border-2 py-4 text-sm font-black uppercase tracking-wider text-white shadow-md transition hover:-translate-y-0.5 ${
              activeIsBridge
                ? 'border-neutral-900 bg-neutral-900 hover:border-red-600 hover:bg-red-600'
                : activeIsIsland
                ? 'border-teal-900 bg-teal-800 hover:border-red-600 hover:bg-red-600'
                : 'border-red-600 bg-red-600 hover:bg-red-700'
            }`}
          >
            <BookOpen className="h-4 w-4" />
            {activeIsBridge
              ? 'Challenge Sea Bridge →'
              : activeIsIsland
              ? 'Launch Application Atoll →'
              : 'Learn Block →'}
          </a>

          {!activeIsBridge && (
            <button
              type="button"
              onClick={handleSplitActiveBlock}
              disabled={splitting}
              className="flex w-full items-center justify-center gap-2 rounded-xl border border-neutral-300 bg-neutral-50 py-3 text-xs font-bold uppercase tracking-wider text-neutral-800 transition hover:border-red-600 hover:bg-white hover:text-red-600 disabled:opacity-50"
            >
              {splitting ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-red-600" />
                  Splitting into 3–4 Sub-Tiles...
                </>
              ) : (
                <>
                  <Scissors className="h-3.5 w-3.5 text-red-600" />
                  Split Broad Tile into Sub-Tiles
                </>
              )}
            </button>
          )}

          {canPracticeInfinite && (
            <a
              href={`/course/${courseId}/block/${activeBlock.id}?mode=practice`}
              className="flex w-full items-center justify-center gap-2 rounded-xl border-2 border-neutral-900 bg-white py-3.5 text-sm font-black uppercase tracking-wider text-neutral-900 shadow-sm transition hover:-translate-y-0.5 hover:bg-neutral-100"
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
