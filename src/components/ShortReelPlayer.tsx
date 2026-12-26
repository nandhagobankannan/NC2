import React, { useEffect, useRef, useState } from 'react';
import { safeExternalUrl } from '../lib/api';

interface YTPlayerInstance {
  playVideo: () => void;
  pauseVideo: () => void;
  mute: () => void;
  unMute: () => void;
  isMuted: () => boolean;
  seekTo: (seconds: number, allowSeekAhead?: boolean) => void;
  getCurrentTime: () => number;
  getDuration: () => number;
  getPlaybackQuality?: () => string;
  getAvailableQualityLevels?: () => string[];
  setPlaybackQuality?: (suggestedQuality: string) => void;
  setPlaybackQualityRange?: (minQuality: string, maxQuality: string) => void;
  destroy: () => void;
}

interface YTNamespace {
  Player: new (
    element: HTMLElement | string,
    config: {
      videoId: string;
      width?: string | number;
      height?: string | number;
      playerVars?: Record<string, string | number>;
      events?: {
        onReady?: (event: { target: YTPlayerInstance }) => void;
        onStateChange?: (event: { data: number; target: YTPlayerInstance }) => void;
        onPlaybackQualityChange?: (event: { data: string; target: YTPlayerInstance }) => void;
      };
    }
  ) => YTPlayerInstance;
  PlayerState: {
    ENDED: number;
    PLAYING: number;
    PAUSED: number;
    BUFFERING: number;
  };
}

declare global {
  interface Window {
    YT?: YTNamespace;
    onYouTubeIframeAPIReady?: () => void;
  }
}

let ytApiPromise: Promise<YTNamespace> | null = null;

function loadYouTubeIframeApi(): Promise<YTNamespace> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('No window'));
  }
  if (window.YT?.Player) {
    return Promise.resolve(window.YT);
  }
  if (ytApiPromise) {
    return ytApiPromise;
  }
  ytApiPromise = new Promise<YTNamespace>((resolve, reject) => {
    const prevCallback = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      if (typeof prevCallback === 'function') prevCallback();
      if (window.YT?.Player) resolve(window.YT);
      else reject(new Error('YouTube API failed to initialize.'));
    };
    const existing = document.querySelector<HTMLScriptElement>(
      'script[src="https://www.youtube.com/iframe_api"]'
    );
    if (!existing) {
      const script = document.createElement('script');
      script.src = 'https://www.youtube.com/iframe_api';
      script.async = true;
      script.onerror = () => {
        ytApiPromise = null;
        reject(new Error('Could not load YouTube Player API.'));
      };
      document.head.appendChild(script);
    }
    window.setTimeout(() => {
      if (window.YT?.Player) {
        resolve(window.YT);
      }
    }, 800);
  });
  return ytApiPromise;
}

function formatTime(sec: number): string {
  const safe = Number.isFinite(sec) && sec > 0 ? Math.floor(sec) : 0;
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

interface ShortReelPlayerProps {
  videoId: string;
  title?: string;
  watchUrl?: string;
}

export const ShortReelPlayer: React.FC<ShortReelPlayerProps> = ({ videoId, title, watchUrl }) => {
  const hostRef = useRef<HTMLDivElement>(null);
  const playerRef = useRef<YTPlayerInstance | null>(null);
  const seekingRef = useRef(false);

  const [ready, setReady] = useState(false);
  const [apiFailed, setApiFailed] = useState(false);
  const [isPlaying, setIsPlaying] = useState(true);
  const [isMuted, setIsMuted] = useState(true);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [isMaximized, setIsMaximized] = useState(false);

  const safeWatchUrl = safeExternalUrl(watchUrl);

  useEffect(() => {
    if (!isMaximized) return undefined;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsMaximized(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isMaximized]);

  useEffect(() => {
    let cancelled = false;
    setReady(false);
    setApiFailed(false);
    setIsPlaying(true);
    setIsMuted(true);
    setCurrentTime(0);
    setDuration(0);

    const mountNode = hostRef.current;
    if (!mountNode || !videoId) return undefined;

    mountNode.innerHTML = '';
    const innerTarget = document.createElement('div');
    innerTarget.className = 'w-full h-full';
    mountNode.appendChild(innerTarget);

    let qualityNudgeCount = 0;
    const requestHdQuality = (target: YTPlayerInstance) => {
      try {
        const levels = target.getAvailableQualityLevels?.() || [];
        const preferred =
          ['highres', 'hd2160', 'hd1440', 'hd1080', 'hd720'].find((q) => levels.includes(q)) ||
          'hd1080';
        target.setPlaybackQualityRange?.('hd720', preferred);
        target.setPlaybackQuality?.(preferred);
      } catch {
        // Ignore if YouTube blocks quality hints on this client
      }
    };

    loadYouTubeIframeApi()
      .then((YT) => {
        if (cancelled) return;
        const player = new YT.Player(innerTarget, {
          videoId,
          width: '100%',
          height: '100%',
          playerVars: {
            autoplay: 1,
            mute: 1,
            controls: 0,
            disablekb: 1,
            fs: 0,
            rel: 0,
            modestbranding: 1,
            iv_load_policy: 3,
            playsinline: 1,
            loop: 1,
            playlist: videoId,
            vq: 'hd1080',
            enablejsapi: 1,
            origin: window.location.origin,
          },
          events: {
            onReady: (ev) => {
              if (cancelled) return;
              const iframe = mountNode.querySelector('iframe');
              if (iframe) {
                iframe.title = title || 'Neydhal Styling Short';
                iframe.className = 'absolute inset-0 w-full h-full border-0 pointer-events-none';
                iframe.setAttribute(
                  'allow',
                  'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture'
                );
              }
              requestHdQuality(ev.target);
              ev.target.mute();
              ev.target.playVideo();
              const dur = Number(ev.target.getDuration()) || 0;
              setDuration(dur);
              setIsMuted(true);
              setReady(true);
            },
            onStateChange: (ev) => {
              if (cancelled) return;
              const states = YT.PlayerState;
              if (ev.data === states.ENDED) {
                ev.target.seekTo(0, true);
                ev.target.playVideo();
                requestHdQuality(ev.target);
                setCurrentTime(0);
                setIsPlaying(true);
              } else if (ev.data === states.BUFFERING || ev.data === states.PLAYING) {
                requestHdQuality(ev.target);
                if (ev.data === states.PLAYING) {
                  setIsPlaying(true);
                  const dur = Number(ev.target.getDuration()) || 0;
                  if (dur > 0) setDuration(dur);
                }
              } else if (ev.data === states.PAUSED) {
                setIsPlaying(false);
              }
            },
            onPlaybackQualityChange: (ev) => {
              if (cancelled || qualityNudgeCount >= 2) return;
              const hdLevels = new Set(['highres', 'hd2160', 'hd1440', 'hd1080', 'hd720']);
              if (!hdLevels.has(ev.data)) {
                qualityNudgeCount += 1;
                requestHdQuality(ev.target);
              }
            },
          },
        });
        playerRef.current = player;
      })
      .catch(() => {
        if (!cancelled) setApiFailed(true);
      });

    return () => {
      cancelled = true;
      try {
        playerRef.current?.destroy();
      } catch {
        // ignore destroy errors
      }
      playerRef.current = null;
    };
  }, [videoId, title]);

  useEffect(() => {
    if (!ready) return undefined;
    const timer = window.setInterval(() => {
      const player = playerRef.current;
      if (!player || seekingRef.current) return;
      try {
        const cur = Number(player.getCurrentTime()) || 0;
        const dur = Number(player.getDuration()) || 0;
        setCurrentTime(cur);
        if (dur > 0) setDuration(dur);
        setIsMuted(Boolean(player.isMuted()));
      } catch {
        // ignore transient player read errors
      }
    }, 250);
    return () => window.clearInterval(timer);
  }, [ready]);

  const handleTogglePlay = () => {
    const player = playerRef.current;
    if (!player || !ready) return;
    try {
      if (isPlaying) {
        player.pauseVideo();
        setIsPlaying(false);
      } else {
        player.playVideo();
        setIsPlaying(true);
      }
    } catch {
      // ignore
    }
  };

  const handleToggleMute = (e: React.MouseEvent) => {
    e.stopPropagation();
    const player = playerRef.current;
    if (!player || !ready) return;
    try {
      if (isMuted) {
        player.unMute();
        setIsMuted(false);
      } else {
        player.mute();
        setIsMuted(true);
      }
    } catch {
      // ignore
    }
  };

  const handleSeekInput = (e: React.ChangeEvent<HTMLInputElement>) => {
    const nextTime = Number(e.target.value) || 0;
    seekingRef.current = true;
    setCurrentTime(nextTime);
  };

  const handleSeekCommit = (value: number) => {
    const player = playerRef.current;
    if (player && ready) {
      try {
        player.seekTo(value, true);
      } catch {
        // ignore
      }
    }
    window.setTimeout(() => {
      seekingRef.current = false;
    }, 150);
  };

  const progressPct = duration > 0 ? Math.min(100, Math.max(0, (currentTime / duration) * 100)) : 0;

  const topActions = (
    <div
      onClick={(e) => e.stopPropagation()}
      className="absolute top-2.5 right-2.5 z-20 flex items-center gap-1.5"
    >
      {safeWatchUrl && (
        <a
          href={safeWatchUrl}
          target="_blank"
          rel="noopener noreferrer"
          aria-label="View video on YouTube"
          title="View on YouTube"
          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full bg-black/55 hover:bg-black/75 text-white text-[10px] sm:text-[11px] font-semibold backdrop-blur-xs border border-white/15 transition-colors shadow-sm"
        >
          <i className="fa-solid fa-up-right-from-square text-[10px]" aria-hidden="true" />
          <span>View</span>
        </a>
      )}
      <button
        type="button"
        onClick={() => setIsMaximized((prev) => !prev)}
        aria-label={isMaximized ? 'Exit maximized view' : 'Maximize video'}
        title={isMaximized ? 'Minimize' : 'Maximize'}
        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full bg-black/55 hover:bg-black/75 text-white text-[10px] sm:text-[11px] font-semibold backdrop-blur-xs border border-white/15 transition-colors shadow-sm cursor-pointer"
      >
        <i
          className={`fa-solid ${isMaximized ? 'fa-compress' : 'fa-expand'} text-[10px]`}
          aria-hidden="true"
        />
        <span className="hidden sm:inline">{isMaximized ? 'Minimize' : 'Maximize'}</span>
      </button>
    </div>
  );

  const outerClass = isMaximized
    ? 'fixed inset-0 z-[100] bg-black/95 flex items-center justify-center p-3 sm:p-6'
    : 'relative w-full h-full';

  const frameClass = isMaximized
    ? 'relative h-full max-h-[92dvh] aspect-[9/16] max-w-full rounded-2xl overflow-hidden bg-rosewood-dark shadow-2xl select-none'
    : 'relative w-full h-full overflow-hidden bg-rosewood-dark select-none';

  if (apiFailed) {
    return (
      <div
        className={outerClass}
        onClick={isMaximized ? () => setIsMaximized(false) : undefined}
        role={isMaximized ? 'dialog' : undefined}
        aria-modal={isMaximized ? true : undefined}
        aria-label={isMaximized ? title || 'Maximized video' : undefined}
      >
        <div
          className={frameClass}
          onClick={isMaximized ? (e) => e.stopPropagation() : undefined}
        >
          <iframe
            title={title || 'Neydhal Styling Short'}
            src={`https://www.youtube.com/embed/${encodeURIComponent(videoId)}?autoplay=1&mute=1&loop=1&playlist=${encodeURIComponent(videoId)}&controls=0&modestbranding=1&rel=0&playsinline=1&iv_load_policy=3&disablekb=1&fs=0&vq=hd1080`}
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
            className="absolute inset-0 w-full h-full border-0"
          />
          {topActions}
        </div>
      </div>
    );
  }

  return (
    <div
      className={outerClass}
      onClick={isMaximized ? () => setIsMaximized(false) : undefined}
      role={isMaximized ? 'dialog' : undefined}
      aria-modal={isMaximized ? true : undefined}
      aria-label={isMaximized ? title || 'Maximized video' : undefined}
    >
      <div
        className={frameClass}
        onClick={isMaximized ? (e) => e.stopPropagation() : undefined}
      >
        {/* Hidden-chrome YouTube IFrame mount (slightly overscaled vertically to mask top/bottom YT bars) */}
        <div
          ref={hostRef}
          className="absolute inset-x-0 -top-[12%] -bottom-[12%] w-full pointer-events-none"
        />

        {/* Transparent click layer to toggle Play/Pause & keep YouTube hover UI hidden */}
        <button
          type="button"
          onClick={handleTogglePlay}
          aria-label={isPlaying ? 'Pause video' : 'Play video'}
          className="absolute inset-0 z-10 w-full h-full bg-transparent cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-gold-soft"
        >
          {!isPlaying && ready && (
            <span className="inline-flex items-center justify-center w-12 h-12 sm:w-14 sm:h-14 rounded-full bg-black/60 text-white shadow-lg backdrop-blur-xs">
              <i className="fa-solid fa-play text-base sm:text-lg ml-0.5" aria-hidden="true" />
            </span>
          )}
        </button>

        {/* Top-right View & Maximize/Minimize actions */}
        {topActions}

        {/* Bottom Custom Seek & Playback Controls */}
      <div
        onClick={(e) => e.stopPropagation()}
        className="absolute inset-x-0 bottom-0 z-20 px-2.5 sm:px-3 pt-6 pb-2.5 sm:pb-3 bg-gradient-to-t from-black/85 via-black/45 to-transparent space-y-1.5"
      >
        {/* Seek bar */}
        <div className="flex items-center gap-2">
          <input
            type="range"
            min={0}
            max={duration > 0 ? duration : 100}
            step={0.1}
            value={Math.min(currentTime, duration > 0 ? duration : 100)}
            disabled={!ready || duration <= 0}
            onChange={handleSeekInput}
            onPointerUp={(e) => handleSeekCommit(Number((e.target as HTMLInputElement).value))}
            onMouseUp={(e) => handleSeekCommit(Number((e.target as HTMLInputElement).value))}
            onTouchEnd={(e) => handleSeekCommit(Number((e.target as HTMLInputElement).value))}
            onKeyUp={(e) => handleSeekCommit(Number((e.target as HTMLInputElement).value))}
            aria-label="Seek video position"
            className="w-full h-1.5 rounded-full appearance-none cursor-pointer accent-[#E3C17D] disabled:opacity-50"
            style={{
              background: `linear-gradient(to right, #E3C17D ${progressPct}%, rgba(255,255,255,0.35) ${progressPct}%)`,
            }}
          />
        </div>

        {/* Play/Pause, Timestamp, Audio toggle */}
        <div className="flex items-center justify-between gap-2 text-white">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              disabled={!ready}
              onClick={handleTogglePlay}
              aria-label={isPlaying ? 'Pause' : 'Play'}
              className="inline-flex items-center justify-center w-7 h-7 rounded-full bg-white/15 hover:bg-white/25 transition-colors disabled:opacity-50 cursor-pointer shrink-0"
            >
              <i
                className={`fa-solid ${isPlaying ? 'fa-pause' : 'fa-play'} text-[11px] ${!isPlaying ? 'ml-0.5' : ''}`}
                aria-hidden="true"
              />
            </button>
            <span className="text-[10px] sm:text-[11px] font-medium tabular-nums text-white/90 truncate">
              {formatTime(currentTime)} / {formatTime(duration)}
            </span>
          </div>

          <button
            type="button"
            disabled={!ready}
            onClick={handleToggleMute}
            aria-label={isMuted ? 'Unmute audio' : 'Mute audio'}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white/15 hover:bg-white/25 text-[10px] font-semibold transition-colors disabled:opacity-50 cursor-pointer shrink-0"
          >
            <i
              className={`fa-solid ${isMuted ? 'fa-volume-xmark' : 'fa-volume-high'} text-[10px]`}
              aria-hidden="true"
            />
            <span className="hidden sm:inline">{isMuted ? 'Muted' : 'Sound'}</span>
          </button>
        </div>
      </div>
      </div>
    </div>
  );
};
