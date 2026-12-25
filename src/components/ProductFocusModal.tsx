import React, { useCallback, useEffect, useRef, useState } from 'react';

interface ProductFocusModalProps {
  open: boolean;
  images: string[];
  initialIndex: number;
  title: string;
  onClose: () => void;
  onIndexChange?: (idx: number) => void;
}

const MIN_SCALE = 1;
const MAX_SCALE = 4;
const ZOOM_STEP = 0.5;

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

export const ProductFocusModal: React.FC<ProductFocusModalProps> = ({
  open,
  images,
  initialIndex,
  title,
  onClose,
  onIndexChange,
}) => {
  const [index, setIndex] = useState(initialIndex);
  const [scale, setScale] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [isAnimating, setIsAnimating] = useState(false);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const scaleRef = useRef(1);
  const panRef = useRef({ x: 0, y: 0 });
  const lastTapRef = useRef<{ time: number; x: number; y: number }>({ time: 0, x: 0, y: 0 });
  const dragRef = useRef<{
    active: boolean;
    moved: boolean;
    startX: number;
    startY: number;
    panX: number;
    panY: number;
  }>({ active: false, moved: false, startX: 0, startY: 0, panX: 0, panY: 0 });
  const touchRef = useRef<{
    mode: 'none' | 'pinch' | 'single';
    startX: number;
    startY: number;
    panX: number;
    panY: number;
    moved: boolean;
    pinchDist: number;
    pinchScale: number;
    lastTouchEnd: number;
  }>({
    mode: 'none',
    startX: 0,
    startY: 0,
    panX: 0,
    panY: 0,
    moved: false,
    pinchDist: 1,
    pinchScale: 1,
    lastTouchEnd: 0,
  });

  scaleRef.current = scale;
  panRef.current = pan;

  const clampPan = useCallback((nextX: number, nextY: number, nextScale: number) => {
    if (nextScale <= 1.01) return { x: 0, y: 0 };
    const stage = stageRef.current;
    const img = imgRef.current;
    if (!stage || !img) return { x: nextX, y: nextY };
    const stageRect = stage.getBoundingClientRect();
    const baseW = img.offsetWidth || stageRect.width;
    const baseH = img.offsetHeight || stageRect.height;
    const maxX = Math.max(0, (baseW * nextScale - stageRect.width) / 2 + 40);
    const maxY = Math.max(0, (baseH * nextScale - stageRect.height) / 2 + 40);
    return { x: clamp(nextX, -maxX, maxX), y: clamp(nextY, -maxY, maxY) };
  }, []);

  const applyZoom = useCallback(
    (rawScale: number, anchorX?: number, anchorY?: number, animate = false) => {
      const nextScale = clamp(Math.round(rawScale * 100) / 100, MIN_SCALE, MAX_SCALE);
      const prevScale = scaleRef.current;
      let nextPan = { x: panRef.current.x, y: panRef.current.y };

      if (nextScale <= 1.01) {
        nextPan = { x: 0, y: 0 };
      } else if (
        typeof anchorX === 'number' &&
        typeof anchorY === 'number' &&
        stageRef.current &&
        prevScale > 0
      ) {
        const rect = stageRef.current.getBoundingClientRect();
        const cx = rect.left + rect.width / 2;
        const cy = rect.top + rect.height / 2;
        const ratio = nextScale / prevScale;
        nextPan = clampPan(
          anchorX - cx - (anchorX - cx - panRef.current.x) * ratio,
          anchorY - cy - (anchorY - cy - panRef.current.y) * ratio,
          nextScale
        );
      } else {
        nextPan = clampPan(panRef.current.x, panRef.current.y, nextScale);
      }

      setIsAnimating(animate);
      scaleRef.current = nextScale;
      panRef.current = nextPan;
      setScale(nextScale);
      setPan(nextPan);
    },
    [clampPan]
  );

  const goToSlide = useCallback(
    (nextIdx: number) => {
      if (images.length === 0) return;
      const wrapped = ((nextIdx % images.length) + images.length) % images.length;
      setIndex(wrapped);
      onIndexChange?.(wrapped);
      setIsAnimating(false);
      scaleRef.current = 1;
      panRef.current = { x: 0, y: 0 };
      setScale(1);
      setPan({ x: 0, y: 0 });
    },
    [images.length, onIndexChange]
  );

  useEffect(() => {
    if (!open) return;
    setIndex(clamp(initialIndex, 0, Math.max(0, images.length - 1)));
    setScale(1);
    setPan({ x: 0, y: 0 });
    setIsAnimating(false);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [open, initialIndex, images.length]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      else if (e.key === 'ArrowLeft' && images.length > 1) goToSlide(index - 1);
      else if (e.key === 'ArrowRight' && images.length > 1) goToSlide(index + 1);
      else if (e.key === '+' || e.key === '=') applyZoom(scaleRef.current + ZOOM_STEP, undefined, undefined, true);
      else if (e.key === '-' || e.key === '_') applyZoom(scaleRef.current - ZOOM_STEP, undefined, undefined, true);
      else if (e.key === '0') applyZoom(1, undefined, undefined, true);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose, images.length, index, goToSlide, applyZoom]);

  // Attach non-passive wheel & touchmove listeners for smooth zoom/pinch without scrolling page
  useEffect(() => {
    if (!open) return;
    const stage = stageRef.current;
    if (!stage) return;

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const delta = e.deltaY < 0 ? 0.35 : -0.35;
      applyZoom(scaleRef.current + delta, e.clientX, e.clientY, false);
    };

    const onTouchMove = (e: TouchEvent) => {
      if (touchRef.current.mode === 'pinch' && e.touches.length === 2) {
        e.preventDefault();
        const t1 = e.touches[0];
        const t2 = e.touches[1];
        const dist = Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY);
        const midX = (t1.clientX + t2.clientX) / 2;
        const midY = (t1.clientY + t2.clientY) / 2;
        applyZoom(touchRef.current.pinchScale * (dist / Math.max(1, touchRef.current.pinchDist)), midX, midY, false);
      } else if (touchRef.current.mode === 'single' && e.touches.length === 1) {
        const dx = e.touches[0].clientX - touchRef.current.startX;
        const dy = e.touches[0].clientY - touchRef.current.startY;
        if (Math.hypot(dx, dy) > 8) touchRef.current.moved = true;
        if (scaleRef.current > 1.01) {
          e.preventDefault();
          const clamped = clampPan(touchRef.current.panX + dx, touchRef.current.panY + dy, scaleRef.current);
          setIsAnimating(false);
          panRef.current = clamped;
          setPan(clamped);
        }
      }
    };

    stage.addEventListener('wheel', onWheel, { passive: false });
    stage.addEventListener('touchmove', onTouchMove, { passive: false });
    return () => {
      stage.removeEventListener('wheel', onWheel);
      stage.removeEventListener('touchmove', onTouchMove);
    };
  }, [open, applyZoom, clampPan]);

  if (!open || images.length === 0) return null;

  const activeUrl = images[index] || images[0];
  const zoomPct = Math.round(scale * 100);
  const canMulti = images.length > 1;

  const handleMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (Date.now() - touchRef.current.lastTouchEnd < 700) return;
    if (e.button !== 0 || (e.target as HTMLElement).closest('button')) return;
    dragRef.current = {
      active: true,
      moved: false,
      startX: e.clientX,
      startY: e.clientY,
      panX: panRef.current.x,
      panY: panRef.current.y,
    };
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!dragRef.current.active) return;
    const dx = e.clientX - dragRef.current.startX;
    const dy = e.clientY - dragRef.current.startY;
    if (Math.hypot(dx, dy) > 4) dragRef.current.moved = true;
    if (scaleRef.current > 1.01) {
      const clamped = clampPan(dragRef.current.panX + dx, dragRef.current.panY + dy, scaleRef.current);
      setIsAnimating(false);
      panRef.current = clamped;
      setPan(clamped);
    }
  };

  const handleMouseUp = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!dragRef.current.active) return;
    const moved = dragRef.current.moved;
    dragRef.current.active = false;
    if (Date.now() - touchRef.current.lastTouchEnd < 700) return;
    if (!moved && !(e.target as HTMLElement).closest('button')) {
      const now = Date.now();
      const prev = lastTapRef.current;
      const isDouble = now - prev.time < 320 && Math.hypot(e.clientX - prev.x, e.clientY - prev.y) < 40;
      if (isDouble) {
        lastTapRef.current = { time: 0, x: 0, y: 0 };
        if (scaleRef.current <= 1.02) applyZoom(2.5, e.clientX, e.clientY, true);
        else applyZoom(1, undefined, undefined, true);
      } else {
        lastTapRef.current = { time: now, x: e.clientX, y: e.clientY };
      }
    }
  };

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button')) return;
    if (e.touches.length === 2) {
      const dist = Math.hypot(
        e.touches[1].clientX - e.touches[0].clientX,
        e.touches[1].clientY - e.touches[0].clientY
      );
      touchRef.current.mode = 'pinch';
      touchRef.current.pinchDist = Math.max(1, dist);
      touchRef.current.pinchScale = scaleRef.current;
    } else if (e.touches.length === 1) {
      touchRef.current.mode = 'single';
      touchRef.current.moved = false;
      touchRef.current.startX = e.touches[0].clientX;
      touchRef.current.startY = e.touches[0].clientY;
      touchRef.current.panX = panRef.current.x;
      touchRef.current.panY = panRef.current.y;
    }
  };

  const handleTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    touchRef.current.lastTouchEnd = Date.now();
    if (e.touches.length === 1 && touchRef.current.mode === 'pinch') {
      touchRef.current.mode = 'single';
      touchRef.current.startX = e.touches[0].clientX;
      touchRef.current.startY = e.touches[0].clientY;
      touchRef.current.panX = panRef.current.x;
      touchRef.current.panY = panRef.current.y;
      touchRef.current.moved = true;
      return;
    }
    if (e.touches.length === 0 && touchRef.current.mode === 'single') {
      const changed = e.changedTouches[0];
      if (!touchRef.current.moved && changed) {
        const now = Date.now();
        const prev = lastTapRef.current;
        const isDouble =
          now - prev.time < 320 && Math.hypot(changed.clientX - prev.x, changed.clientY - prev.y) < 40;
        if (isDouble) {
          lastTapRef.current = { time: 0, x: 0, y: 0 };
          if (scaleRef.current <= 1.02) applyZoom(2.5, changed.clientX, changed.clientY, true);
          else applyZoom(1, undefined, undefined, true);
        } else {
          lastTapRef.current = { time: now, x: changed.clientX, y: changed.clientY };
        }
      } else if (touchRef.current.moved && changed && scaleRef.current <= 1.02 && canMulti) {
        const dx = changed.clientX - touchRef.current.startX;
        const dy = changed.clientY - touchRef.current.startY;
        if (Math.abs(dx) > 55 && Math.abs(dx) > Math.abs(dy) * 1.4) {
          goToSlide(dx < 0 ? index + 1 : index - 1);
        }
      }
      touchRef.current.mode = 'none';
    }
  };

  return (
    <div
      id="product-focus-page"
      role="dialog"
      aria-modal="true"
      aria-labelledby="focus-view-title"
      className="fixed inset-0 z-[100] bg-[#0F0816] text-white flex flex-col select-none"
    >
      {/* Top Bar */}
      <header className="shrink-0 flex items-center justify-between gap-2.5 px-3 sm:px-6 py-2.5 sm:py-3 bg-[#1A0D27]/95 border-b border-white/10 backdrop-blur-md">
        <div className="min-w-0 flex-1 flex items-center gap-2">
          <h2
            id="focus-view-title"
            className="font-display text-sm sm:text-base font-semibold text-white truncate"
          >
            {title}
          </h2>
          {canMulti && (
            <span className="shrink-0 px-2 py-0.5 rounded bg-white/10 text-gold-soft text-[11px] font-semibold tabular-nums">
              {index + 1} / {images.length}
            </span>
          )}
        </div>

        {/* Desktop Zoom Controls */}
        <div className="hidden sm:flex items-center gap-2 shrink-0">
          <div className="inline-flex items-center rounded-lg bg-white/10 border border-white/15 p-0.5">
            <button
              id="focus-zoom-out-btn"
              type="button"
              disabled={scale <= MIN_SCALE + 0.01}
              onClick={() => applyZoom(scale - ZOOM_STEP, undefined, undefined, true)}
              aria-label="Zoom out"
              title="Zoom Out"
              className="w-8 h-8 rounded-md flex items-center justify-center text-white/90 hover:bg-white/15 disabled:opacity-35 disabled:pointer-events-none transition-colors cursor-pointer"
            >
              <i className="fa-solid fa-magnifying-glass-minus text-xs" aria-hidden="true" />
            </button>
            <span
              id="focus-zoom-label"
              className="min-w-[46px] text-center text-xs font-semibold tabular-nums text-gold-soft px-1"
            >
              {zoomPct}%
            </span>
            <button
              id="focus-zoom-in-btn"
              type="button"
              disabled={scale >= MAX_SCALE - 0.01}
              onClick={() => applyZoom(scale + ZOOM_STEP, undefined, undefined, true)}
              aria-label="Zoom in"
              title="Zoom In"
              className="w-8 h-8 rounded-md flex items-center justify-center text-white/90 hover:bg-white/15 disabled:opacity-35 disabled:pointer-events-none transition-colors cursor-pointer"
            >
              <i className="fa-solid fa-magnifying-glass-plus text-xs" aria-hidden="true" />
            </button>
          </div>

          <button
            id="focus-zoom-reset-btn"
            type="button"
            disabled={scale <= MIN_SCALE + 0.01}
            onClick={() => applyZoom(1, undefined, undefined, true)}
            aria-label="Reset zoom"
            title="Reset Zoom"
            className="h-9 px-2.5 rounded-lg bg-white/10 hover:bg-white/20 border border-white/15 text-xs font-medium text-white/90 disabled:opacity-35 disabled:pointer-events-none transition-colors cursor-pointer"
          >
            1x
          </button>
        </div>

        <button
          id="focus-close-btn"
          type="button"
          onClick={onClose}
          aria-label="Close focused view"
          className="h-9 px-3 sm:px-3.5 rounded-lg bg-[#D4AF37] hover:bg-[#E5C158] text-[#2F094B] font-semibold text-xs sm:text-sm inline-flex items-center gap-1.5 shadow-md transition-colors cursor-pointer shrink-0"
        >
          <i className="fa-solid fa-xmark text-sm" aria-hidden="true" />
          <span>Close</span>
        </button>
      </header>

      {/* Interactive Zoom & Pan Stage */}
      <div
        ref={stageRef}
        id="focus-stage"
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={handleMouseUp}
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
        className={`relative flex-1 min-h-0 w-full overflow-hidden flex items-center justify-center touch-none ${
          scale > 1.01 ? 'cursor-grab active:cursor-grabbing' : 'cursor-zoom-in'
        }`}
      >
        <img
          ref={imgRef}
          id="focus-stage-img"
          src={activeUrl}
          alt={title}
          referrerPolicy="no-referrer"
          draggable={false}
          style={{
            transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${scale})`,
            transition: isAnimating ? 'transform 180ms cubic-bezier(0.22, 1, 0.36, 1)' : 'none',
          }}
          className="max-w-[94vw] max-h-[76vh] sm:max-h-[80vh] w-auto h-auto object-contain select-none will-change-transform origin-center"
        />

        {canMulti && (
          <>
            <button
              id="focus-prev-btn"
              type="button"
              onClick={() => goToSlide(index - 1)}
              aria-label="Previous image"
              title="Previous Image"
              className="hidden sm:flex absolute left-4 top-1/2 -translate-y-1/2 z-20 w-11 h-11 rounded-full bg-black/55 hover:bg-black/80 text-white border border-white/25 shadow-lg items-center justify-center transition-all hover:scale-105 active:scale-95 cursor-pointer"
            >
              <i className="fa-solid fa-chevron-left text-sm" aria-hidden="true" />
            </button>
            <button
              id="focus-next-btn"
              type="button"
              onClick={() => goToSlide(index + 1)}
              aria-label="Next image"
              title="Next Image"
              className="hidden sm:flex absolute right-4 top-1/2 -translate-y-1/2 z-20 w-11 h-11 rounded-full bg-black/55 hover:bg-black/80 text-white border border-white/25 shadow-lg items-center justify-center transition-all hover:scale-105 active:scale-95 cursor-pointer"
            >
              <i className="fa-solid fa-chevron-right text-sm" aria-hidden="true" />
            </button>
          </>
        )}
      </div>

      {/* Bottom Bar: Thumb-friendly One-Handed Mobile Zoom Dock + Dots & Hint */}
      <footer className="shrink-0 px-3 sm:px-6 pt-2.5 pb-[max(0.75rem,env(safe-area-inset-bottom))] bg-[#1A0D27]/95 border-t border-white/10 backdrop-blur-md space-y-2.5">
        {/* One-Handed Mobile Zoom Slider & Buttons */}
        <div className="sm:hidden space-y-2.5">
          <div className="flex items-center gap-3 px-1">
            <span className="text-[11px] font-semibold text-white/75 tabular-nums w-9">1x</span>
            <input
              type="range"
              min={MIN_SCALE}
              max={MAX_SCALE}
              step={0.1}
              value={scale}
              onChange={(e) => applyZoom(Number(e.target.value), undefined, undefined, false)}
              aria-label="Zoom level slider"
              className="flex-1 h-2 rounded-lg appearance-none bg-white/20 accent-[#E3C17D] cursor-pointer"
            />
            <span className="text-[11px] font-semibold text-gold-soft tabular-nums w-10 text-right">
              {zoomPct}%
            </span>
          </div>

          <div className="flex items-center justify-between gap-2">
            {canMulti ? (
              <div className="inline-flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => goToSlide(index - 1)}
                  aria-label="Previous image"
                  className="w-11 h-11 rounded-xl bg-white/10 active:bg-white/20 border border-white/15 flex items-center justify-center text-white cursor-pointer"
                >
                  <i className="fa-solid fa-chevron-left text-sm" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => goToSlide(index + 1)}
                  aria-label="Next image"
                  className="w-11 h-11 rounded-xl bg-white/10 active:bg-white/20 border border-white/15 flex items-center justify-center text-white cursor-pointer"
                >
                  <i className="fa-solid fa-chevron-right text-sm" aria-hidden="true" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => applyZoom(1, undefined, undefined, true)}
                disabled={scale <= MIN_SCALE + 0.01}
                className="h-11 px-3.5 rounded-xl bg-white/10 active:bg-white/20 border border-white/15 text-xs font-semibold text-white/90 disabled:opacity-35 cursor-pointer"
              >
                Reset 1x
              </button>
            )}

            <div className="inline-flex items-center gap-1.5">
              <button
                type="button"
                disabled={scale <= MIN_SCALE + 0.01}
                onClick={() => applyZoom(scale - ZOOM_STEP, undefined, undefined, true)}
                aria-label="Zoom out"
                className="w-11 h-11 rounded-xl bg-white/10 active:bg-white/20 border border-white/15 flex items-center justify-center text-white disabled:opacity-35 cursor-pointer"
              >
                <i className="fa-solid fa-magnifying-glass-minus text-sm" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() =>
                  applyZoom(scale > 1.02 ? 1 : 2.5, undefined, undefined, true)
                }
                aria-label={scale > 1.02 ? 'Reset to 1x' : 'Zoom to 2.5x'}
                className="h-11 min-w-[54px] px-2.5 rounded-xl bg-[#431067] border border-gold-soft/50 text-xs font-bold text-gold-soft tabular-nums cursor-pointer"
              >
                {scale > 1.02 ? '1x' : '2.5x'}
              </button>
              <button
                type="button"
                disabled={scale >= MAX_SCALE - 0.01}
                onClick={() => applyZoom(scale + ZOOM_STEP, undefined, undefined, true)}
                aria-label="Zoom in"
                className="w-11 h-11 rounded-xl bg-white/10 active:bg-white/20 border border-white/15 flex items-center justify-center text-white disabled:opacity-35 cursor-pointer"
              >
                <i className="fa-solid fa-magnifying-glass-plus text-sm" aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>

        {/* Dots & Desktop Hint */}
        <div className="flex flex-col sm:flex-row items-center justify-between gap-2">
          {canMulti && (
            <div className="flex items-center justify-center gap-1.5">
              {images.map((url, idx) => (
                <button
                  key={`${url}-${idx}`}
                  type="button"
                  onClick={() => goToSlide(idx)}
                  aria-label={`View image ${idx + 1}`}
                  className={`h-2 rounded-full transition-all cursor-pointer ${
                    idx === index ? 'w-6 bg-gold-soft' : 'w-2 bg-white/35 hover:bg-white/60'
                  }`}
                />
              ))}
            </div>
          )}
          <p className="text-[11px] text-white/65 text-center sm:ml-auto">
            {scale > 1.01
              ? 'Drag to inspect details · Double-tap or press 1x to reset'
              : 'Tap, click, scroll, slide, or pinch to zoom in'}
          </p>
        </div>
      </footer>
    </div>
  );
};
