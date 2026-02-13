/**
 * Automate Commentor - Content Script
 * Injected into Facebook pages. Handles:
 * - "Use Automate Commentor" button on posts
 * - Comment detection and scanning
 * - Reply automation via DOM
 * - Messenger DM automation
 */

(function () {
  'use strict';

  // ============ CONFIG & STATE ============
  const POLL_INTERVAL = 3000; // Check for automation commands
  const SCROLL_PAUSE = 800;   // Default pause between scrolls (overridden by TimingEngine when available)
  const TYPING_DELAY_MIN = 30;
  const TYPING_DELAY_MAX = 80;
  const DEBUG = true;

  /** Get delay in ms for an action; uses TimingEngine if available and timingConfig provided. */
  function getTimingDelay(actionKey, timingConfig) {
    const TE = typeof TimingEngine !== 'undefined' ? TimingEngine : (typeof window !== 'undefined' && window.TimingEngine ? window.TimingEngine : null);
    if (TE && TE.getDelay && TE.ACTION && timingConfig) return TE.getDelay(TE.ACTION[actionKey] || 'scroll', timingConfig);
    if (actionKey === 'SCROLL') return SCROLL_PAUSE;
    if (actionKey === 'SCROLL_AFTER') return 1200;
    if (actionKey === 'CLICK' || actionKey === 'EXPAND_CLICK') return 1500;
    if (actionKey === 'EXPAND_INITIAL') return 2800;
    return SCROLL_PAUSE;
  }

  function log(...args) {
    if (DEBUG && typeof console !== 'undefined' && console.log) {
      console.log('[Automate Commentor]', ...args);
    }
  }

  /** Return true if el or any ancestor is an <a href="...">. Never call .click() on such elements – it navigates. */
  function isInsideLink(el) {
    if (!el || !el.closest) return false;
    const a = el.closest('a[href]');
    return !!(a && a.href && a.href !== '#' && !a.href.startsWith('javascript:'));
  }

  /** Return true if text looks like Facebook notification/system UI, not a real comment. */
  function isSystemOrNotificationText(text) {
    if (!text || typeof text !== 'string') return true;
    const t = text.trim().toLowerCase();
    if (t.length < 10) return false;
    return /^unread\s*/i.test(t) || /welcome to facebook/i.test(t) || /tap here to find people/i.test(t) ||
      /someone you aren't connected to/i.test(t) || /commented on your post/i.test(t) ||
      /you can always change this in account settings/i.test(t) || /just commented on your public post/i.test(t) ||
      /find people you know and add them as friends/i.test(t);
  }

  let automationQueue = [];
  let isProcessing = false;
  let lastEngagementTime = 0;
  const automationEngines = {};
  let engagementObserver = null;
  let engagementObserverPostId = null;
  let engagementDebounceTimer = null;
  const ENGAGEMENT_DEBOUNCE_MS = 1800;

  function hasNewCommentLikeNode(node) {
    if (!node || node.nodeType !== 1) return false;
    if (node.getAttribute && (node.getAttribute('aria-label') || '').indexOf('Comment by') !== -1) return true;
    return node.querySelectorAll && node.querySelectorAll('[aria-label*="Comment by"]').length > 0;
  }

  function startEngagementObserver(postId, postElement) {
    stopEngagementObserver();
    const root = postElement && (postElement.closest && postElement.closest('[role="dialog"], [aria-modal="true"]') || postElement.closest('[role="article"]') || postElement);
    if (!root) return;
    engagementObserverPostId = postId;
    engagementObserver = new MutationObserver((mutations) => {
      for (const m of mutations) {
        for (const node of m.addedNodes) {
          if (!hasNewCommentLikeNode(node)) continue;
          if (engagementDebounceTimer) clearTimeout(engagementDebounceTimer);
          engagementDebounceTimer = setTimeout(() => {
            engagementDebounceTimer = null;
            const eng = engagementObserverPostId && automationEngines[engagementObserverPostId];
            if (eng && typeof eng.notifyNewEngagement === 'function') {
              eng.notifyNewEngagement();
              if (typeof console !== 'undefined' && console.log) {
                console.log('[Automate Commentor] New engagement detected – timer reset, rescan if queue empty.');
              }
            }
          }, ENGAGEMENT_DEBOUNCE_MS);
          break;
        }
      }
    });
    engagementObserver.observe(root, { childList: true, subtree: true });
  }

  function stopEngagementObserver(forPostId) {
    if (forPostId != null && engagementObserverPostId !== forPostId) return;
    if (engagementDebounceTimer) {
      clearTimeout(engagementDebounceTimer);
      engagementDebounceTimer = null;
    }
    if (engagementObserver) {
      engagementObserver.disconnect();
      engagementObserver = null;
    }
    engagementObserverPostId = null;
  }

  // ============ DOM SELECTORS (Facebook structure - multiple fallbacks) ============
  const SELECTORS = {
    // Posts - Facebook uses role="article" for feed items
    post: [
      '[role="article"]',
      '[data-pagelet*="FeedUnit"]',
      'div[role="main"] div[style*="border"]',
    ],
    // Post "..." menu / more options
    postMenuButton: [
      '[aria-label="More options"]',
      '[aria-label="More"]',
      '[aria-label="Actions for this post"]',
      'div[role="button"][tabindex="0"]',
    ],
    // Comment container - varies by FB version
    commentContainer: [
      '[role="article"] div[dir="auto"]',
      'div[data-ad-preview="message"]',
      'div[data-ad-comet-preview="message"]',
    ],
    // Comment text
    commentText: 'div[dir="auto"][style*="text-align"]',
    // Reply input – prefer "Write a reply" (nested reply) over "Write a comment" (top-level)
    replyInput: [
      '[contenteditable="true"][aria-label*="Write a reply"]',
      '[contenteditable="true"][aria-placeholder*="Write a reply"]',
      '[contenteditable="true"][aria-label*="reply"]',
      '[contenteditable="true"][aria-label*="Write a comment"]',
      '[contenteditable="true"][aria-label*="comment"]',
      '[contenteditable="true"][data-lexical-editor="true"]',
      'div[role="textbox"][contenteditable="true"]',
      '[contenteditable="true"]',
    ],
    // Submit / post button
    submitButton: [
      '[aria-label="Comment"]',
      '[aria-label="Post"]',
      '[aria-label="Send"]',
      'div[aria-label="Comment"]',
    ],
    // User profile links
    userLink: 'a[role="link"][href*="/user/"], a[role="link"][href*="facebook.com"]',
  };

  // ============ UTILITY ============
  function sleep(ms) {
    return new Promise(r => setTimeout(r, ms));
  }

  function randomBetween(min, max) {
    return Math.floor(Math.random() * (max - min + 1)) + min;
  }

  function pickOne(arrOrStr) {
    const list = Array.isArray(arrOrStr) ? arrOrStr : String(arrOrStr || '').split('\n').map(s => s.trim()).filter(Boolean);
    if (list.length === 0) return '';
    return list[randomBetween(0, list.length - 1)];
  }

  function queryElement(selectors, root = document) {
    const arr = Array.isArray(selectors) ? selectors : [selectors];
    for (const sel of arr) {
      const el = root.querySelector(sel);
      if (el) return el;
    }
    return null;
  }

  function queryAllElements(selectors, root = document) {
    const arr = Array.isArray(selectors) ? selectors : [selectors];
    for (const sel of arr) {
      const els = root.querySelectorAll(sel);
      if (els.length) return Array.from(els);
    }
    return [];
  }

  // ============ MESSAGE CHANNEL ============
  function isExtensionContextValid() {
    try { return !!(typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.id); } catch { return false; }
  }

  function sendToBackground(type, data = {}) {
    try {
      if (!isExtensionContextValid()) return Promise.reject(new Error('Extension context invalidated'));
      return chrome.runtime.sendMessage({ type, ...data }).catch(e => {
        const msg = e?.message || String(e);
        if (msg.includes('Extension context invalidated')) throw new Error('Extension context invalidated');
        throw e;
      });
    } catch (e) {
      const msg = e?.message || String(e);
      if (msg.includes('Extension context invalidated')) return Promise.reject(new Error('Extension context invalidated'));
      throw e;
    }
  }

  // ============ POST & COMMENT ENGINE (2.1 / 2.2 / 2.3) ============
  const Engine = typeof AutomateCommentorEngine !== 'undefined' ? AutomateCommentorEngine : null;
  function extractPostId(postElement) {
    return Engine ? Engine.extractPostId(postElement) : fallbackExtractPostId(postElement);
  }
  function extractPostUrl(postElement) {
    return Engine ? Engine.extractPostPermalink(postElement) : fallbackExtractPostUrl(postElement);
  }
  function extractPostTitle(postElement) {
    return Engine ? Engine.extractPostTitle(postElement) : fallbackExtractPostTitle(postElement);
  }
  function bindPostToAutomation(postElement, postId, storeMetadata) {
    if (Engine) Engine.bindPostToAutomation(postElement, postId, { storeMetadata: !!storeMetadata, sendToBackground });
    else if (postElement && postId) postElement.dataset.pppPostId = postId;
  }
  function getBoundPostId(postElement) {
    return Engine ? Engine.getBoundPostId(postElement) : postElement?.dataset?.pppPostId || fallbackExtractPostId(postElement);
  }
  function fallbackExtractPostId(el) {
    const link = el?.querySelector?.('a[href*="/posts/"], a[href*="story_fbid"]');
    if (link) { const m = link.href.match(/\/posts\/(\d+)|story_fbid=(\d+)/); if (m) return m[1] || m[2]; }
    const permalink = el?.querySelector?.('a[aria-label*="permalink"]'); if (permalink) { const m = permalink.href.match(/story_fbid=(\d+)/); if (m) return m[1]; }
    return null;
  }
  function fallbackExtractPostUrl(el) {
    if (!el) return '';
    const root = el.closest && el.closest('[role="article"]') || el;
    const fromHeader = fallbackPermalinkFromHeaderBlock(root);
    if (fromHeader) return fromHeader;
    const permalink = root?.querySelector?.('a[aria-label*="permalink"], a[href*="permalink"], a[href*="story_fbid"]');
    if (permalink?.href) return permalink.href;
    const link = root?.querySelector?.('a[href*="/posts/"], a[href*="story_fbid"]'); if (link?.href) return link.href;
    return '';
  }
  function fallbackPermalinkFromHeaderBlock(root) {
    if (!root?.querySelectorAll) return '';
    const blocks = root.querySelectorAll('.xu06os2.x1ok221b');
    if (!blocks.length) return '';
    const block = blocks[Math.min(1, blocks.length - 1)];
    const links = block.querySelectorAll('a[role="link"]');
    for (let i = links.length - 1; i >= 0; i--) {
      const href = links[i]?.href;
      if (href && /facebook\.com/.test(href) && (href.includes('story_fbid') || href.includes('pfbid') || href.includes('permalink') || href.includes('/posts/'))) {
        return href.split('#')[0];
      }
    }
    return '';
  }

  /** Get permalink from any post container by finding the proper <a> (header block .xu06os2.x1ok221b + a[role="link"], or any permalink link). */
  function getPermalinkFromPostContainer(container) {
    if (!container || !container.querySelectorAll) return '';
    const blocks = container.querySelectorAll('.xu06os2.x1ok221b');
    if (blocks.length) {
      const block = blocks[Math.min(1, blocks.length - 1)];
      const links = block.querySelectorAll('a[role="link"]');
      for (let i = links.length - 1; i >= 0; i--) {
        const a = links[i];
        if (!a || !a.href) continue;
        const href = (a.href || '').split('&__')[0].split('#')[0];
        if (/facebook\.com/.test(href) && (href.includes('story_fbid') || href.includes('pfbid') || href.includes('permalink') || href.includes('/posts/'))) {
          return normalizePostPermalink(href);
        }
      }
    }
    const any = container.querySelector('a[href*="permalink.php"], a[href*="story_fbid"], a[href*="pfbid"], a[href*="/posts/"]');
    if (any && any.href) return normalizePostPermalink((any.href || '').split('&__')[0].split('#')[0]);
    return '';
  }

  /**
   * Get permalink from the post that owns this menu. No state, no tracking.
   * 1) If menu is inside the post (role="article"), get link from that article.
   * 2) If menu is in a portal, find the article nearest above the menu (by position) and get link from it.
   */
  function findPermalinkFromMenu(menuEl) {
    if (!menuEl) return null;
    const postRoot = menuEl.closest && menuEl.closest('[role="article"]');
    if (postRoot && document.contains(postRoot)) {
      const link = postRoot.querySelector('a[href*="permalink.php"], a[href*="story_fbid"], a[href*="pfbid"], a[href*="/posts/"]');
      if (link && link.href && /facebook\.com/.test(link.href)) return normalizePostPermalink((link.href || '').split('&__')[0].split('#')[0]);
    }
    const rect = menuEl.getBoundingClientRect && menuEl.getBoundingClientRect();
    if (!rect) return null;
    const menuTop = rect.top;
    const menuCx = rect.left + rect.width / 2;
    const articles = document.querySelectorAll && document.querySelectorAll('[role="article"]');
    if (!articles || !articles.length) return null;
    let best = null;
    let bestGap = Infinity;
    for (const art of articles) {
      if (!document.contains(art)) continue;
      const r = art.getBoundingClientRect && art.getBoundingClientRect();
      if (!r || r.height < 20) continue;
      if (menuCx < r.left - 50 || menuCx > r.right + 50) continue;
      const gap = menuTop - r.bottom;
      if (gap >= 0 && gap < 600 && gap < bestGap) {
        bestGap = gap;
        best = art;
      }
    }
    if (!best) {
      let bestDist = Infinity;
      for (const art of articles) {
        if (!document.contains(art)) continue;
        const r = art.getBoundingClientRect && art.getBoundingClientRect();
        if (!r || r.top > menuTop + 300) continue;
        const cx = r.left + r.width / 2;
        const cy = r.top + r.height / 2;
        const dist = (cx - menuCx) * (cx - menuCx) + (cy - (menuTop - 150)) * (cy - (menuTop - 150));
        if (dist < bestDist) {
          bestDist = dist;
          best = art;
        }
      }
    }
    if (!best) return null;
    const link = best.querySelector('a[href*="permalink.php"], a[href*="story_fbid"], a[href*="pfbid"], a[href*="/posts/"]');
    if (!link || !link.href || !/facebook\.com/.test(link.href)) return null;
    return normalizePostPermalink((link.href || '').split('&__')[0].split('#')[0]);
  }

  /** Find permalink from the post header block nearest to (refX, refY) – e.g. above the menu or last click. */
  function getPermalinkFromNearestHeaderBlock(refX, refY) {
    const blocks = document.querySelectorAll('.xu06os2.x1ok221b');
    if (!blocks.length) return '';
    let bestUrl = '';
    let bestDist = Infinity;
    for (const block of blocks) {
      const container = block.closest && block.closest('[role="article"]') || block.parentElement;
      if (!container) continue;
      const url = getPermalinkFromPostContainer(container);
      if (!url) continue;
      const r = block.getBoundingClientRect && block.getBoundingClientRect();
      if (!r || r.height < 5) continue;
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;
      if (cy > refY + 100) continue;
      const dist = Math.sqrt(Math.pow(cx - refX, 2) + Math.pow(cy - refY, 2));
      if (dist < bestDist) {
        bestDist = dist;
        bestUrl = url;
      }
    }
    return bestUrl;
  }

  function fallbackExtractPostTitle(el) {
    const text = el?.querySelector?.('[data-ad-preview="message"], [data-ad-comet-preview="message"]');
    return text?.textContent?.slice(0, 80) || 'Untitled Post';
  }

  /** Normalize a Facebook post URL to the post permalink only (strip comment_id and tracking params). */
  function normalizePostPermalink(url) {
    if (!url || typeof url !== 'string') return url || '';
    let u = url.trim().split('#')[0];
    u = u.replace(/\&comment_id=\d+/gi, '');
    u = u.replace(/\?comment_id=\d+&/g, '?').replace(/\?comment_id=\d+$/g, '');
    u = u.replace(/\&__cft__\[[^\]]*\]=[^&]*/g, '').replace(/\&__tn__=[^&]*/g, '');
    u = u.replace(/\?&/g, '?').replace(/&&/g, '&').replace(/\?$/g, '');
    return u;
  }

  /** Unique automation key per post. Same permalink => same id; different post => different id. Never use 0 or timestamp. */
  function generatePostIdFromPermalink(permalink) {
    if (!permalink || typeof permalink !== 'string') return 'post_' + Date.now();
    try {
      const encoded = btoa(unescape(encodeURIComponent(permalink.trim())));
      const safe = encoded.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
      return 'post_' + safe.slice(0, 80);
    } catch (e) {
      let h = 0;
      const s = permalink + '';
      for (let i = 0; i < s.length; i++) h = ((h << 5) - h) + s.charCodeAt(i) | 0;
      return 'post_' + (h >>> 0).toString(36);
    }
  }

  // ============ POST SCAN (no outer button – tool only inside 3-dots menu) ============
  function addPostProfitsButton(postElement) {
    if (postElement.dataset.pppInjected) return;
    postElement.dataset.pppInjected = 'true';
    // Tool appears only as an option inside the post's 3-dots menu; no "Use" button outside.
  }

  function scheduleMenuInjection() {
    [30, 80, 150, 280, 450, 700, 1000, 1500, 2000, 3000, 4000].forEach(ms => setTimeout(() => tryInjectIntoPostMenu(), ms));
  }

  /** Poll for visible post menu and inject if missing. Do not set tracked post from menu (menu is global/portal). */
  function pollForMenuAndInject() {
    const menus = document.querySelectorAll ? document.querySelectorAll('[role="menu"], [role="none"]') : [];
    for (const m of menus) {
      const t = (m.textContent || '').trim();
      if (!hasMenuText(m) || t.length > 15000) continue;
      if (m.querySelector('.ppp-menu-item-injected')) continue;
      const rect = m.getBoundingClientRect ? m.getBoundingClientRect() : { width: 0, height: 0 };
      if (rect.width < 50 || rect.height < 50) continue;
      tryInjectIntoPostMenu(m);
      tryInjectIntoPostMenu(document.body);
      break;
    }
  }

  /** True if this element looks like the post "more options" menu (feed or profile page). */
  function hasMenuText(el) {
    const t = (el && el.textContent) || '';
    const hasPin = t.includes('Pin post') || t.includes('Pin ') || (t.includes('Pin') && t.includes('post'));
    const hasSave = t.includes('Save Post') || t.includes('Save ') || t.includes('saved items');
    const hasWhoComment = t.includes('Who can comment');
    const hasEdit = t.includes('Edit post') || t.includes('Edit audience');
    const hasProfileOptions = t.includes('Move to archive') || t.includes('Move to bin') || t.includes('Embed');
    return (hasPin && hasSave) || hasWhoComment || (hasEdit && (hasSave || hasPin)) || hasProfileOptions;
  }

  /** Collect all elements with role="menuitem" under root, including inside shadow roots. */
  function findAllMenuItems(root) {
    const out = [];
    const rootEl = root && root.nodeType === 1 ? root : document.body;
    function walk(node) {
      if (!node || node.nodeType !== 1) return;
      if (node.shadowRoot) walk(node.shadowRoot);
      if (node.getAttribute && node.getAttribute('role') === 'menuitem') out.push(node);
      for (const child of node.children || []) walk(child);
    }
    walk(rootEl);
    return out;
  }

  /** Find a menu item (role=menuitem) that contains the given text. Traverses shadow DOM. */
  function findMenuItemWithText(root, text) {
    const items = findAllMenuItems(root);
    for (const item of items) {
      if ((item.textContent || '').includes(text)) return item;
    }
    return null;
  }

  /** Find the first menuitem in the post menu (for fallback insertion so our item shows at top). */
  function findFirstMenuItemInPostMenu(root) {
    const items = findAllMenuItems(root);
    for (const item of items) {
      const t = (item.textContent || '').trim();
      if (t.length > 0 && t.length < 500) return item;
    }
    return null;
  }

  /** Find the Pin post ROW (menuitem or its wrapper). */
  function findPinPostRow(root) {
    const rootEl = root && root.nodeType === 1 ? root : document.body;
    let deepestWithPin = null;
    function walk(node) {
      if (!node || node.nodeType !== 1) return;
      if (node.shadowRoot) walk(node.shadowRoot);
      const text = node.textContent || '';
      if (!text.includes('Pin post')) return;
      let foundInChild = false;
      for (const child of node.children) {
        if ((child.textContent || '').includes('Pin post')) {
          foundInChild = true;
          walk(child);
        }
      }
      if (!foundInChild) deepestWithPin = node;
    }
    walk(rootEl);
    if (!deepestWithPin) return null;
    const row = deepestWithPin.parentElement;
    return row && row.closest ? row.closest('[role="menuitem"]') || row : row;
  }

  /** Find Post Profits Pro or FCPro injected items by class (works when other extensions are present). */
  function findExtensionMenuItemByClass(root) {
    const rootEl = root && root.nodeType === 1 ? root : document.body;
    const postProfits = rootEl.querySelector && rootEl.querySelector('.postProfits');
    const fcPro = rootEl.querySelector && rootEl.querySelector('.FCPro');
    return postProfits || fcPro || null;
  }

  /** Fallback: find ANY element (not just menuitem) containing target text, then get its row-level ancestor. */
  function findRowByTextFallback(root, texts) {
    const arr = Array.isArray(texts) ? texts : [texts];
    const rootEl = root && root.nodeType === 1 ? root : document.body;
    let found = null;
    function walk(node) {
      if (!node || node.nodeType !== 1) return;
      if (node.shadowRoot) walk(node.shadowRoot);
      const t = (node.textContent || '').trim();
      if (t.length > 500) return;
      for (const text of arr) {
        if (t.includes(text)) {
          found = node;
          return;
        }
      }
      for (const child of node.children || []) {
        walk(child);
        if (found) return;
      }
    }
    walk(rootEl);
    if (!found) return null;
    let el = found;
    while (el && el.parentElement) {
      const parent = el.parentElement;
      const siblingCount = parent.children ? parent.children.length : 0;
      if (siblingCount >= 4) return el;
      el = parent;
    }
    return null;
  }

  function tryInjectIntoPostMenu(withinElement) {
    log('tryInjectIntoPostMenu called, withinElement:', withinElement ? (withinElement.className || withinElement.tagName) : 'body');
    const root = withinElement && withinElement.nodeType === 1 ? withinElement : document.body;
    // Only try insertion when we're inside a known post-menu container (avoids injecting into wrong menu when root is body)
    const isBody = root === document.body;
    if (!isBody) {
      const insertBefore =
        findExtensionMenuItemByClass(root) ||
        findFirstMenuItemInPostMenu(root) ||
        findPinPostRow(root) ||
        findRowByTextFallback(root, ['Pin post', 'Save Post']) ||
        findMenuItemWithText(root, 'Friend Connector Pro') ||
        findMenuItemWithText(root, 'Post Profits Pro');
      if (insertBefore && injectOurMenuItemLikeFCPro(insertBefore)) {
        log('Injected (root branch) before:', insertBefore.className || insertBefore.tagName);
        return;
      }
    }
    const menus = root.querySelectorAll ? root.querySelectorAll('[role="menu"]') : [];
    for (const menu of menus) {
      if (!hasMenuText(menu) || menu.querySelector('.ppp-menu-item-injected')) continue;
      const ref =
        findExtensionMenuItemByClass(menu) ||
        findFirstMenuItemInPostMenu(menu) ||
        findPinPostRow(menu) ||
        findRowByTextFallback(menu, ['Pin post', 'Save Post']) ||
        findMenuItemWithText(menu, 'Friend Connector Pro') ||
        findMenuItemWithText(menu, 'Post Profits Pro');
      if (ref && injectOurMenuItemLikeFCPro(ref)) {
        log('Injected (menu branch)');
        return;
      }
      const inner = menu.firstElementChild && (menu.firstElementChild.getAttribute('role') === 'none' || menu.firstElementChild.getAttribute('role') === 'menu') ? menu.firstElementChild : menu;
      const refInner =
        findExtensionMenuItemByClass(inner) ||
        findFirstMenuItemInPostMenu(inner) ||
        findPinPostRow(inner) ||
        findRowByTextFallback(inner, ['Pin post', 'Save Post']) ||
        findMenuItemWithText(inner, 'Friend Connector Pro') ||
        findMenuItemWithText(inner, 'Post Profits Pro');
      if (refInner && injectOurMenuItemLikeFCPro(refInner)) {
        log('Injected (inner branch)');
        return;
      }
    }
    const roleNone = root.querySelectorAll ? root.querySelectorAll('[role="none"]') : [];
    for (const el of roleNone) {
      if (hasMenuText(el) && !el.querySelector('.ppp-menu-item-injected')) {
        const ref =
          findExtensionMenuItemByClass(el) ||
          findFirstMenuItemInPostMenu(el) ||
          findPinPostRow(el) ||
          findRowByTextFallback(el, ['Pin post', 'Save Post']) ||
          findMenuItemWithText(el, 'Friend Connector Pro') ||
          findMenuItemWithText(el, 'Post Profits Pro');
        if (ref && injectOurMenuItemLikeFCPro(ref)) {
          log('Injected (role=none branch)');
          return;
        }
      }
    }
  }

  /** Extension icon URL for menu (icon.png; web_accessible_resources allows it on Facebook). */
  function getExtensionIconUrl() {
    try { return isExtensionContextValid() && chrome.runtime.getURL ? chrome.runtime.getURL('icon.png') : ''; } catch { return ''; }
  }

  /** Find the article (post) that this menu belongs to. Menu may be inside the article or in a portal; we use DOM walk then spatial fallback. */
  function findArticleForMenu(anchorEl) {
    if (!anchorEl || !document.contains(anchorEl)) return null;
    const role = anchorEl.getAttribute && anchorEl.getAttribute('role');
    if (role === 'article') return anchorEl;
    const inside = anchorEl.closest && anchorEl.closest('[role="article"]');
    if (inside && document.contains(inside)) return inside;
    let el = anchorEl.parentElement;
    for (let i = 0; i < 15 && el; i++) {
      const prev = el.previousElementSibling;
      const next = el.nextElementSibling;
      if (prev && prev.getAttribute && prev.getAttribute('role') === 'article' && document.contains(prev)) return prev;
      if (next && next.getAttribute && next.getAttribute('role') === 'article' && document.contains(next)) return next;
      const art = el.querySelector && el.querySelector('[role="article"]');
      if (art && document.contains(art)) return art;
      el = el.parentElement;
    }
    const anchorRect = anchorEl.getBoundingClientRect && anchorEl.getBoundingClientRect();
    if (!anchorRect) return null;
    const articles = document.querySelectorAll && document.querySelectorAll('[role="article"]');
    if (!articles || !articles.length) return document.querySelector && document.querySelector('[data-pagelet*="FeedUnit"]') || null;
    const menuTop = anchorRect.top;
    const menuX = anchorRect.left + anchorRect.width / 2;
    // The ⋯ is at top-right of the post; menu opens below it. Prefer the article that contains
    // the point just above the menu (the post that "owns" the menu), not the first post in the feed.
    const pointY = menuTop - 40;
    let contained = null;
    let bestAbove = null;
    let bestGapAbove = Infinity;
    let bestByTop = null;
    let bestDistToTop = Infinity;
    let best = null;
    let bestDist = Infinity;
    const menuCenterY = anchorRect.top + anchorRect.height / 2;
    for (const art of articles) {
      if (!document.contains(art)) continue;
      const r = art.getBoundingClientRect && art.getBoundingClientRect();
      if (!r || r.height < 20) continue;
      if (menuX >= r.left && menuX <= r.right && pointY >= r.top && pointY <= r.bottom) contained = art;
      if (r.bottom <= menuTop + 5) {
        const gap = menuTop - r.bottom;
        if (gap >= 0 && gap < bestGapAbove) { bestGapAbove = gap; bestAbove = art; }
      }
      const artCenterY = r.top + r.height / 2;
      const artCenterX = r.left + r.width / 2;
      const dist = Math.sqrt(Math.pow(artCenterX - menuX, 2) + Math.pow(artCenterY - menuCenterY, 2));
      if (dist < bestDist) { bestDist = dist; best = art; }
      const distToMenuTop = Math.sqrt(Math.pow(artCenterX - menuX, 2) + Math.pow(artCenterY - menuTop, 2));
      if (distToMenuTop < bestDistToTop) { bestDistToTop = distToMenuTop; bestByTop = art; }
    }
    return contained || bestAbove || bestByTop || best;
  }

  /**
   * PERMALINK FLOW – POST-SCOPED ONLY. We never use userFBData, current page URL, or a global "last post".
   * 1) CAPTURE: When user clicks ⋯ we set pppPendingPostForMenu + pppLastPermalinkForMenu from THAT post (elementFromPoint / extractPostUrl). Stored permalink is used when opening settings.
   * 2) ON CLICK "Automate Commentor": Resolve post from menu position (articleAtPoint) or use pppLastPermalinkForMenu (captured at ⋯ click). We prefer pppLastPermalinkForMenu over extracted permalink when they differ. Clear stored permalink after use. Never use location.href or userFBData for post URL.
   * 3) openSettingsTab: Only uses explicitPostUrl / explicitPostId passed from the modal. Never falls back to location.href. postId is always from generatePostIdFromPermalink(postUrl) (never 0 or reused).
   * 4) STORAGE: settings.html?postUrl=...&postId=...; SET_PENDING_PERMALINK by postId. Save stores posts[postId]. Run uses post's config only.
   */
  /** Each post has its own … menu (Save post, Edit post, etc.). We inject our item into that menu; when clicked, we resolve this menu's post and fetch its link automatically. */
  function injectOurMenuItemLikeFCPro(insertBeforeElement) {
    if (!insertBeforeElement) return false;
    const listContainer = insertBeforeElement.parentElement;
    if (!listContainer) {
      log('injectOurMenuItemLikeFCPro: no listContainer');
      return false;
    }
    function postFromMenuPosition(container) {
      if (!container || !container.getBoundingClientRect) return null;
      const menuRect = container.getBoundingClientRect();
      const menuTop = menuRect.top;
      const menuCx = menuRect.left + menuRect.width / 2;
      const articles = document.querySelectorAll && document.querySelectorAll('[role="article"]');
      if (!articles || !articles.length) return null;
      let best = null;
      let bestGap = Infinity;
      for (const art of articles) {
        if (!document.contains(art)) continue;
        const r = art.getBoundingClientRect && art.getBoundingClientRect();
        if (!r || r.height < 20) continue;
        if (menuCx < r.left || menuCx > r.right) continue;
        const gap = menuTop - r.bottom;
        if (gap >= 0 && gap < 400 && gap < bestGap) {
          bestGap = gap;
          best = art;
        }
      }
      if (best) return best;
      for (const yOffset of [80, 120, 180, 250, 40]) {
        if (typeof document.elementFromPoint !== 'function') break;
        const el = document.elementFromPoint(menuCx, menuTop - yOffset);
        const article = el && el.closest && el.closest('[role="article"]');
        if (article && document.contains(article)) return article;
      }
      return null;
    }
    function permalinkFromPost(postEl) {
      if (!postEl) return '';
      let link = extractPostUrl(postEl);
      if (!link && postEl.querySelector) {
        const a = postEl.querySelector('a[href*="permalink.php"], a[href*="story_fbid"], a[href*="pfbid"]');
        if (a && a.href) link = a.href.split('&__')[0].split('#')[0];
      }
      if (!link || !/facebook\.com/.test(link) || !/story_fbid|pfbid|permalink|posts\//i.test(link)) return '';
      return normalizePostPermalink(link);
    }
    function permalinkFromMenuContainer(container) {
      if (!container || !container.querySelectorAll) return '';
      let root = container;
      for (let i = 0; i < 12 && root; i++) {
        const links = root.querySelectorAll('a[href*="permalink.php"], a[href*="story_fbid"], a[href*="pfbid"]');
        for (const a of links) {
          if (!a.href) continue;
          const href = (a.href || '').split('&__')[0].split('#')[0];
          if (/facebook\.com/.test(href) && /story_fbid|pfbid|permalink|posts\//i.test(href) && href.length > 40) return normalizePostPermalink(href);
        }
        root = root.parentElement;
      }
      return '';
    }
    const menuRoot = (function () {
      let el = listContainer;
      for (let i = 0; i < 15 && el; i++) {
        const r = el.getAttribute && el.getAttribute('role');
        if (r === 'menu' || r === 'none') return el;
        el = el.parentElement;
      }
      return listContainer;
    })();
    const permalinkFromMenuDom = permalinkFromMenuContainer(menuRoot) || permalinkFromMenuContainer(listContainer) || permalinkFromMenuContainer(insertBeforeElement);
    const menuPositionPost = postFromMenuPosition(listContainer) || postFromMenuPosition(insertBeforeElement);
    const postForUrl = menuPositionPost || (pppPendingPostForMenu && document.contains(pppPendingPostForMenu) ? pppPendingPostForMenu : null) || (pppLastClickedArticle && document.contains(pppLastClickedArticle) ? pppLastClickedArticle : null);
    // Prefer permalink captured at ⋯ click (most reliable); menu DOM can be stale when Facebook reuses one menu.
    const freshCaptureMs = 8000;
    const hasFreshCapture = pppLastPermalinkForMenu && (Date.now() - pppLastPermalinkTime) < freshCaptureMs;
    let validPostUrl = hasFreshCapture ? pppLastPermalinkForMenu : '';
    if (!validPostUrl) validPostUrl = permalinkFromMenuDom;
    if (!validPostUrl && menuPositionPost) validPostUrl = permalinkFromPost(menuPositionPost);
    if (!validPostUrl && postForUrl) validPostUrl = permalinkFromPost(postForUrl) || (extractPostUrl(postForUrl) ? normalizePostPermalink(extractPostUrl(postForUrl)) : '');
    if (!validPostUrl && menuRoot && menuRoot.getBoundingClientRect && typeof document.elementFromPoint === 'function') {
      const rect = menuRoot.getBoundingClientRect();
      const mx = rect.left + rect.width / 2;
      for (const dy of [20, 40, 60, 90, 120, 160, 200, 250, 300, 350, 400]) {
        const art = document.elementFromPoint(mx, rect.top - dy);
        const article = art && art.closest && art.closest('[role="article"]');
        if (article && document.contains(article)) {
          validPostUrl = getPermalinkFromPostContainer(article) || permalinkFromPost(article);
          if (validPostUrl) break;
        }
        if (!art) continue;
        let walk = art;
        for (let w = 0; w < 12 && walk; w++) {
          validPostUrl = getPermalinkFromPostContainer(walk);
          if (validPostUrl) break;
          walk = walk.parentElement;
        }
        if (validPostUrl) break;
      }
    }
    if (!validPostUrl && typeof window !== 'undefined' && window.__pppMenuPostEl && document.contains(window.__pppMenuPostEl)) {
      validPostUrl = getPermalinkFromPostContainer(window.__pppMenuPostEl) || permalinkFromPost(window.__pppMenuPostEl);
    }
    if (!validPostUrl && (Date.now() - pppLastClickTime) < 5000 && typeof document.elementFromPoint === 'function') {
      const tryPointThenWalkUp = (x, y) => {
        let at = document.elementFromPoint(x, y);
        for (let step = 0; step < 18 && at; step++) {
          const u = getPermalinkFromPostContainer(at);
          if (u) return u;
          at = at.parentElement;
        }
        return '';
      };
      validPostUrl = tryPointThenWalkUp(pppLastClickX, pppLastClickY - 80) || tryPointThenWalkUp(pppLastClickX, pppLastClickY - 150) || tryPointThenWalkUp(pppLastClickX, pppLastClickY - 40) || tryPointThenWalkUp(pppLastClickX, pppLastClickY - 200) || tryPointThenWalkUp(pppLastClickX, pppLastClickY) || tryPointThenWalkUp(pppLastClickX, pppLastClickY - 250);
    }
    if (!validPostUrl && menuRoot && menuRoot.getBoundingClientRect) {
      const r = menuRoot.getBoundingClientRect();
      const refX = r.left + r.width / 2;
      const refY = r.top - 100;
      validPostUrl = getPermalinkFromNearestHeaderBlock(refX, refY);
    }
    if (!validPostUrl && (Date.now() - pppLastClickTime) < 8000) {
      validPostUrl = getPermalinkFromNearestHeaderBlock(pppLastClickX, pppLastClickY - 150);
    }
    if (validPostUrl && !/facebook\.com/.test(validPostUrl)) validPostUrl = '';

    const existingItem = listContainer.querySelector('.ppp-menu-item-injected');
    if (existingItem) {
      log('injectOurMenuItemLikeFCPro: already injected, updating permalink from menu position / tracked post');
      if (validPostUrl) {
        existingItem.setAttribute('data-ppp-post-url', validPostUrl);
        existingItem.setAttribute('data-ppp-post-id', generatePostIdFromPermalink(validPostUrl));
      } else {
        existingItem.removeAttribute('data-ppp-post-url');
        existingItem.removeAttribute('data-ppp-post-id');
      }
      return true;
    }
    const iconUrl = getExtensionIconUrl();
    const iconHtml = iconUrl ? `<img src="${iconUrl}" alt="" height="20" width="20">` : '<span class="x1n2onr6 x1ja2u2z" style="width:20px;height:20px;display:inline-block;"></span>';
    const ourItem = document.createElement('div');
    ourItem.className = 'ppp-menu-item-injected x1i10hfl xjbqb8w x1ejq31n x18oe1m7 x1sy0etr xstzfhl x972fbf x10w94by x1qhh985 x14e42zd xe8uvvx x1hl2dhg xggy1nq x78zum5 x1lku1pv x1a2a7pz xjyslct x9f619 x1ypdohk x1q0g3np x2lah0s x1i6fsjq xfvfia3 x8e7100 x1a16bkn x1n2onr6 x16tdsg8 x1ja2u2z x6s0dn4 x1y1aw1k xwib8y2 x1qpxxdj xa6wxux';
    ourItem.setAttribute('role', 'menuitem');
    ourItem.setAttribute('tabindex', '0');
    if (validPostUrl) {
      ourItem.setAttribute('data-ppp-post-url', validPostUrl);
      ourItem.setAttribute('data-ppp-post-id', generatePostIdFromPermalink(validPostUrl));
    }
    ourItem.innerHTML = `
      <div class="x6s0dn4 xoi2r2e x78zum5 xl56j7k xbmvrgn xcrj56b x1ua1ozc">
        ${iconHtml}
      </div>
      <div class="html-div xdj266r x11i5rnm xat24cr x1mh8g0r xexx8yu x4uap5 x18d9i69 xkhd6sd x6s0dn4 x78zum5 x1q0g3np x1iyjqo2 x1qughib xeuugli">
        <div class="x78zum5 xdt5ytf xz62fqu x16ldp7u">
          <span class="x193iq5w xeuugli x13faqbe x1vvkbs x1xmvt09 x1lliihq x1s928wv xhkezso x1gmr53x x1cpjm7i x1fgarty x1943h6x xudqn12 x3x7a5m x6prxxf xvq8zen xk50ysn xzsf02u x1yc453h" dir="auto">Automate Commentor</span>
        </div>
        <div class="xu06os2 x1ok221b">
          <span class="x193iq5w xeuugli x13faqbe x1vvkbs x1xmvt09 x1lliihq x1s928wv xhkezso x1gmr53x x1cpjm7i x1fgarty x1943h6x x4zkp8e x676frb x1pg5gke xvq8zen xo1l8bm xi81zsa x1yc453h" dir="auto">Save this post and reply comments for the same.</span>
        </div>
      </div>
      <div class="x1ey2m1c xds687c x17qophe xg01cxk x47corl x10l6tqk x13vifvy x1ebt8du x19991ni x1dhq9h x9jk4nr x10vv0rk x1mn05ot x4u6ece" role="none" data-visualcompletion="ignore"></div>
    `;
    function onAutomateCommentorClick(e) {
      e.preventDefault();
      e.stopPropagation();
      try {
        if (!isExtensionContextValid()) {
          log('Automate Commentor: extension context invalidated (extension was reloaded).');
          if (typeof alert !== 'undefined') alert('Extension was reloaded. Please refresh this Facebook page (F5) and try again.');
          return;
        }
        const menuItem = e.target.closest ? e.target.closest('.ppp-menu-item-injected') : null;
        const permalinkFromMenuItem = menuItem && menuItem.getAttribute('data-ppp-post-url');
        const postIdFromMenuItem = menuItem && menuItem.getAttribute('data-ppp-post-id');
        if (permalinkFromMenuItem && postIdFromMenuItem && /facebook\.com/.test(permalinkFromMenuItem) && permalinkFromMenuItem.length > 30) {
          clearMenuState();
          const cleanPermalink = normalizePostPermalink(permalinkFromMenuItem);
          const postId = postIdFromMenuItem;
          const done = function () { openCreateCloneModal(null, postId, cleanPermalink); };
          try {
            chrome.runtime.sendMessage({ type: 'ENSURE_POST_METADATA', postId, metadata: { permalink: cleanPermalink, title: 'New Post' } }, function () {
              if (chrome.runtime?.lastError?.message && String(chrome.runtime.lastError.message).includes('Extension context invalidated')) {
                if (typeof alert !== 'undefined') alert('Extension was reloaded. Please refresh this Facebook page (F5) and try again.');
                return;
              }
              setTimeout(done, 0);
            });
          } catch (apiErr) {
            const msg = apiErr?.message || String(apiErr);
            if (msg.includes('Extension context invalidated')) {
              if (typeof alert !== 'undefined') alert('Extension was reloaded. Please refresh this Facebook page (F5) and try again.');
              return;
            }
            throw apiErr;
          }
          return;
        }
        const capturedAtDotsClick = pppLastPermalinkForMenu && (Date.now() - pppLastPermalinkTime) < 15000;
        if (capturedAtDotsClick) {
          const permalink = pppLastPermalinkForMenu;
          clearMenuState();
          const postId = generatePostIdFromPermalink(permalink);
          const done = function () { openCreateCloneModal(null, postId, permalink); };
          try {
            chrome.runtime.sendMessage({ type: 'ENSURE_POST_METADATA', postId, metadata: { permalink, title: 'New Post' } }, function () {
              if (chrome.runtime?.lastError?.message && String(chrome.runtime.lastError.message).includes('Extension context invalidated')) {
                if (typeof alert !== 'undefined') alert('Extension was reloaded. Please refresh this Facebook page (F5) and try again.');
                return;
              }
              setTimeout(done, 0);
            });
          } catch (err) {
            if ((err?.message || '').includes('Extension context invalidated')) {
              if (typeof alert !== 'undefined') alert('Extension was reloaded. Please refresh this Facebook page (F5) and try again.');
              return;
            }
            throw err;
          }
          return;
        }
        let permalinkToUse = null;
        if (typeof window !== 'undefined' && window.__pppMenuPostEl && document.contains(window.__pppMenuPostEl)) {
          permalinkToUse = getPermalinkFromPostContainer(window.__pppMenuPostEl);
        }
        const menuContainer = menuItem && menuItem.closest && (
          menuItem.closest('[role="menu"]') ||
          menuItem.closest('[class*="xcxhlts"][class*="xe5xk9h"]') ||
          menuItem.closest('[role="none"]') ||
          menuItem.parentElement
        );
        if (!permalinkToUse) permalinkToUse = findPermalinkFromMenu(menuContainer);
        if (!permalinkToUse && menuContainer && menuContainer.getBoundingClientRect) {
          const r = menuContainer.getBoundingClientRect();
          permalinkToUse = getPermalinkFromNearestHeaderBlock(r.left + r.width / 2, r.top - 100);
        }
        if (permalinkToUse) {
          clearMenuState();
          const postIdFromMenu = generatePostIdFromPermalink(permalinkToUse);
          const doneFromMenu = function () { openCreateCloneModal(null, postIdFromMenu, permalinkToUse); };
          try {
            chrome.runtime.sendMessage({ type: 'ENSURE_POST_METADATA', postId: postIdFromMenu, metadata: { permalink: permalinkToUse, title: 'New Post' } }, function () {
              if (chrome.runtime?.lastError?.message && String(chrome.runtime.lastError.message).includes('Extension context invalidated')) {
                if (typeof alert !== 'undefined') alert('Extension was reloaded. Please refresh this Facebook page (F5) and try again.');
                return;
              }
              setTimeout(doneFromMenu, 0);
            });
          } catch (err) {
            if ((err?.message || '').includes('Extension context invalidated')) {
              if (typeof alert !== 'undefined') alert('Extension was reloaded. Please refresh this Facebook page (F5) and try again.');
              return;
            }
            throw err;
          }
          return;
        }
        clearMenuState();
        log('Automate Commentor: could not find post permalink from menu.');
        if (typeof alert !== 'undefined') alert('Could not detect post. Click the post timestamp and try again.');
      } catch (err) {
        log('Automate Commentor click error:', err);
        const msg = err?.message || '';
        if (msg.includes('Extension context invalidated')) {
          if (typeof alert !== 'undefined') alert('Extension was reloaded. Please refresh this Facebook page (F5) and try again.');
          return;
        }
        if (typeof alert !== 'undefined') alert('Something went wrong. Try clicking the post or its ⋯ first.');
      }
    }
    ourItem.addEventListener('mousedown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      onAutomateCommentorClick(e);
    }, true);
    listContainer.insertBefore(ourItem, insertBeforeElement);
    return true;
  }

  let pppPendingPostForMenu = null;
  let pppLastClickedArticle = null;
  let pppLastPermalinkForMenu = null;
  let pppLastPermalinkTime = 0;
  let pppLastClickX = 0;
  let pppLastClickY = 0;
  let pppLastClickTime = 0;

  /** Clear menu-related state so the next ⋯ click is for a fresh post. Call after opening settings or when detection fails. */
  function clearMenuState() {
    pppPendingPostForMenu = null;
    pppLastClickedArticle = null;
    pppLastPermalinkForMenu = null;
    pppLastPermalinkTime = 0;
  }

  function openCreateCloneModal(postElement, explicitPostId, capturedPermalink) {
    const postId = explicitPostId || (postElement && extractPostId(postElement)) || `post_${Date.now()}`;
    const permalinkToUse = (capturedPermalink && String(capturedPermalink).trim()) || '';

    let overlay = document.getElementById('ppp-create-clone-overlay');
    if (overlay) overlay.remove();

    overlay = document.createElement('div');
    overlay.id = 'ppp-create-clone-overlay';
    overlay.className = 'ppp-modal-overlay';
    overlay.innerHTML = `
      <div class="ppp-modal-box">
        <button type="button" class="ppp-modal-close" aria-label="Close">×</button>
        <p class="ppp-modal-text">If you want to clone previous settings please click on clone otherwise Create New.</p>
        <div class="ppp-modal-actions">
          <button type="button" class="ppp-btn ppp-btn-create">Create New</button>
          <button type="button" class="ppp-btn ppp-btn-clone">Clone</button>
        </div>
      </div>
    `;

    const close = () => overlay.remove();
    overlay.querySelector('.ppp-modal-close').addEventListener('click', close);
    overlay.addEventListener('click', (e) => { if (e.target === overlay) close(); });

    overlay.querySelector('.ppp-btn-create').addEventListener('click', () => {
      close();
      openSettingsTab(postElement, false, permalinkToUse || undefined, postId);
    });
    overlay.querySelector('.ppp-btn-clone').addEventListener('click', () => {
      close();
      openSettingsTab(postElement, true, permalinkToUse || undefined, postId);
    });

    document.body.appendChild(overlay);
  }

  function openSettingsTab(postElement, cloneFromExisting, explicitPostUrl, explicitPostId) {
    try {
      if (!isExtensionContextValid()) return;
      clearMenuState();
      let postUrl = (explicitPostUrl && String(explicitPostUrl).trim()) || (postElement ? (extractPostUrl(postElement) || '') : '');
      postUrl = normalizePostPermalink(postUrl || '');
      if (!postUrl || !/facebook\.com/.test(postUrl) || !/story_fbid|pfbid|permalink|posts\//i.test(postUrl)) return;
      const postId = (explicitPostId && String(explicitPostId) && String(explicitPostId) !== '0') ? String(explicitPostId) : generatePostIdFromPermalink(postUrl);
      const openTab = function () {
        const postTitle = postElement ? (extractPostTitle(postElement) || '') : '';
        const params = new URLSearchParams({
          postUrl: (postUrl || '').slice(0, 2000),
          postId,
          title: (postTitle || '').slice(0, 60).trim() || 'New Post',
        });
        if (cloneFromExisting) params.set('clone', '1');
        const url = chrome.runtime.getURL(`settings/settings.html?${params.toString()}`);
        chrome.runtime.sendMessage({ type: 'OPEN_SETTINGS_TAB', url }, () => {
          try { if (chrome.runtime.lastError) window.open(url, '_blank'); } catch (_) { }
        });
      };
      const isPostLink = postUrl && /facebook\.com/.test(postUrl) && /story_fbid|pfbid|permalink|posts\//i.test(postUrl) && postUrl.length > 30;
      if (isPostLink) {
        chrome.runtime.sendMessage({ type: 'SET_PENDING_PERMALINK', postId, postUrl }, function () {
          openTab();
        });
      } else {
        openTab();
      }
    } catch (_) { }
  }

  function openPostConfig(postElement) {
    openCreateCloneModal(postElement);
  }

  // ============ SCAN POSTS AND INJECT BUTTONS ============
  function scanAndInjectPostButtons() {
    const posts = queryAllElements(SELECTORS.post);
    for (const post of posts) {
      addPostProfitsButton(post);
    }
  }

  // ============ COMMENT DETECTION (2.2 Scanner + 2.3 Commenter metadata) ============
  /** Get comments for post. Uses engine when available (lazy-load, new vs processed); else legacy scan.
   * When options.returnSummary is true, may return { comments, summary } so caller can show "Checked N, all processed". */
  async function getCommentsForPost(postElement, options = {}) {
    if (Engine) {
      const scrollPause = options.timingConfig ? getTimingDelay('SCROLL', options.timingConfig) : SCROLL_PAUSE;
      const result = await Engine.scanComments(postElement, {
        sleep,
        scrollPauseMs: scrollPause,
        processedCommentIds: options.processedCommentIds,
        expandFirst: options.expandFirst !== false,
        postUrl: options.postUrl,
        returnSummary: options.returnSummary,
      });
      return result;
    }
    return legacyGetCommentsForPost(postElement);
  }

  async function legacyGetCommentsForPost(postElement) {
    const comments = [];
    const container = postElement.closest('[role="article"]') || postElement;
    // Facebook loads comments via scroll, not buttons
    const commentArea = container.querySelector('[style*="overflow"]') || container;
    let prevHeight = 0;
    let scrolls = 0;
    while (scrolls < 5) {
      commentArea.scrollTop = commentArea.scrollHeight;
      await sleep(SCROLL_PAUSE);
      if (commentArea.scrollHeight === prevHeight) break;
      prevHeight = commentArea.scrollHeight;
      scrolls++;
    }
    const commentBlocks = container.querySelectorAll('div[dir="auto"]');
    const seen = new Set();
    for (const block of commentBlocks) {
      // SKIP if this comment already has replies in the DOM
      const item = block.closest('[role="article"]') || block.closest('div[role="listitem"]');
      if (item && item.querySelectorAll('div[dir="auto"]').length > 1) {
        log('Legacy: skipping comment with existing replies');
        continue;
      }

      const text = block.textContent?.trim();
      if (!text || text.length < 2) continue;
      if (isSystemOrNotificationText(text)) continue;
      const userLink = block.closest('div')?.querySelector('a[href*="facebook.com"], a[href*="user"]');
      const userId = userLink?.href || '';
      const userName = userLink?.textContent?.trim() || 'User';
      const key = `${userId}-${text.slice(0, 50)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      comments.push({
        element: block,
        text,
        userName,
        userLink: userLink?.href || '',
        userId: userId.match(/\d+/)?.[0] || '',
      });
    }
    return comments;
  }

  /** Wait for comment section container (Facebook lazy-loads it). Timeout ms, check every interval ms. */
  async function waitForCommentContainer(root, timeoutMs = 15000, intervalMs = 500) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      const container = root.querySelector && root.querySelector('div[aria-label^="Comment"], div[aria-label*="comment"], div[role="feed"]');
      if (container) return container;
      await sleep(intervalMs);
    }
    return null;
  }

  /** Expand all comments by scrolling (Facebook loads comments via scroll, not buttons). Set opts.skipRedirect=true to avoid redirecting when comment_id in URL. opts.timingConfig = config object for TimingEngine delays. */
  async function expandAllComments(postElement, opts = {}) {
    const timingConfig = opts.timingConfig || {};
    const scrollMs = () => getTimingDelay('SCROLL', timingConfig);
    const scrollAfterMs = () => getTimingDelay('SCROLL_AFTER', timingConfig);
    const clickMs = () => getTimingDelay('EXPAND_CLICK', timingConfig);
    const initialMs = () => getTimingDelay('EXPAND_INITIAL', timingConfig);

    const container = postElement.closest('[role="article"]') || postElement;
    const postDialog = container.closest && container.closest('[role="dialog"], [aria-modal="true"]');
    const url = typeof location !== 'undefined' ? location.href : '';
    const isPermalinkPage = /permalink|story_fbid|pfbid/.test(url);
    // Only ever click buttons/links inside THIS post's article – never the whole dialog (could open another post)
    const searchRoot = container;
    let commentContainer = null;

    log('Expanding comments: starting...' + (isPermalinkPage ? ' (permalink page)' : '') + ' (scoped to post)');

    if (postDialog) {
      commentContainer = await waitForCommentContainer(postDialog, 15000, 500);
      if (commentContainer) log('Expanding comments: comment container found');
      else log('Expanding comments: comment container not found within 15s, continuing anyway');
    }

    await sleep(isPermalinkPage ? Math.max(4000, initialMs()) : Math.max(2500, initialMs() * 0.6));
    if (!postDialog) {
      for (let s = 0; s < 4; s++) {
        window.scrollTo(0, document.documentElement.scrollHeight);
        await sleep(scrollMs());
      }
    }
    await sleep(scrollAfterMs());

    if (!opts.skipRedirect && url.includes('comment_id=')) {
      try {
        let base = url.replace(/\&comment_id=\d+/, '').replace(/\?comment_id=\d+&/, '?').replace(/\?comment_id=\d+$/, '').replace(/\?&/, '?').replace(/&&/, '&');
        if (base.endsWith('?')) base = base.slice(0, -1);
        if (base !== url && base.length > 10) {
          log('Expanding comments: permalink has comment_id – redirecting to full post to load all comments');
          location.href = base;
          await sleep(3000);
          return;
        }
      } catch (_) { }
    }

    /** Try to switch from 'Most relevant' to 'All comments' */
    async function switchToAllComments() {
      try {
        const buttons = Array.from(searchRoot.querySelectorAll('[role="button"], div[tabindex="0"]'));
        const sortBtn = buttons.find(b => {
          if (isInsideLink(b)) return false;
          const t = (b.textContent || '').toLowerCase();
          return t.includes('most relevant') || t.includes('newest') || (t.includes('all') && t.includes('comment'));
        });

        if (sortBtn && !isInsideLink(sortBtn)) {
          log('Expanding comments: Found sorting button, clicking...');
          sortBtn.click();
          await sleep(2000);

          const menuRoot = postDialog || searchRoot;
          const menuItems = Array.from(menuRoot.querySelectorAll('[role="menuitem"], [role="menuitemradio"], span, div[role="menuitem"]'));
          const target = menuItems.find(i => {
            if (isInsideLink(i)) return false;
            const t = (i.textContent || '').toLowerCase().trim();
            return t === 'all comments' || (t === 'all' && (i.closest('[role="menu"]') || i.parentElement?.textContent?.includes('comment'))) ||
              (t.includes('all') && t.includes('comment') && t.length < 35);
          });
          if (target && !isInsideLink(target)) {
            log('Expanding comments: Selecting "All comments"...');
            target.click();
            await sleep(2500);
          }
        } else {
          const allCommentsBtn = buttons.find(b => !isInsideLink(b) && (b.textContent || '').toLowerCase().includes('all comments'));
          if (allCommentsBtn && !isInsideLink(allCommentsBtn)) {
            log('Expanding comments: Clicking All comments directly...');
            allCommentsBtn.click();
            await sleep(2000);
          }
        }
      } catch (e) { log('Sort switch error:', e); }
    }

    const commentTabOrCount = Array.from(searchRoot.querySelectorAll('[role="button"], [role="tab"], span, div')).find(el => {
      if (isInsideLink(el)) return false;
      const t = (el.textContent || '').trim().toLowerCase();
      return /^\d+\s*comment/i.test(t) || t === 'comments' || t === 'comment' || (t.includes('comment') && t.length < 25);
    });
    if (commentTabOrCount) {
      try {
        const clickable = commentTabOrCount.closest('[role="button"]') || commentTabOrCount.closest('[role="tab"]') || commentTabOrCount.closest('div[tabindex="0"]') || commentTabOrCount;
        if (clickable && clickable.click && clickable.tagName !== 'A' && !isInsideLink(clickable)) { log('Expanding comments: Clicking comment section'); clickable.click(); await sleep(clickMs()); }
      } catch (_) { }
    }

    // 2. Switch to All Comments view (critical for permalink pages)
    await switchToAllComments();

    // 2b. Click "View more comments" / "View all replies" etc. – mandatory for lazy-loaded comments (user guidance: 1500ms between clicks)
    const viewMoreLoops = isPermalinkPage || postDialog ? 15 : 8;
    for (let v = 0; v < viewMoreLoops; v++) {
      const viewMore = Array.from(searchRoot.querySelectorAll('[role="button"], span, div')).find(el => {
        if (el.tagName === 'A' || isInsideLink(el)) return false;
        const t = (el.textContent || '').trim().toLowerCase();
        return (t.includes('view more comments') || t.includes('view all comments') || t.includes('view more replies') ||
          t.includes('see more comments') || t.includes('view previous comments') || t.includes('load more') || t === 'all comments') && t.length < 80;
      });
      if (viewMore) {
        const clickable = viewMore.closest?.('[role="button"]') || viewMore.closest?.('div[tabindex="0"]') || (viewMore.tagName !== 'A' ? viewMore : null);
        if (clickable?.click && clickable.tagName !== 'A' && !isInsideLink(clickable)) { log('Expanding comments: Clicking "' + (viewMore.textContent || '').trim().slice(0, 30) + '"'); clickable.click(); await sleep(clickMs()); }
        else break;
      } else break;
    }

    // 3. Facebook loads comments via scroll – find all scrollable containers
    function scrollContainer(el, step = 400) {
      if (!el || el.scrollHeight <= el.clientHeight) return;
      let pos = el.scrollTop || 0;
      const max = el.scrollHeight - el.clientHeight;
      while (pos < max) {
        pos += step;
        el.scrollTop = Math.min(pos, max);
      }
      el.scrollTop = el.scrollHeight;
    }
    const scrollables = [];
    const rootsToSearch = postDialog ? [postDialog, container].filter(Boolean) : [postDialog, container, document.body].filter(Boolean);
    for (const scrollRoot of rootsToSearch) {
      for (const d of scrollRoot.querySelectorAll('div')) {
        const s = window.getComputedStyle(d);
        if (s.display === 'none' || d.clientHeight < 25) continue;
        const hasScroll = d.scrollHeight > d.clientHeight + 15;
        const oy = s.overflowY || s.overflow || '';
        const ox = s.overflowX || s.overflow || '';
        const isScrollable = /auto|scroll|overlay/.test(oy) || /auto|scroll|overlay/.test(ox);
        if (hasScroll && isScrollable && !scrollables.includes(d)) scrollables.push(d);
      }
    }
    if (scrollables.length === 0) {
      for (const scrollRoot of rootsToSearch) {
        for (const d of scrollRoot.querySelectorAll('div')) {
          const s = window.getComputedStyle(d);
          if (s.display === 'none' || d.clientHeight < 40) continue;
          if (d.scrollHeight > d.clientHeight + 30 && !scrollables.includes(d)) scrollables.push(d);
        }
      }
    }
    if (postDialog && scrollables.length > 0) {
      const inPostOnly = scrollables.filter(d => container.contains(d));
      if (inPostOnly.length > 0) {
        scrollables.splice(0, scrollables.length, ...inPostOnly);
      } else {
        let inDialogOnly = scrollables.filter(d => {
          if (!postDialog.contains(d)) return false;
          const articles = d.querySelectorAll('[role="article"]');
          return articles.length <= 1;
        });
        if (inDialogOnly.length === 0) {
          inDialogOnly = scrollables.filter(d => postDialog.contains(d) && d.contains && d.contains(container));
          inDialogOnly.sort((a, b) => (a.scrollHeight || 0) - (b.scrollHeight || 0));
        }
        scrollables.splice(0, scrollables.length, ...inDialogOnly);
      }
    }
    scrollables.sort((a, b) => {
      const aInPost = container.contains(a);
      const bInPost = container.contains(b);
      if (aInPost !== bInPost) return aInPost ? -1 : 1;
      if (postDialog && commentContainer) {
        const aHasComment = commentContainer.contains(a) || a.contains(commentContainer);
        const bHasComment = commentContainer.contains(b) || b.contains(commentContainer);
        if (aHasComment !== bHasComment) return aHasComment ? -1 : 1;
      }
      const aArts = a.querySelectorAll('[role="article"]').length;
      const bArts = b.querySelectorAll('[role="article"]').length;
      if (aArts !== bArts) return bArts - aArts;
      return b.scrollHeight - a.scrollHeight;
    });
    const primaryTarget = scrollables[0] || (postDialog ? null : document.documentElement);
    log('Expanding comments: targeting', scrollables.length, 'scroll container(s)' + (postDialog ? ' (dialog only – no page scroll)' : ''));

    let scrollAttempts = 0;
    const maxScrollAttempts = 25;
    let lastHeight = 0;
    let noGrowthCount = 0;

    while (primaryTarget && scrollAttempts < maxScrollAttempts) {
      scrollAttempts++;
      if (!postDialog && primaryTarget === document.documentElement) {
        const dh = document.documentElement;
        let wpos = dh.scrollTop || 0;
        const step = 400;
        while (wpos < dh.scrollHeight - dh.clientHeight - 10) {
          wpos += step;
          window.scrollTo(0, wpos);
          await sleep(250);
        }
        window.scrollTo(0, dh.scrollHeight);
      } else if (primaryTarget !== document.documentElement) {
        scrollContainer(primaryTarget);
      }
      const currH = primaryTarget === document.documentElement ? document.documentElement.scrollHeight : (primaryTarget.scrollHeight || 0);

      if (currH === lastHeight) noGrowthCount++; else noGrowthCount = 0;
      if (noGrowthCount >= 2 && scrollAttempts >= 3 && !postDialog) {
        for (const el of scrollables.slice(1, 8)) scrollContainer(el);
        const dh = document.documentElement;
        let wpos = dh.scrollTop || 0;
        while (wpos < dh.scrollHeight - dh.clientHeight - 10) {
          wpos += 400;
          window.scrollTo(0, wpos);
          await sleep(250);
        }
      }

      log('Expanding comments: scroll', scrollAttempts, 'height:', currH);
      await sleep(scrollAfterMs());

      if (currH === lastHeight && scrollAttempts > 6) break;
      lastHeight = currH;
    }

    const finalH = primaryTarget ? (primaryTarget.scrollHeight || document.documentElement.scrollHeight) : 0;
    log('Expanding comments: finished with height', finalH, 'after', scrollAttempts, 'scrolls');

    log('Expanding comments: ✅ Complete after', scrollAttempts, 'scrolls');
    await sleep(scrollAfterMs()); // Wait for DOM stabilization before comment scan
  }

  // ============ 3.2 / 3.3 KEYWORD & FALLBACK (CommentReplyAutomation) ============
  const CRA = typeof CommentReplyAutomation !== 'undefined' ? CommentReplyAutomation : null;
  function matchesKeyword(commentText, keywords) {
    return CRA ? CRA.matchKeywords(commentText, keywords) : fallbackMatchesKeyword(commentText, keywords);
  }
  function fallbackMatchesKeyword(commentText, keywords) {
    const list = Array.isArray(keywords) ? keywords : (keywords || '').split(',').map(k => k.trim()).filter(Boolean);
    if (!list.length) return true;
    const lower = (commentText || '').toLowerCase();
    return list.some(k => lower.includes(k.toLowerCase().trim()));
  }

  // ============ 3.1 REPLY EDITOR INTERACTION ============
  /** Count Reply action buttons in element (single comment row has 1; container has many). */
  function countReplyButtons(el) {
    if (!el || !el.querySelectorAll) return 0;
    const isReplyLabel = (t) => { const l = (t || '').toLowerCase().trim(); return l === 'reply' || (l.length <= 15 && l.includes('reply') && !l.includes('comment')); };
    let n = 0;
    for (const b of el.querySelectorAll('[role="button"]')) {
      const t = (b.textContent || '').trim();
      if (isReplyLabel(t)) n++;
    }
    return n;
  }

  /** Find the comment row container (has Like / Reply) for THIS comment only – avoid returning a shared container. */
  function findCommentRow(commentElement) {
    if (!commentElement) return commentElement;
    let best = null;
    let el = commentElement;
    for (let i = 0; i < 15 && el; i++) {
      const text = (el.textContent || '').trim();
      const hasReplyLike = text.includes('Reply') && text.includes('Like') && text.length < 500;
      const hasReplySpan = el.querySelector && Array.from(el.querySelectorAll('span')).some(s => /^\s*Reply\s*$/i.test((s.textContent || '').trim()));
      if (hasReplyLike || hasReplySpan) {
        const replyCount = countReplyButtons(el);
        if (replyCount === 1) return el;
        if (!best || replyCount < countReplyButtons(best)) best = el;
      }
      el = el.parentElement;
    }
    return best || (commentElement.closest ? commentElement.closest('div[role="article"] div') || commentElement : commentElement);
  }

  /** Open reply box: click the "Reply" control. Tries both synthetic events and native .click() for dialog compatibility. */
  function findAndClickReply(commentRow) {
    if (!commentRow) return Promise.resolve(false);
    const dialog = commentRow.closest && commentRow.closest('[role="dialog"], [aria-modal="true"]');
    if (dialog) {
      let el = commentRow.parentElement;
      while (el && el !== dialog) {
        if (el.scrollHeight > el.clientHeight + 20 && el.scrollTop !== undefined) {
          const rect = commentRow.getBoundingClientRect();
          const box = el.getBoundingClientRect();
          if (rect.top < box.top) el.scrollTop = Math.max(0, (el.scrollTop || 0) + (rect.top - box.top));
          else if (rect.bottom > box.bottom) el.scrollTop = (el.scrollTop || 0) + (rect.bottom - box.bottom);
          break;
        }
        el = el.parentElement;
      }
    } else {
      commentRow.scrollIntoView && commentRow.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }
    return new Promise((resolve) => {
      setTimeout(() => resolve(findAndClickReplySync(commentRow)), 400);
    });
  }
  function findAndClickReplySync(commentRow) {
    const isReplyLabel = (t) => {
      if (!t || t.length > 40) return false;
      const lower = t.toLowerCase();
      return lower === 'reply' || lower.startsWith('reply to') || (lower.includes('reply') && !lower.includes('comment'));
    };
    const isVisible = (el) => {
      if (!el || !el.getBoundingClientRect) return false;
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && (el.offsetParent != null || r.top < 1e6);
    };
    const doClick = (el) => {
      if (!el || !isVisible(el)) return false;
      try {
        const rect = el.getBoundingClientRect();
        const x = rect.left + rect.width / 2, y = rect.top + rect.height / 2;
        const opts = { view: window, bubbles: true, cancelable: true, clientX: x, clientY: y };
        el.dispatchEvent(new PointerEvent('pointerdown', opts));
        el.dispatchEvent(new PointerEvent('pointerup', opts));
        el.dispatchEvent(new MouseEvent('click', opts));
        el.click();
        return true;
      } catch (_) { return false; }
    };
    const tryClick = (el) => {
      if (!el || !isReplyLabel((el.textContent || '').trim())) return false;
      if (doClick(el)) { log('Reply clicked (element:', el.tagName, (el.textContent || '').trim().slice(0, 15) + ')'); return true; }
      const parent = el.closest?.('[role="button"]') || el.parentElement;
      if (parent && parent !== el && doClick(parent)) { log('Reply clicked (parent)'); return true; }
      return false;
    };
    if (!commentRow.querySelector) return false;
    const exactReply = commentRow.querySelector('div[role="button"][tabindex="0"]');
    if (exactReply && (exactReply.textContent || '').trim() === 'Reply' && doClick(exactReply)) {
      log('Reply clicked (div[role=button][tabindex=0])');
      return true;
    }
    const replyButtons = commentRow.querySelectorAll?.('[role="button"]') || [];
    for (const el of replyButtons) {
      if (tryClick(el)) return true;
    }
    const spans = commentRow.querySelectorAll?.('span') || [];
    for (const el of spans) {
      if ((el.textContent || '').trim() === 'Reply' && isVisible(el) && tryClick(el)) return true;
    }
    const candidates = commentRow.querySelectorAll?.('span, div, a, [role="link"]') || [];
    for (const el of candidates) {
      if (tryClick(el)) return true;
    }
    const byAria = commentRow.querySelectorAll?.('[aria-label*="Reply"], [aria-label*="reply"]') || [];
    for (const el of byAria) {
      if ((el.getAttribute?.('aria-label') || '').toLowerCase().includes('reply') && doClick(el)) {
        log('Reply clicked (aria-label)');
        return true;
      }
    }
    log('No Reply button found or click failed in comment row');
    return false;
  }

  /** True if this input is the main "Write a comment..." box (posts top-level comments). NEVER use for replies. */
  function isLikelyMainCommentBox(inp) {
    if (!inp) return false;
    const label = (inp.getAttribute('aria-label') || inp.getAttribute('aria-placeholder') || '').toLowerCase();

    // Main boxes usually say "Write a comment..." or "Comment as..."
    // Reply boxes usually say "Write a reply..."
    if (label.includes('reply')) return false; // Definitely not a main box

    const isMain = label.includes('comment') && !label.includes('reply');
    if (isMain) return true;

    // If it's a very large box at the bottom of the article, it's likely the main one
    const article = inp.closest('[role="article"]');
    if (article) {
      const allInputs = article.querySelectorAll('[contenteditable="true"]');
      if (allInputs.length > 1 && inp === allInputs[allInputs.length - 1]) {
        // If it's the last one in the article, it's usually the "Write a comment" box
        return true;
      }
    }
    return false;
  }

  /**
   * Prefer the reply input that belongs to this comment (not the main "Write a comment..." box).
   * NEVER return the main box - that posts top-level comments instead of nested replies.
   */
  function pickReplyInputNotMainBox(inputs, commentRow, root) {
    const hasReplyLabel = (inp) => {
      const l = (inp.getAttribute?.('aria-label') || inp.getAttribute?.('aria-placeholder') || '').toLowerCase();
      return l.includes('reply') || l.includes('write a reply');
    };
    const visible = Array.from(inputs).filter(inp => {
      if (isLikelyMainCommentBox(inp)) return false;
      if (hasReplyLabel(inp)) return true;
      if (inp.closest?.('[aria-hidden="true"]')) return false;
      if (inp.offsetParent) return true;
      const r = inp.getBoundingClientRect?.();
      return r && r.width > 0 && r.height > 0;
    });
    if (visible.length === 0) return null;
    const replyLabel = visible.find(hasReplyLabel);
    if (replyLabel) return replyLabel;
    const cr = commentRow.getBoundingClientRect?.();
    if (!cr && visible.length > 0) return visible[0];
    const commentArticle = commentRow.closest?.('[role="article"]');
    const inSameArticle = (inp) => commentArticle && commentArticle.contains && commentArticle.contains(inp);
    const inArticle = visible.filter(inSameArticle);
    if (inArticle.length > 0) {
      const byDist = inArticle.map(inp => {
        const ir = inp.getBoundingClientRect?.();
        if (!ir) return { inp, dist: Infinity };
        const vert = ir.top - cr.bottom;
        const dist = vert >= 0 ? vert + Math.abs(ir.left - cr.left) * 0.1 : (cr.top - ir.bottom) + 1000;
        return { inp, dist };
      });
      byDist.sort((a, b) => a.dist - b.dist);
      if (byDist[0] && byDist[0].dist < 600) return byDist[0].inp;
    }
    const withDistance = visible.map(inp => {
      const ir = inp.getBoundingClientRect?.();
      if (!ir) return { inp, dist: Infinity };
      const vert = ir.top - cr.bottom;
      const dist = vert >= 0 ? vert + Math.abs(ir.left - cr.left) * 0.1 : (cr.top - ir.bottom) + 1000;
      return { inp, dist };
    });
    withDistance.sort((a, b) => a.dist - b.dist);
    const closest = withDistance[0];
    if (closest && closest.dist < 400) return closest.inp;
    const DOC_POS_FOLLOWING = 4;
    const afterComment = visible.filter(inp => (commentRow.compareDocumentPosition(inp) & DOC_POS_FOLLOWING));
    if (afterComment.length > 0) {
      let best = afterComment[0];
      let bestDist = Infinity;
      for (const inp of afterComment) {
        const ir = inp.getBoundingClientRect?.();
        if (ir) {
          const dist = Math.abs(ir.top - cr.bottom) + Math.abs(ir.left - cr.left) * 0.1;
          if (dist < bestDist) { bestDist = dist; best = inp; }
        }
      }
      if (bestDist < 500) return best;
    }
    return withDistance[0]?.dist < 600 ? withDistance[0].inp : null;
  }

  /** Wait for the reply input. NEVER use the main "Write a comment..." box - it posts top-level comments. */
  async function waitForReplyInput(commentRow, maxWaitMs = 10000, clickedReply = false, commenterName = '') {
    const start = Date.now();
    const root = commentRow.closest?.('[role="article"]') || document;
    const firstName = (commenterName || '').trim().split(/\s+/)[0];
    const DOC_POS_FOLLOWING = 4;
    const tryFind = () => {
      const isWriteReplyBox = (el) => {
        const a = (el.getAttribute?.('aria-label') || '').toLowerCase();
        const p = (el.getAttribute?.('aria-placeholder') || '').toLowerCase();
        return (a.includes('write a reply') || p.includes('write a reply')) && !isLikelyMainCommentBox(el);
      };
      const dialog = document.querySelector?.('[role="dialog"], [aria-modal="true"]');
      const searchRoot = dialog || document;
      const allReplyBoxes = Array.from(searchRoot.querySelectorAll?.('[role="textbox"][contenteditable="true"], [data-lexical-editor="true"][contenteditable="true"]') || []).filter(isWriteReplyBox);
      if (allReplyBoxes.length > 0) {
        const afterRow = allReplyBoxes.filter(el => (commentRow.compareDocumentPosition(el) & DOC_POS_FOLLOWING));
        if (afterRow.length > 0) return afterRow[0];
        const commentArticle = commentRow.closest?.('[role="article"]');
        const inSameArticle = commentArticle ? allReplyBoxes.filter(inp => commentArticle.contains(inp)) : [];
        if (inSameArticle.length > 0) return inSameArticle[0];
        const cr = commentRow.getBoundingClientRect?.();
        if (cr && allReplyBoxes.length > 1) {
          const withDist = allReplyBoxes.map(inp => {
            const r = inp.getBoundingClientRect?.();
            if (!r) return { inp, dist: Infinity };
            const dist = r.top >= cr.bottom ? r.top - cr.bottom + Math.abs(r.left - cr.left) * 0.1 : (cr.top - r.bottom) + 1e4;
            return { inp, dist };
          });
          withDist.sort((a, b) => a.dist - b.dist);
          if (withDist[0] && withDist[0].dist < 800) return withDist[0].inp;
        }
      }
      let walk = commentRow.nextElementSibling;
      for (let i = 0; i < 10 && walk; i++) {
        const ce = walk.querySelector?.('[role="textbox"][contenteditable="true"], [aria-label*="Write a reply"][contenteditable="true"], [aria-placeholder*="Write a reply"][contenteditable="true"], [data-lexical-editor="true"][contenteditable="true"]');
        if (ce && isWriteReplyBox(ce)) return ce;
        const byRole = walk.querySelectorAll?.('[role="textbox"][contenteditable="true"]') || [];
        for (const el of byRole) {
          if (isWriteReplyBox(el)) return el;
        }
        walk = walk.nextElementSibling;
      }
      const replyBoxSelectors = '[aria-label*="Write a reply"], [aria-placeholder*="Write a reply"], [role="textbox"][contenteditable="true"], [data-lexical-editor="true"][contenteditable="true"]';
      walk = commentRow.nextElementSibling;
      for (let i = 0; i < 10 && walk; i++) {
        const ce = walk.querySelector?.(replyBoxSelectors);
        if (ce) {
          const label = (ce.getAttribute?.('aria-label') || ce.getAttribute?.('aria-placeholder') || '').toLowerCase();
          if (label.includes('write a reply') || label.includes('reply')) { if (!isLikelyMainCommentBox(ce)) return ce; }
          if (ce.getAttribute?.('role') === 'textbox' && ce.getAttribute?.('contenteditable') === 'true' && !isLikelyMainCommentBox(ce)) return ce;
        }
        walk = walk.nextElementSibling;
      }
      const searchRoots = [document];
      if (dialog) searchRoots.unshift(dialog);
      for (const root of searchRoots) {
        const replyEditors = root.querySelectorAll?.('[aria-label*="Write a reply"], [aria-placeholder*="Write a reply"], [aria-label*="reply"][contenteditable="true"], [role="textbox"][contenteditable="true"]') || [];
        for (const inp of replyEditors) {
          if (!isLikelyMainCommentBox(inp)) return inp;
        }
      }
      if (firstName) {
        let el = commentRow;
        for (let level = 0; level < 3 && el; level++) {
          let sib = el.nextElementSibling;
          for (let i = 0; i < 8 && sib; i++) {
            const ce = sib.querySelector?.('[contenteditable="true"], [data-lexical-editor="true"]');
            if (ce && !isLikelyMainCommentBox(ce)) {
              if ((ce.textContent || '').includes(firstName)) return ce;
              const label = (ce.getAttribute?.('aria-label') || ce.getAttribute?.('aria-placeholder') || '').toLowerCase();
              if (label.includes('reply')) return ce;
            }
            sib = sib.nextElementSibling;
          }
          el = el.parentElement;
        }
      }
      const byAria = document.querySelectorAll('[aria-label*="Write a reply"], [aria-placeholder*="Write a reply"], [aria-label*="Write a reply"], [aria-label*="reply"][contenteditable="true"], [contenteditable="true"][aria-label*="reply"], [contenteditable="true"][aria-placeholder*="reply"]');
      for (const inp of byAria) {
        if (isLikelyMainCommentBox(inp)) continue;
        const label = (inp.getAttribute?.('aria-label') || inp.getAttribute?.('aria-placeholder') || '').toLowerCase();
        const definiteReplyBox = label.includes('write a reply') || label.includes('reply');
        if (definiteReplyBox && !label.includes('write a comment')) return inp;
        if (inp.closest?.('[aria-hidden="true"]') === null) return inp;
      }
      let el = commentRow.nextElementSibling;
      for (let i = 0; i < 5 && el; i++) {
        const inp = el.querySelector?.('[aria-label*="Reply"][contenteditable="true"], [aria-label*="reply"][contenteditable="true"], [aria-placeholder*="Reply"][contenteditable="true"], [aria-placeholder*="reply"][contenteditable="true"]');
        if (inp && !isLikelyMainCommentBox(inp)) return inp;
        el = el.nextElementSibling;
      }
      el = commentRow.parentElement;
      for (let i = 0; i < 5 && el; i++) {
        const candidates = el.querySelectorAll?.('[contenteditable="true"]') || [];
        for (const inp of candidates) {
          const L = (inp.getAttribute?.('aria-label') || inp.getAttribute?.('aria-placeholder') || '').toLowerCase();
          if ((L.includes('reply') || L.includes('write a reply')) && !isLikelyMainCommentBox(inp)) return inp;
        }
        el = el.parentElement;
      }
      // Prefer any contenteditable inside the comment's article that appears after the comment row (inline reply box)
      const commentArticle = commentRow.closest?.('[role="article"]');
      if (commentArticle) {
        let walk = commentRow.nextElementSibling;
        for (let i = 0; i < 8 && walk; i++) {
          const ce = walk.querySelector?.('[contenteditable="true"], [data-lexical-editor="true"]');
          if (ce && commentArticle.contains(ce)) {
            return ce;
          }
          walk = walk.nextElementSibling;
        }
      }
      const all = document.querySelectorAll('[contenteditable="true"], [data-lexical-editor="true"]');
      return pickReplyInputNotMainBox(all, commentRow, root);
    };
    const waitForMutation = () => new Promise((resolve) => {
      const timer = setTimeout(() => { observer.disconnect(); resolve(null); }, maxWaitMs);
      const observer = new MutationObserver(() => {
        const found = tryFind();
        if (found) { clearTimeout(timer); observer.disconnect(); resolve(found); }
      });
      observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['aria-label', 'aria-placeholder', 'contenteditable'] });
    });
    // Right after Reply click: only use the reply box that is under THIS comment (avoid replying to same thread)
    if (clickedReply) {
      const inReplyAreaUnderComment = (el) => {
        if (!el || !commentRow) return false;
        let sib = commentRow.nextElementSibling;
        for (let i = 0; i < 8 && sib; i++) {
          if (sib.contains(el)) return true;
          sib = sib.nextElementSibling;
        }
        return false;
      };
      for (let i = 0; i < 12; i++) {
        await sleep(150);
        const ae = document.activeElement;
        const ce = ae?.getAttribute?.('contenteditable') === 'true' ? ae : ae?.querySelector?.('[contenteditable="true"]');
        if (ce && ce.isConnected && !isLikelyMainCommentBox(ce) && inReplyAreaUnderComment(ce)) {
          log('Reply input: using reply box under this comment');
          return ce;
        }
      }
    }
    await sleep(400);
    let chosen = tryFind();
    if (chosen) { log('Reply input: found'); return chosen; }
    const activeEl = document.activeElement;
    const activeInThisComment = activeEl && commentRow && (() => { let s = commentRow.nextElementSibling; for (let i = 0; i < 8 && s; i++) { if (s.contains(activeEl)) return true; s = s.nextElementSibling; } return false; })();
    if (activeEl && activeEl.getAttribute?.('contenteditable') === 'true' && !isLikelyMainCommentBox(activeEl) && activeInThisComment) {
      const al = (activeEl.getAttribute?.('aria-label') || activeEl.getAttribute?.('aria-placeholder') || '').toLowerCase();
      if (al.includes('reply') || al.includes('write a reply') || (firstName && (activeEl.textContent || '').includes(firstName))) {
        log('Reply input: using focused box under this comment'); return activeEl;
      }
    }
    chosen = await Promise.race([
      waitForMutation(),
      (async () => { for (let i = 0; i < 48; i++) { await sleep(250); const f = tryFind(); if (f) return f; } return null; })()
    ]);
    if (chosen) { log('Reply input: found (mutation/poll)'); return chosen; }
    const active = document.activeElement;
    const activeInThisComment2 = active && commentRow && (() => { let s = commentRow.nextElementSibling; for (let i = 0; i < 8 && s; i++) { if (s.contains(active)) return true; s = s.nextElementSibling; } return false; })();
    if (active && !isLikelyMainCommentBox(active) && activeInThisComment2) {
      const ce = active.getAttribute?.('contenteditable') === 'true' ? active : active.querySelector?.('[contenteditable="true"]');
      if (ce && !isLikelyMainCommentBox(ce)) {
        const hasReplyOrName = (ce.getAttribute?.('aria-label') || '').toLowerCase().includes('reply') || (firstName && (ce.textContent || '').includes(firstName));
        if (hasReplyOrName) { log('Reply input: using focused element under this comment'); return ce; }
      }
    }
    chosen = tryFind();
    if (chosen) return chosen;
    const allCe = document.querySelectorAll('[contenteditable="true"], [data-lexical-editor="true"]');
    const writeReplyBox = Array.from(allCe).find(el => {
      const l = (el.getAttribute?.('aria-label') || el.getAttribute?.('aria-placeholder') || '').toLowerCase();
      return l.includes('write a reply') && !isLikelyMainCommentBox(el);
    });
    if (writeReplyBox) {
      log('Reply input: found "Write a reply…" box (last-resort from', allCe.length, 'contenteditables)');
      return writeReplyBox;
    }
    const labels = Array.from(allCe).slice(0, 5).map(el => (el.getAttribute?.('aria-label') || el.getAttribute?.('aria-placeholder') || 'no-label').substring(0, 50));
    log('Reply input: none found (main box excluded). contenteditables:', allCe.length, 'sample labels:', labels);

    // Last resort: Check if any contenteditable contains the name (mention/tag)
    if (firstName && allCe.length >= 2) {
      for (const ce of allCe) {
        const text = (ce.textContent || ce.innerText || '').trim();
        // REMOVED text.includes('@') requirement as Facebook uses entity-spans without @
        if (text.includes(firstName) && !isLikelyMainCommentBox(ce)) {
          log('Reply input: found box containing name "' + firstName + '"');
          return ce;
        }
      }
    }

    if (clickedReply && allCe.length === 1) {
      log('Reply input: using single composer in modal (will submit with Enter to preserve reply)');
      return { element: allCe[0], submitWithEnter: true };
    }

    // Final fallback: if we clicked Reply and there are 2 boxes, use the first non-main box
    if (clickedReply && allCe.length === 2) {
      const nonMainBoxes = Array.from(allCe).filter(ce => !isLikelyMainCommentBox(ce));
      if (nonMainBoxes.length > 0) {
        log('Reply input: using first non-main box (clicked Reply, 2 boxes found)');
        return nonMainBoxes[0];
      }
    }

    return null;
  }

  /** Check if the editable element contains our text (or any substantial content). */
  function elementHasText(element, text) {
    if (!element) return false;
    const raw = (element.innerText || element.textContent || '').trim();
    const sample = (text || '').slice(0, 30).trim();
    return raw.length >= 5 && (sample.length === 0 || raw.includes(sample) || raw.length >= text?.length);
  }

  /**
   * Enhanced Lexical-style insert: Carefully appends text after tags.
   */
  async function insertReplyTextLexicalStyle(element, text) {
    if (!element || !text) return false;
    try {
      element.focus();
      await sleep(100);

      // Move cursor to the absolute end of the message (after the name tag)
      const sel = window.getSelection();
      sel.removeAllRanges();
      const range = document.createRange();
      range.selectNodeContents(element);
      range.collapse(false);
      sel.addRange(range);

      // Method 1: execCommand with a leading space to break out of the tag entity
      document.execCommand('insertText', false, ' ' + text);
      element.dispatchEvent(new InputEvent('input', { bubbles: true }));

      // Verification
      await sleep(200);
      let currentText = (element.innerText || element.textContent || '').toLowerCase();
      if (currentText.includes(text.toLowerCase())) {
        log('Insert OK: Text verified in box');
        return true;
      }

      // Method 2: Fallback using beforeinput event (more modern)
      log('Insert Warning: Method 1 failed, trying Method 2...');
      element.dispatchEvent(new InputEvent('beforeinput', {
        inputType: 'insertText',
        data: ' ' + text,
        bubbles: true,
        cancelable: true
      }));

      // Final hard-append if still empty (forceful but effective)
      await sleep(200);
      currentText = (element.innerText || element.textContent || '').toLowerCase();
      if (!currentText.includes(text.toLowerCase())) {
        const p = element.querySelector('p') || element;
        const textNode = document.createTextNode(' ' + text);
        p.appendChild(textNode);
        element.dispatchEvent(new InputEvent('input', { bubbles: true }));
      }

      return true;
    } catch (e) {
      log('Insert Error:', e);
      return false;
    }
  }

  /**
   * Insert text into Facebook comment/reply box. Uses Lexical-style path first for "Write a reply…" boxes.
   * When preserveReplyContext is true (single composer in modal), avoid scroll/click so Facebook keeps "reply to X" state.
   */
  async function insertReplyText(element, text, preserveReplyContext = false) {
    if (!element || !text) return false;
    const isWriteReplyBox = (element.getAttribute?.('aria-label') || element.getAttribute?.('aria-placeholder') || '').toLowerCase().includes('write a reply');
    if (isWriteReplyBox) {
      const ok = insertReplyTextLexicalStyle(element, text);
      await sleep(200);
      if (elementHasText(element, text)) { log('Insert OK (Lexical-style)'); return true; }
    }
    if (!preserveReplyContext) {
      element.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
      await sleep(200);
      element.focus();
      element.click();
      await sleep(200);
    } else {
      element.focus();
      await sleep(100);
    }

    const tryRealClipboardPaste = async () => {
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          await navigator.clipboard.writeText(text);
          await sleep(50);
          element.focus();
          element.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true }));
          return true;
        }
      } catch (_) { }
      return false;
    };

    const trySyntheticPaste = () => {
      try {
        const dt = new DataTransfer();
        dt.setData('text/plain', text);
        element.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: dt }));
      } catch (_) { }
    };

    const tryBeforeInput = () => {
      try {
        element.dispatchEvent(new InputEvent('beforeinput', { inputType: 'insertText', data: text, bubbles: true }));
        element.dispatchEvent(new InputEvent('input', { inputType: 'insertText', data: text, bubbles: true }));
      } catch (_) { }
    };

    const tryExecCommand = () => {
      for (const char of text.split('')) {
        document.execCommand('insertText', false, char);
      }
    };

    await tryRealClipboardPaste();
    await sleep(300);
    if (elementHasText(element, text)) { log('Insert OK (clipboard paste)'); await sleep(150); return true; }

    trySyntheticPaste();
    await sleep(250);
    if (elementHasText(element, text)) { log('Insert OK (synthetic paste)'); await sleep(150); return true; }

    tryBeforeInput();
    await sleep(200);
    if (elementHasText(element, text)) { log('Insert OK (beforeinput)'); await sleep(150); return true; }

    tryExecCommand();
    await sleep(250);
    if (elementHasText(element, text)) { log('Insert OK (execCommand)'); await sleep(150); return true; }

    tryExecCommand();
    await sleep(300);
    log('Insert attempted (may or may not have worked)');
    return true;
  }

  /** Submit reply: find and click the Send/Comment button in the same composer as this input. */
  function submitReplyWithEnter(element) {
    if (!element) return false;
    element.focus?.();
    element.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, bubbles: true }));
    element.dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter', code: 'Enter', keyCode: 13, bubbles: true }));
    log('Submit: sent Enter on composer (preserve reply context)');
    return true;
  }

  /** Submit reply: find and click the Send/Comment button (not the "Reply" link). Same container as input. */
  /**
   * Submit reply: find and click the Send/Comment button. 
   * RELIABILITY: Tries Enter key FIRST, then clicks visible buttons.
   */
  async function submitReply(element) {
    if (!element) return false;
    function btnText(el) { return (el.textContent || '').trim(); }
    function isSubmitButton(b) {
      const l = (b.getAttribute('aria-label') || '').toLowerCase();
      const t = btnText(b).toLowerCase();
      if (!b.offsetParent && b.getBoundingClientRect?.().width < 1) return false;
      if (l.includes('action') || l.includes('menu') || l.includes('notification') || l.includes('reply to') || l.includes('liked') || l.includes('emoji')) return false;
      return (l === 'send' || l === 'post' || l === 'comment' || t === 'post' || t === 'send' || (l.length > 0 && l.length < 25 && (l.includes('comment') || l.includes('send') || l.includes('post'))));
    }
    try {
      element.focus();
      await sleep(100);

      log('Submit: Sending Enter key event');
      const enterOpts = { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true };
      element.dispatchEvent(new KeyboardEvent('keydown', enterOpts));
      element.dispatchEvent(new KeyboardEvent('keypress', enterOpts));
      element.dispatchEvent(new KeyboardEvent('keyup', enterOpts));

      await sleep(1200);

      let txt = (element.innerText || element.textContent || '').trim();
      if (txt === '' || !element.isConnected) {
        log('Submit: Box empty/gone - Enter success!');
        return true;
      }

      log('Submit: Enter did not clear box, trying Ctrl+Enter and button click');
      element.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, ctrlKey: true, bubbles: true }));
      element.dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter', code: 'Enter', keyCode: 13, ctrlKey: true, bubbles: true }));
      await sleep(800);

      txt = (element.innerText || element.textContent || '').trim();
      if (txt === '' || !element.isConnected) { log('Submit: Ctrl+Enter success'); return true; }

      let composer = element;
      for (let i = 0; i < 8 && composer; i++) {
        const buttons = Array.from(composer.querySelectorAll('[role="button"], div[aria-label], span[aria-label]')).filter(isSubmitButton);
        const sendBtn = buttons.find(b => !b.querySelector('i[class*="emoji"]') && !(b.getAttribute('aria-label') || '').toLowerCase().includes('emoji'));
        if (sendBtn) {
          log('Submit: clicking Send/Post button in composer');
          sendBtn.click();
          await sleep(800);
          return true;
        }
        composer = composer.parentElement;
      }

      const container = element.closest('[role="article"]') || element.closest('[role="dialog"]') || document;
      const buttons = Array.from(container.querySelectorAll('[role="button"], div[aria-label]')).filter(isSubmitButton);
      for (const btn of buttons) {
        if (btn.querySelector('i[class*="emoji"]') || (btn.getAttribute('aria-label') || '').includes('emoji')) continue;
        const rect = btn.getBoundingClientRect?.();
        if (rect && rect.width > 0 && rect.height > 0) {
          log('Submit: clicking backup button ("' + (btn.getAttribute('aria-label') || btn.textContent) + '")');
          btn.click();
          await sleep(600);
          break;
        }
      }

      return true;
    } catch (e) {
      log('Submit Exception:', e);
      return false;
    }
  }

  /**
   * Combined: Insert text, then trigger submission.
   * IMPROVED: Added humanized delays between focus, type, and submit.
   */
  async function typeAndSubmit(element, text) {
    if (!element || !text) return false;

    try {
      // 1. Human hesitation before clicking/focusing
      await sleep(randomBetween(500, 1500));
      element.focus();
      await sleep(randomBetween(800, 1500));

      // 2. Insert text
      const ok = await insertReplyText(element, text);
      if (!ok) {
        log('typeAndSubmit: insert failed');
        return false;
      }

      // 3. Human "reading over" delay before hitting send
      await sleep(randomBetween(1500, 3000));

      // 4. Force submit
      const submitted = await submitReply(element);

      // 5. Final cooling wait to let DOM update
      await sleep(randomBetween(2000, 4000));
      return submitted;
    } catch (e) {
      log('typeAndSubmit error:', e);
      return false;
    }
  }

  /** Find a fresh DOM element for a comment when the stored reference is stale (e.g. after DOM re-render).
   * Excludes blocks inside already-replied articles so we never target the wrong comment. */
  function findCommentElementByText(comment, root) {
    const raw = comment._raw || comment;
    const text = (raw?.text || comment.text || '').trim().slice(0, 100);
    if (!text || text.length < 3) return null;
    const searchRoot = root || document.body;
    const blocks = searchRoot.querySelectorAll?.('div[dir="auto"], span[dir="auto"]') || [];
    const exactMatches = [];
    const partialMatches = [];
    for (const el of blocks) {
      if (el.closest?.('[data-ppp-replied="1"]')) continue;
      const row = el.closest?.('[role="article"], [role="listitem"]');
      if (!row || !(row.textContent || '').includes('Reply') || !(row.textContent || '').includes('Like')) continue;
      const t = (el.textContent || '').trim();
      if (t.length < 3 || t.length > 300) continue;
      if (t === text || (t === text.slice(0, t.length)) || (text.startsWith(t) && t.length >= 10)) {
        exactMatches.push(el);
      } else if (t.startsWith(text) || text.startsWith(t) || t.includes(text.slice(0, 30))) {
        partialMatches.push(el);
      }
    }
    if (exactMatches.length > 0) return exactMatches[0];
    if (partialMatches.length > 0) return partialMatches[0];
    return null;
  }

  async function replyToComment(comment, replyText, postElement) {
    const postRoot = postElement?.closest?.('[role="article"]') || document.querySelector('[role="article"]') || document.body;
    const inDialog = postRoot && (postRoot.closest?.('[role="dialog"], [aria-modal="true"]') || document.querySelector?.('[role="dialog"], [aria-modal="true"]'));
    let commentEl = comment.element || comment._raw?.element;
    if (inDialog) {
      const byText = findCommentElementByText(comment, postRoot) || findCommentElementByText(comment, document.body);
      if (byText) commentEl = byText;
    }
    if (!commentEl || !document.contains(commentEl)) {
      commentEl = findCommentElementByText(comment, postRoot) || findCommentElementByText(comment, document.body);
      if (commentEl && comment._raw) comment._raw.element = commentEl;
      if (comment && !comment._raw) comment.element = commentEl;
    }
    log('replyToComment:', (comment.text || '').slice(0, 40) + '...', 'element:', !!commentEl, 'inDoc:', !!(commentEl && document.contains(commentEl)));
    if (!commentEl || !document.contains(commentEl)) {
      log('No comment element (stale or not found), skipping to avoid wrong reply target');
      return false;
    }
    const postAuthor = Engine ? Engine.extractPostAuthor(postElement, {}) : null;
    const ownName = postAuthor?.userName || null;
    if (Engine && Engine.hasExistingReplies && Engine.hasExistingReplies(commentEl, ownName)) {
      log('Comment already has reply – skipping, moving to next');
      return true;
    }
    commentEl.scrollIntoView && commentEl.scrollIntoView({ block: 'center', behavior: 'instant' });
    await sleep(300);
    const commentRow = findCommentRow(commentEl);
    if (!commentRow || !commentRow.contains?.(commentEl)) {
      log('findCommentRow did not contain comment element – row may be wrong');
    }
    let clicked = await findAndClickReply(commentRow);

    // Strict Scoping: Do NOT search document or 'article' broadly.
    // Only search specifically within the commentRow context if findAndClickReply failed.
    if (!clicked && commentRow) {
      // 1. Try finding 'Reply' by text content directly in row
      const buttons = Array.from(commentRow.querySelectorAll('[role="button"]'))
        .filter(b => (b.textContent || '').trim().toLowerCase() === 'reply');

      if (buttons.length > 0) {
        // Click the last one found in the row (often the most nested/relevant action bar)
        const best = buttons[buttons.length - 1];
        best.scrollIntoView({ block: 'center', behavior: 'instant' });
        await sleep(200);
        best.click();
        clicked = true;
        log('Reply clicked (strict row search)');
      }
    }
    log('Clicked Reply:', clicked);
    if (!clicked) {
      log('Could not click Reply – skipping to avoid wrong target');
      return false;
    }
    // Mark as replied immediately so re-scans never pick this comment again
    const commentArticle = commentRow.closest?.('[role="article"], [role="listitem"]');
    if (commentArticle && commentArticle.setAttribute) commentArticle.setAttribute('data-ppp-replied', '1');
    await sleep(2800);
    const inputResult = await waitForReplyInput(commentRow, 15000, clicked, comment.userName);
    const input = inputResult && (typeof inputResult === 'object' && inputResult.element !== undefined) ? inputResult.element : inputResult;
    const submitWithEnter = inputResult && typeof inputResult === 'object' && inputResult.submitWithEnter === true;
    log('Reply input found:', !!input, submitWithEnter ? '(submit with Enter)' : '');
    if (!input) {
      log('No reply input (main box excluded) – skipping to avoid top-level comment');
      return false;
    }
    const ok = await typeAndSubmit(input, replyText, submitWithEnter);
    log('typeAndSubmit result:', ok);
    return ok;
  }

  /** Build reply text with tagging and {first_name} substitution (3.1 insert text & tagging). */
  function buildReplyText(template, userName, tagUser) {
    return CRA ? CRA.buildReplyTextWithTag(template, userName, tagUser) : fallbackBuildReplyText(template, userName, tagUser);
  }
  function fallbackBuildReplyText(template, userName, tagUser) {
    const name = (userName || 'User').trim();
    let text = (template || '').replace(/\{first_name\}/gi, name.split(/\s+/)[0] || name);
    if (tagUser && name) text = `@${name} ${text}`.trim();
    return text;
  }

  // ============ MESSAGE SEGMENT/GROUP RANDOMIZATION ============
  /** Build DM text from message group. Replaces {first_name}, {last_name}, {link}. link is optional (CTA/post URL). */
  function buildDmFromGroup(group, segments, firstName, lastName, link) {
    if (!group) return '';
    const last = lastName || firstName || 'there';
    const ctaLink = (link != null && link !== '') ? String(link) : '';
    const applyVars = (t) => (t || '')
      .replace(/\{First Name\}/gi, firstName || 'there')
      .replace(/\{Last Name\}/gi, last)
      .replace(/\{first_name\}/gi, firstName || 'there')
      .replace(/\{last_name\}/gi, last)
      .replace(/\{link\}/gi, ctaLink);
    if (group.content != null && group.content !== '') {
      let text = applyVars(group.content);
      const segmentRegex = /\[Segment:\s*([^\]]+)\]/g;
      text = text.replace(segmentRegex, (_, nameOrId) => {
        const seg = segments.find(s => s.name === nameOrId || s.id === nameOrId);
        if (seg && seg.variations?.length) {
          const pick = seg.variations[randomBetween(0, seg.variations.length - 1)];
          return applyVars(pick);
        }
        return nameOrId;
      });
      return text;
    }
    if (!group.segmentIds) return '';
    const parts = [];
    for (const segId of group.segmentIds) {
      const seg = segments.find(s => s.id === segId);
      if (seg && seg.variations?.length) {
        const pick = seg.variations[randomBetween(0, seg.variations.length - 1)];
        parts.push(applyVars(pick));
      }
    }
    return parts.join(' ');
  }

  // ============ MAIN AUTOMATION LOOP ============
  async function processPostAutomation(config, postElement) {
    const postId = config.id;
    log('processPostAutomation started, postId:', postId);
    const state = await sendToBackground('CONTENT_GET_ALL_CONFIGS')
      .then(d => d.active?.[postId]?.state);
    if (state === 'paused' || state === 'stopped') { log('State paused/stopped, exiting'); return; }

    const processed = new Set(config.processedCommentIds || []);
    if (processed.size === 0) log('No comments marked as processed – will attempt replies for all matching comments.');
    const comments = await getCommentsForPost(postElement, {
      processedCommentIds: processed,
      postUrl: config.postUrl || config.permalink || extractPostUrl(postElement),
    });
    log('Comments found:', comments.length);
    if (comments.length === 0) {
      const totalInDom = await getCommentsForPost(postElement, { processedCommentIds: new Set() });
      if (totalInDom.length > 0) {
        log('All', totalInDom.length, 'comment(s) on this post were already replied to. Click the Reset button on this post in the extension popup to run again on all comments.');
      } else {
        log('No comments in DOM. Scroll the comment section to load all comments, then try again.');
      }
    }
    comments.forEach((c, i) => log('  comment', i + 1, ':', (c.text || '').slice(0, 60)));
    const getCommentKey = (c) => (Engine && c.id) ? c.id : `${c.userId}-${(c.text || '').slice(0, 30)}`;
    const keywords = CRA ? CRA.parseKeywords(config.keywords) : (config.keywords || '').split(',').map(k => k.trim()).filter(Boolean);
    log('Keywords:', keywords);
    const minDelay = (config.minDelaySeconds || 60) * 1000;
    const randomDelay = (config.randomDelaySeconds || 30) * 1000;
    const pauseAfter = config.pauseAfterReplies || 0;
    const cooldownMs = (config.cooldownMinutes || 5) * 60 * 1000;
    const engagementAware = config.engagementAware !== false;

    let repliesSent = config.repliesSent || 0;
    let batchCount = 0;
    let consecutiveNoInputFailures = 0;
    const maxConsecutiveNoInput = 3;

    for (const comment of comments) {
      let stateNow;
      try {
        const d = await sendToBackground('CONTENT_GET_ALL_CONFIGS');
        stateNow = d?.active?.[postId]?.state;
      } catch (e) {
        if (e?.message === 'Extension context invalidated' || (e?.message && e.message.includes('Extension context invalidated'))) {
          log('Extension reloaded – stopping automation');
          break;
        }
        throw e;
      }
      if (stateNow === 'paused' || stateNow === 'stopped') break;

      const commentKey = getCommentKey(comment);
      if (CRA ? CRA.isAlreadyProcessed(commentKey, processed) : processed.has(commentKey)) {
        log('Skip (already processed):', (comment.text || '').slice(0, 30));
        continue;
      }

      const replyType = CRA
        ? CRA.getReplyType(comment.text, config.keywords, config.fallbackEnabled !== false)
        : (matchesKeyword(comment.text, keywords) ? 'main' : (config.fallbackEnabled ? 'fallback' : 'skip'));
      log('Comment:', (comment.text || '').slice(0, 40), 'replyType:', replyType);
      if (replyType === 'skip') continue;

      const template = CRA ? CRA.pickReplyTemplate(replyType, config) : (replyType === 'main'
        ? pickOne(config.replyTemplates || ['Sending you a DM with more info!'])
        : pickOne(config.fallbackTemplates || ['Please use the keyword to get the link.']));
      log('Template (' + replyType + '):', (template || '').slice(0, 60));
      const replyText = buildReplyText(template, comment.userName, config.tagUser !== false);
      const useMain = replyType === 'main';

      if (engagementAware) {
        lastEngagementTime = Date.now();
      }

      log('Attempting reply for:', (comment.text || '').slice(0, 30));
      const success = await replyToComment(comment, replyText, postElement);
      log('Reply success:', success);
      if (success) {
        consecutiveNoInputFailures = 0;
        processed.add(commentKey);
        repliesSent++;
        /* Prevent repeat fallback spam: every replied comment (main or fallback) is in processedCommentIds so we never reply twice. */
        batchCount++;
        try {
          await sendToBackground('CONTENT_REPORT_STATUS', {
            postId,
            status: {
              repliesSent,
              processedCount: processed.size,
              processedCommentIds: [...processed],
            },
          });
        } catch (_) { }

        if (config.sendDm !== false && useMain) {
          let dmText = config.dmMessage || 'Here is the link you requested!';
          if (config.messageGroupId) {
            const allSegments = await sendToBackground('GET_MESSAGE_SEGMENTS');
            const allGroups = await sendToBackground('GET_MESSAGE_GROUPS');
            const grp = (allGroups || []).find(g => g.id === config.messageGroupId);
            if (grp) {
              const nameParts = (comment.userName || '').trim().split(/\s+/);
              dmText = buildDmFromGroup(grp, allSegments || [], nameParts[0] || 'there', nameParts.slice(1).join(' ') || nameParts[0]);
            }
          }
          if (comment.userLink) {
            await sendToBackground('SEND_MESSENGER_DM', {
              userProfileUrl: comment.userLink,
              messageText: dmText,
            });
          }
        }
      } else {
        consecutiveNoInputFailures++;
        if (consecutiveNoInputFailures >= maxConsecutiveNoInput) {
          log('Reply input not found', maxConsecutiveNoInput, 'times in a row – stopping to avoid endless loop');
          break;
        }
      }

      if (pauseAfter > 0 && batchCount >= pauseAfter) {
        await sleep(cooldownMs);
        batchCount = 0;
      }

      const delay = minDelay + randomBetween(0, randomDelay);
      if (engagementAware && lastEngagementTime) {
        const elapsed = Date.now() - lastEngagementTime;
        if (elapsed < delay) await sleep(delay - elapsed);
      } else {
        await sleep(delay);
      }
    }

    try {
      await sendToBackground('CONTENT_REPORT_STATUS', {
        postId,
        status: {
          repliesSent,
          processedCount: processed.size,
          processedCommentIds: [...processed],
        },
      });
    } catch (_) { }
  }

  function isContextInvalidatedError(e) {
    const msg = e?.message || String(e);
    return msg.includes('Extension context invalidated');
  }

  // ============ QUEUE PROCESSOR ============
  async function runQueue() {
    if (isProcessing) return;
    isProcessing = true;

    try {
      while (automationQueue.length > 0) {
        const { config, postElement } = automationQueue.shift();
        if (!postElement || !document.contains(postElement)) continue;

        try {
          await processPostAutomation(config, postElement);
        } catch (err) {
          if (isContextInvalidatedError(err)) {
            log('Extension context invalidated – stopping automation');
            automationQueue.length = 0;
            break;
          }
          console.error('[Automate Commentor]', err);
        }
      }
    } finally {
      isProcessing = false;
      if (automationQueue.length === 0) removeTabInUseOverlay();
    }
  }

  // ============ TAB-IN-USE OVERLAY (pinned tab) — title and description only ============
  function escapeOverlay(s) {
    if (s == null) return '';
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function showTabInUseOverlay(postName, postDescription) {
    removeTabInUseOverlay();
    const overlay = document.createElement('div');
    overlay.id = 'ac-tab-overlay';
    overlay.className = 'ac-tab-overlay';
    let iconUrl = '';
    try { if (isExtensionContextValid() && chrome.runtime.getURL) iconUrl = chrome.runtime.getURL('icon.png'); } catch (_) { }
    const title = escapeOverlay((postName || 'Post').slice(0, 80));
    const desc = escapeOverlay((postDescription || '').slice(0, 120));
    overlay.innerHTML = `
      <div class="ac-tab-overlay-box">
        <div class="ac-tab-overlay-logo">
          <img src="${iconUrl}" alt="Automate Commentor" width="56" height="56">
        </div>
        <p class="ac-tab-overlay-msg1">Automate Commentor is currently using this tab.</p>
        <p class="ac-tab-overlay-msg2">Title: <u>${title}</u></p>
        ${desc ? `<p class="ac-tab-overlay-desc">Description: ${desc}</p>` : ''}
        <p class="ac-tab-overlay-warn">Please don't close this tab.</p>
      </div>
    `;
    document.body.appendChild(overlay);
  }

  function removeTabInUseOverlay() {
    const el = document.getElementById('ac-tab-overlay');
    if (el && el.parentNode) el.parentNode.removeChild(el);
  }

  // ============ START/Pause/Stop HANDLERS ============
  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    const reply = (data) => { try { if (typeof sendResponse === 'function') sendResponse(data); } catch (_) { } };
    const handle = async () => {
      if (msg.type === 'START_AUTOMATION') {
        log('START_AUTOMATION received, current URL:', (typeof location !== 'undefined' && location.href) ? location.href.slice(0, 80) : 'n/a');
        try {
          const { postId, config, postName, postDescription, expectedPostUrl } = msg;
          if (!config) {
            reply({ ok: false, error: 'No configuration provided.' });
            return;
          }
          // Validate config before Start: at least one reply (main or fallback)
          const mainReplies = Array.isArray(config.replyTemplates) ? config.replyTemplates : (typeof config.replyTemplates === 'string' ? config.replyTemplates.split('\n').map(s => s.trim()).filter(Boolean) : []);
          const fallbackReplies = Array.isArray(config.fallbackTemplates) ? config.fallbackTemplates : (typeof config.fallbackTemplates === 'string' ? config.fallbackTemplates.split('\n').map(s => s.trim()).filter(Boolean) : []);
          if (mainReplies.length === 0 && fallbackReplies.length === 0) {
            reply({ ok: false, error: 'Add at least one reply message (main or fallback) in the extension before starting.' });
            return;
          }
          const currentUrl = (typeof location !== 'undefined' && location.href) ? location.href : '';
          const currentIsPostPage = /permalink|story_fbid|story_fbid=|posts\/\d+|\/posts\/|pfbid|fbid=|groups\/\d+\/permalink|groups\/\d+\/posts|share\/p\/|\/reel\/|\/videos\/|\/watch|\/photo\b/i.test(currentUrl) && !/^https?:\/\/(www\.)?facebook\.com\/?(\?.*)?$/i.test(currentUrl.replace(/#.*/, ''));
          if (expectedPostUrl && currentUrl && currentIsPostPage) {
            const expectedNorm = expectedPostUrl.replace(/^https?:\/\//i, '').replace(/#.*/, '').split('?')[0];
            const currentNorm = currentUrl.replace(/^https?:\/\//i, '').replace(/#.*/, '').split('?')[0];
            const expectedTail = (expectedPostUrl.split('?')[0] || '').slice(-50);
            if (expectedNorm !== currentNorm && !currentNorm.includes(expectedTail) && !currentUrl.includes(expectedTail)) {
              log('START_AUTOMATION: URL mismatch. Expected:', expectedPostUrl.slice(0, 60), '| Current:', currentUrl.slice(0, 60));
              reply({ ok: false, error: 'This tab is a different post. Set "Post URL" to the exact link for this automation, then click Start again.' });
              return;
            }
          }
          const dialog = document.querySelector('[role="dialog"], [aria-modal="true"]');
          const root = dialog || document;
          const posts = queryAllElements(SELECTORS.post, root);
          let targetPost = null;
          const urlToMatch = (expectedPostUrl || currentUrl || '').trim();
          const storyFromUrl = (u) => (u.match(/story_fbid=([^&]+)/i) || u.match(/pfbid=([^&]+)/i) || [])[1];
          const idFromUrl = (u) => (u.match(/[?&]id=(\d+)/i) || [])[1];
          const wantStory = storyFromUrl(urlToMatch);
          const wantId = idFromUrl(urlToMatch);
          function articleMatchesCurrentUrl(article) {
            if (!article || !urlToMatch) return false;
            const links = article.querySelectorAll('a[href*="facebook.com"]');
            for (const a of links) {
              const h = (a.href || '').trim();
              if (h.includes('permalink') || h.includes('story_fbid') || h.includes('pfbid')) {
                if (wantStory && storyFromUrl(h) === wantStory) return true;
                if (wantId && idFromUrl(h) === wantId) return true;
              }
            }
            return false;
          }
          for (const p of posts) {
            if (getBoundPostId(p) === postId || extractPostId(p) === postId) {
              targetPost = p;
              break;
            }
          }
          if (!targetPost && urlToMatch && posts.length > 1) {
            const byUrl = posts.find(articleMatchesCurrentUrl);
            if (byUrl) { targetPost = byUrl; log('Using post that matches current page URL.'); }
          }
          if (!targetPost) {
            targetPost = root.querySelector(`[data-ac-post-id="${postId}"]`) ||
              root.querySelector(`[data-ppp-post-id="${postId}"]`);
            if (!targetPost && posts.length > 0) {
              if (posts.length === 1) {
                targetPost = posts[0];
              } else if (urlToMatch && (targetPost = posts.find(articleMatchesCurrentUrl))) {
                log('Using post that matches current page URL.');
              } else {
                targetPost = posts[0];
                log('Using first post on this page (postId did not match).');
              }
            }
          }
          if (!targetPost && root !== document) {
            const fallbackPosts = queryAllElements(SELECTORS.post);
            for (const p of fallbackPosts) {
              if (getBoundPostId(p) === postId || extractPostId(p) === postId) {
                targetPost = p;
                break;
              }
            }
            if (!targetPost && urlToMatch && fallbackPosts.length > 1) {
              const byUrl = fallbackPosts.find(articleMatchesCurrentUrl);
              if (byUrl) targetPost = byUrl;
            }
            if (!targetPost && fallbackPosts.length > 0) targetPost = fallbackPosts[0];
          }
          if (!targetPost || !config) {
            if (!currentIsPostPage) {
              reply({ ok: false, error: 'This tab is not your post. Set "Post URL" in the extension to the direct link to the post, then click Start again.' });
            } else {
              reply({ ok: false, error: 'Post not found on page' });
            }
            return;
          }
          log('START_AUTOMATION: post found, starting queue', dialog ? '(post from dialog/modal)' : '');
          showTabInUseOverlay(postName || config.name, postDescription);
          bindPostToAutomation(targetPost, postId, true);

          if (typeof AutomationEngine !== 'undefined') {
            const postElement = targetPost;

            // Expand all comments before scanning
            log('Expanding all comments...');
            await expandAllComments(postElement, { timingConfig: config });

            // Verify comments section exists (Step 4: Tool verifies comments section exists)
            const commentRoot = postElement.closest && (postElement.closest('[role="dialog"], [aria-modal="true"]') || postElement.closest('[role="article"]')) || postElement;
            const hasCommentSection = commentRoot && commentRoot.querySelectorAll && commentRoot.querySelectorAll('[aria-label*="Comment"]').length > 0;
            if (!hasCommentSection) {
              reply({ ok: false, error: 'No comment section found on this post. Open the post so comments are visible, then try Start again.' });
              return;
            }

            // Use stored processedCommentIds so we never re-process comments from previous runs (Step 7)
            const initialProcessed = config.processedCommentIds && Array.isArray(config.processedCommentIds)
              ? new Set(config.processedCommentIds)
              : new Set();
            // expandFirst: false – we already expanded above; avoid re-scrolling and collect from current DOM
            let result = await getCommentsForPost(postElement, {
              processedCommentIds: initialProcessed,
              postUrl: config.postUrl || config.permalink || extractPostUrl(postElement),
              timingConfig: config,
              returnSummary: true,
              expandFirst: false,
            });
            let allComments = result && typeof result.comments !== 'undefined' ? result.comments : (Array.isArray(result) ? result : []);
            const summary = result && result.summary ? result.summary : null;

            log('Scan returned', allComments.length, 'comment(s)' + (summary ? ' (scanned: ' + (summary.totalScanned || 0) + ', eligible: ' + (summary.totalEligible || 0) + ')' : '') + '.');
            if (typeof console !== 'undefined' && console.log) {
              console.log('[Automate Commentor] Scan returned', allComments.length, 'comment(s). Will check keywords → reply (keyword list) or fallback, then DM on keyword match.');
            }

            if (allComments.length === 0 && !(summary && summary.allProcessed) && typeof document !== 'undefined') {
              try {
                const dialog = postElement.closest && postElement.closest('[role="dialog"], [aria-modal="true"]');
                const container = dialog || document.body;
                const inDialog = container.querySelectorAll('[aria-label*="Comment by"]').length;
                const inBody = document.body.querySelectorAll('[aria-label*="Comment by"]').length;
                if (inDialog >= 1 || inBody >= 1) {
                  log('Comment by nodes in DOM but scan returned 0 – waiting 3s and re-scanning...');
                  if (typeof console !== 'undefined' && console.warn) {
                    console.warn('[Automate Commentor] Comment by in DOM:', inDialog, 'in dialog,', inBody, 'in body. Re-scanning after 3s...');
                  }
                  await sleep(3000);
                  result = await getCommentsForPost(postElement, {
                    processedCommentIds: initialProcessed,
                    postUrl: config.postUrl || config.permalink || extractPostUrl(postElement),
                    timingConfig: config,
                    returnSummary: true,
                    expandFirst: false,
                  });
                  allComments = result && typeof result.comments !== 'undefined' ? result.comments : (Array.isArray(result) ? result : []);
                  if (allComments.length > 0 && typeof console !== 'undefined' && console.warn) {
                    console.warn('[Automate Commentor] Re-scan found', allComments.length, 'comment(s).');
                  }
                } else {
                  const articles = container.querySelectorAll('[role="article"]').length;
                  const samples = Array.from(document.body.querySelectorAll('[aria-label*="Comment"]')).slice(0, 15).map(function (el) { return el.getAttribute('aria-label') || ''; });
                  console.warn('[Automate Commentor] 0 comments. ARIA diagnostic: Comment by in dialog=', inDialog, 'in body=', inBody, 'articles=', articles, '| Sample aria-labels:', JSON.stringify(samples));
                }
              } catch (e) {
                console.warn('[Automate Commentor] Diagnostic error:', e && e.message);
              }
            } else if (allComments.length === 0 && summary && summary.allProcessed) {
              log('Scan complete: ' + (summary.totalScanned || 0) + ' comment(s) checked, all already replied to.');
            }
            const commentsOldestFirst = allComments.slice();
            log('All comments on post:', allComments.length, '(all visible in this post). Will process first comment first, then next.');
            if (typeof console !== 'undefined' && console.warn) {
              if (summary && summary.allProcessed && allComments.length === 0) {
                console.warn('[Automate Commentor] Checked ' + (summary.totalScanned || 0) + ' comment(s) – all already replied to. To reply again, click RESET for this post in the extension popup, then Start.');
              } else {
                console.warn('[Automate Commentor] Found', allComments.length, 'comment(s) on this post. Setting up engine...');
              }
            }
            const keywordsFromSettings = (config.keywords || '').toString().trim();
            const keywordsList = keywordsFromSettings ? keywordsFromSettings.split(/[,\n]/).map(k => k.trim()).filter(Boolean) : [];
            log('Keywords from settings:', keywordsList.length ? keywordsList : '(none – all comments get fallback reply)');
            if (typeof console !== 'undefined' && console.log) {
              console.log('[Automate Commentor] Keywords from settings:', keywordsList.length ? keywordsList : '(none)');
            }
            let commentIndex = 0;
            const commentService = {
              replyToComment: async (comment, replyText) => {
                commentIndex++;
                const raw = comment && (comment._raw || comment);
                log('Engine replying to comment', commentIndex, '/', allComments.length, ':', (raw?.text || '').slice(0, 40));
                if (typeof console !== 'undefined' && console.warn) {
                  console.warn('[Automate Commentor] Now replying to:', (raw?.text || '').slice(0, 50));
                }
                try {
                  const expanded = buildReplyText(replyText, raw?.userName, config.tagUser !== false);
                  const result = await replyToComment(raw, expanded, postElement);
                  if (!result) log('replyToComment returned false');
                  return result;
                } catch (err) {
                  console.error('[Automate Commentor] replyToComment error:', err);
                  throw err;
                }
              },
            };
            const messageService = {
              sendDM: async (comment, messageText) => {
                const raw = comment && (comment._raw || comment);
                let userLink = raw?.userLink || raw?.userProfileUrl;
                if (!userLink && raw?.element) {
                  const link = raw.element.closest?.('[role="article"], [role="listitem"]')?.querySelector?.('a[href*="facebook.com"][href*="/"]');
                  userLink = link?.href || link?.getAttribute?.('href');
                }
                if (!userLink || userLink.includes('hashtag') || userLink.includes('/posts/')) {
                  return { success: false, error: 'No user profile link found for DM' };
                }
                const numericUserId = (userLink || '').match(/[?&]id=(\d+)/)?.[1] || '';
                let r = null;
                const dmDelay = (ms) => new Promise(resolve => setTimeout(resolve, ms));
                function shouldTryNextMethod(err) {
                  const e = (err || '').toLowerCase();
                  return e.includes('input not found') || e.includes('timeout') || e.includes('script failed') || e.includes('not found');
                }
                // Method 1 (Preferred): Messenger.com direct thread
                r = await sendToBackground('SEND_MESSENGER_DM', { userProfileUrl: userLink, messageText });
                if (r && r.success) return r;
                if (r && !shouldTryNextMethod(r.error)) return r;
                await dmDelay(2500);
                // Method 2: Facebook.com/messages/t/{userId}
                if (numericUserId) {
                  r = await sendToBackground('SEND_DM_VIA_FACEBOOK_MESSENGER_DIRECT', { userId: numericUserId, messageText });
                  if (r && r.success) return r;
                  if (r && !shouldTryNextMethod(r.error)) return r;
                  await dmDelay(2500);
                }
                // Method 3 (Fallback): Profile → Message button
                r = await sendToBackground('SEND_DM_VIA_FACEBOOK_PROFILE', { userProfileUrl: userLink, messageText });
                return r || { success: false, error: 'DM send failed' };
              },
            };
            const getDmMessage = async (comment) => {
              const raw = comment && (comment._raw || comment);
              const firstName = (raw?.userName || '').trim().split(/\s+/)[0] || 'there';
              const ctaLink = config.ctaLink || config.dmLink || config.postUrl || config.permalink || '';
              if (config.messageGroupId) {
                const allSegments = await sendToBackground('GET_MESSAGE_SEGMENTS');
                const allGroups = await sendToBackground('GET_MESSAGE_GROUPS');
                const grp = (allGroups || []).find(g => g.id === config.messageGroupId);
                if (!grp) return (config.dmMessage || 'Here is the link you requested!').replace(/\{first_name\}/gi, firstName).replace(/\{link\}/gi, ctaLink);
                const nameParts = (raw?.userName || '').trim().split(/\s+/);
                return buildDmFromGroup(grp, allSegments || [], nameParts[0] || 'there', nameParts.slice(1).join(' ') || nameParts[0], ctaLink);
              }
              return (config.dmMessage || 'Here is the link you requested!').replace(/\{first_name\}/gi, firstName).replace(/\{link\}/gi, ctaLink);
            };
            let engine;
            try {
              const postAuthorForReplyCheck = Engine ? Engine.extractPostAuthor(postElement, {}) : null;
              engine = new AutomationEngine(postId, config, {
                commentService,
                messageService,
                getDmMessage,
                hasExistingReplyForComment: (c) => {
                  const el = c._raw?.element || c.element;
                  return el && Engine && Engine.hasExistingReplies && Engine.hasExistingReplies(el, postAuthorForReplyCheck ? postAuthorForReplyCheck.userName : null);
                },
                onCommentProcessed: (pId, processedIds, repliesSent) => {
                  try {
                    sendToBackground('CONTENT_REPORT_STATUS', { postId: pId, status: { processedCommentIds: processedIds, processedCount: processedIds.length, repliesSent } });
                  } catch (_) { }
                },
                onStateChange: (_prev, state) => {
                  if (state === 'idle') removeTabInUseOverlay();
                },
                getMoreComments: async (eng) => {
                  const postDialogForMore = postElement.closest && postElement.closest('[role="dialog"], [aria-modal="true"]');
                  const isPermalink = /permalink|story_fbid|pfbid/.test(typeof location !== 'undefined' ? location.href : '');
                  if (!postDialogForMore) {
                    try { await expandAllComments(postElement, { skipRedirect: true, timingConfig: eng?.config || config }); } catch (_) { }
                    const scrollLoops = isPermalink ? 10 : 6;
                    const scrollDelay = eng?.config ? getTimingDelay('SCROLL', eng.config) : 800;
                    for (let i = 0; i < scrollLoops; i++) {
                      window.scrollTo(0, document.documentElement.scrollHeight);
                      await sleep(scrollDelay);
                    }
                  }
                  const scrollables = [];
                  const moreRoot = postDialogForMore || document.body;
                  for (const d of moreRoot.querySelectorAll('div')) {
                    const s = window.getComputedStyle(d);
                    if (s.display === 'none' || d.clientHeight < 40) continue;
                    if (d.scrollHeight > d.clientHeight + 20) scrollables.push(d);
                  }
                  const toScroll = postDialogForMore ? scrollables.filter(d => postDialogForMore.contains(d)) : scrollables;
                  const scrollPause = eng?.config ? getTimingDelay('SCROLL', eng.config) : 400;
                  for (const el of toScroll.slice(0, 12)) {
                    try { el.scrollTop = el.scrollHeight; } catch (_) { }
                    await sleep(scrollPause);
                  }
                  const viewMoreLoops = postDialogForMore ? 2 : (isPermalink ? 6 : 3);
                  const scopeRoot = postDialogForMore || (postElement.closest('[role="article"]') || postElement);
                  const clickDelay = eng?.config ? getTimingDelay('EXPAND_CLICK', eng.config) : 2500;
                  for (let v = 0; v < viewMoreLoops; v++) {
                    const viewMore = Array.from(scopeRoot.querySelectorAll('[role="button"], span, div')).find(el => {
                      if (el.tagName === 'A' || isInsideLink(el)) return false;
                      const t = (el.textContent || '').trim().toLowerCase();
                      return (t.includes('view more comments') || t.includes('view more replies') || t.includes('load more')) && t.length < 50;
                    });
                    if (viewMore) {
                      const clickable = viewMore.closest?.('[role="button"]') || viewMore.closest?.('div[tabindex="0"]') || viewMore;
                      if (clickable?.click && clickable.tagName !== 'A' && !isInsideLink(clickable)) { clickable.click(); await sleep(clickDelay); } else break;
                    } else break;
                  }
                  const afterScrollMs = eng?.config ? getTimingDelay('SCROLL_AFTER', eng.config) : (postDialogForMore ? 1500 : (isPermalink ? 3000 : 2000));
                  await sleep(afterScrollMs);
                  const processed = eng ? new Set(eng.getProcessedCommentIds?.() || []) : new Set();
                  const more = await getCommentsForPost(postElement, {
                    processedCommentIds: processed,
                    postUrl: config.postUrl || config.permalink || extractPostUrl(postElement),
                    timingConfig: eng?.config || config,
                  });
                  const moreList = Array.isArray(more) ? more : (more && more.comments) || [];
                  const postAuthorForFilter = Engine ? Engine.extractPostAuthor(postElement, {}) : null;
                  const alreadyRepliedOrRepliedInDom = (c) => {
                    const el = c.element || c._raw?.element;
                    if (!el || !el.closest) return false;
                    if (el.closest('[data-ppp-replied="1"]')) return true;
                    if (Engine && Engine.hasExistingReplies && postAuthorForFilter && Engine.hasExistingReplies(el, postAuthorForFilter.userName)) return true;
                    return false;
                  };
                  const notAlreadyReplied = moreList.filter(c => !alreadyRepliedOrRepliedInDom(c));
                  const seenIds = new Set();
                  const uniqueMore = notAlreadyReplied.filter(c => {
                    const id = c && (c.id || (typeof Engine !== 'undefined' && Engine.getCommentStableId ? Engine.getCommentStableId(c) : null));
                    if (!id || seenIds.has(id)) return false;
                    seenIds.add(id);
                    return true;
                  });
                  if (typeof console !== 'undefined' && console.log) {
                    console.log('[Automate Commentor] Re-scan found', uniqueMore.length, 'unique new comment(s) to process');
                  }
                  return uniqueMore;
                },
              });
            } catch (engineErr) {
              console.error('[Automate Commentor] Failed to create engine:', engineErr);
              reply({ ok: false, error: (engineErr && engineErr.message) || 'Engine init failed' });
              return;
            }
            if (typeof console !== 'undefined' && console.warn) {
              console.warn('[Automate Commentor] Engine created, enqueueing comments...');
            }
            automationEngines[postId] = engine;
            engine.enqueueComments(commentsOldestFirst);
            let queued = typeof engine.getQueueLength === 'function' ? engine.getQueueLength() : 0;
            let engineToStart = engine;

            const alreadyDone = allComments.length - queued;
            if (queued > 0) {
              log('Queue:', queued, 'to reply (first comment first).', alreadyDone > 0 ? alreadyDone + ' already replied to.' : '');
              if (typeof console !== 'undefined' && console.warn) {
                console.warn('[Automate Commentor] >>> Replying to', queued, 'comment(s) (all', allComments.length, 'comments on post were scanned;', alreadyDone, 'already had replies). New comment later? Click Start again.');
              }
            } else {
              log('No comments to process (all already replied to or processed).');
              if (summary && summary.allProcessed) {
                if (typeof console !== 'undefined' && console.log) {
                  console.log('[Automate Commentor] Queue empty. Click RESET for this post in the extension popup to reply again.');
                }
              } else if (typeof console !== 'undefined' && console.warn) {
                console.warn('[Automate Commentor] >>> No comments to reply to. Click RESET for this post in the extension popup, then Start.');
              }
            }
            try {
              log('Starting engine. Queue length:', queued);
              engineToStart.start();
              startEngagementObserver(postId, postElement);
            } catch (err) {
              console.error('[Automate Commentor] Engine start error:', err);
            }
            reply({ ok: true });
          } else {
            automationQueue.push({ config, postElement: targetPost });
            runQueue();
            reply({ ok: true });
          }
        } catch (err) {
          const errMsg = (err && err.message) || String(err);
          console.error('[Automate Commentor] START_AUTOMATION error:', errMsg, err);
          reply({ ok: false, error: errMsg });
        }
      } else if (msg.type === 'STOP_AUTOMATION') {
        const postId = msg.postId;
        stopEngagementObserver(postId);
        if (automationEngines[postId]) {
          automationEngines[postId].stop();
          delete automationEngines[postId];
        }
        automationQueue = automationQueue.filter(q => q.config.id !== postId);
        removeTabInUseOverlay();
        reply({ ok: true });
      } else if (msg.type === 'STOP_AUTOMATION_ALL') {
        stopEngagementObserver();
        Object.keys(automationEngines).forEach(id => { automationEngines[id].stop(); });
        Object.keys(automationEngines).forEach(id => delete automationEngines[id]);
        automationQueue = [];
        removeTabInUseOverlay();
        reply({ ok: true });
      }
    };
    handle();
    return true;
  });

  /** Find article that contains point (x,y) or is closest to it (e.g. for portal-rendered buttons). */
  function findArticleByPoint(x, y) {
    const articles = document.querySelectorAll && document.querySelectorAll('[role="article"]');
    if (!articles || !articles.length) return null;
    let contained = null;
    let best = null;
    let bestDist = Infinity;
    for (const art of articles) {
      if (!document.contains(art)) continue;
      const r = art.getBoundingClientRect && art.getBoundingClientRect();
      if (!r || r.height < 20) continue;
      if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) contained = art;
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;
      const d = Math.sqrt(Math.pow(cx - x, 2) + Math.pow(cy - y, 2));
      if (d < bestDist) { bestDist = d; best = art; }
    }
    return contained || best;
  }

  // ============ TRACK POST BEFORE MENU OPENS – ONLY SOURCE FOR PERMALINK ============
  // Facebook reuses one global menu; the ⋯ trigger may be outside the post DOM (portal).
  // Use the actual click position so the post that contains that screen location is used.
  function setTrackedPostForMenu(triggerEl, ev) {
    let post = null;
    let link = '';
    if (triggerEl) {
      // 1) Same as root script: post container is 9 parents up from "Actions for this post". Get permalink from .xu06os2.x1ok221b + a[role="link"].
      let nineUp = triggerEl;
      for (let i = 0; i < 9 && nineUp; i++) nineUp = nineUp.parentElement;
      if (nineUp && document.contains(nineUp)) {
        link = getPermalinkFromPostContainer(nineUp);
        if (link) {
          post = nineUp;
        }
      }
      if (!post) {
        post = triggerEl.closest && triggerEl.closest('[role="article"]');
        if (post) link = getPermalinkFromPostContainer(post) || extractPostUrl(post);
      }
      if (!post) {
        let el = triggerEl.parentElement;
        for (let i = 0; i < 14 && el; i++) {
          if (el.getAttribute && el.getAttribute('role') === 'article' && document.contains(el)) {
            post = el;
            link = getPermalinkFromPostContainer(post) || extractPostUrl(post);
            break;
          }
          const sib = el.previousElementSibling || el.nextElementSibling;
          if (sib && sib.getAttribute && sib.getAttribute('role') === 'article' && document.contains(sib)) {
            post = sib;
            link = getPermalinkFromPostContainer(sib) || extractPostUrl(sib);
            break;
          }
          el = el.parentElement;
        }
      }
      if (!post || !link) {
        let walkEl = triggerEl;
        for (let i = 0; i < 12 && walkEl; i++) {
          if (document.contains(walkEl)) {
            const u = getPermalinkFromPostContainer(walkEl);
            if (u) {
              post = walkEl;
              link = u;
              break;
            }
          }
          walkEl = walkEl.parentElement;
        }
      }
    }
    if (!post && ev && typeof ev.clientX === 'number' && typeof ev.clientY === 'number' && document.elementFromPoint) {
      const tryPoint = (x, y) => {
        const el = document.elementFromPoint(x, y);
        return el && el.closest && el.closest('[role="article"]');
      };
      const cx = ev.clientX;
      const cy = ev.clientY;
      post = tryPoint(cx, cy - 30) || tryPoint(cx, cy - 60) || tryPoint(cx, cy - 100) || tryPoint(cx, cy - 150) || tryPoint(cx, cy - 200) || tryPoint(cx, cy - 80) || tryPoint(cx, cy) || tryPoint(cx, cy + 20) || tryPoint(cx + 10, cy - 60) || tryPoint(cx - 10, cy - 60);
    }
    if (!post && triggerEl && triggerEl.getBoundingClientRect) {
      const rect = triggerEl.getBoundingClientRect();
      post = findArticleByPoint(rect.left + rect.width / 2, rect.top - 50) || findArticleByPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
    }
    if (post && document.contains(post)) {
      if (!link) {
        link = getPermalinkFromPostContainer(post) || extractPostUrl(post);
        if (!link && post.querySelector) {
          const a = post.querySelector('a[href*="permalink.php"], a[href*="story_fbid"], a[href*="pfbid"]');
          if (a && a.href) link = normalizePostPermalink((a.href || '').split('&__')[0].split('#')[0]);
        }
      }
      if (link && /facebook\.com/.test(link) && /story_fbid|pfbid|permalink|posts\//i.test(link)) {
        pppLastPermalinkForMenu = link;
        pppLastPermalinkTime = Date.now();
      }
      pppPendingPostForMenu = post;
      pppLastClickedArticle = post;
      try { window.__pppMenuPostEl = post; } catch (_) { }
      log('Tracked post for menu (from ⋯ trigger)');
      return true;
    }
    return false;
  }

  /** Capture post + permalink the moment ⋯ is clicked (before menu opens). PPP-style: dots button is the only reliable anchor. */
  function capturePostAtDotsClick(e) {
    const dotsBtn = e.target.closest && e.target.closest('[aria-label]');
    if (!dotsBtn) return;
    const label = (dotsBtn.getAttribute('aria-label') || '').toLowerCase();
    if (!label.includes('more') && !label.includes('action')) return;
    let post = dotsBtn.closest && dotsBtn.closest('[role="article"]') || (e.target.closest && e.target.closest('[role="article"]'));
    let link = '';
    if (post && document.contains(post)) {
      const a = post.querySelector('a[href*="permalink.php"], a[href*="/posts/"], a[href*="story_fbid"], a[href*="pfbid"]');
      if (a && a.href && /facebook\.com/.test(a.href)) link = normalizePostPermalink((a.href || '').split('&__')[0].split('#')[0]);
    }
    if (!link) {
      for (let start of [dotsBtn, dotsBtn.parentElement, e.target]) {
        if (!start) continue;
        let el = start;
        for (let i = 0; i < 15 && el; i++) {
          link = getPermalinkFromPostContainer(el);
          if (!link && el.querySelector) {
            const a = el.querySelector('a[href*="permalink.php"], a[href*="story_fbid"], a[href*="pfbid"], a[href*="/posts/"]');
            if (a && a.href && /facebook\.com/.test(a.href)) link = normalizePostPermalink((a.href || '').split('&__')[0].split('#')[0]);
          }
          if (link) {
            post = el;
            break;
          }
          el = el.parentElement;
        }
        if (link) break;
      }
    }
    if (link) {
      pppLastPermalinkForMenu = link;
      pppLastPermalinkTime = Date.now();
      if (post) pppPendingPostForMenu = post;
      log('Active post captured at ⋯ click:', link.slice(0, 60) + '…');
    }
  }
  document.addEventListener('pointerdown', capturePostAtDotsClick, true);
  document.addEventListener('mousedown', capturePostAtDotsClick, true);

  document.addEventListener('mousedown', (e) => {
    if (typeof e.clientX === 'number' && typeof e.clientY === 'number') {
      pppLastClickX = e.clientX;
      pppLastClickY = e.clientY;
      pppLastClickTime = Date.now();
    }
    const target = e.target.closest ? e.target.closest('[aria-label]') : null;
    const label = (target && target.getAttribute('aria-label')) ? target.getAttribute('aria-label').toLowerCase() : '';
    const isPostMenuTrigger = label && (label.includes('more') || label.includes('option') || label.includes('action') || label.includes('story') || label.includes('menu') || (label.includes('action') && label.includes('post')));
    if (isPostMenuTrigger) {
      setTrackedPostForMenu(target, e);
    } else {
      const article = e.target.closest && e.target.closest('[role="article"]');
      if (article && document.contains(article)) pppLastClickedArticle = article;
    }
  }, true);

  document.addEventListener('click', (e) => {
    if (typeof e.clientX === 'number' && typeof e.clientY === 'number') {
      pppLastClickX = e.clientX;
      pppLastClickY = e.clientY;
      pppLastClickTime = Date.now();
    }
    const target = e.target.closest ? e.target.closest('[aria-label]') : null;
    const label = (target && target.getAttribute('aria-label')) ? target.getAttribute('aria-label').toLowerCase() : '';
    const isPostMenuTrigger = label && (label.includes('more') || label.includes('option') || label.includes('action') || label.includes('story') || (label.includes('action') && label.includes('post')));
    if (isPostMenuTrigger) {
      if (setTrackedPostForMenu(target, e)) scheduleMenuInjection();
    } else {
      const article = e.target.closest && e.target.closest('[role="article"]');
      if (article && document.contains(article)) pppLastClickedArticle = article;
    }
  }, true);

  const menuObserver = new MutationObserver((mutations) => {
    for (const m of mutations) {
      for (const node of m.addedNodes) {
        if (node.nodeType !== 1) continue;
        const text = (node.textContent || '').trim();
        const looksLikeMenu =
          (text.includes('Pin') && text.includes('Save')) ||
          text.includes('Pin post') ||
          text.includes('Save Post') ||
          text.includes('Who can comment') ||
          text.includes('Edit post') ||
          text.includes('Edit audience') ||
          text.includes('Move to archive') ||
          text.includes('Move to bin') ||
          text.includes('Embed');
        if (looksLikeMenu && text.length < 12000) {
          if (!pppPendingPostForMenu && pppLastClickedArticle) pppPendingPostForMenu = pppLastClickedArticle;
          if (pppPendingPostForMenu) {
            log('Menu detected (MutationObserver), attempting injection');
            tryInjectIntoPostMenu(node);
            tryInjectIntoPostMenu(document.body);
            scheduleMenuInjection();
          }
          return;
        }
        if (node.querySelectorAll) {
          for (const el of node.querySelectorAll('div')) {
            const t = (el.textContent || '').trim();
            if ((t.includes('Pin post') || t.includes('Save Post') || t.includes('Edit post') || t.includes('Who can comment') || t.includes('Move to archive') || t.includes('Embed')) && t.length < 5000) {
              if (!pppPendingPostForMenu && pppLastClickedArticle) pppPendingPostForMenu = pppLastClickedArticle;
              if (pppPendingPostForMenu) {
                log('Menu-like div detected, attempting injection');
                tryInjectIntoPostMenu(node);
                tryInjectIntoPostMenu(el);
                tryInjectIntoPostMenu(document.body);
                scheduleMenuInjection();
              }
              return;
            }
          }
        }
      }
    }
  });

  // ============ INIT ============
  function init() {
    log('Content script loaded');
    scanAndInjectPostButtons();
    const observer = new MutationObserver(() => scanAndInjectPostButtons());
    observer.observe(document.body, { childList: true, subtree: true });
    menuObserver.observe(document.body, { childList: true, subtree: true });
    setInterval(pollForMenuAndInject, 2000);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
