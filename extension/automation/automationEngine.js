/**
 * Automate Commentor - Automation Engine
 * Queue-based state machine: processes comments one at a time, applies keyword rules,
 * coordinates reply + DM via abstract services. Does NOT touch DOM.
 *
 * Process alignment (end-to-end):
 * - One comment → one reply; one reply → at most one DM (keyword match only).
 * - Comment is marked completed only after successful public reply (and DM attempt if main flow).
 * - No bulk actions; delays and burst guard prevent instant replies; no duplicate replies.
 *
 * States: IDLE | RUNNING | PAUSED | STOPPED
 * - IDLE: engine created or stopped; call start() to run
 * - RUNNING: processing queue; delays are interruptible by pause/stop
 * - PAUSED: stopped after current action; resume() continues from queue
 * - STOPPED: queue cleared, state reset; requires start() to run again
 */

(function (global) {
  'use strict';

  // ---------- Engine states (never auto-resume; user must start/resume) ----------
  const EngineState = {
    IDLE: 'idle',
    RUNNING: 'running',
    PAUSED: 'paused',
    STOPPED: 'stopped',
  };

  const STORAGE_KEY_PREFIX = 'automate_engine_';
  const CHUNK_MS = 400; // Sleep in small chunks so pause/stop can interrupt quickly
  const Timing = typeof global !== 'undefined' && global.TimingEngine ? global.TimingEngine : (typeof window !== 'undefined' && window.TimingEngine ? window.TimingEngine : null);

  /**
   * Normalize config from various shapes (user spec vs existing extension).
   * Keywords can be string (comma-separated) or array; delays in sec or ms.
   */
  function normalizeConfig(config) {
    const c = config || {};
    const keywordsRaw = c.keywords ?? c.keyword;
    const keywords = typeof keywordsRaw === 'string'
      ? keywordsRaw.split(',').map(s => s.trim()).filter(Boolean)
      : Array.isArray(keywordsRaw) ? keywordsRaw.map(s => String(s).trim()).filter(Boolean) : [];

    // Safety Guardrails: We enforce strict minimums to prevent account flagging
    let minDelay = parseInt(c.minDelaySeconds, 10) || parseInt(c.minDelaySec, 10) || 60;
    if (minDelay < 25) minDelay = 25; // Never go below 25s for public replies

    let randomDelay = parseInt(c.randomDelaySeconds, 10) || parseInt(c.randomDelaySec, 10) || 30;
    if (randomDelay < 15) randomDelay = 15; // Ensure at least 15s of "jitter"

    let pauseAfter = parseInt(c.pauseAfter, 10) || parseInt(c.pauseAfterReplies, 10) || 0;
    if (pauseAfter === 0) pauseAfter = 5; // FORCE a break every 5 people if user set 0

    const replyTemplatesRaw = c.replyTemplates ?? c.replies;
    const fallbackTemplatesRaw = c.fallbackTemplates ?? c.fallbackReplies;

    return {
      keywords,
      replies: Array.isArray(c.replies) ? c.replies : Array.isArray(replyTemplatesRaw) ? replyTemplatesRaw : (replyTemplatesRaw || '').toString().split('\n').map(s => String(s).trim()).filter(Boolean),
      fallbackReplies: Array.isArray(c.fallbackReplies) ? c.fallbackReplies : Array.isArray(fallbackTemplatesRaw) ? fallbackTemplatesRaw : (fallbackTemplatesRaw || '').toString().split('\n').map(s => String(s).trim()).filter(Boolean),
      fallbackEnabled: c.fallbackEnabled !== false,
      messageGroupId: c.messageGroupId || '',
      minDelaySec: minDelay,
      randomDelaySec: randomDelay,
      pauseAfter: pauseAfter,
      pauseDurationSec: typeof c.pauseDurationSec === 'number' ? c.pauseDurationSec : ((parseInt(c.cooldownMinutes, 10) || 5) * 60),
      resetTimerOnNewComment: c.resetTimerOnNewComment !== false && c.engagementAware !== false,
      sendDm: c.sendDm !== false,
      // Timing engine overrides (optional)
      minGapBetweenRepliesSec: Math.max(25, parseInt(c.minGapBetweenRepliesSec, 10) || 25),
      maxRepliesPerMinute: Math.min(10, Math.max(1, parseInt(c.maxRepliesPerMinute, 10) || 3)),
      scrollDelayMs: parseInt(c.scrollDelayMs, 10) || undefined,
      rescanDelayMs: parseInt(c.rescanDelayMs, 10) || undefined,
      retryDelayMs: parseInt(c.retryDelayMs, 10) || undefined,
    };
  }

  /**
   * Generate a stable id for a comment (no DOM refs; safe to persist). Text normalized so "Test"/"test" = same id.
   */
  function commentId(comment) {
    const uid = (comment.userId || comment.userLink || '').replace(/\D/g, '') || 'u';
    const text = (comment.text || '').trim().toLowerCase().slice(0, 80);
    return `${uid}_${text.length}_${hashCode(text)}`;
  }

  function hashCode(str) {
    let h = 0;
    for (let i = 0; i < str.length; i++) h = ((h << 5) - h) + str.charCodeAt(i) | 0;
    return (h >>> 0).toString(36);
  }

  /** For reply dedupe: strip ::index and _t... (relativeTime) so same user+text = one reply. */
  function getReplyBaseId(id) {
    id = (id && String(id).replace(/::\d+$/, '')) || id;
    return (id && String(id).replace(/_t[^_]*$/, '')) || id;
  }

  /** Canonical key for one-reply-per-user and one-DM-per-user. Same person = same key. */
  function getUserKey(comment) {
    const raw = comment._raw || comment;
    const link = (raw.userLink || '').trim();
    const uid = (raw.userId || '').trim();
    if (link) {
      const idMatch = link.match(/[?&]id=(\d+)/);
      if (idMatch) return 'id_' + idMatch[1];
      const path = link.replace(/^https?:\/\/[^/]+/i, '').replace(/#.*/, '').replace(/\?.*/, '').trim();
      const seg = path.split('/').filter(Boolean).pop();
      if (seg && seg !== 'profile.php' && /^\d+$/.test(seg)) return 'id_' + seg;
      if (seg && seg !== 'profile.php') return 'u_' + seg;
    }
    if (uid) return /^\d+$/.test(uid) ? 'id_' + uid : 'u_' + uid;
    return '';
  }

  /**
   * Pick random item from array; empty array returns empty string.
   */
  function pickRandom(arr) {
    if (!arr || arr.length === 0) return '';
    return arr[Math.floor(Math.random() * arr.length)];
  }

  /**
   * Interruptible sleep: breaks into chunks and checks state so pause/stop can cut delay short.
   * When PAUSED we wait without consuming delay (timer effectively frozen).
   * When STOPPED we resolve immediately so loop can exit.
   */
  function sleepInterruptible(ms, getState) {
    return new Promise((resolve) => {
      const deadline = Date.now() + ms;
      function tick() {
        const state = getState();
        if (state === EngineState.STOPPED) {
          resolve();
          return;
        }
        if (state === EngineState.PAUSED) {
          setTimeout(tick, CHUNK_MS);
          return;
        }
        if (Date.now() >= deadline) {
          resolve();
          return;
        }
        setTimeout(tick, Math.min(CHUNK_MS, deadline - Date.now()));
      }
      tick();
    });
  }

  /**
   * AutomationEngine – one instance per Facebook post.
   * @param {string} postId - Unique post id
   * @param {object} config - Engine config (keywords, replies, delays, etc.)
   * @param {object} services - { commentService, messageService, getDmMessage? }
   *   - commentService.replyToComment(comment, replyText): Promise<boolean>
   *   - messageService.sendDM(comment, messageText): Promise<void>
   *   - getDmMessage(comment): string (optional; used when messageGroupId is set)
   */
  class AutomationEngine {
    constructor(postId, config, services = {}) {
      this.postId = postId;
      this.config = normalizeConfig(config);
      this.commentService = services.commentService || null;
      this.messageService = services.messageService || null;
      this.getDmMessage = typeof services.getDmMessage === 'function' ? services.getDmMessage : null;
      this.onCommentProcessed = typeof services.onCommentProcessed === 'function' ? services.onCommentProcessed : null;
      this.onStateChange = typeof services.onStateChange === 'function' ? services.onStateChange : null;
      this.getMoreComments = typeof services.getMoreComments === 'function' ? services.getMoreComments : null;
      this.hasExistingReplyForComment = typeof services.hasExistingReplyForComment === 'function' ? services.hasExistingReplyForComment : null;

      this._state = EngineState.IDLE;
      this._queue = [];
      this._repliedIds = new Set();
      this._repliedBaseIds = new Set();
      this._repliedUserIds = new Set();   // One reply per user per run
      this._dmSentUserIds = new Set();    // One DM per user per run (keyword match only)
      if (config && Array.isArray(config.processedCommentIds)) {
        config.processedCommentIds.forEach(id => {
          this._repliedIds.add(id);
          const base = (id && String(id).replace(/::\d+$/, '')) || id;
          if (base) this._repliedBaseIds.add(base);
        });
      }
      this._processedIds = new Set(this._repliedIds);
      this._repliesSentThisBatch = 0;
      this._nextRunAt = 0;       // For resetTimerOnNewComment: next allowed run time
      this._lastNotifyAt = 0;    // Debounce real-time engagement notifications
      this._processing = false;  // Guards processNext re-entrancy
      this._storageKey = STORAGE_KEY_PREFIX + postId;
    }

    getState() {
      return this._state;
    }

    /** Start the engine: transition to RUNNING and begin processing queue. */
    start() {
      if (this._state === EngineState.STOPPED) {
        this._queue = [];
        this._processedIds = new Set(this._repliedIds);
        this._repliesSentThisBatch = 0;
        this._nextRunAt = 0;
      }
      this._state = EngineState.RUNNING;
      this._persist();
      this.processNext();
    }

    /** Pause: stop after current action; queue is preserved. */
    pause() {
      this._state = EngineState.PAUSED;
      this._persist();
    }

    /** Resume: continue from queue without clearing. */
    resume() {
      if (this._state !== EngineState.PAUSED) return;
      this._state = EngineState.RUNNING;
      this._persist();
      this.processNext();
    }

    /** Stop: clear queue and reset; start() required to run again. */
    stop() {
      this._state = EngineState.STOPPED;
      this._queue = [];
      if (Timing && Timing.resetBurstGuard) Timing.resetBurstGuard();
      this._persist();
    }

    /**
     * Add comments to the queue. Skips already-processed.
     * If resetTimerOnNewComment is true, resets delay timer so next process runs sooner
     * (does not interrupt current action – only affects next scheduled run).
     */
    enqueueComments(comments) {
      if (!Array.isArray(comments)) return;
      const normalized = comments.map(co => ({
        id: (co.id && String(co.id).trim()) || commentId(co),
        text: (co.text || '').trim(),
        userId: co.userId || '',
        userName: co.userName || 'User',
        userLink: co.userLink || '',
        _raw: co,
        element: co.element || co._raw?.element,
      }));
      let added = 0;
      for (const c of normalized) {
        if (!c.id || this._processedIds.has(c.id)) continue;
        if ((c.text || '').trim().length < 2) continue;
        if (this._repliedBaseIds.has(getReplyBaseId(c.id))) continue;
        const userKey = getUserKey(c);
        if (userKey && this._repliedUserIds.has(userKey)) continue; // Already replied to this user this run
        const existing = this._queue.find(q => q.id === c.id);
        if (existing) {
          if (c.element || c._raw?.element) {
            existing.element = c.element || c._raw?.element;
            if (existing._raw) existing._raw.element = existing.element;
          }
          continue;
        }
        this._queue.push(c);
        added++;
      }
      if (added > 0 && this.config.resetTimerOnNewComment) {
        this._nextRunAt = 0; // Allow next process run without waiting full delay
      }
      this._persist();
    }

    /**
     * Engagement-aware: call when new comments/interactions are detected (e.g. real-time observer).
     * Resets the delay timer so the next process run can happen sooner.
     * If queue is empty, optionally triggers a rescan and enqueue so new comments are picked up.
     */
    notifyNewEngagement() {
      this._nextRunAt = 0;
      if (this._state !== EngineState.RUNNING && this._state !== EngineState.PAUSED) return;
      const now = Date.now();
      const debounceMs = 2000;
      if (this._queue.length > 0) {
        // Queue has work; timer reset is enough so next processNext runs sooner
        return;
      }
      if (!this.getMoreComments || (now - this._lastNotifyAt < debounceMs)) return;
      this._lastNotifyAt = now;
      const self = this;
      const config = this.config;
      (async function runRescan() {
        try {
          const more = await self.getMoreComments(self);
          if (Array.isArray(more) && more.length > 0) {
            self.enqueueComments(more);
            if (typeof console !== 'undefined' && console.log) {
              console.log('[Automate Commentor] New engagement: re-scanned and enqueued', more.length, 'comment(s).');
            }
            if (self._state === EngineState.RUNNING && self._queue.length > 0) {
              self.processNext();
            }
          }
        } catch (e) {
          if (typeof console !== 'undefined' && console.warn) console.warn('[Automate Commentor] notifyNewEngagement rescan error:', e);
        }
      })();
    }

    /**
     * Process one comment from the queue, then schedule next (with delay) or exit.
     * Never processes the same comment twice; uses processedCommentIds.
     */
    async processNext() {
      if (this._processing) return;
      if (this._state !== EngineState.RUNNING && this._state !== EngineState.PAUSED) return;
      if (this._state === EngineState.PAUSED) return;

      const comment = this._queue.shift();
      if (!comment) {
        if (typeof console !== 'undefined' && console.log) {
          console.log('[Automate Commentor] Queue empty – no comments to process (all may be already replied). Click Reset to run again.');
        }
        const prev = this._state;
        this._state = this._state === EngineState.RUNNING ? EngineState.IDLE : this._state;
        this._persist();
        if (this.onStateChange && prev !== this._state) try { this.onStateChange(prev, this._state); } catch (e) { }
        return;
      }

      // Prevent duplicate processing: if this comment was already replied to (e.g. same engagement, different id), skip and continue
      if (this._repliedIds.has(comment.id) || this._repliedBaseIds.has(getReplyBaseId(comment.id))) {
        this._processing = false;
        if (this._state === EngineState.RUNNING) this.processNext();
        return;
      }

      // Last-resort: DOM now shows a reply (e.g. from a previous run or race). Skip and do not reply again.
      if (this.hasExistingReplyForComment && this.hasExistingReplyForComment(comment)) {
        this._processedIds.add(comment.id);
        this._processing = false;
        if (typeof console !== 'undefined' && console.log) console.log('[Automate Commentor] Skipping – comment already has a reply in DOM:', (comment.text || '').slice(0, 40));
        if (this._state === EngineState.RUNNING) this.processNext();
        return;
      }

      this._processing = true;
      // Keep in-memory set so getMoreComments does not re-add this comment this run; persist only after successful reply
      this._processedIds.add(comment.id);
      const config = this.config;

      try {
        // Optional: wait until next allowed run time (engagement reset: new comments can set _nextRunAt = 0)
        const now = Date.now();
        if (this._nextRunAt > now) {
          await sleepInterruptible(this._nextRunAt - now, () => this._state);
          if (this._state === EngineState.STOPPED) {
            this._queue.unshift(comment);
            this._processing = false;
            return;
          }
        }

        // Burst guard: ensure min gap between replies and cap replies per minute
        if (Timing && Timing.beforeReply) {
          const burstWaitMs = Timing.beforeReply(config);
          if (burstWaitMs > 0) {
            await sleepInterruptible(burstWaitMs, () => this._state);
            if (this._state === EngineState.STOPPED) {
              this._queue.unshift(comment);
              this._processing = false;
              return;
            }
          }
          if (Timing.markReplyStarted) Timing.markReplyStarted();
        }

        const normalizedText = (comment.text || '').toLowerCase().trim();
        const BOT_REPLY_PHRASES = ['i sent you', 'check dm', 'please check keyword', 'sent you a message', 'check your dm', 'sent you the link', 'dm you', 'messaged you', 'here is the link', 'check inbox', 'link sent', 'check your inbox', 'check your messages', 'sent it', 'check your messenger'];
        if (BOT_REPLY_PHRASES.some(phrase => normalizedText.includes(phrase)) && normalizedText.length > 10) {
          this._repliedIds.add(comment.id);
          const baseId = getReplyBaseId(comment.id);
          if (baseId) this._repliedBaseIds.add(baseId);
          this._processing = false;
          this._nextRunAt = Date.now() + (Timing && Timing.getDelay ? Timing.getDelay(Timing.ACTION.REPLY, config) : (config.minDelaySec * 1000) + Math.random() * (config.randomDelaySec * 1000));
          this._persist();
          if (this._state === EngineState.RUNNING) this.processNext();
          return;
        }

        // DEBUG: Log keyword matching details
        if (typeof console !== 'undefined' && console.log) {
          console.log('[Automate Commentor] 🔍 KEYWORD MATCH DEBUG:');
          console.log('  Comment text:', comment.text);
          console.log('  Normalized text:', normalizedText);
          console.log('  Keywords array:', config.keywords);
          console.log('  Keywords length:', config.keywords.length);
        }

        const keywordMatch = config.keywords.length > 0 &&
          config.keywords.some(k => {
            const normalizedKeyword = (k || '').toString().toLowerCase().trim();
            const matches = normalizedText.includes(normalizedKeyword);
            if (typeof console !== 'undefined' && console.log) {
              console.log('  Checking keyword "' + k + '" (normalized: "' + normalizedKeyword + '") → match:', matches);
            }
            return matches;
          });

        if (typeof console !== 'undefined' && console.log) {
          console.log('  ✅ Final keyword match result:', keywordMatch);
        }

        const useMain = keywordMatch;
        if (!useMain && !config.fallbackEnabled) {
          this._repliedIds.add(comment.id);
          const baseId = getReplyBaseId(comment.id);
          if (baseId) this._repliedBaseIds.add(baseId);
          this._processing = false;
          this._nextRunAt = Date.now() + (Timing && Timing.getDelay ? Timing.getDelay(Timing.ACTION.REPLY, config) : (config.minDelaySec * 1000) + Math.random() * (config.randomDelaySec * 1000));
          this._persist();
          if (this._state === EngineState.RUNNING) this.processNext();
          return;
        }

        const replyTemplates = useMain ? config.replies : config.fallbackReplies;
        const replyText = pickRandom(replyTemplates.length ? replyTemplates : ['Thanks for your comment.']);
        if (typeof console !== 'undefined' && console.log) {
          console.log('[Automate Commentor] Comment:', (comment.text || '').slice(0, 40), '| keyword match:', keywordMatch, '→', useMain ? 'main reply' : 'fallback reply');
        }
        if (!replyText) {
          this._repliedIds.add(comment.id);
          const baseId = getReplyBaseId(comment.id);
          if (baseId) this._repliedBaseIds.add(baseId);
          this._processing = false;
          this._nextRunAt = Date.now() + (Timing && Timing.getDelay ? Timing.getDelay(Timing.ACTION.REPLY, config) : (config.minDelaySec * 1000) + Math.random() * (config.randomDelaySec * 1000));
          this._persist();
          if (this._state === EngineState.RUNNING) this.processNext();
          return;
        }

        let replyOk = false;
        const maxRetries = 1;
        const raw = comment._raw || comment;
        if (typeof console !== 'undefined' && console.log) {
          console.log('[Automate Commentor] Engine processing comment:', (raw?.text || '').slice(0, 50), '| user:', (raw?.userName || 'User'), '| queue left:', this._queue.length);
        }
        for (let attempt = 0; attempt <= maxRetries; attempt++) {
          try {
            if (this.commentService && typeof this.commentService.replyToComment === 'function') {
              replyOk = await this.commentService.replyToComment(raw, replyText);
            } else {
              replyOk = true; // No service = skip (test mode)
            }
            break;
          } catch (err) {
            if (attempt === maxRetries) throw err;
          }
        }

        if (replyOk) {
          this._repliedIds.add(comment.id);
          const baseId = getReplyBaseId(comment.id);
          if (baseId) this._repliedBaseIds.add(baseId);
          const userKey = getUserKey(comment);
          if (userKey) this._repliedUserIds.add(userKey);
          this._repliesSentThisBatch++;
          if (this.onCommentProcessed) {
            try { this.onCommentProcessed(this.postId, [...this._repliedIds], this._repliesSentThisBatch); } catch (e) { }
          }
          // DM: only when keyword match + sendDm enabled. One DM per user per run; use message from settings.
          const requiresDM = this.messageService && typeof this.messageService.sendDM === 'function' && useMain && config.sendDm;
          const dmUserKey = getUserKey(comment);
          const alreadySentDm = dmUserKey && this._dmSentUserIds.has(dmUserKey);

          if (requiresDM && !alreadySentDm) {
            if (dmUserKey) this._dmSentUserIds.add(dmUserKey); // Mark before send so we never send twice even on retry
            // Step: Delay before DM (configurable + randomized); interruptible, pause-safe, resume-safe.
            const waitMs = Timing && Timing.getDelay ? Timing.getDelay(Timing.ACTION.BEFORE_DM, config) : (config.minDelaySec * 1000) + Math.random() * (config.randomDelaySec * 1000);
            await sleepInterruptible(waitMs, () => this._state);

            const dmText = await this._getDmMessage(comment);
            if (typeof console !== 'undefined' && console.log) {
              console.log('[Automate Commentor] 📩 Sending DM to:', (raw?.userName || 'User'), 'Text:', dmText.slice(0, 30) + '...');
            }
            try {
              const dmResult = await this.messageService.sendDM(comment._raw || comment, dmText);
              if (typeof console !== 'undefined' && console.log) {
                if (dmResult && dmResult.success) {
                  console.log('[Automate Commentor] ✅ DM sent successfully to:', (raw?.userName || 'User'));
                } else {
                  const err = (dmResult && dmResult.error) ? dmResult.error : 'Unknown error (check Messenger/Profile tab or permissions)';
                  console.log('[Automate Commentor] ❌ DM not sent to:', (raw?.userName || 'User'), '–', err);
                }
              }
              // On failure: DM skipped, comment already marked processed, automation continues (no retry).
            } catch (e) {
              console.error('[Automate Commentor] DM send failed:', e);
            }
          } else if (requiresDM && alreadySentDm && typeof console !== 'undefined' && console.log) {
            console.log('[Automate Commentor] ⏭ Skipping DM – already sent one to this user this run.');
          } else if (config.sendDm && !useMain) {
            if (typeof console !== 'undefined' && console.log) {
              console.log('[Automate Commentor] ⏭ Skipping DM (no keyword match for this comment)');
            }
          }

if (config.pauseAfter > 0 && this._repliesSentThisBatch >= config.pauseAfter) {
            this._repliesSentThisBatch = 0;
            await sleepInterruptible(config.pauseDurationSec * 1000, () => this._state);
          }
          // Comment → reply → wait → repeat: short delay after reply before rescan
          if (this.getMoreComments) {
            try {
              const afterReplyMs = Timing && Timing.getDelay ? Timing.getDelay(Timing.ACTION.AFTER_REPLY, config) : 600;
              await new Promise(r => setTimeout(r, afterReplyMs));
            } catch (_) { }
          }
        } else {
        this._processedIds.delete(comment.id);
        if (typeof console !== 'undefined' && console.log) {
          console.log('[Automate Commentor] Reply failed – not saved; comment can be retried on next run');
        }
      }
        if (this.getMoreComments) {
          try {
            const rescanMs = Timing && Timing.getDelay ? Timing.getDelay(Timing.ACTION.RESCAN, config) : 1200;
            await new Promise(r => setTimeout(r, rescanMs));
            const more = await this.getMoreComments(this);
            if (Array.isArray(more) && more.length > 0) {
              this.enqueueComments(more);
              if (typeof console !== 'undefined' && console.log) {
                console.log('[Automate Commentor] Re-scanned – found', more.length, 'more comment(s) to process');
              }
            }
          } catch (e) { if (typeof console !== 'undefined' && console.warn) console.warn('[Automate Commentor] getMoreComments error:', e); }
        }
        // If reply failed we do not mark as processed; could retry later if re-enqueued
      } catch (err) {
        this._repliedIds.add(comment.id);
        const baseId = getReplyBaseId(comment.id);
        if (baseId) this._repliedBaseIds.add(baseId);
      } finally {
        this._processing = false;
        this._nextRunAt = Date.now() + (Timing && Timing.getDelay ? Timing.getDelay(Timing.ACTION.REPLY, config) : (config.minDelaySec * 1000) + Math.random() * (config.randomDelaySec * 1000));
        this._persist();
      }

      if (this._state === EngineState.RUNNING) {
        if (typeof console !== 'undefined' && console.log && this._queue.length > 0) {
          console.log('[Automate Commentor] Continuing –', this._queue.length, 'comment(s) left in queue');
        }
        try {
          this.processNext();
        } catch (e) {
          console.error('[Automate Commentor] processNext error:', e);
          this._processing = false;
          const retryMs = Timing && Timing.getDelay ? Timing.getDelay(Timing.ACTION.RETRY, this.config) : 1000;
          setTimeout(() => this.processNext(), retryMs);
        }
      }
    }

    async _getDmMessage(comment) {
      if (this.getDmMessage) return await this.getDmMessage(comment._raw || comment);
      return 'Here is the link you requested!';
    }

    _persist() {
      if (typeof chrome === 'undefined' || !chrome.storage || !chrome.storage.local) return;
      try {
        chrome.storage.local.set({
          [this._storageKey]: {
            state: this._state,
            processedCommentIds: [...this._repliedIds],
            queueLength: this._queue.length,
            repliesSentThisBatch: this._repliesSentThisBatch,
          },
        });
      } catch (e) { }
    }

    /** Restore state from storage (e.g. after extension reload). Does NOT auto-resume. */
    async restoreState() {
      if (typeof chrome === 'undefined' || !chrome.storage || !chrome.storage.local) return;
      try {
        const data = await chrome.storage.local.get(this._storageKey);
        const saved = data[this._storageKey];
        if (!saved) return;
        this._state = saved.state || EngineState.IDLE;
        if (Array.isArray(saved.processedCommentIds)) {
          this._repliedIds = new Set(saved.processedCommentIds);
          this._repliedBaseIds = new Set();
          this._repliedIds.forEach(id => {
            const base = getReplyBaseId(id);
            if (base) this._repliedBaseIds.add(base);
          });
          this._processedIds = new Set(this._repliedIds);
        }
        this._repliesSentThisBatch = saved.repliesSentThisBatch || 0;
      } catch (e) { }
    }

    getProcessedCommentIds() {
      return [...this._processedIds];
    }

    getQueueLength() {
      return this._queue.length;
    }
  }

  global.AutomationEngine = AutomationEngine;
  global.EngineState = EngineState;
  global.normalizeConfig = normalizeConfig;
  global.commentId = commentId;
})(typeof window !== 'undefined' ? window : typeof global !== 'undefined' ? global : self);
