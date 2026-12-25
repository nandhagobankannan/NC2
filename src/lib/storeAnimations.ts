const SVG_NS = 'http://www.w3.org/2000/svg';

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    return Boolean(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  } catch {
    return false;
  }
}

function findVisibleWishlistTarget(): { icon: HTMLElement; rect: DOMRect } | null {
  const candidateIds = [
    'bottom-nav-wishlist-link',
    'bottom-wishlist-count',
    'header-wishlist-link',
    'header-wishlist-count',
  ];
  for (const id of candidateIds) {
    const el = document.getElementById(id);
    if (!el) continue;
    const anchor = (el.closest('a, button') as HTMLElement | null) || el.parentElement;
    if (!anchor) continue;
    const rect = anchor.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      const icon = (anchor.querySelector('.fa-heart') || anchor.querySelector('i') || anchor) as HTMLElement;
      return { icon, rect: icon.getBoundingClientRect() };
    }
  }
  return null;
}

const wishlistPopTimers = new WeakMap<HTMLElement, number>();

export function playWishlistHeartAnimation(): void {
  if (typeof window === 'undefined' || !document.body || prefersReducedMotion()) return;
  const target = findVisibleWishlistTarget();
  if (!target || (target.rect.width === 0 && target.rect.height === 0)) return;

  const cx = target.rect.left + target.rect.width / 2;
  const cy = target.rect.top + target.rect.height / 2;
  const riseHeight = cy < 64 ? Math.max(18, Math.round(cy - 12)) : 38;

  const iconEl = target.icon;
  iconEl.classList.remove('nc-wl-icon-pop');
  void iconEl.offsetWidth;
  iconEl.classList.add('nc-wl-icon-pop');
  const prevTimer = wishlistPopTimers.get(iconEl);
  if (prevTimer) window.clearTimeout(prevTimer);
  wishlistPopTimers.set(
    iconEl,
    window.setTimeout(() => {
      iconEl.classList.remove('nc-wl-icon-pop');
    }, 480)
  );

  const layer = document.createElement('div');
  layer.setAttribute('aria-hidden', 'true');
  layer.style.position = 'fixed';
  layer.style.left = `${Math.round(cx)}px`;
  layer.style.top = `${Math.round(cy)}px`;
  layer.style.width = '0';
  layer.style.height = '0';
  layer.style.pointerEvents = 'none';
  layer.style.zIndex = '9999';

  const heart = document.createElement('div');
  heart.style.position = 'absolute';
  heart.style.left = '0';
  heart.style.top = '0';
  heart.style.width = '22px';
  heart.style.height = '22px';
  heart.style.setProperty('--nc-wl-y', `-${riseHeight}px`);
  heart.style.animation = 'nc-wl-heart-rise 780ms cubic-bezier(0.22,1,0.36,1) forwards';
  heart.style.filter = 'drop-shadow(0 2px 6px rgba(225,29,72,0.45))';

  const heartSvg = document.createElementNS(SVG_NS, 'svg');
  heartSvg.setAttribute('width', '22');
  heartSvg.setAttribute('height', '22');
  heartSvg.setAttribute('viewBox', '0 0 24 24');
  heartSvg.setAttribute('fill', 'none');

  const heartPath = document.createElementNS(SVG_NS, 'path');
  heartPath.setAttribute(
    'd',
    'M12 20.6C11.6 20.6 11.2 20.4 10.9 20.2C5.2 15.6 2 12.6 2 8.7C2 5.7 4.3 3.4 7.3 3.4C9.1 3.4 10.8 4.3 12 5.7C13.2 4.3 14.9 3.4 16.7 3.4C19.7 3.4 22 5.7 22 8.7C22 12.6 18.8 15.6 13.1 20.2C12.8 20.4 12.4 20.6 12 20.6Z'
  );
  heartPath.setAttribute('fill', '#E11D48');
  heartPath.setAttribute('stroke', '#F5D78E');
  heartPath.setAttribute('stroke-width', '1.6');
  heartPath.setAttribute('stroke-linejoin', 'round');
  heartSvg.appendChild(heartPath);
  heart.appendChild(heartSvg);
  layer.appendChild(heart);

  const sparkles = [
    { x: -13, y: -11, color: '#FB7185' },
    { x: 13, y: -11, color: '#FB7185' },
    { x: -8, y: -18, color: '#F5D78E' },
    { x: 9, y: -18, color: '#F5D78E' },
  ];
  for (const s of sparkles) {
    const dot = document.createElement('span');
    dot.style.position = 'absolute';
    dot.style.left = '0';
    dot.style.top = '-4px';
    dot.style.width = '5px';
    dot.style.height = '5px';
    dot.style.borderRadius = '9999px';
    dot.style.backgroundColor = s.color;
    dot.style.setProperty('--nc-wx', `${s.x}px`);
    dot.style.setProperty('--nc-wy', `${s.y}px`);
    dot.style.animation = 'nc-wl-sparkle 520ms ease-out forwards';
    layer.appendChild(dot);
  }

  document.body.appendChild(layer);
  window.setTimeout(() => {
    if (layer.parentNode) layer.parentNode.removeChild(layer);
  }, 900);
}

function findVisibleBagTarget(): { icon: HTMLElement; rect: DOMRect } | null {
  const candidateIds = ['bottom-nav-bag-btn', 'open-bag-btn'];
  for (const id of candidateIds) {
    const el = document.getElementById(id);
    if (!el) continue;
    const rect = el.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      const icon = (el.querySelector('.fa-bag-shopping') || el.querySelector('i') || el) as HTMLElement;
      return { icon, rect: icon.getBoundingClientRect() };
    }
  }
  return null;
}

const bagBounceTimers = new WeakMap<HTMLElement, number>();

export function playBagDropAnimation(addedQty = 1): void {
  if (typeof window === 'undefined' || !document.body || prefersReducedMotion()) return;
  const target = findVisibleBagTarget();
  if (!target || (target.rect.width === 0 && target.rect.height === 0)) return;

  const cx = target.rect.left + target.rect.width / 2;
  const cy = target.rect.top + target.rect.height / 2;
  const dropHeight = cy < 68 ? Math.max(20, Math.round(cy - 14)) : 52;

  const dropLayer = document.createElement('div');
  dropLayer.setAttribute('aria-hidden', 'true');
  dropLayer.style.position = 'fixed';
  dropLayer.style.left = `${Math.round(cx)}px`;
  dropLayer.style.top = `${Math.round(cy)}px`;
  dropLayer.style.width = '0';
  dropLayer.style.height = '0';
  dropLayer.style.pointerEvents = 'none';
  dropLayer.style.zIndex = '9999';

  const dress = document.createElement('div');
  dress.style.position = 'absolute';
  dress.style.left = '0';
  dress.style.top = '0';
  dress.style.width = '24px';
  dress.style.height = '24px';
  dress.style.setProperty('--nc-drop-y', `-${dropHeight}px`);
  dress.style.animation = 'nc-dress-drop-in 620ms cubic-bezier(0.32,0,0.67,0) forwards';
  dress.style.filter = 'drop-shadow(0 2px 5px rgba(47,9,75,0.45))';

  const dressSvg = document.createElementNS(SVG_NS, 'svg');
  dressSvg.setAttribute('width', '24');
  dressSvg.setAttribute('height', '24');
  dressSvg.setAttribute('viewBox', '0 0 24 24');
  dressSvg.setAttribute('fill', 'none');

  const hanger = document.createElementNS(SVG_NS, 'path');
  hanger.setAttribute('d', 'M9.5 3.5C9.5 2.4 10.6 1.5 12 1.5C13.4 1.5 14.5 2.4 14.5 3.5');
  hanger.setAttribute('stroke', '#431067');
  hanger.setAttribute('stroke-width', '1.5');
  hanger.setAttribute('stroke-linecap', 'round');

  const body = document.createElementNS(SVG_NS, 'path');
  body.setAttribute(
    'd',
    'M7.5 4.5L9.5 4.5L12 7.5L14.5 4.5L16.5 4.5L19.5 8.5L17 10.5L15.2 9.2L17.8 20.5C17.9 21 17.5 21.5 17 21.5H7C6.5 21.5 6.1 21 6.2 20.5L8.8 9.2L7 10.5L4.5 8.5L7.5 4.5Z'
  );
  body.setAttribute('fill', '#F2D082');
  body.setAttribute('stroke', '#431067');
  body.setAttribute('stroke-width', '1.6');
  body.setAttribute('stroke-linejoin', 'round');

  const waist = document.createElementNS(SVG_NS, 'path');
  waist.setAttribute('d', 'M8.6 11.2H15.4');
  waist.setAttribute('stroke', '#431067');
  waist.setAttribute('stroke-width', '1.2');
  waist.setAttribute('stroke-linecap', 'round');

  dressSvg.appendChild(hanger);
  dressSvg.appendChild(body);
  dressSvg.appendChild(waist);
  dress.appendChild(dressSvg);
  dropLayer.appendChild(dress);
  document.body.appendChild(dropLayer);

  const landTimer = window.setTimeout(() => {
    const iconEl = target.icon;
    iconEl.classList.remove('nc-bag-catch-anim');
    void iconEl.offsetWidth;
    iconEl.classList.add('nc-bag-catch-anim');
    const prevBounce = bagBounceTimers.get(iconEl);
    if (prevBounce) window.clearTimeout(prevBounce);
    bagBounceTimers.set(
      iconEl,
      window.setTimeout(() => {
        iconEl.classList.remove('nc-bag-catch-anim');
      }, 460)
    );

    const burstCoords = [
      { x: -13, y: -12, color: '#F2D082' },
      { x: 13, y: -12, color: '#F2D082' },
      { x: -7, y: -19, color: '#9D4EDD' },
      { x: 8, y: -19, color: '#E3C17D' },
    ];
    for (const s of burstCoords) {
      const dot = document.createElement('span');
      dot.style.position = 'absolute';
      dot.style.left = '0';
      dot.style.top = '-6px';
      dot.style.width = '5px';
      dot.style.height = '5px';
      dot.style.borderRadius = '9999px';
      dot.style.backgroundColor = s.color;
      dot.style.setProperty('--nc-sx', `${s.x}px`);
      dot.style.setProperty('--nc-sy', `${s.y}px`);
      dot.style.animation = 'nc-bag-sparkle-pop 440ms ease-out forwards';
      dropLayer.appendChild(dot);
    }

    if (addedQty > 0) {
      const delta = document.createElement('span');
      delta.textContent = `+${String(addedQty)}`;
      delta.style.position = 'absolute';
      delta.style.left = '0';
      delta.style.top = '-14px';
      delta.style.fontSize = '11px';
      delta.style.fontWeight = '800';
      delta.style.lineHeight = '1';
      delta.style.padding = '2px 5px';
      delta.style.borderRadius = '9999px';
      delta.style.backgroundColor = '#431067';
      delta.style.color = '#F5D78E';
      delta.style.border = '1px solid rgba(245,215,142,0.85)';
      delta.style.boxShadow = '0 2px 6px rgba(0,0,0,0.28)';
      delta.style.animation = 'nc-bag-delta-float 580ms ease-out forwards';
      dropLayer.appendChild(delta);
    }
  }, 460);

  window.setTimeout(() => {
    window.clearTimeout(landTimer);
    if (dropLayer.parentNode) dropLayer.parentNode.removeChild(dropLayer);
  }, 1150);
}

const confettiState: { rafId: number; canvas: HTMLCanvasElement | null; lastBurstAt: number } = {
  rafId: 0,
  canvas: null,
  lastBurstAt: 0,
};

function cleanupConfettiCanvas(): void {
  if (confettiState.rafId) {
    cancelAnimationFrame(confettiState.rafId);
    confettiState.rafId = 0;
  }
  if (confettiState.canvas && confettiState.canvas.parentNode) {
    confettiState.canvas.parentNode.removeChild(confettiState.canvas);
  }
  confettiState.canvas = null;
}

export function launchBagCelebrationConfetti(drawerPanel?: HTMLElement | null): void {
  if (typeof window === 'undefined' || !document.body || prefersReducedMotion()) return;
  const now = Date.now();
  if (now - confettiState.lastBurstAt < 450) return;
  confettiState.lastBurstAt = now;

  cleanupConfettiCanvas();

  const vw = Math.max(window.innerWidth || 0, document.documentElement.clientWidth || 0);
  const vh = Math.max(window.innerHeight || 0, document.documentElement.clientHeight || 0);
  if (!vw || !vh) return;

  const canvas = document.createElement('canvas');
  canvas.id = 'nc-bag-celebration-canvas';
  canvas.setAttribute('aria-hidden', 'true');
  canvas.style.position = 'fixed';
  canvas.style.inset = '0';
  canvas.style.width = '100vw';
  canvas.style.height = '100vh';
  canvas.style.pointerEvents = 'none';
  canvas.style.zIndex = '9999';

  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(vw * dpr);
  canvas.height = Math.round(vh * dpr);
  document.body.appendChild(canvas);
  confettiState.canvas = canvas;

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    cleanupConfettiCanvas();
    return;
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  const rect = drawerPanel ? drawerPanel.getBoundingClientRect() : null;
  const panelLeft = rect && rect.width > 0 ? rect.left : Math.max(0, vw - Math.min(448, vw));
  const panelWidth = rect && rect.width > 0 ? rect.width : Math.min(448, vw);

  const origins = [
    {
      x: Math.min(vw - 24, panelLeft + panelWidth * 0.14),
      y: Math.min(vh - 20, vh * 0.72),
      angleMin: -1.32,
      angleMax: -0.45,
    },
    {
      x: Math.min(vw - 16, panelLeft + panelWidth * 0.88),
      y: Math.min(vh - 20, vh * 0.72),
      angleMin: -2.68,
      angleMax: -1.78,
    },
  ];

  const colors = ['#E3C17D', '#F3D8A4', '#5D1B8C', '#F43F5E', '#10B981', '#F59E0B', '#38BDF8', '#EC4899', '#FFFFFF'];
  const shapes = ['rect', 'ribbon', 'triangle', 'circle'] as const;
  const totalCount = vw < 640 ? 75 : 110;
  const particles = Array.from({ length: totalCount }, (_, i) => {
    const origin = origins[i % origins.length];
    const angle = origin.angleMin + Math.random() * (origin.angleMax - origin.angleMin);
    const speed = (vh < 700 ? 11 : 14) + Math.random() * 14;
    const shape = shapes[i % shapes.length];
    return {
      x: origin.x + (Math.random() - 0.5) * 16,
      y: origin.y + (Math.random() - 0.5) * 16,
      vx: Math.cos(angle) * speed * (0.85 + Math.random() * 0.45),
      vy: Math.sin(angle) * speed * (0.9 + Math.random() * 0.38),
      w: shape === 'ribbon' ? 4 + Math.random() * 3 : 6 + Math.random() * 6,
      h: shape === 'ribbon' ? 12 + Math.random() * 9 : 4 + Math.random() * 5,
      color: colors[Math.floor(Math.random() * colors.length)],
      shape,
      rotation: Math.random() * Math.PI * 2,
      vr: (Math.random() - 0.5) * 0.24,
      tilt: Math.random() * Math.PI * 2,
      vtilt: 0.12 + Math.random() * 0.16,
      gravity: 0.38 + Math.random() * 0.16,
      drag: 0.972 + Math.random() * 0.012,
      wobblePhase: Math.random() * Math.PI * 2,
      alpha: 1,
    };
  });

  const startTs = performance.now();
  const durationMs = 2100;

  const tick = (frameTs: number) => {
    const elapsed = frameTs - startTs;
    ctx.clearRect(0, 0, vw, vh);

    let alive = false;
    const fadeFactor = elapsed > 1350 ? Math.max(0, 1 - (elapsed - 1350) / (durationMs - 1350)) : 1;

    for (const p of particles) {
      p.vx *= p.drag;
      p.vy = p.vy * p.drag + p.gravity;
      p.wobblePhase += 0.14;
      p.x += p.vx + Math.sin(p.wobblePhase) * 0.65;
      p.y += p.vy;
      p.rotation += p.vr;
      p.tilt += p.vtilt;
      p.alpha = fadeFactor;

      if (p.alpha <= 0.01 || p.y > vh + 40) continue;
      alive = true;

      ctx.save();
      ctx.globalAlpha = p.alpha;
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rotation);
      ctx.scale(1, Math.cos(p.tilt));
      ctx.fillStyle = p.color;

      if (p.shape === 'circle') {
        ctx.beginPath();
        ctx.arc(0, 0, p.w * 0.42, 0, Math.PI * 2);
        ctx.fill();
      } else if (p.shape === 'triangle') {
        ctx.beginPath();
        ctx.moveTo(0, -p.h * 0.65);
        ctx.lineTo(p.w * 0.55, p.h * 0.55);
        ctx.lineTo(-p.w * 0.55, p.h * 0.55);
        ctx.closePath();
        ctx.fill();
      } else {
        ctx.fillRect(-p.w * 0.5, -p.h * 0.5, p.w, p.h);
      }
      ctx.restore();
    }

    if (alive && elapsed < durationMs) {
      confettiState.rafId = requestAnimationFrame(tick);
    } else {
      cleanupConfettiCanvas();
    }
  };

  confettiState.rafId = requestAnimationFrame(tick);
}

const bellTimers = new WeakMap<HTMLElement, number>();

export function ringHeaderBell(): void {
  if (typeof window === 'undefined' || prefersReducedMotion()) return;
  const btn = document.getElementById('nc-header-notif-btn');
  if (!btn) return;

  btn.classList.remove('nc-bell-ringing');
  void btn.offsetWidth;
  btn.classList.add('nc-bell-ringing');

  const oldWaves = btn.querySelectorAll('.nc-bell-wave');
  oldWaves.forEach((node) => node.parentNode?.removeChild(node));

  const wave = document.createElement('span');
  wave.className = 'nc-bell-wave';
  wave.setAttribute('aria-hidden', 'true');
  btn.appendChild(wave);
  window.setTimeout(() => {
    wave.parentNode?.removeChild(wave);
  }, 950);

  const prevTimer = bellTimers.get(btn);
  if (prevTimer) window.clearTimeout(prevTimer);
  bellTimers.set(
    btn,
    window.setTimeout(() => {
      btn.classList.remove('nc-bell-ringing');
    }, 1200)
  );
}
