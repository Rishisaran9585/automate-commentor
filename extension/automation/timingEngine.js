/**
 * Automate Commentor - Timing Engine
 * Configurable delays with randomized jitter per action type.
 * Prevents predictable patterns and burst actions.
 */
(function (global) {
  'use strict';

  const ACTION = {
    SCROLL: 'scroll',
    SCROLL_AFTER: 'scrollAfter',
    CLICK: 'click',
    REPLY: 'reply',
    BEFORE_DM: 'beforeDm',
    RESCAN: 'rescan',
    RETRY: 'retry',
    AFTER_REPLY: 'afterReply',
    EXPAND_INITIAL: 'expandInitial',
    EXPAND_CLICK: 'expandClick',
  };

  /** Defaults: { baseMs, jitterPct (0–1), minMs, maxMs }. Jitter = baseMs * (1 ± jitterPct * random). */
  const DEFAULTS = {
    [ACTION.SCROLL]: { baseMs: 900, jitterPct: 0.35, minMs: 400, maxMs: 2200 },
    [ACTION.SCROLL_AFTER]: { baseMs: 1400, jitterPct: 0.25, minMs: 800, maxMs: 2800 },
    [ACTION.CLICK]: { baseMs: 450, jitterPct: 0.3, minMs: 200, maxMs: 1200 },
    [ACTION.REPLY]: { baseMs: 0, useConfigSec: true }, // uses minDelaySec + randomDelaySec from config
    [ACTION.BEFORE_DM]: { baseMs: 0, useConfigSec: true },
    [ACTION.RESCAN]: { baseMs: 1500, jitterPct: 0.3, minMs: 800, maxMs: 3500 },
    [ACTION.RETRY]: { baseMs: 1800, jitterPct: 0.35, minMs: 800, maxMs: 4000 },
    [ACTION.AFTER_REPLY]: { baseMs: 600, jitterPct: 0.25, minMs: 300, maxMs: 1200 },
    [ACTION.EXPAND_INITIAL]: { baseMs: 2800, jitterPct: 0.2, minMs: 2000, maxMs: 4500 },
    [ACTION.EXPAND_CLICK]: { baseMs: 1800, jitterPct: 0.3, minMs: 1000, maxMs: 3500 },
  };

  /** Safeguard: minimum gap between starting two reply actions (ms). */
  const MIN_GAP_BETWEEN_REPLIES_MS = 25 * 1000;
  /** Max replies per minute (burst cap). */
  const MAX_REPLIES_PER_MINUTE = 3;

  let lastReplyStartedAt = 0;
  let replyCountInWindow = 0;
  let replyWindowStart = 0;

  /**
   * Get a randomized delay in ms for the given action type.
   * @param {string} actionType - One of ACTION.*
   * @param {object} config - Engine/config with optional overrides: scrollDelayMs, rescanDelayMs, retryDelayMs, minDelaySec, randomDelaySec, etc.
   * @returns {number} Delay in milliseconds.
   */
  function getDelay(actionType, config) {
    const c = config || {};
    if (actionType === ACTION.REPLY || actionType === ACTION.BEFORE_DM) {
      const minSec = parseInt(c.minDelaySec ?? c.minDelaySeconds, 10) || 60;
      const randomSec = parseInt(c.randomDelaySec ?? c.randomDelaySeconds, 10) || 30;
      const minMs = Math.max(25000, minSec * 1000);
      const jitterMs = Math.random() * (randomSec * 1000);
      return Math.min(minMs + jitterMs, (minSec + randomSec) * 1000);
    }

    let base = DEFAULTS[actionType];
    if (!base || base.useConfigSec) base = DEFAULTS[ACTION.RESCAN];

    const overrideKey = actionType + 'DelayMs';
    const override = c[overrideKey] ?? c.scrollDelayMs ?? c.rescanDelayMs ?? c.retryDelayMs;
    const baseMs = override != null ? Number(override) : base.baseMs;
    const jitterPct = base.jitterPct ?? 0.3;
    const minMs = base.minMs ?? 200;
    const maxMs = base.maxMs ?? 10000;

    const jitter = baseMs * jitterPct * (2 * Math.random() - 1);
    const value = Math.round(baseMs + jitter);
    return Math.max(minMs, Math.min(maxMs, value));
  }

  /**
   * If config has minGapBetweenRepliesSec, ensure we don't start a new reply before that gap.
   * Returns the ms to wait (0 if no wait needed).
   */
  function getMinGapWaitMs(config) {
    const gapSec = parseInt(config?.minGapBetweenRepliesSec ?? config?.minGapBetweenReplies, 10);
    const gapMs = gapSec > 0 ? gapSec * 1000 : MIN_GAP_BETWEEN_REPLIES_MS;
    const now = Date.now();
    const elapsed = now - lastReplyStartedAt;
    if (elapsed >= gapMs || lastReplyStartedAt === 0) return 0;
    return gapMs - elapsed;
  }

  /**
   * Call before starting a reply to update burst guard and return required wait (ms).
   * Enforces min gap and optionally max replies per minute.
   */
  function beforeReply(config) {
    const now = Date.now();
    const gapWait = getMinGapWaitMs(config);
    if (replyWindowStart > 0 && now - replyWindowStart >= 60000) {
      replyCountInWindow = 0;
      replyWindowStart = now;
    }
    const maxPerMin = parseInt(config?.maxRepliesPerMinute, 10) || MAX_REPLIES_PER_MINUTE;
    if (replyCountInWindow >= maxPerMin && replyWindowStart > 0 && now - replyWindowStart < 60000) {
      const waitUntil = replyWindowStart + 60000 - now;
      return Math.max(gapWait, waitUntil);
    }
    return gapWait;
  }

  /**
   * Call when a reply action is started (after any wait from beforeReply).
   */
  function markReplyStarted() {
    lastReplyStartedAt = Date.now();
    if (replyWindowStart === 0 || Date.now() - replyWindowStart >= 60000) replyWindowStart = Date.now();
    replyCountInWindow++;
  }

  /**
   * Reset burst guard (e.g. when automation stops).
   */
  function resetBurstGuard() {
    lastReplyStartedAt = 0;
    replyCountInWindow = 0;
    replyWindowStart = 0;
  }

  global.TimingEngine = {
    ACTION,
    DEFAULTS,
    getDelay,
    getMinGapWaitMs,
    beforeReply,
    markReplyStarted,
    resetBurstGuard,
  };
})(typeof window !== 'undefined' ? window : typeof globalThis !== 'undefined' ? globalThis : this);
