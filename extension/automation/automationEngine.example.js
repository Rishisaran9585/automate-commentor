/**
 * Automate Commentor - Automation Engine: Example usage and simple test simulation
 *
 * This file demonstrates:
 * - Wiring the engine with mock commentService and messageService
 * - Enqueueing mock comments and processing (keyword vs fallback)
 * - start / pause / resume / stop behavior
 *
 * Run in browser console after loading automationEngine.js, or adapt for Node.
 */

(function () {
  'use strict';

  if (typeof AutomationEngine === 'undefined') {
    console.warn('Load automationEngine.js first.');
    return;
  }

  const EngineState = window.EngineState || { IDLE: 'idle', RUNNING: 'running', PAUSED: 'paused', STOPPED: 'stopped' };

  // ---------- Mock services (no DOM; simulate reply and DM) ----------
  const mockCommentService = {
    replyToComment: async function (comment, replyText) {
      console.log('[MOCK] replyToComment', { userName: comment.userName, text: comment.text?.slice(0, 30), replyText: replyText?.slice(0, 40) });
      await delay(100);
      return true;
    },
  };

  const mockMessageService = {
    sendDM: async function (comment, messageText) {
      console.log('[MOCK] sendDM', { userId: comment.userId, messageText: messageText?.slice(0, 40) });
      await delay(50);
    },
  };

  function delay(ms) {
    return new Promise(r => setTimeout(r, ms));
  }

  // ---------- Example config (matches engine API spec) ----------
  const exampleConfig = {
    keyword: 'info',
    replies: ['I sent you a DM with the link!', 'Check your messages for the link.'],
    fallbackReplies: ['Please comment with "info" to get the link.', 'Use the keyword to receive the link.'],
    fallbackEnabled: true,
    messageGroupId: 'group_1',
    minDelaySec: 2,
    randomDelaySec: 1,
    pauseAfter: 2,
    pauseDurationSec: 3,
    resetTimerOnNewComment: true,
  };

  // ---------- Mock comments ----------
  const mockComments = [
    { userId: '1001', userName: 'Alice', userLink: 'https://facebook.com/user/1001', text: 'I need more info please' },
    { userId: '1002', userName: 'Bob', userLink: 'https://facebook.com/user/1002', text: 'Thanks for the post' },
    { userId: '1003', userName: 'Carol', userLink: 'https://facebook.com/user/1003', text: 'Send me the info' },
    { userId: '1004', userName: 'Dave', userLink: 'https://facebook.com/user/1004', text: 'Random comment' },
  ];

  // ---------- Example: create engine, enqueue, start ----------
  function runExample() {
    const engine = new AutomationEngine(
      'post_example_1',
      exampleConfig,
      { commentService: mockCommentService, messageService: mockMessageService }
    );

    engine.enqueueComments(mockComments);
    console.log('Queue length:', engine.getQueueLength());
    engine.start();

    return engine;
  }

  // ---------- Expose for console testing ----------
  window.automationEngineExample = {
    runExample,
    mockComments,
    exampleConfig,
    mockCommentService,
    mockMessageService,
    EngineState,
  };

  console.log('Automation engine example loaded. Try: automationEngineExample.runExample()');
})();
