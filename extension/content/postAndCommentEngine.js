/**
 * Automate Commentor - Post Identification, Comment Scanner, Commenter Metadata
 * 2.1 Post identification & binding; 2.2 Comment scanner engine; 2.3 Commenter metadata extraction.
 * Used by content.js; runs in page context (DOM).
 */
(function (global) {
  'use strict';

  const BINDING_ATTR = 'data-ac-post-id';
  const PERMALINK_ATTR = 'data-ac-permalink';

  // ---------- 2.1 POST IDENTIFICATION & BINDING ----------

  /** Selectors for post permalink / ID (Facebook DOM varies). */
  const POST_LINK_SELECTORS = [
    'a[href*="/posts/"]',
    'a[href*="story_fbid"]',
    'a[aria-label*="permalink" i]',
    'a[aria-label*="Full story" i]',
    'a[href*="permalink"]',
    'a[href*="posts/"]',
  ];

  /** Selectors for post body / title text. */
  const POST_BODY_SELECTORS = [
    '[data-ad-preview="message"]',
    '[data-ad-comet-preview="message"]',
    'div[dir="auto"][data-ad-comet-preview="message"]',
    '[role="article"] div[dir="auto"]',
  ];

  /**
   * Extract post ID from a post element (numeric story_fbid or posts/NNN).
   * Tries permalink first, then any link with /posts/ or story_fbid.
   */
  function extractPostId(postElement) {
    if (!postElement || !postElement.querySelector) return null;
    const root = postElement.closest && postElement.closest('[role="article"]') || postElement;
    for (const sel of POST_LINK_SELECTORS) {
      const link = root.querySelector(sel);
      if (!link || !link.href) continue;
      const m = link.href.match(/\/posts\/(\d+)|story_fbid=(\d+)|permalink.*?(\d+)/);
      if (m) return (m[1] || m[2] || m[3]) || null;
      const pid = link.href.match(/(\d{10,})/);
      if (pid) return pid[1];
    }
    return null;
  }

  /** Normalize post URL: strip comment_id and tracking params so we always use the post permalink. */
  function normalizePostPermalink(url) {
    if (!url || typeof url !== 'string') return url || '';
    let u = url.trim().split('#')[0];
    u = u.replace(/\&comment_id=\d+/gi, '');
    u = u.replace(/\?comment_id=\d+&/g, '?').replace(/\?comment_id=\d+$/g, '');
    u = u.replace(/\&__cft__\[[^\]]*\]=[^&]*/g, '').replace(/\&__tn__=[^&]*/g, '');
    u = u.replace(/\?&/g, '?').replace(/&&/g, '&').replace(/\?$/g, '');
    return u;
  }

  /**
   * Original-tool-style: permalink from the post header block (.xu06os2.x1ok221b).
   * Use second such block if present, else first; take last a[role="link"] with permalink-like href.
   * This avoids picking a shared post's link or another link that appears earlier in the article.
   */
  function extractPermalinkFromHeaderBlock(root) {
    if (!root || !root.querySelectorAll) return '';
    const blocks = root.querySelectorAll('.xu06os2.x1ok221b');
    if (!blocks.length) return '';
    const block = blocks[Math.min(1, blocks.length - 1)];
    const links = block.querySelectorAll('a[role="link"]');
    for (let i = links.length - 1; i >= 0; i--) {
      const href = links[i].href;
      if (href && /facebook\.com/.test(href) && (href.includes('story_fbid') || href.includes('pfbid') || href.includes('permalink') || href.includes('/posts/'))) {
        return normalizePostPermalink(href);
      }
    }
    return '';
  }

  /**
   * Extract canonical permalink URL for the post (for "View Post" / sharing).
   * Extract permalink only from links inside this post element. Never returns location.href
   * so that different posts on the same page get different URLs, not the same page URL.
   */
  function extractPostPermalink(postElement) {
    if (!postElement) return '';
    const root = postElement.closest && postElement.closest('[role="article"]') || postElement;
    const bound = root.getAttribute && root.getAttribute(PERMALINK_ATTR);
    if (bound && /facebook\.com/.test(bound) && (bound.includes('permalink') || bound.includes('story_fbid') || bound.includes('pfbid') || /\/posts\//.test(bound)))
      return normalizePostPermalink(bound);
    if (!root.querySelector) return '';
    const fromHeader = extractPermalinkFromHeaderBlock(root);
    if (fromHeader) return fromHeader;
    for (const sel of POST_LINK_SELECTORS) {
      const link = root.querySelector(sel);
      if (link && link.href && (link.href.includes('permalink') || link.href.includes('story_fbid') || link.href.includes('pfbid') || link.href.includes('/posts/'))) {
        return normalizePostPermalink(link.href);
      }
    }
    const anyPostLink = root.querySelector('a[href*="story_fbid"], a[href*="pfbid"], a[href*="permalink"], a[href*="/posts/"]');
    if (anyPostLink && anyPostLink.href) return normalizePostPermalink(anyPostLink.href);
    return '';
  }

  /**
   * Extract post title / body text (first meaningful block).
   */
  function extractPostTitle(postElement) {
    if (!postElement || !postElement.querySelector) return 'Untitled Post';
    const root = postElement.closest && postElement.closest('[role="article"]') || postElement;
    for (const sel of POST_BODY_SELECTORS) {
      const el = root.querySelector(sel);
      if (el) {
        const t = (el.textContent || '').trim();
        if (t.length > 0 && t.length < 5000) return t.slice(0, 200);
      }
    }
    return 'Untitled Post';
  }

  /**
   * Get full post metadata (id, permalink, title). Normalized shape for storage.
   */
  function getPostMetadata(postElement) {
    const id = extractPostId(postElement) || `post_${Date.now()}`;
    const permalink = extractPostPermalink(postElement);
    const title = extractPostTitle(postElement);
    return { id, permalink, title };
  }

  /**
   * Bind automation to post: set data attributes and optionally store metadata in extension storage.
   * @param {Element} postElement - The post DOM node
   * @param {string} postId - Post id (from config or extractPostId)
   * @param {object} opts - { storeMetadata: boolean, sendToBackground: function }
   */
  function bindPostToAutomation(postElement, postId, opts = {}) {
    if (!postElement || !postId) return;
    postElement.setAttribute(BINDING_ATTR, String(postId));
    const permalink = extractPostPermalink(postElement);
    if (permalink) postElement.setAttribute(PERMALINK_ATTR, permalink);
    if (opts.storeMetadata && opts.sendToBackground) {
      const meta = getPostMetadata(postElement);
      opts.sendToBackground('ENSURE_POST_METADATA', { postId: postId || meta.id, metadata: meta }).catch(() => { });
    }
  }

  /**
   * Resolve post ID for an element (bound id or extracted).
   */
  function getBoundPostId(postElement) {
    if (!postElement) return null;
    const bound = postElement.getAttribute && postElement.getAttribute(BINDING_ATTR);
    if (bound) return bound;
    return extractPostId(postElement);
  }

  // ---------- 2.2 COMMENT SCANNER ENGINE ----------

  const SCROLL_PAUSE_MS = 800;
  const MAX_SCROLL_ATTEMPTS = 8;
  const MAX_COMMENT_NODES = 500;

  /** Post body exclusion: data attributes only (no class selectors). */
  const POST_BODY_SELECTOR = '[data-ad-preview="message"], [data-ad-comet-preview="message"]';

  /** Facebook loads comments via scroll, not buttons. These patterns are fallbacks for older UI. */
  const VIEW_MORE_PATTERNS = [
    /View more comments/i,
    /View previous comments/i,
    /See more comments/i,
    /Load more comments/i,
    /Load more/i,
    /Comment/i,
  ];

  /**
   * Find and click "View more comments" / "Load more" in container to expand lazy-loaded comments.
   */
  function expandLazyComments(container, sleepFn) {
    if (!container || !container.querySelectorAll) return Promise.resolve();
    const buttons = container.querySelectorAll('[role="button"]');
    for (const btn of buttons) {
      const text = (btn.textContent || '').trim();
      if (VIEW_MORE_PATTERNS.some(p => p.test(text)) && text.length < 200) {
        btn.click();
        return sleepFn ? sleepFn(SCROLL_PAUSE_MS) : Promise.resolve();
      }
    }
    return Promise.resolve();
  }

  /**
   * Perform one scroll step in container (to load more comments). Does not loop; caller can scan after each step.
   */
  async function scrollToLoadCommentsOneStep(container, options = {}) {
    const sleepFn = options.sleep || (ms => new Promise(r => setTimeout(r, ms)));
    const step = options.scrollStep ?? 400;
    if (!container || !container.querySelectorAll) return;
    const scrollables = [];
    for (const d of container.querySelectorAll('div')) {
      const s = window.getComputedStyle(d);
      if (s.display === 'none' || d.clientHeight < 30) continue;
      const oy = s.overflowY || s.overflow || '';
      if (d.scrollHeight > d.clientHeight && /auto|scroll|overlay/.test(oy)) scrollables.push(d);
    }
    if (scrollables.length === 0) {
      for (const d of container.querySelectorAll('div')) {
        if (d.scrollHeight > d.clientHeight + 50) scrollables.push(d);
      }
    }
    scrollables.sort((a, b) => b.scrollHeight - a.scrollHeight);
    const inDialog = container && container.closest && container.closest('[role="dialog"], [aria-modal="true"]');
    const toScroll = scrollables.slice(0, 5);
    for (const el of toScroll) {
      if (el && el.scrollHeight > el.clientHeight) {
        const max = el.scrollHeight - el.clientHeight;
        el.scrollTop = Math.min((el.scrollTop || 0) + step, max);
      }
    }
    if (!inDialog && typeof document !== 'undefined' && document.documentElement) {
      const dh = document.documentElement;
      if (dh.scrollHeight > dh.clientHeight) window.scrollTo(0, Math.min((dh.scrollTop || 0) + step, dh.scrollHeight - dh.clientHeight));
    }
    await sleepFn(options.scrollPauseMs ?? SCROLL_PAUSE_MS);
  }

  /**
   * Scroll comment area to load more lazy comments. Scrolls all scrollable divs in container,
   * then window, when height stops growing.
   */
  async function scrollToLoadComments(container, options = {}) {
    const sleepFn = options.sleep || (ms => new Promise(r => setTimeout(r, ms)));
    const pause = options.scrollPauseMs ?? SCROLL_PAUSE_MS;
    const maxAttempts = options.maxScrollAttempts ?? 12;
    const scrollables = [];
    if (container && container.querySelectorAll) {
      for (const d of container.querySelectorAll('div')) {
        const s = window.getComputedStyle(d);
        if (s.display === 'none' || d.clientHeight < 30) continue;
        const oy = s.overflowY || s.overflow || '';
        if (d.scrollHeight > d.clientHeight && /auto|scroll|overlay/.test(oy)) {
          scrollables.push(d);
        }
      }
      if (scrollables.length === 0) {
        for (const d of container.querySelectorAll('div')) {
          const s = window.getComputedStyle(d);
          if (s.display === 'none' || d.clientHeight < 50) continue;
          if (d.scrollHeight > d.clientHeight + 50 && d.querySelectorAll('[role="article"]').length >= 1) {
            scrollables.push(d);
          }
        }
      }
      scrollables.sort((a, b) => b.scrollHeight - a.scrollHeight);
    }
    const inDialog = container && container.closest && container.closest('[role="dialog"], [aria-modal="true"]');
    const fallbackRoot = container && container.querySelector && container.querySelector('[style*="overflow"]');
    const scrollRoot = scrollables[0] || fallbackRoot || container;
    const toScroll = scrollables.length ? scrollables.slice(0, 5) : (scrollRoot ? [scrollRoot] : []);
    let prevHeight = scrollRoot && scrollRoot.scrollHeight ? scrollRoot.scrollHeight : 0;
    let attempts = 0;
    while (attempts < maxAttempts) {
      for (const el of toScroll) {
        if (el && el.scrollHeight > el.clientHeight) el.scrollTop = el.scrollHeight;
      }
      if (!inDialog) {
        const dh = document.documentElement;
        if (dh.scrollHeight > dh.clientHeight) window.scrollTo(0, dh.scrollHeight);
      }
      await sleepFn(pause);
      const currH = scrollRoot ? scrollRoot.scrollHeight : (typeof document !== 'undefined' && document.documentElement ? document.documentElement.scrollHeight : 0);
      if (currH === prevHeight) break;
      prevHeight = currH;
      attempts++;
    }
  }

  /** Max length for a comment body; longer text is treated as post body and excluded. */
  const MAX_COMMENT_TEXT_LENGTH = 200;

  /**
   * Detect if text is Facebook UI/notification text, not a real user comment.
   * Such text must be excluded so we never try to reply to it.
   */
  function isSystemOrNotificationText(text) {
    if (!text || typeof text !== 'string') return true;
    const t = text.trim().toLowerCase();
    if (t.length < 10) return false;
    const patterns = [
      /^unread\s*/i,
      /welcome to facebook/i,
      /tap here to find people/i,
      /someone you aren't connected to/i,
      /commented on your post/i,
      /commented on your public post/i,
      /you can always change this in account settings/i,
      /just commented on your public post/i,
      /find people you know and add them as friends/i,
      /add them as friends/i,
    ];
    return patterns.some(p => p.test(t));
  }

  /**
   * Detect if comment text looks like a nested reply (e.g. "@Name ...").
   * We only reply to top-level comments; nested replies would end up replying to the wrong thread.
   */
  function isLikelyNestedReply(text) {
    if (!text || text.length < 5) return false;
    const trimmed = text.trim();
    return /^@[A-Za-z0-9_\s]{2,30}\s/i.test(trimmed) || /^@[^\s]+\s/.test(trimmed);
  }

  /** Skip placeholder / UI strings that look like "comment" input hint or section header, not real comment content. */
  function isCommentPlaceholderText(text) {
    if (!text || typeof text !== 'string') return true;
    const t = text.trim();
    if (t.length < 2) return true;
    if (/^comments?$/i.test(t)) return true;
    if (/^\d+\s*comments?$/i.test(t)) return true;
    if (/^(Write|Add|All)\s+a?\s*comments?\.?$/i.test(t)) return true;
    return false;
  }

  /**
   * ARIA/role-only comment detection for Facebook permalink.
   * Uses: div[role="article"] + [aria-label*="Comment by"]; text from div[dir="auto"], span[dir="auto"].
   * No class-based selectors. Post body excluded via data attributes only.
   */
  function getCommentNodesByArticleAndAria(container, options = {}) {
    if (!container || !container.querySelectorAll) return [];
    const max = options.maxCommentNodes ?? MAX_COMMENT_NODES;
    const maxLen = options.maxCommentTextLength ?? MAX_COMMENT_TEXT_LENGTH;
    const postBodyNode = container.querySelector(POST_BODY_SELECTOR);
    const seen = new Set();
    const seenCommentByElements = new Set();
    const seenBlocks = new Set();
    const nodes = [];
    const dialog = container.getAttribute && (container.getAttribute('role') === 'dialog' || container.getAttribute('aria-modal') === 'true');
    var dirAutoSelector = 'div[dir="auto"], span[dir="auto"]';
    const postArticleForSkip = (options && options.postArticle) || (postBodyNode && postBodyNode.closest && postBodyNode.closest('[role="article"]'));
    function blocksAfterElement(article, afterEl) {
      const blocks = Array.from(article.querySelectorAll(dirAutoSelector));
      if (blocks.length === 0) return Array.from(article.querySelectorAll('[dir="auto"]'));
      const out = [];
      for (const b of blocks) {
        if (afterEl.compareDocumentPosition && (afterEl.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING)) out.push(b);
      }
      return out.length ? out : blocks;
    }
    function processElList(elements) {
      for (const el of elements) {
        if (nodes.length >= max) return;
        if (seenCommentByElements.has(el)) continue;
        if (postArticleForSkip) {
          const elArticle = el.closest && el.closest('[role="article"]') || el;
          const sameArticleAsPost = (elArticle === postArticleForSkip);
          const insidePostBody = postBodyNode && postBodyNode.contains && postBodyNode.contains(el);
          // Only skip when element is inside the post body (main message). On permalink, post+comments
          // share one article and postBodyNode may be null – don't skip comments then.
          if (sameArticleAsPost && insidePostBody) continue;
        } else if (postBodyNode && el.contains(postBodyNode)) continue;
        if (el.getAttribute?.('data-ppp-replied') === '1') continue;
        const article = el.closest && el.closest('[role="article"]') || el;
        var textBlocks = article.querySelectorAll(dirAutoSelector);
        if (textBlocks.length === 0) textBlocks = article.querySelectorAll('[dir="auto"]');
        var blocksToCheck = blocksAfterElement(article, el);
        if (blocksToCheck.length === 0) blocksToCheck = Array.from(textBlocks);
        let added = false;
        for (const block of blocksToCheck) {
          if (seenBlocks.has(block)) continue;
          const t = (block.textContent || '').trim();
          if (t.length < 2 || t.length > maxLen) continue;
          if (isSystemOrNotificationText(t) || isCommentPlaceholderText(t)) continue;
          if (t.toLowerCase() === 'reply' || t === 'Like') continue;
          if (isLikelyNestedReply(t)) continue;
          const style = window.getComputedStyle(block);
          if (style.fontWeight === '600' || style.fontWeight === 'bold') continue;
          nodes.push(block);
          seenBlocks.add(block);
          seenCommentByElements.add(el);
          added = true;
          break;
        }
        if (!added) {
          for (const block of textBlocks) {
            if (seenBlocks.has(block)) continue;
            const t = (block.textContent || '').trim();
            if (t.length < 2 || t.length > maxLen) continue;
            if (t.toLowerCase() === 'reply' || t === 'Like') continue;
            const style = window.getComputedStyle(block);
            if (style.fontWeight === '600' || style.fontWeight === 'bold') continue;
            nodes.push(block);
            seenBlocks.add(block);
            seenCommentByElements.add(el);
            added = true;
            break;
          }
        }
        if (!added) {
          seenCommentByElements.add(el);
          nodes.push(article);
        }
      }
    }
    var byAria;
    if (dialog && typeof document !== 'undefined' && document.body && document.body !== container) {
      byAria = document.body.querySelectorAll('[aria-label*="Comment by"]');
      if (typeof console !== 'undefined' && console.log && byAria && byAria.length) {
        console.log('[Automate Commentor] Dialog path: processing', byAria.length, '"Comment by" elements from body.');
      }
      processElList(byAria);
      if (typeof console !== 'undefined' && console.log) {
        console.log('[Automate Commentor] After dialog body processElList: nodes.length =', nodes.length);
      }
    }
    // Permalink page: container is document.body; search body first so comments are found (same treatment as dialog)
    const isPermalinkContainer = typeof document !== 'undefined' && document.body && container === document.body && !dialog;
    if (isPermalinkContainer && nodes.length === 0) {
      byAria = document.body.querySelectorAll('[aria-label*="Comment by"]');
      if (typeof console !== 'undefined' && console.log) {
        console.log('[Automate Commentor] Permalink path: found', (byAria && byAria.length) || 0, '"Comment by" element(s) in body.');
      }
      processElList(byAria);
      if (typeof console !== 'undefined' && console.log && nodes.length > 0) {
        console.log('[Automate Commentor] Permalink processElList: nodes.length =', nodes.length);
      }
    }
    if (nodes.length === 0) {
      byAria = container.querySelectorAll('[aria-label*="Comment by"]');
      processElList(byAria);
    }
    if (nodes.length === 0) {
      const searchRoot = (dialog && document.body) ? document.body : container;
      const articles = searchRoot.querySelectorAll('[role="article"]');
      for (const article of articles) {
        if (nodes.length >= max) break;
        if (postArticleForSkip && article === postArticleForSkip) continue;
        if (postBodyNode && article.contains(postBodyNode) && !postArticleForSkip) continue;
        if (article.querySelector('[aria-label*="Comment by"]')) {
          var tb = article.querySelectorAll(dirAutoSelector);
          if (tb.length === 0) tb = article.querySelectorAll('[dir="auto"]');
          for (const block of tb) {
            const t = (block.textContent || '').trim();
            if (t.length < 2 || t.length > maxLen) continue;
            if (isSystemOrNotificationText(t) || isCommentPlaceholderText(t)) continue;
            if (t.toLowerCase() === 'reply' || t === 'Like') continue;
            if (isLikelyNestedReply(t)) continue;
            const style = window.getComputedStyle(block);
            if (style.fontWeight === '600' || style.fontWeight === 'bold') continue;
            const key = t.slice(0, 80) + '\x00' + (block.getBoundingClientRect?.()?.top ?? 0);
            if (seen.has(key)) continue;
            seen.add(key);
            nodes.push(block);
            break;
          }
        }
      }
    }
    if (nodes.length === 0 && typeof document !== 'undefined') {
      const searchRoot = (dialog && document.body) ? document.body : container;
      const anyComment = searchRoot.querySelectorAll('[aria-label*="Comment"]') || [];
      const commentLike = Array.from(anyComment).filter(el => {
        const label = (el.getAttribute('aria-label') || '').trim();
        return label.length > 12 && (/\bby\b/i.test(label) || /\bfrom\b/i.test(label) || /comment\s+.*\s+/.test(label) || /^Comment\s+[·•\-–]/i.test(label));
      });
      processElList(commentLike);
    }
    if (nodes.length === 0 && typeof document !== 'undefined') {
      const searchRoot = (dialog && document.body) ? document.body : container;
      const startsWithComment = searchRoot.querySelectorAll('[aria-label^="Comment "]');
      const commentLike2 = Array.from(startsWithComment).filter(el => {
        const label = (el.getAttribute('aria-label') || '').trim();
        return label.length > 14;
      });
      processElList(commentLike2);
    }
    return nodes;
  }

  /**
   * Safe comment text extraction: Facebook splits text across [data-lexical-text], [dir="auto"].
   * Never rely on a single textContent; collect parts and join. Accept empty result.
   */
  function extractCommentTextSafe(commentNode) {
    if (!commentNode) return '';
    const root = commentNode.getAttribute?.('role') === 'article'
      ? commentNode
      : (commentNode.closest?.('[role="article"]') || commentNode);
    const parts = Array.from(root.querySelectorAll?.('[data-lexical-text], [dir="auto"]') || [])
      .map(function (n) { return (n.innerText || n.textContent || '').trim(); })
      .filter(Boolean);
    if (parts.length) return parts.join(' ').trim();
    return (commentNode.innerText || commentNode.textContent || '').trim();
  }

  /**
   * Stable comment id for deduplication. Uses (user + text + relativeTime) so same user+text
   * with different times (e.g. "test" 3m vs "test" 1h) are different comments and both get processed.
   */
  function getCommentStableId(comment) {
    const uid = (comment.userId && String(comment.userId).trim()) || (comment.userLink ? normalizeUserId(comment.userLink) : '') || 'u';
    const text = (comment.text || '').trim().toLowerCase().slice(0, 80);
    const timePart = (comment.relativeTime && String(comment.relativeTime).trim()) ? String(comment.relativeTime).slice(0, 20) : '';
    if (!text || text.length < 2) {
      const el = comment.element;
      const pos = el && el.getBoundingClientRect ? (el.getBoundingClientRect().top + '_' + el.getBoundingClientRect().left) : '';
      return uid + '_' + (timePart || pos || 'n');
    }
    let h = 0;
    for (let i = 0; i < text.length; i++) h = ((h << 5) - h) + text.charCodeAt(i) | 0;
    const base = `${uid}_${(h >>> 0).toString(36)}`;
    return timePart ? base + '_t' + timePart.replace(/\s+/g, '') : base;
  }

  /**
   * Filter comments to only those not in processedCommentIds (new comments).
   */
  function filterNewComments(comments, processedCommentIds) {
    const set = processedCommentIds instanceof Set ? processedCommentIds : new Set(processedCommentIds || []);
    return comments.filter(c => !set.has(c.id || getCommentStableId(c)));
  }

  /** Phrases that indicate our bot has already replied to a comment. */
  const BOT_REPLY_PHRASES = [
    'i sent you', 'check dm', 'please check dm', 'please check keyword', 'sent you a message',
    'check your dm', 'sent you the link', 'dm you', 'messaged you',
    'here is the link', 'check inbox', 'link sent', 'check your inbox',
    'check your messages', 'sent it', 'check your messenger'
  ];

  /**
   * Check if a comment already has replies by looking at its sibling elements in the DOM.
   */
  /**
   * Check if a comment already has replies by looking at its sibling elements in the DOM.
   * ownName: string - post author (our) name; if provided, "X replied" / "N replies" with our name counts as already replied.
   * One comment → one reply: never send a second reply to the same comment.
   */
  function hasExistingReplies(commentNode, ownName = null) {
    if (!commentNode) return false;
    try {
      const row = commentNode.closest('[role="article"]') || commentNode.closest('div[role="listitem"]');
      if (!row) return false;
      const cleanOwn = ownName ? (ownName.trim().toLowerCase()) : '';

      function isOurReply(node) {
        if (!node) return false;
        const text = (node.textContent || '').toLowerCase();
        // 1. Check bot phrases in reply content
        if (BOT_REPLY_PHRASES.some(phrase => text.includes(phrase)) && text.length > 5) return true;
        // 2. Author link matches our name (reply by us)
        if (cleanOwn && node.querySelector) {
          const authorLink = node.querySelector('a[href*="facebook.com"][href*="/"]');
          if (authorLink) {
            const name = (authorLink.textContent || '').trim().toLowerCase();
            if (name === cleanOwn || name.includes(cleanOwn) || cleanOwn.includes(name)) return true;
          }
        }
        return false;
      }

      /** Facebook shows "Saran Test replied · 2 replies 5h" in a short label. Only match short text to avoid treating a big reply thread container as "every comment replied". */
      function looksLikeReplySummary(text) {
        if (!text || !cleanOwn) return false;
        const t = text.trim();
        if (t.length > 120) return false;
        const lower = t.toLowerCase();
        const hasReplied = /\breplied\b/.test(lower) || /\b\d*\s*repl(y|ies)\b/.test(lower);
        const hasOurName = lower.includes(cleanOwn);
        return hasReplied && hasOurName;
      }

      // 1. Replies nested within this comment article
      const nestedArticles = row.querySelectorAll('[role="article"]');
      for (const art of nestedArticles) {
        if (isOurReply(art)) return true;
      }

      // 2. Sibling "X replied" / "N replies" – check next few siblings (including reply articles)
      let next = row.nextElementSibling;
      let siblingIndex = 0;
      const maxSiblingsToCheck = 4;
      while (next && siblingIndex < maxSiblingsToCheck) {
        const role = next.getAttribute && next.getAttribute('role');
        if (role === 'article' || role === 'listitem') {
          if (isOurReply(next)) return true;
          const innerArts = next.querySelectorAll('[role="article"]');
          for (const n of innerArts) { if (isOurReply(n)) return true; }
        } else {
          const t = (next.textContent || '').trim();
          if (t.includes(' replied') || t.includes(' replies') || t.toLowerCase().includes('you sent')) {
            if (isOurReply(next)) return true;
            if (looksLikeReplySummary(t)) return true;
          }
          const innerArts = next.querySelectorAll('[role="article"]');
          for (const n of innerArts) { if (isOurReply(n)) return true; }
        }
        next = next.nextElementSibling;
        siblingIndex++;
      }

      // 3. Fallback: row itself contains "replied" + our name (e.g. summary text in same container)
      if (cleanOwn) {
        const rowText = (row.textContent || '').trim();
        if (rowText.length > 0 && rowText.length < 500 && rowText.toLowerCase().includes('replied') && rowText.toLowerCase().includes(cleanOwn)) return true;
      }
      return false;
    } catch (_) { return false; }
  }

  /** Link text that is not the post author (nav, actions, etc.). */
  const POST_AUTHOR_SKIP_NAMES = /^(Home|More|See more|See less|Like|Comment|Share|Send|Reel|Watch|Photo|Video|Gif|Sticker|Emoji|Loading\.\.\.)$/i;

  /**
   * Extract post author name/userId from the post element (to exclude own comments).
   * On permalink/dialog we prefer the page URL id= as the post author ID so we don't pick a
   * commenter (e.g. "Saravanan") when the real author is "Saran Test". We only accept a link
   * as post author if its profile id matches that URL id.
   */
  function extractPostAuthor(postElement, options) {
    const result = { userName: null, userId: null };
    const urlToCheck = (options && options.postUrl) || (typeof window !== 'undefined' && window.location && window.location.href) || '';
    const m = urlToCheck.match(/(?:profile\.php\?id=|&id=)(\d+)|facebook\.com\/(\d{10,})/);
    const urlId = m ? (m[1] || m[2] || '').trim() : '';
    if (urlId) result.userId = urlId;

    if (postElement && postElement.querySelector) {
      const root = postElement.closest && postElement.closest('[role="article"]') || postElement;
      const links = root.querySelectorAll(COMMENTER_LINK_SELECTORS.join(','));
      for (const a of links) {
        if (a.closest('[role="article"]') !== root) continue;
        if (a.closest('[aria-label*="Comment by"]')) continue;
        const href = (a.getAttribute('href') || a.href || '');
        if (href.includes('facebook.com') && !href.includes('hashtag') && !href.includes('/posts/') && !href.includes('/group')) {
          const linkId = normalizeUserId(href);
          if (urlId && linkId !== urlId) continue;
          const name = (a.textContent || '').trim();
          if (name && name.length >= 2 && name.length < 50 && !name.startsWith('#') && !POST_AUTHOR_SKIP_NAMES.test(name)) {
            result.userName = name.replace(/\s*'s post$/i, '').trim() || name;
            result.userId = result.userId || linkId;
            return result;
          }
        }
      }
      // When author link shows "Home", get name from "X's post" heading so reply detection works
      if (result.userId && !result.userName) {
        const searchRoot = root.closest && root.closest('[role="dialog"], [aria-modal="true"]') || root;
        const headingSelectors = ['h1', '[role="heading"]', 'h2'];
        for (const sel of headingSelectors) {
          const list = searchRoot.querySelectorAll && searchRoot.querySelectorAll(sel);
          for (const el of list || []) {
            const t = (el.textContent || '').trim();
            if (t.length > 50) continue;
            const match = t.match(/^(.+?)'s post\s*$/i);
            if (match && match[1].length >= 2 && match[1].length < 80) {
              result.userName = match[1].trim();
              break;
            }
          }
          if (result.userName) break;
        }
      }
    }
    return (result.userName || result.userId) ? result : null;
  }

  /**
   * Full comment scan: expand lazy, scroll, get nodes, extract metadata, optionally filter to new only.
   */
  async function scanComments(postElement, options = {}) {
    let container = postElement.closest && postElement.closest('[role="article"]') || postElement;

    // In modals, comments are often siblings to the post article.
    // We search up for the modal or a broad enough container.
    const dialog = container.closest('[role="dialog"], [aria-modal="true"]');
    const url = (typeof window !== 'undefined' && window.location && window.location.href) || '';
    const isPermalinkPage = !dialog && /permalink|story_fbid|pfbid/.test(url);

    const postArticle = postElement.closest && postElement.closest('[role="article"]') || postElement;
    if (options && typeof options === 'object') options.postArticle = postArticle;
    if (dialog) {
      container = dialog;
    } else if (isPermalinkPage) {
      container = document.body;
    } else {
      let p = container.parentElement;
      for (let i = 0; i < 5 && p; i++) {
        if (p.querySelectorAll('[role="article"]').length > 2) {
          container = p;
          break;
        }
        p = p.parentElement;
      }
    }

    const sleepFn = options.sleep || (ms => new Promise(r => setTimeout(r, ms)));
    const expandFirst = options.expandFirst !== false;

    function collectVisibleCommentNodes() {
      const set = new Set();
      function add(nodes) {
        for (const n of nodes || []) {
          if (n && !set.has(n)) set.add(n);
        }
      }
      add(getCommentNodesByArticleAndAria(container, options));
      if (dialog && postArticle && postArticle !== container) {
        add(getCommentNodesByArticleAndAria(postArticle, options));
      }
      if (dialog && typeof document !== 'undefined' && document.body && document.body !== container) {
        add(getCommentNodesByArticleAndAria(document.body, options));
      }
      return Array.from(set);
    }

    if (expandFirst) {
      const expandRoot = dialog ? postArticle : container;
      await expandLazyComments(expandRoot, sleepFn);
      if (isPermalinkPage) {
        for (let i = 0; i < 4; i++) {
          await expandLazyComments(document.body, sleepFn);
          if (sleepFn) await sleepFn(800);
        }
      } else if (!dialog && document.body && document.body !== container) {
        await expandLazyComments(document.body, sleepFn);
      }

      const scrollRoot = dialog ? postArticle : container;
      if (dialog) {
        const maxRounds = 20;
        const noGrowthLimit = 2;
        let nodesSoFar = [];
        let noGrowthCount = 0;
        for (let round = 0; round < maxRounds; round++) {
          const visible = collectVisibleCommentNodes();
          const prevLen = nodesSoFar.length;
          const merged = new Set(nodesSoFar);
          for (const n of visible) merged.add(n);
          nodesSoFar = Array.from(merged);
          if (nodesSoFar.length > prevLen) noGrowthCount = 0;
          else noGrowthCount++;
          if (round >= 1 && noGrowthCount >= noGrowthLimit) break;
          await scrollToLoadCommentsOneStep(scrollRoot, { sleep: sleepFn, scrollPauseMs: options.scrollPauseMs ?? SCROLL_PAUSE_MS });
        }
        var nodes = collectVisibleCommentNodes();
        if (nodes.length === 0) nodes = nodesSoFar;
        if (nodes.length === 0) {
          const waitTimeoutMs = 15000;
          const waitStart = typeof Date !== 'undefined' ? Date.now() : 0;
          while (typeof Date !== 'undefined' && Date.now() - waitStart < waitTimeoutMs) {
            const ariaFromContainer = getCommentNodesByArticleAndAria(container, options);
            const ariaFromArticle = (postArticle && postArticle !== container) ? getCommentNodesByArticleAndAria(postArticle, options) : [];
            const ariaFromBody = (dialog && document.body) ? getCommentNodesByArticleAndAria(document.body, options) : [];
            const ariaSet = new Set([...ariaFromContainer, ...ariaFromArticle, ...ariaFromBody]);
            if (ariaSet.size >= 1) {
              const merged = new Set(nodes);
              for (const n of ariaSet) merged.add(n);
              nodes = Array.from(merged);
              break;
            }
            await sleepFn(1000);
          }
          if (nodes.length === 0) {
            const extra = collectVisibleCommentNodes();
            const merged = new Set(nodes);
            for (const n of extra) merged.add(n);
            nodes = Array.from(merged);
          }
        }
      } else {
        const scrollOpts = { sleep: sleepFn, ...options };
        if (isPermalinkPage) scrollOpts.maxScrollAttempts = 20;
        await scrollToLoadComments(scrollRoot, scrollOpts);
        if (typeof document !== 'undefined' && document.body) {
          await scrollToLoadComments(document.body, { ...scrollOpts, maxScrollAttempts: isPermalinkPage ? 20 : 12 });
        }
        var nodes = collectVisibleCommentNodes();
      }
    } else {
      // expandFirst false: we already expanded in content.js; allow DOM to settle (permalink often needs a moment)
      if (isPermalinkPage && sleepFn) {
        await sleepFn(1500);
      }
      var nodes = collectVisibleCommentNodes();
    }

    if (nodes.length === 0 && dialog && typeof document !== 'undefined' && document.body) {
      const bodyNodes = getCommentNodesByArticleAndAria(document.body, options);
      const nodeSet = new Set(nodes);
      for (const n of bodyNodes) {
        if (dialog.contains(n)) nodeSet.add(n);
      }
      nodes = Array.from(nodeSet);
      if (nodes.length > 0 && typeof console !== 'undefined') {
        console.warn('[Automate Commentor] Found', nodes.length, 'comment(s) via document.body (ARIA/role).');
      }
    }

    if (nodes.length === 0 && typeof console !== 'undefined') {
      try {
        const inDialog = container.querySelectorAll('[aria-label*="Comment by"]').length;
        const inBody = document.body ? document.body.querySelectorAll('[aria-label*="Comment by"]').length : 0;
        const articlesInDialog = container.querySelectorAll('[role="article"]').length;
        const withComment = document.body ? Array.from(document.body.querySelectorAll('[aria-label*="Comment"]')).slice(0, 15).map(el => el.getAttribute('aria-label') || '') : [];
        console.warn('[Automate Commentor] 0 comments. ARIA diagnostic: Comment by in dialog=', inDialog, 'in body=', inBody, 'articles in dialog=', articlesInDialog, '| Sample aria-labels with "Comment":', withComment);
      } catch (e) {
        console.warn('[Automate Commentor] Diagnostic error:', e?.message);
      }
    }

    // Exclude comments we already replied to (marked in DOM so they are never re-processed)
    nodes = nodes.filter(n => !n.closest?.('[role="article"][data-ppp-replied="1"], [role="listitem"][data-ppp-replied="1"]'));

    // 1. Extract ALL comments first
    const rawCount = nodes.length;
    let allComments = nodes.map(node => extractCommenterFromNode(node)).filter(c => c);
    const afterExtract = allComments.length;
    allComments = allComments.filter(c => !(c.text && c.text.length >= 10 && isSystemOrNotificationText(c.text)));
    allComments = allComments.filter(c => (c.text || '').trim().length >= 2);
    if (rawCount > 0 && typeof console !== 'undefined' && console.warn) {
      console.warn('[Automate Commentor] Comment pipeline: raw nodes=' + rawCount + ', after extract=' + afterExtract + ', after system filter=' + allComments.length);
    }

    // 2. Filter out comments by the post author (our own comments/replies - never reply to ourselves)
    const postAuthor = extractPostAuthor(postElement, options);
    if (rawCount > 0 && postAuthor && typeof console !== 'undefined' && console.log) {
      console.log('[Automate Commentor] Post author for filter:', postAuthor.userName || postAuthor.userId || 'unknown');
    }
    const commentsWithoutOwn = postAuthor
      ? allComments.filter(c => {
        const cId = (c.userId || c.userLink || '').replace(/\D/g, '');
        const pId = (postAuthor.userId || '').replace(/\D/g, '');
        if (cId && pId && cId === pId) return false;
        return true;
      })
      : allComments;
    if (rawCount > 0 && postAuthor && commentsWithoutOwn.length < allComments.length && typeof console !== 'undefined' && console.log) {
      const pId = (postAuthor.userId || '').replace(/\D/g, '');
      allComments.forEach(c => {
        const cId = (c.userId || c.userLink || '').replace(/\D/g, '');
        if (cId && pId && cId === pId) console.log('[Automate Commentor] Filtered as post author (same user id):', c.userName || cId);
      });
    }

    // 2.5 Filter out comments whose text looks like our bot reply (e.g. "@Name I sent you")
    const looksLikeOurReply = (text) => {
      const t = (text || '').toLowerCase();
      if (t.length < 15) return false;
      return BOT_REPLY_PHRASES.some(phrase => t.includes(phrase));
    };
    const notOurReplyText = commentsWithoutOwn.filter(c => !looksLikeOurReply(c.text));

    // 3. Filter out comments that already have replies (use options.ourUserName when author link is "Home")
    const ownNameForReplyCheck = (options && options.ourUserName) || (postAuthor ? postAuthor.userName : null);
    const comments = notOurReplyText.filter(c => !hasExistingReplies(c.element, ownNameForReplyCheck));

    // 3.5 Unique id per comment so same user + same text (e.g. multiple "Test") each get a reply
    comments.forEach(function (c, i) {
      c.id = (c.id || getCommentStableId(c)) + '::' + i;
    });

    const afterExistingReplies = comments.length;
    if (rawCount > 0 && afterExistingReplies === 0 && allComments.length > 0 && typeof console !== 'undefined' && console.warn) {
      console.warn('[Automate Commentor] All comments filtered out: afterPostAuthor=' + commentsWithoutOwn.length + ', afterNotOurReply=' + notOurReplyText.length + ', afterHasExistingReplies=' + afterExistingReplies);
    }

    const processedIds = options.processedCommentIds;
    if (processedIds && (Array.isArray(processedIds) || processedIds instanceof Set)) {
      const filtered = filterNewComments(comments, processedIds);
      if (rawCount > 0 && filtered.length === 0 && comments.length > 0 && typeof console !== 'undefined' && console.log) {
        console.log('[Automate Commentor] Scan: ' + rawCount + ' found, ' + comments.length + ' eligible, 0 new (all processed).');
      }
      if (options.returnSummary) {
        return { comments: filtered, summary: { totalScanned: rawCount, totalEligible: comments.length, totalNew: filtered.length, allProcessed: filtered.length === 0 && comments.length > 0 } };
      }
      return filtered;
    }
    if (options.returnSummary) {
      return { comments: comments, summary: { totalScanned: rawCount, totalEligible: comments.length, totalNew: comments.length, allProcessed: false } };
    }
    return comments;
  }

  // ---------- 2.3 COMMENTER METADATA EXTRACTION ----------

  /** Selectors for commenter profile link (near comment node). */
  const COMMENTER_LINK_SELECTORS = [
    'a[href*="facebook.com"]',
    'a[href*="/user/"]',
    'a[role="link"][href*="facebook.com"]',
    'a[href^="https://www.facebook.com/"]',
    'a[href^="https://facebook.com/"]',
  ];

  /** Extract relative time string from comment row (e.g. "3m", "1h", "2d") for stable id. */
  function extractRelativeTimeFromCommentRow(commentNode) {
    try {
      const row = commentNode.closest && commentNode.closest('[role="article"]');
      if (!row) return '';
      const raw = (row.innerText || row.textContent || '').trim();
      const m = raw.match(/\b(Just now)\b/i) || raw.match(/\b(\d+)\s*(m|min|h|hr|d|w|s)\b/i) || raw.match(/\b(\d+)([mhdw])\b/);
      if (m) {
        if (m[1] && m[1].toLowerCase() === 'just now') return 'justnow';
        if (m[1] != null && m[2] != null) return (m[1] + (m[2].length === 1 ? m[2] : m[2].charAt(0))).slice(0, 10);
      }
    } catch (_) {}
    return '';
  }

  /**
   * Extract commenter name, profile link, and user ID from a comment DOM node.
   * Never drop a comment for empty text; use safe extraction and allow empty string.
   * Keyword/fallback logic runs later when enqueueing.
   */
  function extractCommenterFromNode(commentNode) {
    if (!commentNode) return null;
    const text = extractCommentTextSafe(commentNode);
    const relativeTime = extractRelativeTimeFromCommentRow(commentNode);

    let userLinkEl = null;
    if (commentNode.getAttribute?.('role') === 'article') {
      userLinkEl = Array.from(commentNode.querySelectorAll(COMMENTER_LINK_SELECTORS.join(','))).find(function (a) {
        const h = (a.getAttribute('href') || a.href || '');
        return h.includes('facebook.com') && !h.includes('hashtag') && !h.includes('/groups/') && !h.includes('/posts/');
      });
    }
    if (!userLinkEl) {
      var root = commentNode.parentElement;
      for (var i = 0; i < 12 && root; i++) {
      for (const sel of COMMENTER_LINK_SELECTORS) {
        const found = root.querySelector(sel);
        if (found) {
          const href = (found.getAttribute('href') || found.href || '');
          if (href.includes('facebook.com') && !href.includes('hashtag') && !href.includes('/posts/')) {
            userLinkEl = found;
            break;
          }
        }
      }
      if (userLinkEl) break;
      // If we hit the article boundary, do a final broad search inside it
      if (root.getAttribute?.('role') === 'article' || root.getAttribute?.('role') === 'listitem') {
        userLinkEl = Array.from(root.querySelectorAll(COMMENTER_LINK_SELECTORS.join(','))).find(a => {
          const h = (a.getAttribute('href') || a.href || '');
          return h.includes('facebook.com') && !h.includes('hashtag') && !h.includes('/groups/');
        });
        break;
      }
      root = root.parentElement;
    }
    }

    const userLink = userLinkEl ? (userLinkEl.href || userLinkEl.getAttribute('href') || '') : '';
    let userName = (userLinkEl && userLinkEl.textContent) ? userLinkEl.textContent.trim() : 'User';
    if (userName.startsWith('#') || userName.length > 50) userName = 'User';
    const userId = normalizeUserId(userLink);

    return normalizeComment({
      text,
      userId,
      userName,
      userLink,
      element: commentNode,
      relativeTime: relativeTime || undefined,
    });
  }

  /**
   * Normalize user ID from profile URL (numeric or username).
   */
  function normalizeUserId(profileUrl) {
    if (!profileUrl) return '';
    const m = profileUrl.match(/facebook\.com\/(\d+)|profile\.php\?id=(\d+)|\.com\/([^/?#]+)/);
    if (m) return (m[1] || m[2] || m[3] || '').trim();
    return profileUrl.replace(/\D/g, '').slice(0, 20) || '';
  }

  /**
   * Normalize comment object to a consistent shape for the automation engine.
   * Adds stable id; keeps element only if requested (for DOM actions).
   */
  function normalizeComment(raw) {
    const text = (raw.text || '').trim();
    const userId = String(raw.userId || '').trim();
    const userName = (raw.userName || 'User').trim().slice(0, 100);
    const userLink = (raw.userLink || '').trim();
    const relativeTime = (raw.relativeTime && String(raw.relativeTime).trim()) || undefined;
    const id = getCommentStableId({ userId, userLink, text, element: raw.element, relativeTime });
    return {
      id,
      text,
      userId,
      userName,
      userLink,
      element: raw.element || undefined,
      relativeTime,
    };
  }

  // ---------- PUBLIC API ----------
  const api = {
    // 2.1 Post identification & binding
    extractPostId,
    extractPostPermalink,
    extractPostTitle,
    getPostMetadata,
    bindPostToAutomation,
    getBoundPostId,
    BINDING_ATTR,
    PERMALINK_ATTR,

    // 2.2 Comment scanner (ARIA/role-based only)
    expandLazyComments,
    scrollToLoadComments,
    getCommentNodesByArticleAndAria,
    scanComments,
    hasExistingReplies,
    isLikelyNestedReply,
    isSystemOrNotificationText,
    filterNewComments,

    // 2.3 Commenter metadata
    extractCommenterFromNode,
    normalizeUserId,
    normalizeComment,
    getCommentStableId, // Exposed for filtering
    extractPostAuthor,  // Exposed for self-reply filtering
  };

  if (global.AutomateCommentorEngine) {
    Object.assign(global.AutomateCommentorEngine, api);
  } else {
    global.AutomateCommentorEngine = api;
  }
})(typeof window !== 'undefined' ? window : typeof self !== 'undefined' ? self : globalThis);
