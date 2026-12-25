(function () {
  if (typeof window === 'undefined' || window.location.pathname.startsWith('/admin')) {
    return;
  }

  var NOTIFS_CACHE_KEY = 'neydhal_customer_notifs_cache_v1';
  var SEEN_AT_KEY = 'neydhal_customer_notif_seen_at_v1';
  var CLEARED_AT_KEY = 'neydhal_customer_notif_cleared_at_v1';
  var SOUND_KEY = 'neydhal_customer_notif_sound_v1';
  var ORDER_SEEN_PREFIX = 'neydhal_order_notif_seen_at_v1:';
  var ORDER_CLEARED_PREFIX = 'neydhal_order_notif_cleared_at_v1:';
  var PUSH_GATE_SNOOZE_KEY_PREFIX = 'neydhal_push_gate_snooze_until_v1:';
  var PUSH_GATE_SNOOZE_MS = 30 * 60 * 1000; // 30 minutes

  var state = {
    notifications: [],
    orderNotifications: [],
    authCustomerId: '',
    isSignedIn: false,
    orderSeenAtMs: 0,
    orderClearedAtMs: 0,
    orderLastFetchAt: 0,
    orderFetchSeq: 0,
    orderLoading: false,
    filter: 'all',
    drawerOpen: false,
    soundEnabled: true,
    deferredInstallPrompt: null,
    isStandalone: false,
    isIos: false,
    swRegistration: null,
    pushSupported: false,
    pushConfigured: false,
    pushSubscribed: false,
    pushCheckDone: false,
    pushPermission: typeof Notification !== 'undefined' ? Notification.permission : 'default',
    pushBusy: false,
    pushPublicKey: '',
    pushGateError: '',
    pushGateOpen: false,
    pushGateReminderTimer: null,
    signingOutFromGate: false,
    offline: typeof navigator !== 'undefined' && navigator.onLine === false,
    seenAtMs: 0,
    clearedAtMs: 0,
    audioCtx: null,
    lastChimeAt: 0,
    lastFetchAt: 0,
  };

  function safeGetStorage(key) {
    try {
      return window.localStorage.getItem(key);
    } catch {
      return null;
    }
  }

  function safeSetStorage(key, val) {
    try {
      window.localStorage.setItem(key, val);
    } catch {
      // ignore storage quota errors
    }
  }

  function escapeHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function sanitizeCustomerTarget(raw) {
    var s = String(raw || '').trim();
    if (!s || s.indexOf('//') === 0 || s.indexOf('/admin') === 0) {
      return '/index.html';
    }
    if (s.charAt(0) === '/') return s;
    return '/index.html';
  }

  function sanitizeCustomerImage(raw) {
    var s = String(raw || '').trim();
    if (!s || s.indexOf('data:image/') === 0) return '';
    if (s.indexOf('/') === 0 && s.indexOf('//') !== 0) return s;
    if (s.indexOf('https://') === 0 || s.indexOf('http://') === 0) return s;
    return '';
  }

  function detectEnvironment() {
    var ua = (navigator.userAgent || '').toLowerCase();
    var isIos =
      /iphone|ipad|ipod/.test(ua) ||
      (navigator.platform === 'MacIntel' && Number(navigator.maxTouchPoints || 0) > 1);
    var isStandalone = Boolean(
      (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) ||
        window.navigator.standalone === true
    );
    state.isIos = isIos;
    state.isStandalone = isStandalone;
    state.pushSupported = Boolean(
      typeof window !== 'undefined' &&
        'Notification' in window &&
        'serviceWorker' in navigator &&
        'PushManager' in window
    );
    state.pushPermission = typeof Notification !== 'undefined' ? Notification.permission : 'unsupported';
  }

  function loadInitialPrefs() {
    var rawSound = safeGetStorage(SOUND_KEY);
    state.soundEnabled = rawSound !== 'off';
    var rawSeen = Number(safeGetStorage(SEEN_AT_KEY) || 0);
    state.seenAtMs = Number.isFinite(rawSeen) && rawSeen > 0 ? rawSeen : 0;
    var rawCleared = Number(safeGetStorage(CLEARED_AT_KEY) || 0);
    state.clearedAtMs = Number.isFinite(rawCleared) && rawCleared > 0 ? rawCleared : 0;

    try {
      var cachedRaw = safeGetStorage(NOTIFS_CACHE_KEY);
      if (cachedRaw) {
        var parsed = JSON.parse(cachedRaw);
        if (Array.isArray(parsed)) {
          state.notifications = normalizeNotificationList(parsed);
        }
      }
    } catch {
      // ignore corrupted cache
    }
  }

  function stripPieceCountFromMessage(message, title) {
    var trimmed = String(message || '').trim();
    if (!trimmed) return '';
    if (/\s*[—–-]\s*\d+\s+pieces?\s+available\s+now\.?$/i.test(trimmed)) {
      var replacement =
        String(title || '').toLowerCase().indexOf('back in stock') === 0
          ? ' is back in stock now.'
          : ' has been restocked and is available now.';
      return trimmed.replace(/\s*[—–-]\s*\d+\s+pieces?\s+available\s+now\.?$/i, replacement);
    }
    return trimmed;
  }

  function normalizeNotificationList(list) {
    if (!Array.isArray(list)) return [];
    var seen = {};
    var out = [];
    for (var i = 0; i < list.length; i += 1) {
      var rec = list[i];
      if (!rec || typeof rec !== 'object') continue;
      var id = String(rec.id || '').trim();
      var title = String(rec.title || '').trim();
      var cat = String(rec.category || '').toLowerCase();
      if (cat !== 'new_stock' && cat !== 'restock' && cat !== 'out_of_stock' && cat !== 'notice') {
        cat = 'notice';
      }
      var titleLower = title.toLowerCase();
      if (cat === 'restock' && (titleLower.indexOf('out of stock') === 0 || titleLower.indexOf('size out of stock') === 0)) {
        cat = 'out_of_stock';
      }
      var message = stripPieceCountFromMessage(rec.message, title);
      if (!id || !title || !message || seen[id]) continue;
      seen[id] = true;
      out.push({
        id: id,
        category: cat,
        title: title,
        message: message,
        productId: rec.productId ? String(rec.productId) : null,
        productSku: rec.productSku ? String(rec.productSku) : null,
        productImage: sanitizeCustomerImage(rec.productImage) || null,
        targetUrl: sanitizeCustomerTarget(rec.targetUrl),
        createdAt: String(rec.createdAt || new Date().toISOString()),
      });
    }
    out.sort(function (a, b) {
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    });
    var seenProducts = {};
    var reconciled = [];
    for (var j = 0; j < out.length; j += 1) {
      var item = out[j];
      if (item.category !== 'notice') {
        var prodKey = item.productId
          ? 'id:' + item.productId
          : item.productSku
            ? 'sku:' + item.productSku.trim().toUpperCase()
            : '';
        if (prodKey) {
          if (seenProducts[prodKey]) continue;
          seenProducts[prodKey] = true;
        }
      }
      reconciled.push(item);
    }
    return reconciled.slice(0, 50);
  }

  function mergeNotifications(incoming, announceIfNew) {
    var clean = normalizeNotificationList(incoming);
    if (clean.length === 0 && state.notifications.length > 0 && state.offline) return false;
    var existingIds = {};
    for (var i = 0; i < state.notifications.length; i += 1) {
      existingIds[state.notifications[i].id] = true;
    }
    var hasFresh = false;
    for (var j = 0; j < clean.length; j += 1) {
      if (!existingIds[clean[j].id]) {
        var freshTs = new Date(clean[j].createdAt).getTime();
        if (!state.clearedAtMs || !Number.isFinite(freshTs) || freshTs > state.clearedAtMs) {
          hasFresh = true;
          break;
        }
      }
    }
    state.notifications = clean;
    safeSetStorage(NOTIFS_CACHE_KEY, JSON.stringify(clean));
    try {
      window.dispatchEvent(new CustomEvent('nc:notifications-updated', { detail: { notifications: clean } }));
    } catch {
      // ignore event errors
    }
    if (hasFresh && announceIfNew) {
      playNotificationChime();
      ringHeaderBell();
    }
    renderAll();
    return hasFresh;
  }

  function getVisibleOrderNotifications() {
    if (!state.isSignedIn || !state.orderNotifications.length) return [];
    if (!state.orderClearedAtMs || state.orderClearedAtMs <= 0) return state.orderNotifications;
    return state.orderNotifications.filter(function (item) {
      var ts = new Date(item.createdAt).getTime();
      return !Number.isFinite(ts) || ts > state.orderClearedAtMs;
    });
  }

  function getVisibleNotifications() {
    var pub = state.notifications;
    if (state.clearedAtMs && state.clearedAtMs > 0 && pub.length) {
      pub = pub.filter(function (item) {
        var ts = new Date(item.createdAt).getTime();
        return !Number.isFinite(ts) || ts > state.clearedAtMs;
      });
    }
    var ord = getVisibleOrderNotifications();
    if (!ord.length) return pub;
    return ord.concat(pub).sort(function (a, b) {
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    });
  }

  function getUnreadOrderCount() {
    var visible = getVisibleOrderNotifications();
    if (!visible.length) return 0;
    var count = 0;
    for (var i = 0; i < visible.length; i += 1) {
      var ts = new Date(visible[i].createdAt).getTime();
      if (Number.isFinite(ts) && ts > state.orderSeenAtMs) {
        count += 1;
      }
    }
    return count;
  }

  function getUnreadCount() {
    var pub = state.notifications;
    if (state.clearedAtMs && state.clearedAtMs > 0 && pub.length) {
      pub = pub.filter(function (item) {
        var ts = new Date(item.createdAt).getTime();
        return !Number.isFinite(ts) || ts > state.clearedAtMs;
      });
    }
    var count = 0;
    for (var i = 0; i < pub.length; i += 1) {
      var ts = new Date(pub[i].createdAt).getTime();
      if (Number.isFinite(ts) && ts > state.seenAtMs) {
        count += 1;
      }
    }
    return count + getUnreadOrderCount();
  }

  function loadOrderPrefsForCustomer(customerId) {
    var id = String(customerId || '').trim();
    if (!id) {
      state.orderSeenAtMs = 0;
      state.orderClearedAtMs = 0;
      return;
    }
    var rawSeen = Number(safeGetStorage(ORDER_SEEN_PREFIX + id) || 0);
    state.orderSeenAtMs = Number.isFinite(rawSeen) && rawSeen > 0 ? rawSeen : 0;
    var rawCleared = Number(safeGetStorage(ORDER_CLEARED_PREFIX + id) || 0);
    state.orderClearedAtMs = Number.isFinite(rawCleared) && rawCleared > 0 ? rawCleared : 0;
  }

  function clearPrivateOrderState() {
    state.orderFetchSeq += 1;
    state.isSignedIn = false;
    state.authCustomerId = '';
    state.orderNotifications = [];
    state.orderSeenAtMs = 0;
    state.orderClearedAtMs = 0;
    state.orderLastFetchAt = 0;
    state.orderLoading = false;
    if (state.filter === 'order') {
      state.filter = 'all';
    }
  }

  function normalizeOrderNotificationList(list) {
    if (!Array.isArray(list)) return [];
    var seen = {};
    var out = [];
    for (var i = 0; i < list.length; i += 1) {
      var rec = list[i];
      if (!rec || typeof rec !== 'object') continue;
      var id = String(rec.id || '').trim();
      var title = String(rec.title || '').trim();
      var message = String(rec.message || '').trim();
      if (!id || !title || !message || seen[id]) continue;
      seen[id] = true;
      var rawTarget = String(rec.targetUrl || '/my-orders.html').trim();
      var safeTarget =
        rawTarget.indexOf('/my-orders') === 0 && rawTarget.indexOf('//') !== 0
          ? rawTarget
          : '/my-orders.html';
      out.push({
        id: id,
        category: 'order',
        stage: String(rec.stage || 'Order Update').trim(),
        orderId: rec.orderId ? String(rec.orderId) : '',
        orderNumber: rec.orderNumber ? String(rec.orderNumber) : '',
        title: title,
        message: message,
        productImage: sanitizeCustomerImage(rec.productImage) || null,
        targetUrl: safeTarget,
        createdAt: String(rec.createdAt || new Date().toISOString()),
      });
    }
    out.sort(function (a, b) {
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    });
    return out.slice(0, 40);
  }

  function markAllRead() {
    var newestMs = Date.now();
    for (var i = 0; i < state.notifications.length; i += 1) {
      var ts = new Date(state.notifications[i].createdAt).getTime();
      if (Number.isFinite(ts) && ts > newestMs) newestMs = ts;
    }
    state.seenAtMs = newestMs;
    safeSetStorage(SEEN_AT_KEY, String(newestMs));

    if (state.isSignedIn && state.authCustomerId) {
      var ordNewest = Date.now();
      for (var j = 0; j < state.orderNotifications.length; j += 1) {
        var ots = new Date(state.orderNotifications[j].createdAt).getTime();
        if (Number.isFinite(ots) && ots > ordNewest) ordNewest = ots;
      }
      state.orderSeenAtMs = ordNewest;
      safeSetStorage(ORDER_SEEN_PREFIX + state.authCustomerId, String(ordNewest));
    }
    renderAll();
  }

  function clearAllNotifications() {
    var newestMs = Date.now();
    for (var i = 0; i < state.notifications.length; i += 1) {
      var ts = new Date(state.notifications[i].createdAt).getTime();
      if (Number.isFinite(ts) && ts > newestMs) newestMs = ts;
    }
    state.clearedAtMs = newestMs;
    state.seenAtMs = Math.max(state.seenAtMs || 0, newestMs);
    safeSetStorage(CLEARED_AT_KEY, String(newestMs));
    safeSetStorage(SEEN_AT_KEY, String(state.seenAtMs));

    if (state.isSignedIn && state.authCustomerId) {
      var ordNewest = Date.now();
      for (var j = 0; j < state.orderNotifications.length; j += 1) {
        var ots = new Date(state.orderNotifications[j].createdAt).getTime();
        if (Number.isFinite(ots) && ots > ordNewest) ordNewest = ots;
      }
      state.orderClearedAtMs = ordNewest;
      state.orderSeenAtMs = Math.max(state.orderSeenAtMs || 0, ordNewest);
      safeSetStorage(ORDER_CLEARED_PREFIX + state.authCustomerId, String(ordNewest));
      safeSetStorage(ORDER_SEEN_PREFIX + state.authCustomerId, String(state.orderSeenAtMs));
    }
    renderAll();
    showTransientFeedback('Notifications cleared.');
  }

  function formatRelativeTime(iso) {
    var ts = new Date(iso).getTime();
    if (!Number.isFinite(ts)) return 'Recently';
    var diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
    if (diffSec < 60) return 'Just now';
    if (diffSec < 3600) return Math.floor(diffSec / 60) + 'm ago';
    if (diffSec < 86400) return Math.floor(diffSec / 3600) + 'h ago';
    if (diffSec < 604800) return Math.floor(diffSec / 86400) + 'd ago';
    try {
      return new Date(ts).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
    } catch {
      return 'Earlier';
    }
  }

  function getCategoryLabel(cat) {
    if (cat === 'order') return 'Order Update';
    if (cat === 'new_stock') return 'New Stock';
    if (cat === 'restock') return 'Restock Alert';
    if (cat === 'out_of_stock') return 'Out of Stock';
    return 'Notice Board';
  }

  function unlockAudio() {
    if (!state.soundEnabled) return null;
    try {
      var Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return null;
      if (!state.audioCtx) {
        state.audioCtx = new Ctx();
      }
      if (state.audioCtx.state === 'suspended') {
        state.audioCtx.resume().catch(function () {});
      }
      return state.audioCtx;
    } catch {
      return null;
    }
  }

  function ensureBellRingStyles() {
    if (document.getElementById('nc-bell-ring-styles')) return;
    var style = document.createElement('style');
    style.id = 'nc-bell-ring-styles';
    style.textContent =
      '@keyframes ncBellSwing {' +
      '  0% { transform: rotate(0deg) scale(1); }' +
      '  8% { transform: rotate(24deg) scale(1.18); }' +
      '  18% { transform: rotate(-22deg) scale(1.18); }' +
      '  28% { transform: rotate(18deg) scale(1.14); }' +
      '  38% { transform: rotate(-15deg) scale(1.1); }' +
      '  50% { transform: rotate(10deg) scale(1.06); }' +
      '  62% { transform: rotate(-7deg) scale(1.03); }' +
      '  74% { transform: rotate(4deg) scale(1.01); }' +
      '  86% { transform: rotate(-2deg) scale(1); }' +
      '  100% { transform: rotate(0deg) scale(1); }' +
      '}' +
      '@keyframes ncBellIdleRing {' +
      '  0%, 72%, 100% { transform: rotate(0deg); }' +
      '  76% { transform: rotate(16deg); }' +
      '  80% { transform: rotate(-14deg); }' +
      '  84% { transform: rotate(11deg); }' +
      '  88% { transform: rotate(-8deg); }' +
      '  92% { transform: rotate(5deg); }' +
      '  96% { transform: rotate(-2deg); }' +
      '}' +
      '@keyframes ncBellWaveOut {' +
      '  0% { transform: scale(0.95); opacity: 0.85; }' +
      '  100% { transform: scale(1.55); opacity: 0; }' +
      '}' +
      '@keyframes ncBellBtnGlow {' +
      '  0% { box-shadow: 0 0 0 0 rgba(212, 175, 55, 0.72); border-color: rgba(244, 213, 128, 0.95); }' +
      '  50% { box-shadow: 0 0 14px 3px rgba(212, 175, 55, 0.45); border-color: rgba(244, 213, 128, 0.95); }' +
      '  100% { box-shadow: 0 1px 2px 0 rgba(0, 0, 0, 0.05); }' +
      '}' +
      '@keyframes ncBellBadgePop {' +
      '  0% { transform: scale(1); }' +
      '  25% { transform: scale(1.38); }' +
      '  55% { transform: scale(0.92); }' +
      '  80% { transform: scale(1.12); }' +
      '  100% { transform: scale(1); }' +
      '}' +
      '#nc-header-notif-btn .fa-bell {' +
      '  display: inline-block;' +
      '  transform-origin: 50% 10%;' +
      '  will-change: transform;' +
      '}' +
      '#nc-header-notif-btn.nc-bell-has-unread:not(.nc-bell-ringing) .fa-bell {' +
      '  animation: ncBellIdleRing 4.8s ease-in-out infinite;' +
      '}' +
      '#nc-header-notif-btn.nc-bell-ringing {' +
      '  animation: ncBellBtnGlow 1.15s ease-out both;' +
      '}' +
      '#nc-header-notif-btn.nc-bell-ringing .fa-bell {' +
      '  animation: ncBellSwing 1.05s cubic-bezier(0.36, 0.07, 0.19, 0.97) both;' +
      '}' +
      '#nc-header-notif-btn.nc-bell-ringing #nc-header-notif-badge {' +
      '  animation: ncBellBadgePop 0.65s ease-out both;' +
      '}' +
      '.nc-bell-wave {' +
      '  position: absolute;' +
      '  inset: -1px;' +
      '  border-radius: 0.5rem;' +
      '  border: 2px solid #F0D27A;' +
      '  pointer-events: none;' +
      '  animation: ncBellWaveOut 0.9s ease-out forwards;' +
      '}' +
      '@media (prefers-reduced-motion: reduce) {' +
      '  #nc-header-notif-btn.nc-bell-has-unread .fa-bell,' +
      '  #nc-header-notif-btn.nc-bell-ringing,' +
      '  #nc-header-notif-btn.nc-bell-ringing .fa-bell,' +
      '  #nc-header-notif-btn.nc-bell-ringing #nc-header-notif-badge {' +
      '    animation: none !important;' +
      '  }' +
      '  .nc-bell-wave { display: none !important; }' +
      '}';
    document.head.appendChild(style);
  }

  function ringHeaderBell() {
    ensureBellRingStyles();
    var btn = document.getElementById('nc-header-notif-btn');
    if (!btn) return;
    btn.classList.remove('nc-bell-ringing');
    void btn.offsetWidth;
    btn.classList.add('nc-bell-ringing');

    var oldWaves = btn.querySelectorAll('.nc-bell-wave');
    for (var i = 0; i < oldWaves.length; i += 1) {
      if (oldWaves[i].parentNode) oldWaves[i].parentNode.removeChild(oldWaves[i]);
    }
    var wave = document.createElement('span');
    wave.className = 'nc-bell-wave';
    wave.setAttribute('aria-hidden', 'true');
    btn.appendChild(wave);
    setTimeout(function () {
      if (wave.parentNode) wave.parentNode.removeChild(wave);
    }, 950);

    clearTimeout(btn._ncBellTimer);
    btn._ncBellTimer = setTimeout(function () {
      btn.classList.remove('nc-bell-ringing');
    }, 1200);
  }

  function playNotificationChime(force) {
    if (!force && !state.soundEnabled) return;
    var nowMs = Date.now();
    if (!force && nowMs - state.lastChimeAt < 900) return;
    state.lastChimeAt = nowMs;

    var ctx = unlockAudio();
    if (!ctx) return;

    var playSequence = function () {
      var t0 = ctx.currentTime + 0.02;
      // Soft two-strike store bell (fundamental + subtle metallic harmonic)
      var strikes = [
        { freq: 1174.66, offset: 0, dur: 0.42, gain: 0.1 }, // D6
        { freq: 1567.98, offset: 0.14, dur: 0.52, gain: 0.11 }, // G6
      ];
      for (var i = 0; i < strikes.length; i += 1) {
        var s = strikes[i];
        var start = t0 + s.offset;
        var osc = ctx.createOscillator();
        var harm = ctx.createOscillator();
        var g1 = ctx.createGain();
        var g2 = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(s.freq, start);
        harm.type = 'triangle';
        harm.frequency.setValueAtTime(s.freq * 2.0, start);
        g1.gain.setValueAtTime(0.0001, start);
        g1.gain.exponentialRampToValueAtTime(s.gain, start + 0.012);
        g1.gain.exponentialRampToValueAtTime(0.0001, start + s.dur);
        g2.gain.setValueAtTime(0.0001, start);
        g2.gain.exponentialRampToValueAtTime(s.gain * 0.22, start + 0.008);
        g2.gain.exponentialRampToValueAtTime(0.0001, start + s.dur * 0.5);
        osc.connect(g1);
        harm.connect(g2);
        g1.connect(ctx.destination);
        g2.connect(ctx.destination);
        osc.start(start);
        harm.start(start);
        osc.stop(start + s.dur + 0.03);
        harm.stop(start + s.dur + 0.03);
      }
    };

    if (ctx.state === 'suspended') {
      ctx
        .resume()
        .then(playSequence)
        .catch(function () {});
    } else {
      playSequence();
    }
  }

  function toggleSound() {
    state.soundEnabled = !state.soundEnabled;
    safeSetStorage(SOUND_KEY, state.soundEnabled ? 'on' : 'off');
    if (state.soundEnabled) {
      playNotificationChime(true);
      ringHeaderBell();
    }
    renderAll();
  }

  function urlBase64ToUint8Array(base64String) {
    var padding = '='.repeat((4 - (base64String.length % 4)) % 4);
    var base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
    var rawData = window.atob(base64);
    var outputArray = new Uint8Array(rawData.length);
    for (var i = 0; i < rawData.length; i += 1) {
      outputArray[i] = rawData.charCodeAt(i);
    }
    return outputArray;
  }

  async function refreshPushStatus() {
    detectEnvironment();
    if (!state.pushSupported || !state.swRegistration) {
      state.pushCheckDone = true;
      renderAll();
      return;
    }
    try {
      var existingSub = await state.swRegistration.pushManager.getSubscription();
      var endpoint = existingSub && existingSub.endpoint ? existingSub.endpoint : '';
      var q = endpoint ? '?endpoint=' + encodeURIComponent(endpoint) : '';
      var resp = await fetch('/api/store/push/config' + q, { cache: 'no-store' });
      if (resp.ok) {
        var cfg = await resp.json();
        state.pushConfigured = Boolean(cfg && cfg.configured);
        state.pushPublicKey = (cfg && cfg.publicKey) || '';
        state.pushSubscribed = Boolean(
          existingSub &&
            cfg &&
            (cfg.endpointRegistered === undefined || cfg.endpointRegistered === true)
        );
        // Re-register active browser subscription so it stays linked to the current signed-in customer for order alerts
        if (existingSub && Notification.permission === 'granted') {
          fetch('/api/store/push/subscribe', {
            method: 'POST',
            credentials: 'same-origin',
            headers: getCustomerAuthHeaders({
              'Content-Type': 'application/json',
              'X-Requested-With': 'XMLHttpRequest',
            }),
            body: JSON.stringify({ subscription: existingSub.toJSON() }),
          })
            .then(function (r) {
              if (r && r.ok) state.pushSubscribed = true;
            })
            .catch(function () {});
        }
      } else {
        state.pushSubscribed = Boolean(existingSub);
      }
    } catch {
      // keep existing status
    } finally {
      state.pushCheckDone = true;
    }
    try {
      window.dispatchEvent(new CustomEvent('nc:push-status-changed', {
        detail: {
          supported: state.pushSupported,
          configured: state.pushConfigured,
          subscribed: state.pushSubscribed,
          permission: state.pushPermission,
          busy: state.pushBusy,
        },
      }));
    } catch {
      // ignore event errors
    }
    renderAll();
  }

  async function handleEnablePush() {
    if (state.pushBusy) return;
    detectEnvironment();

    if (state.isIos && !state.isStandalone) {
      openIosInstallModal(
        'On iPhone & iPad, tap Share -> Add to Home Screen first, then open the installed Neydhal app to enable Web Push alerts.'
      );
      return;
    }

    if (!state.pushSupported || !state.swRegistration) {
      showTransientFeedback('Web Push notifications require a modern browser with Service Worker support.');
      return;
    }

    state.pushBusy = true;
    state.pushGateError = '';
    renderAll();
    try {
      var permission = Notification.permission;
      if (permission !== 'granted') {
        permission = await Notification.requestPermission();
      }
      state.pushPermission = permission;
      if (permission === 'denied') {
        state.pushGateError =
          'Notifications are blocked in your browser settings. Please click the lock/site-settings icon beside the web address, allow Notifications, then tap the button below to verify.';
        showTransientFeedback('Notification permission is blocked. Please allow notifications in browser settings.');
        return;
      }
      if (permission !== 'granted') {
        state.pushGateError =
          'Please click "Allow" on the browser notification prompt to receive instant order updates and continue.';
        showTransientFeedback('Notification permission was not granted. Please allow notifications to continue.');
        return;
      }

      if (!state.pushPublicKey) {
        var cfgRes = await fetch('/api/store/push/config', { cache: 'no-store' });
        if (cfgRes.ok) {
          var cfg = await cfgRes.json();
          state.pushConfigured = Boolean(cfg && cfg.configured);
          state.pushPublicKey = (cfg && cfg.publicKey) || '';
        }
      }
      if (!state.pushPublicKey) {
        state.pushGateError = 'Push alerts are temporarily unavailable on the server. Please try again shortly.';
        showTransientFeedback('Push alerts are currently unavailable on the server.');
        return;
      }

      var expectedKey = urlBase64ToUint8Array(state.pushPublicKey);
      var sub = await state.swRegistration.pushManager.getSubscription();
      if (sub && sub.options && sub.options.applicationServerKey) {
        var existingBytes = new Uint8Array(sub.options.applicationServerKey);
        var keyMismatch =
          existingBytes.length !== expectedKey.length ||
          existingBytes.some(function (b, idx) { return b !== expectedKey[idx]; });
        if (keyMismatch) {
          await sub.unsubscribe().catch(function () {});
          sub = null;
        }
      }
      if (!sub) {
        sub = await state.swRegistration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: expectedKey,
        });
      }

      var saveRes = await fetch('/api/store/push/subscribe', {
        method: 'POST',
        credentials: 'same-origin',
        headers: getCustomerAuthHeaders({
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
        }),
        body: JSON.stringify({ subscription: sub.toJSON() }),
      });

      if (!saveRes.ok) {
        throw new Error('Could not register push subscription.');
      }

      state.pushSubscribed = true;
      state.pushConfigured = true;
      state.pushGateError = '';
      clearPushGateSnooze(state.authCustomerId);
      playNotificationChime(true);
      showTransientFeedback('Web Push enabled for instant Order Updates (Confirmed, Dispatched, Refunds), New Stock & Notice Board alerts.');
    } catch (err) {
      state.pushGateError = (err && err.message) || 'Could not enable Web Push right now. Please try again.';
      showTransientFeedback(state.pushGateError);
    } finally {
      state.pushBusy = false;
      try {
        window.dispatchEvent(new CustomEvent('nc:push-status-changed', {
          detail: {
            supported: state.pushSupported,
            configured: state.pushConfigured,
            subscribed: state.pushSubscribed,
            permission: state.pushPermission,
            busy: state.pushBusy,
          },
        }));
      } catch {
        // ignore event errors
      }
      renderAll();
    }
  }

  async function handleDisablePush() {
    if (state.pushBusy || !state.swRegistration) return;
    state.pushBusy = true;
    renderAll();
    try {
      var sub = await state.swRegistration.pushManager.getSubscription();
      if (sub) {
        var endpoint = sub.endpoint;
        await sub.unsubscribe().catch(function () {});
        await fetch('/api/store/push/unsubscribe', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Requested-With': 'XMLHttpRequest',
          },
          body: JSON.stringify({ endpoint: endpoint }),
        }).catch(function () {});
      }
      state.pushSubscribed = false;
      showTransientFeedback('Web Push alerts disabled on this device.');
    } finally {
      state.pushBusy = false;
      try {
        window.dispatchEvent(new CustomEvent('nc:push-status-changed', {
          detail: {
            supported: state.pushSupported,
            configured: state.pushConfigured,
            subscribed: state.pushSubscribed,
            permission: state.pushPermission,
            busy: state.pushBusy,
          },
        }));
      } catch {
        // ignore event errors
      }
      renderAll();
    }
  }

  async function triggerInstallApp() {
    detectEnvironment();
    if (state.isStandalone) return;
    if (state.deferredInstallPrompt) {
      var promptEv = state.deferredInstallPrompt;
      state.deferredInstallPrompt = null;
      renderAll();
      try {
        await promptEv.prompt();
        var choice = await promptEv.userChoice;
        if (choice && choice.outcome === 'accepted') {
          state.isStandalone = true;
          showTransientFeedback('Neydhal Clothing app installed.');
        }
      } catch {
        // ignore cancelled prompt
      }
      renderAll();
      return;
    }

    if (state.isIos) {
      openIosInstallModal(
        'Tap the Share icon at the bottom of Safari, scroll down, and tap "Add to Home Screen" to install the Neydhal Clothing app.'
      );
      return;
    }

    openIosInstallModal(
      'Open your browser menu (⋮ or address bar install icon) and select "Install app" or "Add to Home screen".'
    );
  }

  function showTransientFeedback(msg) {
    var el = document.getElementById('nc-pwa-toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.remove('hidden');
    clearTimeout(el._hideTimer);
    el._hideTimer = setTimeout(function () {
      el.classList.add('hidden');
    }, 4200);
  }

  function openIosInstallModal(customMessage) {
    var modal = document.getElementById('nc-ios-install-modal');
    if (!modal) return;
    var bodyEl = document.getElementById('nc-ios-install-message');
    if (bodyEl && customMessage) {
      bodyEl.textContent = customMessage;
    }
    modal.classList.remove('hidden');
  }

  function closeIosInstallModal() {
    var modal = document.getElementById('nc-ios-install-modal');
    if (modal) modal.classList.add('hidden');
  }

  function openDrawer() {
    state.drawerOpen = true;
    var drawer = document.getElementById('nc-customer-notif-drawer');
    if (drawer) {
      drawer.classList.remove('hidden');
      drawer.setAttribute('aria-hidden', 'false');
    }
    document.body.style.overflow = 'hidden';
    fetchLatestNotifications(true, false);
    if (state.isSignedIn) {
      fetchOrderNotifications(true, false);
    }
    renderDrawerContent();
  }

  function closeDrawer() {
    state.drawerOpen = false;
    var drawer = document.getElementById('nc-customer-notif-drawer');
    if (drawer) {
      drawer.classList.add('hidden');
      drawer.setAttribute('aria-hidden', 'true');
    }
    document.body.style.overflow = '';
  }

  async function fetchLatestNotifications(fresh, announceIfNew) {
    var now = Date.now();
    if (!fresh && now - state.lastFetchAt < 10000) return;
    state.lastFetchAt = now;
    try {
      var res = await fetch('/api/store/notifications' + (fresh ? '?fresh=1' : ''), {
        cache: fresh ? 'no-store' : 'default',
      });
      if (!res.ok) return;
      var payload = await res.json();
      if (payload && Array.isArray(payload.notifications)) {
        mergeNotifications(payload.notifications, announceIfNew);
      }
    } catch {
      // keep cached notifications offline
    }
  }

  async function fetchOrderNotifications(fresh, announceIfNew) {
    if (!state.isSignedIn || !state.authCustomerId) {
      return;
    }
    var now = Date.now();
    if (!fresh && now - state.orderLastFetchAt < 10000) return;
    state.orderLastFetchAt = now;
    var expectedCustomerId = state.authCustomerId;
    var seq = (state.orderFetchSeq += 1);
    state.orderLoading = state.orderNotifications.length === 0;
    if (state.drawerOpen) renderDrawerContent();
    try {
      var res = await fetch('/api/customer/order-notifications', {
        credentials: 'same-origin',
        cache: 'no-store',
        headers: {
          'X-Requested-With': 'XMLHttpRequest',
        },
      });
      if (seq !== state.orderFetchSeq || !state.isSignedIn || state.authCustomerId !== expectedCustomerId) {
        return;
      }
      if (res.status === 401) {
        clearPrivateOrderState();
        renderAll();
        return;
      }
      if (!res.ok) return;
      var payload = await res.json();
      if (!payload || !Array.isArray(payload.notifications)) return;
      if (payload.customerId && String(payload.customerId) !== expectedCustomerId) {
        return;
      }
      var clean = normalizeOrderNotificationList(payload.notifications);
      var existingIds = {};
      for (var i = 0; i < state.orderNotifications.length; i += 1) {
        existingIds[state.orderNotifications[i].id] = true;
      }
      var hasFresh = false;
      for (var j = 0; j < clean.length; j += 1) {
        if (!existingIds[clean[j].id]) {
          var freshTs = new Date(clean[j].createdAt).getTime();
          if (!state.orderClearedAtMs || !Number.isFinite(freshTs) || freshTs > state.orderClearedAtMs) {
            hasFresh = true;
            break;
          }
        }
      }
      state.orderNotifications = clean;
      if (hasFresh && announceIfNew) {
        playNotificationChime();
        ringHeaderBell();
      }
    } catch {
      // ignore transient network errors; never persist private order data in shared cache
    } finally {
      if (seq === state.orderFetchSeq) {
        state.orderLoading = false;
        renderAll();
      }
    }
  }

  function buildControlsHtml(contextPrefix) {
    var canShowInstall = !state.isStandalone && (Boolean(state.deferredInstallPrompt) || state.isIos);
    var pushLabel = state.pushBusy
      ? 'Updating Push…'
      : state.pushSubscribed
        ? 'Push Active · Disable'
        : state.pushPermission === 'denied'
          ? 'Push Blocked in Browser'
          : 'Enable Web Push';

    var pushBtnClass = state.pushSubscribed
      ? 'bg-emerald-700 text-white hover:bg-emerald-800 border-emerald-700'
      : 'bg-[#431067] text-white hover:bg-[#5E1C8A] border-[#431067]';

    var soundLabel = state.soundEnabled ? 'Sound On' : 'Sound Muted';
    var soundClass = state.soundEnabled
      ? 'bg-[#F3EAF9] text-[#431067] border-[#431067]/25 hover:bg-[#E7D8F3]'
      : 'bg-white text-[#52465C] border-[#431067]/20 hover:bg-[#FAF7FC]';

    var html =
      '<div class="flex flex-wrap items-center gap-2">' +
      '<button type="button" data-nc-action="toggle-push" class="min-h-[40px] px-3.5 py-2 rounded-lg border text-xs font-semibold tracking-wide transition cursor-pointer inline-flex items-center gap-1.5 ' +
      pushBtnClass +
      '"' +
      (state.pushBusy ? ' disabled' : '') +
      '>' +
      '<svg class="w-3.5 h-3.5 shrink-0" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M14.857 17.082a23.848 23.848 0 0 0 5.454-1.31A8.967 8.967 0 0 1 18 9.75V9A6 6 0 0 0 6 9v.75a8.967 8.967 0 0 1-2.312 6.022c1.733.64 3.56 1.085 5.455 1.31m5.714 0a24.255 24.255 0 0 1-5.714 0m5.714 0a3 3 0 1 1-5.714 0"/></svg>' +
      '<span>' +
      escapeHtml(pushLabel) +
      '</span></button>' +
      '<button type="button" data-nc-action="toggle-sound" class="min-h-[40px] px-3 py-2 rounded-lg border text-xs font-semibold tracking-wide transition cursor-pointer inline-flex items-center gap-1.5 ' +
      soundClass +
      '" aria-pressed="' +
      (state.soundEnabled ? 'true' : 'false') +
      '">' +
      (state.soundEnabled
        ? '<svg class="w-3.5 h-3.5 shrink-0" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M19.114 5.636a9 9 0 0 1 0 12.728M16.463 8.288a5.25 5.25 0 0 1 0 7.424M6.75 8.25l4.72-4.72a.75.75 0 0 1 1.28.53v15.88a.75.75 0 0 1-1.28.53l-4.72-4.72H4.51c-.88 0-1.704-.507-1.938-1.354A9.009 9.009 0 0 1 2.25 12c0-.83.112-1.633.322-2.396C2.806 8.756 3.63 8.25 4.51 8.25H6.75Z"/></svg>'
        : '<svg class="w-3.5 h-3.5 shrink-0" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M17.25 9.75 19.5 12m0 0 2.25 2.25M19.5 12l2.25-2.25M19.5 12l-2.25 2.25m-10.5-6 4.72-4.72a.75.75 0 0 1 1.28.53v15.88a.75.75 0 0 1-1.28.53l-4.72-4.72H4.51c-.88 0-1.704-.507-1.938-1.354A9.009 9.009 0 0 1 2.25 12c0-.83.112-1.633.322-2.396C2.806 8.756 3.63 8.25 4.51 8.25H6.75Z"/></svg>') +
      '<span>' +
      escapeHtml(soundLabel) +
      '</span></button>';

    if (canShowInstall) {
      html +=
        '<button type="button" id="' +
        contextPrefix +
        '-install-btn" data-nc-action="install-app" class="min-h-[40px] px-3 py-2 rounded-lg border border-[#D4AF37] bg-[#FBF6E8] text-[#431067] hover:bg-[#F5E9C9] text-xs font-semibold tracking-wide transition cursor-pointer inline-flex items-center gap-1.5">' +
        '<svg class="w-3.5 h-3.5 shrink-0" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M3 16.5v2.25A2.25 2.25 0 0 0 5.25 21h13.5A2.25 2.25 0 0 0 21 18.75V16.5M16.5 12 12 16.5m0 0L7.5 12m4.5 4.5V3"/></svg>' +
        '<span>Install App</span></button>';
    }

    html += '</div>';
    return html;
  }

  function buildFilterTabsHtml() {
    var tabs = [{ id: 'all', label: 'All' }];
    if (state.isSignedIn) {
      tabs.push({ id: 'order', label: 'Order Updates', isPrivate: true, unread: getUnreadOrderCount() });
    }
    tabs.push(
      { id: 'new_stock', label: 'New Stock' },
      { id: 'restock', label: 'Restocks' },
      { id: 'out_of_stock', label: 'Out of Stock' },
      { id: 'notice', label: 'Notice Board' }
    );
    var html =
      '<div class="flex items-center justify-between gap-2 border-b border-[#431067]/12">';
    html += '<div class="flex items-center gap-3.5 sm:gap-4 min-w-0 flex-1 overflow-x-auto no-scrollbar">';
    for (var i = 0; i < tabs.length; i += 1) {
      var t = tabs[i];
      var active = state.filter === t.id;
      html +=
        '<button type="button" data-nc-filter="' +
        t.id +
        '" class="py-2.5 text-xs font-semibold tracking-wide border-b-2 transition cursor-pointer whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 ' +
        (active
          ? 'border-[#431067] text-[#431067]'
          : 'border-transparent text-[#6E6079] hover:text-[#431067]') +
        '">' +
        (t.isPrivate
          ? '<svg class="w-3 h-3 shrink-0" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" d="M16.5 10.5V6.75a4.5 4.5 0 1 0-9 0v3.75m-.75 11.25h10.5a2.25 2.25 0 0 0 2.25-2.25v-6.75a2.25 2.25 0 0 0-2.25-2.25H6.75a2.25 2.25 0 0 0-2.25 2.25v6.75a2.25 2.25 0 0 0 2.25 2.25Z"/></svg>'
          : '') +
        '<span>' +
        escapeHtml(t.label) +
        '</span>' +
        (t.unread && t.unread > 0
          ? '<span class="min-w-[16px] h-[16px] px-1 rounded-full bg-[#431067] text-white text-[10px] font-bold leading-[16px] text-center tabular-nums">' +
            (t.unread > 99 ? '99+' : String(t.unread)) +
            '</span>'
          : '') +
        '</button>';
    }
    html += '</div></div>';
    return html;
  }

  function buildFeedItemsHtml(limit) {
    var visible = getVisibleNotifications();
    var filtered = visible.filter(function (item) {
      return state.filter === 'all' || item.category === state.filter;
    });
    var items = typeof limit === 'number' ? filtered.slice(0, limit) : filtered;
    var headerHtml = '';
    if (state.filter === 'order' && state.isSignedIn) {
      headerHtml =
        '<div class="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-[#F8F3FC] border border-[#431067]/15 text-[11px] text-[#431067]">' +
        '<span class="inline-flex items-center gap-1.5 font-medium">' +
        '<svg class="w-3.5 h-3.5 shrink-0" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" d="M16.5 10.5V6.75a4.5 4.5 0 1 0-9 0v3.75m-.75 11.25h10.5a2.25 2.25 0 0 0 2.25-2.25v-6.75a2.25 2.25 0 0 0-2.25-2.25H6.75a2.25 2.25 0 0 0-2.25 2.25v6.75a2.25 2.25 0 0 0 2.25 2.25Z"/></svg>' +
        '<span>Private to your signed-in account</span>' +
        '</span>' +
        '<a href="/my-orders.html" class="font-semibold underline underline-offset-2 whitespace-nowrap hover:text-[#2F094B]">My Orders &rarr;</a>' +
        '</div>';
    }
    if (state.filter === 'order' && state.orderLoading && items.length === 0) {
      return (
        headerHtml +
        '<div class="py-10 text-center text-sm text-[#6E6079]">Loading your order updates…</div>'
      );
    }
    if (items.length === 0) {
      return (
        headerHtml +
        '<div class="py-10 text-center text-sm text-[#6E6079]">' +
        (state.filter === 'order'
          ? 'No private order updates yet. Updates for your confirmed, packed, dispatched, cancelled, or refunded orders will appear here.'
          : state.filter === 'all'
            ? 'No store updates yet. Enable Web Push to get notified as soon as new silk arrivals, restocks, out of stock updates, or notice board updates go live.'
            : 'No ' + escapeHtml(getCategoryLabel(state.filter).toLowerCase()) + ' updates yet.') +
        '</div>'
      );
    }

    var html = headerHtml + '<div class="divide-y divide-[#431067]/10">';
    for (var i = 0; i < items.length; i += 1) {
      var item = items[i];
      var isOrder = item.category === 'order';
      var ts = new Date(item.createdAt).getTime();
      var isUnread = Number.isFinite(ts) && ts > (isOrder ? state.orderSeenAtMs : state.seenAtMs);
      var catColor =
        item.category === 'order'
          ? 'text-[#431067]'
          : item.category === 'new_stock'
            ? 'text-[#431067]'
            : item.category === 'restock'
              ? 'text-emerald-700'
              : item.category === 'out_of_stock'
                ? 'text-rose-700'
                : 'text-[#9A6B11]';

      html +=
        '<a href="' +
        escapeHtml(item.targetUrl) +
        '" data-nc-notif-link="' +
        escapeHtml(item.id) +
        '" class="flex items-start gap-3 py-3.5 px-1.5 hover:bg-[#FAF7FC] transition group ' +
        (isUnread ? 'bg-[#F8F3FC]' : '') +
        (isOrder ? ' border-l-2 border-[#431067]' : '') +
        '">';

      if (item.productImage) {
        html +=
          '<img src="' +
          escapeHtml(item.productImage) +
          '" alt="' +
          escapeHtml(item.title) +
          '" loading="lazy" class="w-12 h-14 rounded-md object-cover border border-[#431067]/12 shrink-0 bg-[#F3EAF9]" />';
      } else if (isOrder) {
        html +=
          '<div class="w-12 h-14 rounded-md border border-[#431067]/20 bg-[#F3EAF9] text-[#431067] flex items-center justify-center shrink-0">' +
          '<svg class="w-5 h-5" fill="none" stroke="currentColor" stroke-width="1.8" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" d="m20.25 7.5-.625 10.632a2.25 2.25 0 0 1-2.247 2.118H6.622a2.25 2.25 0 0 1-2.247-2.118L3.75 7.5M10 11.25h4M3.375 7.5h17.25c.621 0 1.125-.504 1.125-1.125v-1.5c0-.621-.504-1.125-1.125-1.125H3.375c-.621 0-1.125.504-1.125 1.125v1.5c0 .621.504 1.125 1.125 1.125Z"/></svg>' +
          '</div>';
      } else {
        html +=
          '<div class="w-12 h-14 rounded-md border border-[#431067]/12 bg-[#F3EAF9] text-[#431067] flex items-center justify-center shrink-0">' +
          '<svg class="w-5 h-5" fill="none" stroke="currentColor" stroke-width="1.8" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M14.857 17.082a23.848 23.848 0 0 0 5.454-1.31A8.967 8.967 0 0 1 18 9.75V9A6 6 0 0 0 6 9v.75a8.967 8.967 0 0 1-2.312 6.022c1.733.64 3.56 1.085 5.455 1.31m5.714 0a24.255 24.255 0 0 1-5.714 0m5.714 0a3 3 0 1 1-5.714 0"/></svg>' +
          '</div>';
      }

      html +=
        '<div class="min-w-0 flex-1">' +
        '<p class="text-[11px] font-semibold uppercase tracking-[0.12em] ' +
        catColor +
        ' flex items-center flex-wrap gap-x-1">' +
        (isOrder
          ? '<svg class="w-3 h-3 shrink-0" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" d="M16.5 10.5V6.75a4.5 4.5 0 1 0-9 0v3.75m-.75 11.25h10.5a2.25 2.25 0 0 0 2.25-2.25v-6.75a2.25 2.25 0 0 0-2.25-2.25H6.75a2.25 2.25 0 0 0-2.25 2.25v6.75a2.25 2.25 0 0 0 2.25 2.25Z"/></svg>'
          : '') +
        '<span>' +
        escapeHtml(isOrder ? 'Order Update · Private' : getCategoryLabel(item.category)) +
        '</span>' +
        ' <span class="text-[#8E7F9B]">·</span> <span class="text-[#6E6079] font-medium">' +
        escapeHtml(formatRelativeTime(item.createdAt)) +
        '</span>' +
        (isUnread ? ' <span class="text-[#9A6B11]">· New</span>' : '') +
        '</p>' +
        '<h4 class="mt-0.5 text-sm font-semibold text-[#1B1323] group-hover:text-[#431067] transition line-clamp-1">' +
        escapeHtml(item.title) +
        '</h4>' +
        '<p class="mt-0.5 text-xs text-[#52465C] leading-relaxed line-clamp-2">' +
        escapeHtml(item.message) +
        '</p>' +
        '</div></a>';
    }
    html += '</div>';
    return html;
  }

  function renderHeaderBadges() {
    var unread = getUnreadCount();
    var text = unread > 99 ? '99+' : String(unread);

    ensureBellRingStyles();
    var headerBadge = document.getElementById('nc-header-notif-badge');
    if (headerBadge) {
      headerBadge.textContent = text;
      headerBadge.classList.toggle('hidden', unread === 0);
    }
    var headerBtn = document.getElementById('nc-header-notif-btn');
    if (headerBtn) {
      headerBtn.classList.toggle('nc-bell-has-unread', unread > 0);
    }

    var footerInstallBtn = document.getElementById('nc-footer-pwa-install-btn');
    if (footerInstallBtn) {
      var showFooterInstall = !state.isStandalone && (Boolean(state.deferredInstallPrompt) || state.isIos);
      footerInstallBtn.classList.toggle('hidden', !showFooterInstall);
    }
  }

  function renderDrawerHeaderActions() {
    var container = document.getElementById('nc-drawer-header-actions');
    if (!container) return;
    var visible = getVisibleNotifications();
    var unread = getUnreadCount();

    var markReadDisabled = unread === 0;
    var clearDisabled = visible.length === 0;

    container.innerHTML =
      '<button type="button" data-nc-action="mark-read"' +
      (markReadDisabled ? ' disabled' : '') +
      ' class="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-[11px] font-semibold transition whitespace-nowrap ' +
      (markReadDisabled
        ? 'border-[#431067]/12 bg-white/60 text-[#8E7F9B] cursor-not-allowed'
        : 'border-[#431067]/25 bg-white text-[#431067] hover:bg-[#F3EAF9] cursor-pointer') +
      '">' +
      '<svg class="w-3.5 h-3.5 shrink-0" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="m4.5 12.75 6 6 9-13.5"/></svg>' +
      '<span>Mark as read</span>' +
      '</button>' +
      '<button type="button" data-nc-action="clear-notifs"' +
      (clearDisabled ? ' disabled' : '') +
      ' class="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-[11px] font-semibold transition whitespace-nowrap ' +
      (clearDisabled
        ? 'border-[#431067]/12 bg-white/60 text-[#8E7F9B] cursor-not-allowed'
        : 'border-rose-200 bg-white text-rose-700 hover:bg-rose-50 cursor-pointer') +
      '">' +
      '<svg class="w-3.5 h-3.5 shrink-0" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="m14.74 9-.346 9m-4.788 0L9.26 9m9.968-3.21c.342.052.682.107 1.022.166m-1.022-.165L18.16 19.673a2.25 2.25 0 0 1-2.244 2.077H8.084a2.25 2.25 0 0 1-2.244-2.077L4.772 5.79m14.456 0a48.108 48.108 0 0 0-3.478-.397m-12 .562c.34-.059.68-.114 1.022-.165m0 0a48.11 48.11 0 0 1 3.478-.397m7.5 0v-.916c0-1.18-.91-2.164-2.09-2.201a51.964 51.964 0 0 0-3.32 0c-1.18.037-2.09 1.022-2.09 2.201v.916m7.5 0a48.667 48.667 0 0 0-7.5 0"/></svg>' +
      '<span>Clear notifications</span>' +
      '</button>';
  }

  function renderDrawerContent() {
    renderDrawerHeaderActions();
    var body = document.getElementById('nc-customer-notif-drawer-body');
    if (!body) return;
    body.innerHTML =
      '<div class="space-y-4">' +
      buildFilterTabsHtml() +
      buildControlsHtml('nc-drawer') +
      buildFeedItemsHtml() +
      '</div>';
  }

  function renderOfflineBanner() {
    var banner = document.getElementById('nc-offline-banner');
    if (!banner) return;
    banner.classList.toggle('hidden', !state.offline);
  }

  function getPushGateSnoozeUntil(customerId) {
    var id = String(customerId || '').trim();
    if (!id) return 0;
    var raw = Number(safeGetStorage(PUSH_GATE_SNOOZE_KEY_PREFIX + id) || 0);
    return Number.isFinite(raw) && raw > 0 ? raw : 0;
  }

  function clearPushGateReminderTimer() {
    if (state.pushGateReminderTimer) {
      window.clearTimeout(state.pushGateReminderTimer);
      state.pushGateReminderTimer = null;
    }
  }

  function clearPushGateSnooze(customerId) {
    var id = String(customerId || '').trim();
    clearPushGateReminderTimer();
    if (!id) return;
    try {
      window.localStorage.removeItem(PUSH_GATE_SNOOZE_KEY_PREFIX + id);
    } catch {
      // ignore storage errors
    }
  }

  function schedulePushGateReminder(remainingMs) {
    clearPushGateReminderTimer();
    var delay = Number(remainingMs);
    if (!Number.isFinite(delay) || delay <= 0) return;
    state.pushGateReminderTimer = window.setTimeout(function () {
      state.pushGateReminderTimer = null;
      if (!state.isSignedIn || !state.authCustomerId) return;
      clearPushGateSnooze(state.authCustomerId);
      detectEnvironment();
      if (!(state.pushSubscribed && state.pushPermission === 'granted')) {
        state.pushGateError = '';
        renderMandatoryPushModal();
        if (state.pushGateOpen) {
          playNotificationChime(false);
          showTransientFeedback('Reminder: Please enable Web Push notifications for instant order-related updates.');
        }
      }
    }, delay);
  }

  function handleSnoozePushGate() {
    if (!state.isSignedIn || !state.authCustomerId) return;
    var until = Date.now() + PUSH_GATE_SNOOZE_MS;
    safeSetStorage(PUSH_GATE_SNOOZE_KEY_PREFIX + state.authCustomerId, String(until));
    state.pushGateError = '';
    schedulePushGateReminder(PUSH_GATE_SNOOZE_MS);
    renderMandatoryPushModal();
    showTransientFeedback('Reminder set: We will intimate you again in 30 minutes to enable order notifications.');
  }

  function shouldShowMandatoryPushGate() {
    if (!state.isSignedIn || !state.authCustomerId) {
      clearPushGateReminderTimer();
      return false;
    }
    if (!state.pushCheckDone) return false;
    var pathname = (window.location.pathname || '').toLowerCase();
    if (pathname === '/policies.html' || pathname === '/policies') return false;
    if (state.pushSubscribed && state.pushPermission === 'granted') {
      clearPushGateSnooze(state.authCustomerId);
      return false;
    }
    // Handle iPhone/iPad Safari non-standalone explicitly with Add to Home Screen instructions
    if (!(state.isIos && !state.isStandalone)) {
      // Avoid permanently trapping customers on legacy browsers/WebViews lacking Web Push APIs
      if (!state.pushSupported) return false;
      // Avoid permanently trapping customers if server VAPID keys are not configured
      if (!state.pushConfigured && !state.pushPublicKey) return false;
    }
    var snoozeUntil = getPushGateSnoozeUntil(state.authCustomerId);
    if (snoozeUntil > 0) {
      var remaining = snoozeUntil - Date.now();
      if (remaining > 0) {
        schedulePushGateReminder(remaining);
        return false;
      }
      clearPushGateSnooze(state.authCustomerId);
    }
    return true;
  }

  function getCustomerAuthHeaders(extra) {
    var headers = Object.assign({}, extra || {});
    try {
      var bearer = String(window.sessionStorage.getItem('nc_cust_bearer_v1') || '').trim();
      if (bearer && !headers.Authorization) {
        headers.Authorization = 'Bearer ' + bearer;
      }
    } catch {
      // ignore storage errors
    }
    return headers;
  }

  async function handleSignOutFromPushGate() {
    if (state.signingOutFromGate) return;
    state.signingOutFromGate = true;
    renderMandatoryPushModal();
    try {
      await fetch('/api/customer/auth/logout', {
        method: 'POST',
        credentials: 'same-origin',
        headers: getCustomerAuthHeaders({ 'X-Requested-With': 'XMLHttpRequest' }),
      });
    } catch {
      // continue clearing client state
    }
    try {
      window.sessionStorage.removeItem('nc_cust_bearer_v1');
      window.localStorage.removeItem('neydhal_customer_orders_v1');
      window.localStorage.removeItem('ananta_couture_wishlist_v1');
      window.localStorage.removeItem('nc_wishlist_synced_customer_v1');
      window.localStorage.removeItem('nc_guest_wishlist_dirty_v1');
    } catch {
      // ignore storage errors
    }
    if (window.NeydhalAccountBag && typeof window.NeydhalAccountBag.clearLocalOnLogout === 'function') {
      try {
        window.NeydhalAccountBag.clearLocalOnLogout();
      } catch {
        // ignore bag clear errors
      }
    }
    clearPrivateOrderState();
    state.pushGateError = '';
    state.signingOutFromGate = false;
    try {
      window.dispatchEvent(
        new CustomEvent('nc:customer-auth-updated', { detail: { authenticated: false, customer: null } })
      );
    } catch {
      // ignore event errors
    }
    var pathname = (window.location.pathname || '').toLowerCase();
    if (pathname === '/my-account.html' || pathname === '/my-orders.html') {
      window.location.href = '/index.html';
      return;
    }
    renderAll();
  }

  function renderMandatoryPushModal() {
    var modal = document.getElementById('nc-mandatory-push-modal');
    if (!modal) return;

    var shouldShow = shouldShowMandatoryPushGate();
    state.pushGateOpen = shouldShow;
    modal.classList.toggle('hidden', !shouldShow);

    if (shouldShow) {
      document.documentElement.classList.add('overflow-hidden');
      document.body.classList.add('overflow-hidden');
    } else {
      document.documentElement.classList.remove('overflow-hidden');
      document.body.classList.remove('overflow-hidden');
      return;
    }

    var bodyEl = document.getElementById('nc-mandatory-push-status-box');
    var primaryBtn = document.getElementById('nc-mandatory-push-enable-btn');
    var errorEl = document.getElementById('nc-mandatory-push-error');
    var signoutBtn = document.getElementById('nc-mandatory-push-signout-btn');

    var needsIosInstall = state.isIos && !state.isStandalone;
    var isDenied = !needsIosInstall && state.pushPermission === 'denied';

    if (bodyEl) {
      if (needsIosInstall) {
        bodyEl.innerHTML =
          '<div class="rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-3 text-xs text-amber-950 leading-relaxed space-y-1.5">' +
          '<p class="font-bold">Action Needed on iPhone / iPad</p>' +
          '<p>iOS requires adding Neydhal Clothing to your Home Screen before enabling instant Web Push order alerts:</p>' +
          '<ol class="list-decimal pl-4 space-y-0.5 text-[11px]">' +
          '<li>Tap the <strong>Share</strong> button in Safari.</li>' +
          '<li>Choose <strong>Add to Home Screen</strong>.</li>' +
          '<li>Open the installed Neydhal app and allow notifications.</li>' +
          '</ol>' +
          '</div>';
      } else if (isDenied) {
        bodyEl.innerHTML =
          '<div class="rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-3 text-xs text-amber-950 leading-relaxed space-y-1.5">' +
          '<p class="font-bold">Notifications Are Currently Blocked</p>' +
          '<p>To enable instant order alerts, open your browser site settings (click the lock or tune icon beside the web address), change <strong>Notifications</strong> to <strong>Allow</strong>, then click the button below.</p>' +
          '</div>';
      } else {
        bodyEl.innerHTML = '';
      }
    }

    if (errorEl) {
      if (state.pushGateError) {
        errorEl.textContent = state.pushGateError;
        errorEl.classList.remove('hidden');
      } else {
        errorEl.textContent = '';
        errorEl.classList.add('hidden');
      }
    }

    if (primaryBtn) {
      primaryBtn.disabled = state.pushBusy;
      if (needsIosInstall) {
        primaryBtn.textContent = 'Show Install Instructions';
      } else if (state.pushBusy) {
        primaryBtn.textContent = 'Enabling Notifications...';
      } else if (isDenied) {
        primaryBtn.textContent = "I've Allowed — Verify & Continue";
      } else {
        primaryBtn.textContent = 'Enable Order Notifications';
      }
    }

    if (signoutBtn) {
      signoutBtn.disabled = state.signingOutFromGate;
      signoutBtn.textContent = state.signingOutFromGate ? 'Signing out...' : 'Sign out instead';
    }
  }

  function renderAll() {
    renderHeaderBadges();
    renderOfflineBanner();
    renderMandatoryPushModal();
    if (state.drawerOpen) {
      renderDrawerContent();
    }
  }

  function injectSharedShell() {
    if (!document.getElementById('nc-offline-banner')) {
      var banner = document.createElement('div');
      banner.id = 'nc-offline-banner';
      banner.className =
        'hidden fixed top-0 inset-x-0 z-50 bg-[#1B1323] text-white text-xs py-2 px-4 text-center border-b border-[#D4AF37]/40';
      banner.setAttribute('role', 'status');
      banner.textContent =
        'Offline mode · Showing saved catalog pages and recent store updates. Live changes resume when reconnected.';
      document.body.appendChild(banner);
    }

    if (!document.getElementById('nc-pwa-toast')) {
      var toast = document.createElement('div');
      toast.id = 'nc-pwa-toast';
      toast.className =
        'hidden fixed bottom-20 md:bottom-6 left-4 right-4 md:right-auto md:max-w-sm z-50 bg-[#1B1323] text-white text-xs leading-relaxed px-4 py-3 rounded-lg shadow-xl border border-[#D4AF37]/40';
      toast.setAttribute('role', 'status');
      document.body.appendChild(toast);
    }

    if (!document.getElementById('nc-customer-notif-drawer')) {
      var drawer = document.createElement('div');
      drawer.id = 'nc-customer-notif-drawer';
      drawer.className = 'hidden fixed inset-0 z-50 flex justify-end';
      drawer.setAttribute('aria-hidden', 'true');
      drawer.innerHTML =
        '<div data-nc-action="close-drawer" class="fixed inset-0 bg-[#1B1323]/45 backdrop-blur-[1px]"></div>' +
        '<aside class="relative z-10 w-full max-w-md bg-white h-full shadow-2xl border-l border-[#431067]/15 flex flex-col" role="dialog" aria-label="Store Updates and Alerts">' +
        '<div class="px-5 py-3.5 sm:py-4 border-b border-[#431067]/12 bg-[#FAF7FC] space-y-2.5">' +
        '<div class="flex items-center justify-between gap-3">' +
        '<div>' +
        '<p class="text-[10px] font-semibold uppercase tracking-[0.18em] text-[#9A6B11]">Neydhal Updates</p>' +
        '<h2 class="text-lg font-bold text-[#1B1323]">Orders, Stock &amp; Notices</h2>' +
        '</div>' +
        '<button type="button" data-nc-action="close-drawer" class="min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-lg text-[#431067] hover:bg-[#431067]/8 cursor-pointer" aria-label="Close Updates Drawer">' +
        '<svg class="w-5 h-5" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M6 18 18 6M6 6l12 12"/></svg>' +
        '</button>' +
        '</div>' +
        '<div id="nc-drawer-header-actions" class="flex flex-wrap items-center gap-2"></div>' +
        '</div>' +
        '<div id="nc-customer-notif-drawer-body" class="flex-1 overflow-y-auto px-5 py-4"></div>' +
        '</aside>';
      document.body.appendChild(drawer);
    }

    if (!document.getElementById('nc-mandatory-push-modal')) {
      var gateModal = document.createElement('div');
      gateModal.id = 'nc-mandatory-push-modal';
      gateModal.className =
        'hidden fixed inset-0 z-[90] flex items-center justify-center p-4 bg-[#1B1323]/75 backdrop-blur-sm';
      gateModal.setAttribute('role', 'dialog');
      gateModal.setAttribute('aria-modal', 'true');
      gateModal.setAttribute('aria-labelledby', 'nc-mandatory-push-title');
      gateModal.innerHTML =
        '<div class="relative z-10 w-full max-w-md bg-white rounded-2xl border border-[#431067]/20 shadow-2xl overflow-hidden">' +
        '<div class="bg-[#431067] px-5 py-4 text-white flex items-center gap-3">' +
        '<div class="w-11 h-11 rounded-xl bg-white/15 border border-[#E6C77A]/50 flex items-center justify-center shrink-0">' +
        '<svg class="w-5 h-5 text-[#E6C77A]" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
        '<path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"></path>' +
        '<path d="M13.73 21a2 2 0 0 1-3.46 0"></path>' +
        '</svg>' +
        '</div>' +
        '<div class="min-w-0">' +
        '<p class="text-[10px] font-semibold uppercase tracking-[0.16em] text-[#E6C77A]">Required for Customers</p>' +
        '<h2 id="nc-mandatory-push-title" class="text-base sm:text-lg font-bold leading-snug">Enable Order Notifications</h2>' +
        '</div>' +
        '</div>' +
        '<div class="px-5 py-5 space-y-4 bg-[#FAF7FC]/40">' +
        '<p class="text-xs sm:text-[13px] text-[#35293F] leading-relaxed">' +
        'To continue using your <strong>Neydhal Clothing</strong> account, please enable Web Push notifications so you receive <strong>instant order-related notifications</strong> directly on this device.' +
        '</p>' +
        '<ul class="space-y-2 text-xs text-[#3D3147]">' +
        '<li class="flex items-start gap-2.5">' +
        '<span class="mt-0.5 w-4 h-4 rounded-full bg-emerald-100 text-emerald-800 inline-flex items-center justify-center text-[10px] font-bold shrink-0">&#10003;</span>' +
        '<span><strong>Instant Order Confirmation</strong> &amp; payment receipt alerts</span>' +
        '</li>' +
        '<li class="flex items-start gap-2.5">' +
        '<span class="mt-0.5 w-4 h-4 rounded-full bg-emerald-100 text-emerald-800 inline-flex items-center justify-center text-[10px] font-bold shrink-0">&#10003;</span>' +
        '<span><strong>Dispatch &amp; Courier Tracking</strong> updates as your parcel moves</span>' +
        '</li>' +
        '<li class="flex items-start gap-2.5">' +
        '<span class="mt-0.5 w-4 h-4 rounded-full bg-emerald-100 text-emerald-800 inline-flex items-center justify-center text-[10px] font-bold shrink-0">&#10003;</span>' +
        '<span><strong>Cancellation &amp; Refund Status</strong> updates in real time</span>' +
        '</li>' +
        '</ul>' +
        '<div id="nc-mandatory-push-status-box"></div>' +
        '<p id="nc-mandatory-push-error" class="hidden text-xs font-medium text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2 leading-relaxed"></p>' +
        '<button id="nc-mandatory-push-enable-btn" type="button" data-nc-action="mandatory-enable-push" class="w-full py-3 px-4 rounded-xl bg-[#431067] hover:bg-[#2F094B] text-white text-sm font-semibold shadow-sm transition-colors cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed">' +
        'Enable Order Notifications' +
        '</button>' +
        '<button id="nc-mandatory-push-later-btn" type="button" data-nc-action="mandatory-snooze-push" class="w-full py-2.5 px-4 rounded-xl bg-white hover:bg-[#FAF7FC] text-[#431067] border border-[#431067]/25 text-xs sm:text-sm font-semibold transition-colors cursor-pointer">' +
        'Do it later (Remind me in 30 mins)' +
        '</button>' +
        '<p class="text-[11px] text-amber-900 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2 leading-relaxed text-center">' +
        '<strong>Disclaimer:</strong> Web Push is required for instant order updates. If you choose <em>Do it later</em>, we will remind you again after <strong>30 minutes</strong>.' +
        '</p>' +
        '<div class="flex items-center justify-between gap-3 pt-1 border-t border-[#431067]/10">' +
        '<span class="text-[11px] text-[#6B5D75]">Required for instant order updates</span>' +
        '<button id="nc-mandatory-push-signout-btn" type="button" data-nc-action="mandatory-signout" class="text-[11px] font-semibold text-[#52465C] hover:text-rose-700 underline underline-offset-2 cursor-pointer disabled:opacity-50">' +
        'Sign out instead' +
        '</button>' +
        '</div>' +
        '</div>' +
        '</div>';
      document.body.appendChild(gateModal);
    }

    if (!document.getElementById('nc-ios-install-modal')) {
      var modal = document.createElement('div');
      modal.id = 'nc-ios-install-modal';
      modal.className = 'hidden fixed inset-0 z-[95] flex items-end sm:items-center justify-center p-4';
      modal.innerHTML =
        '<div data-nc-action="close-ios-modal" class="fixed inset-0 bg-[#1B1323]/50"></div>' +
        '<div class="relative z-10 w-full max-w-md bg-white rounded-xl border border-[#431067]/20 shadow-2xl p-5 space-y-3">' +
        '<div class="flex items-start justify-between gap-3">' +
        '<div><p class="text-[10px] font-semibold uppercase tracking-[0.16em] text-[#9A6B11]">Install App</p><h3 class="text-base font-bold text-[#1B1323]">Add Neydhal Clothing to Home Screen</h3></div>' +
        '<button type="button" data-nc-action="close-ios-modal" class="min-w-[36px] min-h-[36px] inline-flex items-center justify-center rounded-lg text-[#52465C] hover:bg-[#FAF7FC] cursor-pointer" aria-label="Close">&times;</button>' +
        '</div>' +
        '<p id="nc-ios-install-message" class="text-xs text-[#52465C] leading-relaxed"></p>' +
        '<div class="flex justify-end"><button type="button" data-nc-action="close-ios-modal" class="px-4 py-2 rounded-lg bg-[#431067] text-white text-xs font-semibold cursor-pointer">Got it</button></div>' +
        '</div>';
      document.body.appendChild(modal);
    }
  }

  function handleDelegatedClick(event) {
    var actionTarget = event.target.closest('[data-nc-action]');
    if (actionTarget) {
      var act = actionTarget.getAttribute('data-nc-action');
      if (act === 'open-drawer') {
        openDrawer();
      } else if (act === 'close-drawer') {
        closeDrawer();
      } else if (act === 'toggle-push') {
        if (state.pushSubscribed) handleDisablePush();
        else handleEnablePush();
      } else if (act === 'toggle-sound') {
        toggleSound();
      } else if (act === 'install-app') {
        triggerInstallApp();
      } else if (act === 'mark-read') {
        markAllRead();
      } else if (act === 'clear-notifs') {
        clearAllNotifications();
      } else if (act === 'close-ios-modal') {
        closeIosInstallModal();
      } else if (act === 'mandatory-enable-push') {
        handleEnablePush();
      } else if (act === 'mandatory-snooze-push') {
        handleSnoozePushGate();
      } else if (act === 'mandatory-signout') {
        handleSignOutFromPushGate();
      }
      return;
    }

    var filterTarget = event.target.closest('[data-nc-filter]');
    if (filterTarget) {
      state.filter = filterTarget.getAttribute('data-nc-filter') || 'all';
      renderDrawerContent();
      return;
    }

    var linkTarget = event.target.closest('[data-nc-notif-link]');
    if (linkTarget) {
      markAllRead();
      if (state.drawerOpen) closeDrawer();
      return;
    }

    var headerBtn = event.target.closest('#nc-header-notif-btn');
    if (headerBtn) {
      openDrawer();
      return;
    }

    var footerInstallBtn = document.getElementById('nc-footer-pwa-install-btn')
      ? event.target.closest('#nc-footer-pwa-install-btn')
      : null;
    if (footerInstallBtn) {
      triggerInstallApp();
    }
  }

  async function initServiceWorkerAndEvents() {
    if ('serviceWorker' in navigator) {
      try {
        var reg = await navigator.serviceWorker.register('/sw.js', {
          scope: '/',
          updateViaCache: 'none',
        });
        state.swRegistration = reg;
        reg.update().catch(function () {});
      } catch {
        // SW registration skipped
      }

      navigator.serviceWorker.addEventListener('message', function (ev) {
        var msg = ev.data || {};
        if (msg.type === 'CUSTOMER_PUSH_RECEIVED') {
          if (msg.data && msg.data.category === 'order') {
            playNotificationChime(false);
            ringHeaderBell();
            try {
              window.dispatchEvent(new CustomEvent('nc:order-push-received', { detail: msg.data }));
            } catch {
              // ignore event errors
            }
            return;
          }
          var incoming = msg.data && msg.data.notification ? msg.data.notification : null;
          if (incoming) {
            mergeNotifications([incoming].concat(state.notifications), true);
          } else {
            fetchLatestNotifications(true, true);
          }
        } else if (msg.type === 'CUSTOMER_NOTIFICATION_CLICK') {
          if (msg.data && msg.data.category === 'order') {
            return;
          }
          openDrawer();
        }
      });
    }

    await refreshPushStatus();

    if (!state.authCustomerId) {
      fetch('/api/customer/auth/status', {
        credentials: 'same-origin',
        cache: 'no-store',
      })
        .then(function (res) {
          return res && res.ok ? res.json() : null;
        })
        .then(function (data) {
          if (state.authCustomerId) return;
          if (data && data.authenticated && data.customer && data.customer.id) {
            var cid = String(data.customer.id);
            state.isSignedIn = true;
            state.authCustomerId = cid;
            loadOrderPrefsForCustomer(cid);
            renderAll();
            fetchOrderNotifications(true, false);
          }
        })
        .catch(function () {});
    }

    if (window.__ncStoreBootstrap && Array.isArray(window.__ncStoreBootstrap.customerNotifications)) {
      mergeNotifications(window.__ncStoreBootstrap.customerNotifications, false);
    } else {
      fetchLatestNotifications(false, false);
    }

    window.addEventListener('nc:store-bootstrap', function (ev) {
      var data = ev && ev.detail;
      if (data && Array.isArray(data.customerNotifications)) {
        mergeNotifications(data.customerNotifications, false);
      }
    });

    if ('BroadcastChannel' in window) {
      try {
        var bc = new BroadcastChannel('neydhal-store-notifications-v1');
        bc.onmessage = function (ev) {
          if (ev && ev.data && ev.data.type === 'refresh') {
            fetchLatestNotifications(true, true);
          }
        };
      } catch {
        // ignore unsupported BroadcastChannel
      }
      try {
        var catalogBc = new BroadcastChannel('ananta_couture_sync_v1');
        catalogBc.onmessage = function (ev) {
          if (ev && ev.data && ev.data.type === 'CATALOG_UPDATED') {
            fetchLatestNotifications(true, false);
          }
        };
      } catch {
        // ignore unsupported BroadcastChannel
      }
    }

    if (typeof EventSource !== 'undefined' && !window.__ncStoreEventSource) {
      try {
        var es = new EventSource('/api/store/events');
        window.__ncStoreEventSource = es;
        es.onmessage = function (ev) {
          if (!ev || !ev.data) return;
          var parsed = null;
          try {
            parsed = JSON.parse(ev.data);
          } catch {
            return;
          }
          if (!parsed || typeof parsed !== 'object' || parsed.type === 'connected') return;
          try {
            window.dispatchEvent(new CustomEvent('nc:store-event', { detail: parsed }));
          } catch {
            // ignore dispatch errors
          }
          if (parsed.type === 'customer-notification') {
            fetchLatestNotifications(true, true);
          } else if (parsed.type === 'notices-updated' || parsed.type === 'catalog-updated') {
            fetchLatestNotifications(true, false);
          }
        };
      } catch {
        // ignore unsupported SSE
      }
    }

    var noticeBtn = document.getElementById('notice-trigger-btn');
    if (noticeBtn) {
      noticeBtn.addEventListener('click', function () {
        state.filter = 'notice';
        openDrawer();
      });
    }
  }

  function boot() {
    detectEnvironment();
    loadInitialPrefs();
    injectSharedShell();
    renderAll();

    document.addEventListener('click', handleDelegatedClick);
    document.addEventListener('pointerdown', unlockAudio, { once: true });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && state.drawerOpen) closeDrawer();
    });

    window.addEventListener('beforeinstallprompt', function (e) {
      e.preventDefault();
      state.deferredInstallPrompt = e;
      renderAll();
    });

    window.addEventListener('appinstalled', function () {
      state.deferredInstallPrompt = null;
      state.isStandalone = true;
      renderAll();
      showTransientFeedback('Neydhal Clothing installed to your device.');
    });

    window.addEventListener('nc:customer-auth-updated', function (ev) {
      var detail = ev && ev.detail;
      var authed = Boolean(detail && detail.authenticated && detail.customer && detail.customer.id);
      if (!authed) {
        clearPrivateOrderState();
        renderAll();
        return;
      }
      var nextCustomerId = String(detail.customer.id);
      if (state.authCustomerId !== nextCustomerId) {
        state.orderFetchSeq += 1;
        state.orderNotifications = [];
        state.orderLastFetchAt = 0;
        if (state.filter === 'order') {
          state.filter = 'all';
        }
      }
      state.isSignedIn = true;
      state.authCustomerId = nextCustomerId;
      loadOrderPrefsForCustomer(nextCustomerId);
      renderAll();
      fetchOrderNotifications(true, false);
      if (state.swRegistration) {
        void refreshPushStatus();
      }
    });

    window.addEventListener('nc:order-push-received', function () {
      if (state.isSignedIn) {
        fetchOrderNotifications(true, true);
      }
    });

    window.addEventListener('online', function () {
      state.offline = false;
      renderOfflineBanner();
      fetchLatestNotifications(false, false);
      if (state.isSignedIn) fetchOrderNotifications(false, false);
    });

    window.addEventListener('offline', function () {
      state.offline = true;
      renderOfflineBanner();
    });

    window.addEventListener('storage', function (e) {
      if (e && e.key === 'ananta_couture_notices_v1') {
        fetchLatestNotifications(true, false);
      } else if (
        e &&
        state.authCustomerId &&
        e.key === PUSH_GATE_SNOOZE_KEY_PREFIX + state.authCustomerId
      ) {
        renderMandatoryPushModal();
      }
    });

    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'visible') {
        fetchLatestNotifications(false, true);
        if (state.isSignedIn) {
          fetchOrderNotifications(false, true);
          detectEnvironment();
          if (state.pushPermission === 'granted' && !state.pushSubscribed) {
            void refreshPushStatus();
          } else {
            renderMandatoryPushModal();
          }
        }
      }
    });

    void initServiceWorkerAndEvents();
  }

  window.NeydhalCustomerPush = {
    enable: handleEnablePush,
    disable: handleDisablePush,
    refresh: refreshPushStatus,
    ringBell: ringHeaderBell,
    getState: function () {
      return {
        supported: state.pushSupported,
        configured: state.pushConfigured,
        subscribed: state.pushSubscribed,
        permission: state.pushPermission,
        busy: state.pushBusy,
      };
    },
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
