/**
 * Comment Reply Automation (3.1 / 3.2 / 3.3)
 * 3.2 Keyword matching (normalize, case-insensitive, partial)
 * 3.3 Fallback reply handling (identify non-keyword, fallback, prevent repeat spam)
 * 3.1 Reply text building (tagging, template substitution)
 * DOM interaction (open reply box, type, submit) stays in content.js.
 */
(function (global) {
  'use strict';

  // ---------- 3.2 KEYWORD MATCHING LOGIC ----------

  /**
   * Normalize comment text for matching: trim, collapse whitespace, lowercase.
   */
  function normalizeCommentText(commentText) {
    if (commentText == null) return '';
    return String(commentText)
      .trim()
      .replace(/\s+/g, ' ')
      .toLowerCase();
  }

  /**
   * Parse keywords from config (string or array) into trimmed, non-empty array.
   */
  function parseKeywords(keywords) {
    if (Array.isArray(keywords)) {
      return keywords.map(k => String(k).trim()).filter(Boolean);
    }
    if (typeof keywords === 'string') {
      return keywords.split(/[,\n]/).map(k => k.trim()).filter(Boolean);
    }
    return [];
  }

  /**
   * Case-insensitive, partial keyword matching.
   * Returns true if normalized comment text includes any keyword (partial match).
   * Empty keywords array = match all (no filter).
   */
  function matchKeywords(commentText, keywords) {
    const normalized = normalizeCommentText(commentText);
    const list = parseKeywords(keywords);
    if (list.length === 0) return true;
    const normalizedKeywords = list.map(k => k.toLowerCase().trim());
    return normalizedKeywords.some(kw => normalized.includes(kw));
  }

  // ---------- 3.3 FALLBACK REPLY HANDLING ----------

  /** Reply type: main (keyword match), fallback (no match but fallback enabled), skip */
  const REPLY_TYPE = { MAIN: 'main', FALLBACK: 'fallback', SKIP: 'skip' };

  /**
   * Identify whether comment gets main reply, fallback reply, or is skipped.
   */
  function getReplyType(commentText, keywords, fallbackEnabled) {
    const isKeywordMatch = matchKeywords(commentText, keywords);
    if (isKeywordMatch) return REPLY_TYPE.MAIN;
    if (fallbackEnabled) return REPLY_TYPE.FALLBACK;
    return REPLY_TYPE.SKIP;
  }

  /**
   * Pick a random reply template for the given type (main or fallback).
   */
  function pickReplyTemplate(replyType, config) {
    const templates = replyType === REPLY_TYPE.MAIN
      ? (config.replyTemplates || ['Sending you a DM with more info!'])
      : (config.fallbackTemplates || ['Please use the keyword to get the link.']);
    const list = Array.isArray(templates) ? templates : String(templates || '').split('\n').map(s => s.trim()).filter(Boolean);
    if (list.length === 0) return replyType === REPLY_TYPE.MAIN ? 'Sending you a DM with more info!' : 'Please use the keyword to get the link.';
    return list[Math.floor(Math.random() * list.length)];
  }

  /**
   * Prevent repeat fallback spam: return true if this comment was already processed.
   */
  function isAlreadyProcessed(commentKey, processedSet) {
    const set = processedSet instanceof Set ? processedSet : new Set(processedSet || []);
    return set.has(commentKey);
  }

  // ---------- 3.1 REPLY TEXT (insert text & tagging) ----------

  /**
   * Build reply text with optional @user tagging and {first_name} substitution.
   */
  function buildReplyTextWithTag(template, userName, tagUser) {
    let name = (userName || 'User').trim();
    if (name.startsWith('#') || name.length > 50) name = 'User';
    const firstName = name.split(/\s+/)[0] || name;
    let text = (template || '')
      .replace(/\{first_name\}/gi, firstName)
      .replace(/\{First Name\}/gi, firstName)
      .replace(/\{last_name\}/gi, name)
      .replace(/\{Last Name\}/gi, name);
    if (tagUser && name && name !== 'User' && !name.startsWith('#')) {
      text = `@${name} ${text}`.trim();
    }
    return text;
  }

  // ---------- PUBLIC API ----------
  const api = {
    normalizeCommentText,
    parseKeywords,
    matchKeywords,
    getReplyType,
    pickReplyTemplate,
    isAlreadyProcessed,
    buildReplyTextWithTag,
    REPLY_TYPE,
  };

  if (global.CommentReplyAutomation) {
    Object.assign(global.CommentReplyAutomation, api);
  } else {
    global.CommentReplyAutomation = api;
  }
})(typeof window !== 'undefined' ? window : typeof self !== 'undefined' ? self : globalThis);
