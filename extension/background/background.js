/**
 * Automate Commentor - Background Service Worker
 * Handles storage, messaging between popup and content scripts
 */

const STORAGE_KEYS = {
  POSTS: 'ppp_posts',
  MESSAGE_SEGMENTS: 'ppp_message_segments',
  MESSAGE_GROUPS: 'ppp_message_groups',
  ACTIVE_AUTOMATIONS: 'ppp_active_automations',
  SETTINGS: 'ppp_settings',
  PENDING_ADD_POST: 'ppp_pending_add_post',
  PENDING_PERMALINK: 'ppp_pending_permalink',
};

// Default storage structure
const DEFAULTS = {
  [STORAGE_KEYS.POSTS]: {},
  [STORAGE_KEYS.MESSAGE_SEGMENTS]: [],
  [STORAGE_KEYS.MESSAGE_GROUPS]: [],
  [STORAGE_KEYS.ACTIVE_AUTOMATIONS]: {},
  [STORAGE_KEYS.SETTINGS]: {},
};

/**
 * Initialize storage with defaults if empty.
 * No post permalink is ever hardcoded; pending permalink is cleared on init so only the current flow sets it.
 */
async function initStorage() {
  const data = await chrome.storage.local.get(Object.values(STORAGE_KEYS));
  const updates = {};
  for (const [key, defaultVal] of Object.entries(DEFAULTS)) {
    if (data[key] === undefined) {
      updates[key] = defaultVal;
    }
  }
  if (Object.keys(updates).length > 0) {
    await chrome.storage.local.set(updates);
  }
  await chrome.storage.local.remove(STORAGE_KEYS.PENDING_PERMALINK);
}

// Handle extension install/update - stop all automations (user must start from popup)
// Handle extension install/update
if (chrome.runtime && chrome.runtime.onInstalled) {
  chrome.runtime.onInstalled.addListener(async (details) => {
    await initStorage();
    await stopAllAutomations();
    if (details.reason === 'install') {
      console.log('[Automate Commentor] Extension installed');
    } else if (details.reason === 'update') {
      console.log('[Automate Commentor] Extension updated');
    }
  });
}

// Stop all automations and notify tabs (used on install/update)
async function stopAllAutomations() {
  const active = await getActiveAutomations();
  const postIds = Object.keys(active || {});
  for (const postId of postIds) {
    active[postId] = { ...active[postId], state: 'stopped', updatedAt: Date.now() };
  }
  await chrome.storage.local.set({ [STORAGE_KEYS.ACTIVE_AUTOMATIONS]: active || {} });
  const tabs = await chrome.tabs.query({ url: ['*://www.facebook.com/*', '*://facebook.com/*', '*://m.facebook.com/*'] }).catch(() => []);
  for (const tab of tabs) {
    try {
      await chrome.tabs.sendMessage(tab.id, { type: 'STOP_AUTOMATION_ALL' });
    } catch (_) { }
  }
}

// When tab navigates or refreshes, stop automation for that tab
chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (changeInfo.status === 'loading' || changeInfo.url) {
    onTabNavigating(tabId).catch(() => { });
  }
});

async function onTabNavigating(tabId) {
  const active = await getActiveAutomations();
  for (const [postId, data] of Object.entries(active || {})) {
    if (data.automationTabId === tabId) {
      active[postId] = { ...data, state: 'stopped', updatedAt: Date.now() };
      await chrome.storage.local.set({ [STORAGE_KEYS.ACTIVE_AUTOMATIONS]: active });
      try {
        await chrome.tabs.sendMessage(tabId, { type: 'STOP_AUTOMATION', postId });
      } catch (_) { }
      break;
    }
  }
}

// Handle messages from popup and content scripts
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  handleMessage(message, sender).then(sendResponse);
  return true; // Keep channel open for async response
});

async function handleMessage(message, sender) {
  try {
    switch (message.type) {
      case 'GET_POSTS':
        return await getPosts();

      case 'SAVE_POST':
        return await savePost(message.post);

      case 'DELETE_POST':
        return await deletePost(message.postId);

      case 'GET_POST':
        return await getPost(message.postId);

      case 'SET_AUTOMATION_STATE':
        return await setAutomationState(message.postId, message.state);

      case 'GET_ACTIVE_AUTOMATIONS':
        return await getActiveAutomations();

      case 'GET_MESSAGE_SEGMENTS':
        return await chrome.storage.local.get(STORAGE_KEYS.MESSAGE_SEGMENTS)
          .then(d => d[STORAGE_KEYS.MESSAGE_SEGMENTS] || []);

      case 'SAVE_MESSAGE_SEGMENTS':
        await chrome.storage.local.set({ [STORAGE_KEYS.MESSAGE_SEGMENTS]: message.segments });
        return { success: true };

      case 'GET_MESSAGE_GROUPS':
        return await chrome.storage.local.get(STORAGE_KEYS.MESSAGE_GROUPS)
          .then(d => d[STORAGE_KEYS.MESSAGE_GROUPS] || []);

      case 'SAVE_MESSAGE_GROUPS':
        await chrome.storage.local.set({ [STORAGE_KEYS.MESSAGE_GROUPS]: message.groups });
        return { success: true };

      case 'GET_SETTINGS':
        return await chrome.storage.local.get(STORAGE_KEYS.SETTINGS)
          .then(d => d[STORAGE_KEYS.SETTINGS] || {});

      case 'SAVE_SETTINGS':
        await chrome.storage.local.set({ [STORAGE_KEYS.SETTINGS]: message.settings });
        return { success: true };

      case 'CONTENT_GET_POST_CONFIG':
        return await getPost(message.postId);

      case 'CONTENT_REPORT_STATUS':
        return await updateAutomationStatus(message.postId, message.status);

      case 'CONTENT_GET_ALL_CONFIGS':
        const posts = await getPosts();
        const active = await getActiveAutomations();
        return { posts, active };

      case 'REQUEST_ADD_POST':
        await chrome.storage.local.set({
          [STORAGE_KEYS.PENDING_ADD_POST]: {
            postId: message.postId,
            postUrl: message.postUrl,
            postTitle: message.postTitle,
          },
        });
        return { success: true };

      case 'GET_PENDING_ADD_POST':
        const pending = await chrome.storage.local.get(STORAGE_KEYS.PENDING_ADD_POST)
          .then(d => d[STORAGE_KEYS.PENDING_ADD_POST]);
        if (pending) {
          await chrome.storage.local.remove(STORAGE_KEYS.PENDING_ADD_POST);
        }
        return pending;

      case 'OPEN_SETTINGS_TAB':
        if (message.url) {
          await chrome.tabs.create({ url: message.url });
          return { success: true };
        }
        return { success: false };

      case 'ENSURE_POST_METADATA':
        return await ensurePostMetadata(message.postId, message.metadata);

      case 'SET_PENDING_PERMALINK':
        if (message.postId && message.postUrl) {
          await chrome.storage.local.set({ [STORAGE_KEYS.PENDING_PERMALINK]: { postId: message.postId, postUrl: message.postUrl } });
        }
        return { success: true };

      case 'GET_PENDING_PERMALINK':
        const pendingPerm = await chrome.storage.local.get(STORAGE_KEYS.PENDING_PERMALINK).then(d => d[STORAGE_KEYS.PENDING_PERMALINK]);
        if (pendingPerm && pendingPerm.postId === message.postId) return pendingPerm.postUrl || '';
        return '';

      case 'SEND_MESSENGER_DM':
        return await sendMessengerDm(message.userProfileUrl, message.messageText);
      case 'SEND_DM_VIA_FACEBOOK_MESSENGER_DIRECT':
        return await sendDmViaFacebookMessengerDirect(message.userId, message.messageText);
      case 'SEND_DM_VIA_FACEBOOK_PROFILE':
        return await sendDmViaFacebookProfile(message.userProfileUrl, message.messageText);

      case 'START_AUTOMATION_IN_PINNED_TAB':
        return await startAutomationInPinnedTab(message.postId, message.config, message.postUrl, message.postName, message.postDescription);

      case 'START_AUTOMATION_FOR_TAB':
        return await startAutomationForTab(message.tabId, message.url, sender);

      case 'SEND_STOP_TO_AUTOMATION_TAB':
        return await sendStopToAutomationTab(message.postId);

      case 'RESET_POST_PROCESSED':
        return await resetPostProcessed(message.postId);

      default:
        return { error: 'Unknown message type' };
    }
  } catch (err) {
    console.error('[Automate Commentor]', err);
    return { error: err.message };
  }
}

async function getPosts() {
  const data = await chrome.storage.local.get(STORAGE_KEYS.POSTS);
  return data[STORAGE_KEYS.POSTS] || {};
}

async function getPost(postId) {
  const posts = await getPosts();
  return posts[postId] || null;
}

/** Clear processed comments and reply count for a post so automation can run again on all comments. */
async function resetPostProcessed(postId) {
  if (!postId) return { success: false };
  const posts = await getPosts();
  if (!posts[postId]) return { success: false };
  posts[postId] = {
    ...posts[postId],
    processedCommentIds: [],
    repliesSent: 0,
  };
  await chrome.storage.local.set({ [STORAGE_KEYS.POSTS]: posts });
  const active = await getActiveAutomations();
  if (active[postId]) {
    active[postId] = { ...active[postId], processedCount: 0, processedCommentIds: [], repliesSent: 0, updatedAt: Date.now() };
    await chrome.storage.local.set({ [STORAGE_KEYS.ACTIVE_AUTOMATIONS]: active });
  }
  return { success: true };
}

/** Store or update minimal post metadata when binding. Never overwrite user-set name/description with post body. */
async function ensurePostMetadata(postId, metadata) {
  if (!postId || !metadata) return { success: false };
  const posts = await getPosts();
  const existing = posts[postId];
  const postBody = metadata.title || '';
  const shortLabel = postBody.slice(0, 80).trim() || 'Untitled Post';
  posts[postId] = {
    ...existing,
    id: postId,
    name: existing?.name || shortLabel,
    description: existing?.description ?? '',
    postUrl: metadata.permalink || existing?.postUrl || '',
  };
  await chrome.storage.local.set({ [STORAGE_KEYS.POSTS]: posts });
  return { success: true };
}

async function savePost(post) {
  const posts = await getPosts();
  const existing = posts[post.id];
  if (existing && (existing.postUrl || existing.permalink) && !(post.postUrl || post.permalink)) {
    post = { ...post, postUrl: post.postUrl || existing.postUrl || existing.permalink || '', permalink: post.permalink || existing.permalink || existing.postUrl || '' };
  }
  posts[post.id] = post;
  await chrome.storage.local.set({ [STORAGE_KEYS.POSTS]: posts });
  if (post.id && (post.postUrl || post.permalink)) {
    const pending = await chrome.storage.local.get(STORAGE_KEYS.PENDING_PERMALINK).then(d => d[STORAGE_KEYS.PENDING_PERMALINK]);
    if (pending && pending.postId === post.id) await chrome.storage.local.remove(STORAGE_KEYS.PENDING_PERMALINK);
  }
  return { success: true, post };
}

async function deletePost(postId) {
  const posts = await getPosts();
  delete posts[postId];
  const active = await getActiveAutomations();
  delete active[postId];
  await chrome.storage.local.set({
    [STORAGE_KEYS.POSTS]: posts,
    [STORAGE_KEYS.ACTIVE_AUTOMATIONS]: active,
  });
  return { success: true };
}

async function getActiveAutomations() {
  const data = await chrome.storage.local.get(STORAGE_KEYS.ACTIVE_AUTOMATIONS);
  return data[STORAGE_KEYS.ACTIVE_AUTOMATIONS] || {};
}

async function setAutomationState(postId, state) {
  const active = await getActiveAutomations();
  active[postId] = {
    ...active[postId],
    state, // 'running' | 'paused' | 'stopped'
    updatedAt: Date.now(),
  };
  await chrome.storage.local.set({ [STORAGE_KEYS.ACTIVE_AUTOMATIONS]: active });
  return { success: true };
}

async function updateAutomationStatus(postId, status) {
  const active = await getActiveAutomations();
  active[postId] = {
    ...active[postId],
    ...status,
    updatedAt: Date.now(),
  };
  await chrome.storage.local.set({ [STORAGE_KEYS.ACTIVE_AUTOMATIONS]: active });

  if (status.processedCommentIds) {
    const posts = await getPosts();
    if (posts[postId]) {
      posts[postId].processedCommentIds = status.processedCommentIds;
      posts[postId].repliesSent = status.repliesSent ?? posts[postId].repliesSent;
      await chrome.storage.local.set({ [STORAGE_KEYS.POSTS]: posts });
    }
  }
  return { success: true };
}

async function sendMessengerDm(userProfileUrl, messageText) {
  const userId = extractUserIdFromProfile(userProfileUrl);
  if (!userId) return { success: false, error: 'Could not extract user ID' };
  messageText = (messageText || '').replace(/\r?\n/g, ' ').trim();
  const chatUrl = `https://www.messenger.com/t/${userId}`;

  return new Promise((resolve) => {
    chrome.tabs.create({ url: chatUrl, active: false }, (tab) => {
      const tabId = tab.id;
      const listener = (id, changeInfo) => {
        if (id === tabId && changeInfo.status === 'complete') {
          chrome.tabs.onUpdated.removeListener(listener);
          setTimeout(() => {
            chrome.scripting.executeScript({
              target: { tabId },
              func: (msg) => {
                return new Promise((resolveInner) => {
                  function clickContinueIfPresent() {
                    const candidates = document.querySelectorAll('button, div[role="button"], a[role="button"], span[role="button"], [role="button"], a, div[tabindex="0"], span[tabindex="0"]');
                    for (const el of candidates) {
                      const t = (el.textContent || el.innerText || '').trim();
                      const label = (el.getAttribute && el.getAttribute('aria-label')) || '';
                      const norm = t.toLowerCase().replace(/\s+/g, ' ');
                      const isContinue = (norm === 'continue' || label.toLowerCase() === 'continue' || (norm.length <= 20 && norm.includes('continue')));
                      if (isContinue && t.length >= 6) {
                        try {
                          const r = el.getBoundingClientRect && el.getBoundingClientRect();
                          if (r && r.width > 30 && r.height > 20) {
                            if (el.click) { el.click(); return true; }
                          }
                        } catch (_) {}
                        if (el.click) { el.click(); return true; }
                      }
                    }
                    return false;
                  }
                  function insertMessageText(inp, text) {
                    if (!text) return;
                    try {
                      inp.focus();
                      const sel = window.getSelection();
                      const range = document.createRange();
                      range.selectNodeContents(inp);
                      range.collapse(false);
                      sel.removeAllRanges();
                      sel.addRange(range);
                      if (typeof InputEvent !== 'undefined') {
                        inp.dispatchEvent(new InputEvent('beforeinput', { bubbles: true, cancelable: true, inputType: 'insertText', data: text }));
                        inp.dispatchEvent(new InputEvent('input', { bubbles: true, cancelable: true, inputType: 'insertText', data: text }));
                      }
                      try {
                        document.execCommand('insertText', false, text);
                      } catch (_) {}
                      if ((inp.innerText || inp.textContent || '').trim().length < 2) {
                        for (let i = 0; i < text.length; i++) {
                          const ch = text[i];
                          if (ch === '\n') {
                            try { document.execCommand('insertLineBreak', false, null); } catch (_) { document.execCommand('insertText', false, '\n'); }
                          } else {
                            document.execCommand('insertText', false, ch);
                          }
                        }
                      }
                      if ((inp.innerText || inp.textContent || '').trim().length < 2 && inp.contentEditable === 'true') {
                        try {
                          if (inp.childNodes.length === 1 && inp.childNodes[0].nodeType === 3) inp.childNodes[0].textContent = text;
                          else { const t = document.createTextNode(text); inp.innerHTML = ''; inp.appendChild(t); }
                          inp.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }));
                        } catch (_) {}
                      }
                      inp.dispatchEvent(new InputEvent('input', { bubbles: true }));
                    } catch (_) {}
                  }
                  const selectors = '[contenteditable="true"][aria-label*="Message"], [contenteditable="true"][aria-label*="message"], [role="textbox"][contenteditable="true"], [contenteditable="true"][data-lexical-editor="true"], [contenteditable="true"]';
                    function isVisible(el) {
                      try {
                        const r = el.getBoundingClientRect && el.getBoundingClientRect();
                        if (!r) return false;
                        return r.width > 20 && r.height > 10 && r.top >= -100 && r.top <= (window.innerHeight || 800) + 100;
                      } catch (_) { return true; }
                    }
                    function findInput() {
                      function inDoc(doc) {
                        if (!doc || !doc.querySelectorAll) return null;
                        const list = doc.querySelectorAll(selectors);
                        for (const el of list) {
                          if (isVisible(el)) return el;
                        }
                        return list[0] || null;
                      }
                      let el = inDoc(document);
                      if (el) return el;
                      try {
                        for (const fr of document.querySelectorAll('iframe')) {
                          if (fr.contentDocument) { el = inDoc(fr.contentDocument); if (el) return el; }
                        }
                      } catch (_) {}
                      return document.querySelector(selectors) || null;
                    }
                  function trySend(attempt) {
                    const input = findInput();
                    if (!input || !input.isConnected) {
                      if (attempt < 10) setTimeout(() => trySend(attempt + 1), 3000);
                      else { resolveInner('input_not_found'); return; }
                      return;
                    }
                    input.focus();
                    input.click();
                    const getText = () => (input.innerText || input.textContent || '').trim();
                    const hasText = () => { const t = getText(); return t.length >= 2 && (t.includes(msg.slice(0, 30)) || t.includes(msg) || (msg.length >= 5 && t.length >= msg.length * 0.4)); };
                    const insertText = () => { insertMessageText(input, msg); };
                    setTimeout(() => {
                      if (!input.isConnected) { resolveInner('input_not_found'); return; }
                      insertText();
                      function waitForTextThenSend(retriesLeft) {
                        const ok = hasText();
                        if (ok) {
                          input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, bubbles: true }));
                          input.dispatchEvent(new KeyboardEvent('keypress', { key: 'Enter', code: 'Enter', keyCode: 13, bubbles: true }));
                          input.dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter', code: 'Enter', keyCode: 13, bubbles: true }));
                          const sendBtn = document.querySelector('[aria-label="Send"]') || document.querySelector('[aria-label="Send message"]') || document.querySelector('[aria-label="Press Enter to send"]');
                          if (sendBtn) sendBtn.click();
                          setTimeout(() => {
                            const cleared = getText() === '' || !input.isConnected;
                            resolveInner(cleared ? true : 'send_failed');
                          }, 3500);
                          return;
                        }
                        if (retriesLeft > 0) {
                          setTimeout(() => { if (!input.isConnected) { resolveInner('input_not_found'); return; } insertMessageText(input, msg); waitForTextThenSend(retriesLeft - 1); }, 600);
                        } else {
                          resolveInner('send_failed');
                        }
                      }
                      setTimeout(() => waitForTextThenSend(8), 1500);
                    }, 600);
                  }
                  function waitThenClickContinueAndSend() {
                    const clicked = clickContinueIfPresent();
                    if (clicked) {
                      setTimeout(() => { clickContinueIfPresent(); }, 400);
                      setTimeout(() => trySend(0), 5500);
                    } else {
                      trySend(0);
                    }
                  }
                  setTimeout(() => clickContinueIfPresent(), 1500);
                  setTimeout(() => clickContinueIfPresent(), 3000);
                  setTimeout(() => clickContinueIfPresent(), 4500);
                  setTimeout(waitThenClickContinueAndSend, 6000);
                });
              },
              args: [messageText],
            }).then((results) => {
              const res = results?.[0]?.result;
              const ok = res === true;
              setTimeout(() => chrome.tabs.remove(tabId).catch(() => { }), ok ? 5000 : 4000);
              if (ok) {
                resolve({ success: true });
              } else if (res === 'input_not_found') {
                resolve({ success: false, error: 'Messenger.com: message input not found. Try adding the user as friend or use Facebook Messages.' });
              } else if (res === 'send_failed') {
                resolve({ success: false, error: 'Messenger.com: message could not be sent.' });
              } else {
                resolve({ success: false, error: 'Messenger.com: message input not found or send failed.' });
              }
            }).catch(() => {
              chrome.tabs.remove(tabId).catch(() => { });
              resolve({ success: false, error: 'Messenger script failed' });
            });
          }, 5000);
        }
      };
      chrome.tabs.onUpdated.addListener(listener);
      setTimeout(() => {
        chrome.tabs.onUpdated.removeListener(listener);
        chrome.tabs.remove(tabId).catch(() => { });
        resolve({ success: false, error: 'Timeout loading Messenger' });
      }, 90000);
    });
  });
}

function extractUserIdFromProfile(url) {
  if (!url) return '';
  if (url.includes('profile.php')) {
    const m = url.match(/[?&]id=(\d+)/);
    if (m) return m[1];
  }
  const parts = url.replace(/\/$/, '').split('/');
  const last = parts[parts.length - 1];
  if (last && !last.includes('facebook.com') && !last.includes('.php')) {
    return last.split('?')[0];
  }
  return '';
}

/** Numeric user ID only (for direct Messenger URL). profile.php?id=123 → "123"; username URL → "". */
function extractNumericUserIdFromProfile(url) {
  if (!url) return '';
  if (url.includes('profile.php')) {
    const m = url.match(/[?&]id=(\d+)/);
    if (m) return m[1];
  }
  return '';
}

/**
 * Method 1 (Preferred): Open direct Messenger thread at facebook.com/messages/t/{userId}.
 * Waits for Lexical editor, clears it, types via Selection/Range + input events, sends, confirms. One retry if editor not found or send fails.
 */
async function sendDmViaFacebookMessengerDirect(numericUserId, messageText) {
  if (!numericUserId || !/^\d+$/.test(String(numericUserId))) return { success: false, error: 'Numeric user ID required for direct Messenger' };
  messageText = (messageText || '').replace(/\r?\n/g, ' ').trim();
  const chatUrl = `https://www.facebook.com/messages/t/${numericUserId}`;

  return new Promise((resolve) => {
    chrome.tabs.create({ url: chatUrl, active: false }, (tab) => {
      const tabId = tab.id;
      const listener = (id, changeInfo) => {
        if (id === tabId && changeInfo.status === 'complete') {
          chrome.tabs.onUpdated.removeListener(listener);
          setTimeout(() => {
            chrome.scripting.executeScript({
              target: { tabId },
              func: (msg) => {
                const editorSelectors = [
                  '[contenteditable="true"][aria-label*="Message"]',
                  '[contenteditable="true"][aria-label*="message"]',
                  '[contenteditable="true"][data-lexical-editor="true"]',
                  '[role="textbox"][contenteditable="true"]',
                  '[contenteditable="true"]',
                ];
                function clickContinueIfPresent() {
                  const continueBtn = Array.from(document.querySelectorAll('button, div[role="button"], a, span')).find(el => {
                    const t = (el.textContent || '').trim();
                    return t === 'Continue' || (el.getAttribute && el.getAttribute('aria-label') === 'Continue');
                  });
                  if (continueBtn && continueBtn.click) {
                    continueBtn.click();
                    return true;
                  }
                  return false;
                }
                function isVisible(el) {
                  try {
                    const r = el.getBoundingClientRect?.();
                    if (!r) return true;
                    return r.width > 20 && r.height > 10 && r.top >= -100 && r.top <= (window.innerHeight || 800) + 100;
                  } catch (_) { return true; }
                }
                function findEditorInDoc(doc) {
                  if (!doc || !doc.querySelectorAll) return null;
                  for (const sel of editorSelectors) {
                    const list = doc.querySelectorAll(sel);
                    for (const el of list) { if (isVisible(el)) return el; }
                    if (list[0]) return list[0];
                  }
                  return null;
                }
                function findEditor() {
                  let el = findEditorInDoc(document);
                  if (el) return el;
                  try {
                    for (const fr of document.querySelectorAll('iframe')) {
                      if (fr.contentDocument) { el = findEditorInDoc(fr.contentDocument); if (el) return el; }
                    }
                  } catch (_) {}
                  return findEditorInDoc(document);
                }
                function insertMessageText(editor, text) {
                  for (let i = 0; i < text.length; i++) {
                    const ch = text[i];
                    if (ch === '\n') {
                      try { document.execCommand('insertLineBreak', false, null); } catch (_) {
                        document.execCommand('insertText', false, '\n');
                      }
                    } else {
                      document.execCommand('insertText', false, ch);
                    }
                  }
                }
                function typeAndSend(editor, retrySend) {
                  if (!editor || !editor.isConnected) return Promise.resolve(false);
                  editor.focus();
                  try {
                    const sel = window.getSelection();
                    const range = document.createRange();
                    range.selectNodeContents(editor);
                    range.collapse(false);
                    sel.removeAllRanges();
                    sel.addRange(range);
                    editor.innerText = '';
                    editor.textContent = '';
                    editor.dispatchEvent(new InputEvent('input', { bubbles: true }));
                    insertMessageText(editor, msg);
                    editor.dispatchEvent(new InputEvent('input', { bubbles: true }));
                  } catch (_) { return Promise.resolve(false); }
                  const hasText = (editor.innerText || editor.textContent || '').trim().length >= 2;
                  if (!hasText) return Promise.resolve(false);
                  return new Promise((res) => {
                    setTimeout(() => {
                      editor.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, bubbles: true }));
                      editor.dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter', code: 'Enter', keyCode: 13, bubbles: true }));
                      const sendBtn = document.querySelector('[aria-label="Send"]') || document.querySelector('[aria-label="Send message"]') || document.querySelector('[aria-label="Press Enter to send"]');
                      if (sendBtn) sendBtn.click();
                      setTimeout(() => {
                        const cleared = (editor.innerText || editor.textContent || '').trim() === '' || !editor.isConnected;
                        if (cleared) { res(true); return; }
                        if (retrySend) {
                          const btn = document.querySelector('[aria-label="Send"]') || document.querySelector('[aria-label="Send message"]');
                          if (btn) btn.click();
                          setTimeout(() => res((editor.innerText || editor.textContent || '').trim() === '' || !editor.isConnected), 3000);
                        } else res(false);
                      }, 3500);
                    }, 600);
                  });
                }
                return new Promise((res) => {
                  function attempt(editorRetry) {
                    const editor = findEditor();
                    if (!editor) {
                      if (editorRetry < 8) setTimeout(() => attempt(editorRetry + 1), 2500);
                      else res(false);
                      return;
                    }
                    typeAndSend(editor, true).then(res);
                  }
                  const afterContinueMs = 6500;
                  setTimeout(() => {
                    const clicked = clickContinueIfPresent();
                    if (clicked) setTimeout(() => { clickContinueIfPresent(); setTimeout(() => attempt(0), afterContinueMs); }, 400);
                    else attempt(0);
                  }, 6000);
                });
              },
              args: [messageText],
            }).then((results) => {
              const ok = results?.[0]?.result === true;
              setTimeout(() => chrome.tabs.remove(tabId).catch(() => { }), 2000);
              resolve(ok ? { success: true } : { success: false, error: 'Direct Messenger: editor not found or message did not send' });
            }).catch(() => {
              chrome.tabs.remove(tabId).catch(() => { });
              resolve({ success: false, error: 'Direct Messenger script failed' });
            });
          }, 6000);
        }
      };
      chrome.tabs.onUpdated.addListener(listener);
      setTimeout(() => {
        chrome.tabs.onUpdated.removeListener(listener);
        chrome.tabs.remove(tabId).catch(() => { });
        resolve({ success: false, error: 'Timeout loading Messenger' });
      }, 35000);
    });
  });
}

/**
 * Method 2 (Fallback): Open profile → click Message (opens Messenger) → type and send.
 */
async function sendDmViaFacebookProfile(profileUrl, messageText) {
  if (!profileUrl || !profileUrl.includes('facebook.com')) return { success: false, error: 'Invalid profile URL' };
  messageText = (messageText || '').replace(/\r?\n/g, ' ').trim();
  const finalUrl = profileUrl.split('#')[0] || profileUrl;

  return new Promise((resolve) => {
    chrome.tabs.create({ url: finalUrl, active: false }, (tab) => {
      const tabId = tab.id;
      const listener = (id, changeInfo) => {
        if (id === tabId && changeInfo.status === 'complete') {
          chrome.tabs.onUpdated.removeListener(listener);
          // Wait for profile page to fully render (including Message button)
          setTimeout(() => {
            chrome.scripting.executeScript({
              target: { tabId },
              func: () => {
                const msgBtn = document.querySelector('[aria-label="Message"]') ||
                  document.querySelector('[aria-label="message"]') ||
                  Array.from(document.querySelectorAll('[role="button"], div[role="button"], span')).find(e =>
                    (e.textContent || '').trim().toLowerCase() === 'message'
                  );
                if (!msgBtn) {
                  const byText = Array.from(document.querySelectorAll('div, span, a'));
                  const m = byText.find(e => (e.textContent || '').trim() === 'Message');
                  if (m) { m.click(); return true; }
                  return false;
                }
                msgBtn.click();
                return true;
              },
              args: [],
            }).then(() => {
              // Wait for Messenger panel/sheet to open (needs time to load)
              setTimeout(() => {
                chrome.scripting.executeScript({
                  target: { tabId },
                  func: (msg) => {
                    return new Promise((res) => {
                      function clickContinueIfPresent() {
                        const continueBtn = Array.from(document.querySelectorAll('button, div[role="button"], a, span')).find(el => {
                          const t = (el.textContent || '').trim();
                          return t === 'Continue' || (el.getAttribute && el.getAttribute('aria-label') === 'Continue') || (t.toLowerCase() === 'continue' && t.length < 25);
                        });
                        if (continueBtn && continueBtn.click) { continueBtn.click(); return true; }
                        return false;
                      }
                      function insertMessageText(inp, text) {
                        for (let i = 0; i < text.length; i++) {
                          const ch = text[i];
                          if (ch === '\n') {
                            try { document.execCommand('insertLineBreak', false, null); } catch (_) {
                              document.execCommand('insertText', false, '\n');
                            }
                          } else {
                            document.execCommand('insertText', false, ch);
                          }
                        }
                      }
                      const selectors = [
                        '[contenteditable="true"][aria-label*="Message"]',
                        '[contenteditable="true"][aria-label*="message"]',
                        '[contenteditable="true"][aria-placeholder*="Message"]',
                        '[contenteditable="true"][data-lexical-editor="true"]',
                        '[role="textbox"][contenteditable="true"]',
                        '[contenteditable="true"]',
                      ];
                      function findInput() {
                        const w = window.innerHeight || 800;
                        const isVisible = (el) => {
                          try {
                            const r = el.getBoundingClientRect?.();
                            if (!r) return true;
                            if (r.width < 20 || r.height < 10) return false;
                            return r.top >= -100 && r.top <= w + 100 && r.left >= -100;
                          } catch (_) { return true; }
                        };
                        function searchInDoc(doc) {
                          if (!doc || !doc.querySelectorAll) return null;
                          let fallback = null;
                          for (const sel of selectors) {
                            const list = doc.querySelectorAll(sel);
                            for (const i of list) {
                              const label = (i.getAttribute?.('aria-label') || i.getAttribute?.('aria-placeholder') || '').toLowerCase();
                              if (label.includes('message') || label.includes('write') || label.includes('say')) {
                                if (isVisible(i)) return i;
                                if (!fallback) fallback = i;
                              }
                              if (isVisible(i)) return i;
                              if (!fallback) fallback = i;
                            }
                          }
                          for (const sel of selectors) {
                            const el = doc.querySelector(sel);
                            if (el && isVisible(el)) return el;
                            if (el && !fallback) fallback = el;
                          }
                          return fallback || doc.querySelector(selectors[0]) || doc.querySelector(selectors[4]) || doc.querySelector(selectors[5]);
                        }
                        let inp = searchInDoc(document);
                        if (inp) return inp;
                        try {
                          const iframes = document.querySelectorAll('iframe');
                          for (const fr of iframes) {
                            if (fr.contentDocument) {
                              inp = searchInDoc(fr.contentDocument);
                              if (inp) return inp;
                            }
                          }
                        } catch (_) {}
                        return document.querySelector(selectors[0]) || document.querySelector(selectors[4]) || document.querySelector(selectors[5]);
                      }
                      function tryTypeAndSend(attempt) {
                        if (attempt > 0) clickContinueIfPresent();
                        const inp = findInput();
                        if (!inp) {
                          if (attempt < 8) setTimeout(() => tryTypeAndSend(attempt + 1), 2800);
                          else res(false);
                          return;
                        }
                        try { inp.scrollIntoView({ behavior: 'instant', block: 'center' }); } catch (_) {}
                        inp.focus();
                        const getText = () => (inp.innerText || inp.textContent || '').trim();
                        const hasText = () => { const t = getText(); return t.length >= 2 && (msg.length < 20 ? t.includes(msg) : (t.includes(msg.slice(0, 30)) || t.includes(msg))); };
                        try {
                          const range = document.createRange();
                          range.selectNodeContents(inp);
                          range.collapse(false);
                          window.getSelection().removeAllRanges();
                          window.getSelection().addRange(range);
                          insertMessageText(inp, msg);
                          inp.dispatchEvent(new InputEvent('input', { bubbles: true }));
                        } catch (_) {}
                        if (!hasText()) {
                          try {
                            insertMessageText(inp, msg);
                            inp.dispatchEvent(new InputEvent('input', { bubbles: true }));
                          } catch (_) {}
                        }
                        setTimeout(() => {
                          if (!hasText()) { res(false); return; }
                          inp.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, bubbles: true }));
                          inp.dispatchEvent(new KeyboardEvent('keypress', { key: 'Enter', code: 'Enter', keyCode: 13, bubbles: true }));
                          inp.dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter', code: 'Enter', keyCode: 13, bubbles: true }));
                          const sendBtn = document.querySelector('[aria-label="Send"]') || document.querySelector('[aria-label="Send message"]') || document.querySelector('[aria-label="Press Enter to send"]');
                          if (sendBtn) sendBtn.click();
                          setTimeout(() => {
                            const cleared = getText() === '' || !inp.isConnected;
                            res(cleared);
                          }, 4000);
                        }, 800);
                      }
                      // If encryption notice: click Continue, then try (with retries)
                      setTimeout(() => {
                        clickContinueIfPresent();
                        setTimeout(() => tryTypeAndSend(0), 6000);
                      }, 6000);
                    });
                  },
                  args: [messageText],
                }).then((results) => {
                  const ok = results?.[0]?.result === true;
                  setTimeout(() => {
                    chrome.tabs.remove(tabId).catch(() => { });
                    resolve(ok ? { success: true } : { success: false, error: 'Messenger: message input not found or send failed. Ensure you can message this user.' });
                  }, 1500);
                }).catch(() => {
                  chrome.tabs.remove(tabId).catch(() => { });
                  resolve({ success: false, error: 'Could not type or send message in Messenger' });
                });
              }, 7500);
            }).catch(() => {
              chrome.tabs.remove(tabId).catch(() => { });
              resolve({ success: false, error: 'Could not click Message button on profile' });
            });
          }, 4000);
        }
      };
      chrome.tabs.onUpdated.addListener(listener);
      setTimeout(() => {
        chrome.tabs.onUpdated.removeListener(listener);
        chrome.tabs.remove(tabId).catch(() => { });
        resolve({ success: false, error: 'Timeout loading profile' });
      }, 65000);
    });
  });
}

/**
 * Open post URL in a new pinned tab, wait for load, then send START_AUTOMATION to content script.
 * Automation runs in the pinned tab (comment section visible).
 * Uses latest post from storage so Reset (processedCommentIds) always takes effect.
 */
function isPostUrl(url) {
  if (!url || typeof url !== 'string') return false;
  const u = url.trim();
  if (!u.startsWith('http') || !u.includes('facebook.com')) return false;
  if (/^https?:\/\/(www\.)?facebook\.com\/?(\?.*)?$/i.test(u.replace(/#.*/, ''))) return false;
  return /permalink|story_fbid|story_fbid=|posts\/\d+|pfbid|fbid=|groups\/\d+\/permalink|share\/p\/|\/reel\//i.test(u);
}

function urlMatchesPost(tabUrl, postUrl) {
  if (!tabUrl || !postUrl) return false;
  const norm = u => (u || '').trim().replace(/\s/g, '').replace(/#.*/, '').replace(/\&comment_id=\d+/gi, '').replace(/\?comment_id=\d+&/g, '?').replace(/\?comment_id=\d+$/g, '').replace(/\?&/g, '?').replace(/&&/g, '&').replace(/\?$/g, '');
  const a = norm(tabUrl);
  const b = norm(postUrl);
  const getStory = u => (u.match(/story_fbid=([^&]+)/i) || u.match(/pfbid=([^&]+)/i) || [])[1];
  const getId = u => (u.match(/[?&]id=(\d+)/i) || [])[1];
  const aStory = getStory(a), bStory = getStory(b);
  const aId = getId(a), bId = getId(b);
  if (aStory && bStory && aStory === bStory) return true;
  if (aId && bId && aId === bId) return !aStory || !bStory || aStory === bStory;
  return a.split('?')[0] === b.split('?')[0] && (a.includes('permalink') === b.includes('permalink') || (aStory && bStory));
}

function buildConfig(post) {
  const replies = post.replyTemplates;
  const fallbacks = post.fallbackTemplates;
  return {
    id: post.id,
    keywords: post.keywords || '',
    replyTemplates: Array.isArray(replies) ? replies : (replies || '').toString().split('\n').map(s => String(s).trim()).filter(Boolean),
    fallbackTemplates: Array.isArray(fallbacks) ? fallbacks : (fallbacks || '').toString().split('\n').map(s => String(s).trim()).filter(Boolean),
    fallbackEnabled: post.fallbackEnabled !== false,
    tagUser: post.tagUser !== false,
    sendDm: post.sendDm !== false,
    messageGroupId: post.messageGroupId || '',
    dmMessage: post.dmMessage || '',
    minDelaySeconds: parseInt(post.minDelaySeconds, 10) || 60,
    randomDelaySeconds: parseInt(post.randomDelaySeconds, 10) || 30,
    pauseAfterReplies: parseInt(post.pauseAfterReplies, 10) || 0,
    cooldownMinutes: parseInt(post.cooldownMinutes, 10) || 5,
    engagementAware: post.engagementAware !== false,
    processedCommentIds: post.processedCommentIds || [],
    repliesSent: post.repliesSent || 0,
  };
}

async function startAutomationForTab(tabId, pageUrl, sender) {
  const url = (pageUrl || '').trim();
  if (!url || !isPostUrl(url)) return { success: false, error: 'Not a valid post URL' };
  const posts = await getPosts();
  let match = null;
  for (const [id, post] of Object.entries(posts || {})) {
    const postUrl = (post.postUrl || post.permalink || '').trim();
    if (postUrl && urlMatchesPost(url, postUrl)) { match = { id, post }; break; }
  }
  if (!match) return { success: false, error: 'No automation configured for this post. Add this post in the extension first (use "Use Automate Commentor" on the post or add manually).' };
  const { id: postId, post } = match;
  const stored = await getPost(postId);
  let config = buildConfig(stored || post);
  if (stored) config = { ...config, processedCommentIds: stored.processedCommentIds || [], repliesSent: stored.repliesSent || 0 };
  const payload = { type: 'START_AUTOMATION', postId, config, postName: post.name || 'Post', postDescription: post.description || '', expectedPostUrl: post.postUrl || post.permalink || url };
  const targetId = tabId || sender?.tab?.id;
  if (!targetId) return { success: false, error: 'Tab not found' };
  try {
    const response = await chrome.tabs.sendMessage(targetId, payload);
    if (response && response.ok === false && response.error) return { success: false, error: response.error };
    const active = await getActiveAutomations();
    active[postId] = { ...active[postId], automationTabId: targetId, state: 'running', updatedAt: Date.now() };
    await chrome.storage.local.set({ [STORAGE_KEYS.ACTIVE_AUTOMATIONS]: active });
    await chrome.tabs.update(targetId, { active: true });
    return { success: true, tabId: targetId };
  } catch (e) {
    return { success: false, error: e?.message || 'Content script not ready. Try refreshing the page.' };
  }
}

async function startAutomationInPinnedTab(postId, config, postUrl, postName, postDescription) {
  const url = (postUrl || '').trim();
  if (!url) return { success: false, error: 'No post URL. Edit this post and add the direct link to the Facebook post (e.g. copy the permalink from the post).' };
  if (!isPostUrl(url)) {
    return { success: false, error: 'Post URL must be the direct link to the post (permalink), not the Facebook home page. Edit the post and paste the post link (e.g. from "Copy link" on the post).' };
  }
  const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });

  // Use current tab only when it matches the post the user selected to start (requested url).
  // Otherwise we would run a different post's automation when another post's tab is active.
  if (activeTab && activeTab.url && isPostUrl(activeTab.url)) {
    const tabUrl = (activeTab.url || '').trim();
    if (urlMatchesPost(tabUrl, url)) {
      const stored = await getPost(postId);
      const finalConfig = { ...config, processedCommentIds: stored?.processedCommentIds || config.processedCommentIds || [], repliesSent: stored?.repliesSent ?? config.repliesSent ?? 0 };
      const cleanTabUrl = tabUrl.replace(/\&comment_id=\d+/, '').replace(/\?comment_id=\d+&/, '?').replace(/\?comment_id=\d+$/, '').replace(/\?&/, '?').replace(/&&/, '&').replace(/\?$/, '') || tabUrl;
      const payload = { type: 'START_AUTOMATION', postId, config: finalConfig, postName: postName || config?.name, postDescription: postDescription || '', expectedPostUrl: cleanTabUrl };
      try {
        const response = await chrome.tabs.sendMessage(activeTab.id, payload);
        if (response && response.ok === false && response.error) {
          return { success: false, error: response.error };
        }
        const active = await getActiveAutomations();
        active[postId] = { ...active[postId], automationTabId: activeTab.id, state: 'running', updatedAt: Date.now() };
        await chrome.storage.local.set({ [STORAGE_KEYS.ACTIVE_AUTOMATIONS]: active });
        return { success: true, tabId: activeTab.id };
      } catch (e) {
        return { success: false, error: (e?.message || 'Content script not ready. Refresh the post page and try again.') };
      }
    }
    // Current tab is a different post; fall through to open/find the requested post's tab
  }

  const stored = await getPost(postId);
  if (stored) {
    config = { ...config, repliesSent: stored.repliesSent || 0 };
  }
  config = { ...config, processedCommentIds: stored?.processedCommentIds || config.processedCommentIds || [] };
  const cleanUrl = url.replace(/\&comment_id=\d+/, '').replace(/\?comment_id=\d+&/, '?').replace(/\?comment_id=\d+$/, '').replace(/\?&/, '?').replace(/&&/, '&').replace(/\?$/, '') || url;
  const payload = { type: 'START_AUTOMATION', postId, config, postName: postName || config?.name, postDescription: postDescription || '', expectedPostUrl: cleanUrl };
  const tabs = await chrome.tabs.query({ url: ['*://www.facebook.com/*', '*://facebook.com/*', '*://m.facebook.com/*'] });
  const existingTab = tabs.find(t => isPostUrl(t.url) && urlMatchesPost(t.url, url));
  if (existingTab) {
    if (existingTab.url && existingTab.url.includes('comment_id=')) {
      try {
        await chrome.tabs.update(existingTab.id, { url: cleanUrl });
        await new Promise(r => setTimeout(r, 4000));
      } catch (_) { }
    }
    try {
      const response = await chrome.tabs.sendMessage(existingTab.id, payload);
      if (response && response.ok === false && response.error) {
        return { success: false, error: response.error };
      }
      const active = await getActiveAutomations();
      active[postId] = { ...active[postId], automationTabId: existingTab.id, state: 'running', updatedAt: Date.now() };
      await chrome.storage.local.set({ [STORAGE_KEYS.ACTIVE_AUTOMATIONS]: active });
      await chrome.tabs.update(existingTab.id, { active: true });
      return { success: true, tabId: existingTab.id };
    } catch (e) {
    }
  }
  const tab = await chrome.tabs.create({
    url: cleanUrl,
    active: false,
    pinned: true,
  });
  const tabId = tab.id;
  await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      chrome.tabs.onUpdated.removeListener(listener);
      resolve();
    }, 30000);
    const listener = (id, changeInfo) => {
      if (id === tabId && changeInfo.status === 'complete') {
        chrome.tabs.onUpdated.removeListener(listener);
        clearTimeout(timeout);
        setTimeout(resolve, 2000);
      }
    };
    chrome.tabs.onUpdated.addListener(listener);
  });
  const active = await getActiveAutomations();
  active[postId] = { ...active[postId], automationTabId: tabId, state: 'running', updatedAt: Date.now() };
  await chrome.storage.local.set({ [STORAGE_KEYS.ACTIVE_AUTOMATIONS]: active });
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const response = await chrome.tabs.sendMessage(tabId, payload);
      if (response && response.ok === false && response.error) {
        return { success: false, error: response.error };
      }
      return { success: true, tabId };
    } catch (e) {
      if (attempt < 2 && (e.message || '').includes('Receiving end does not exist')) {
        await new Promise(r => setTimeout(r, 1200));
        continue;
      }
      return { success: false, error: e.message };
    }
  }
  return { success: false, error: 'Content script not ready' };
}

async function sendStopToAutomationTab(postId) {
  const active = await getActiveAutomations();
  const tabId = active[postId]?.automationTabId;
  if (tabId) {
    try {
      await chrome.tabs.sendMessage(tabId, { type: 'STOP_AUTOMATION', postId });
    } catch (_) { }
  }
  const tabs = await chrome.tabs.query({ url: ['*://www.facebook.com/*', '*://facebook.com/*', '*://m.facebook.com/*'] });
  for (const tab of tabs) {
    try {
      await chrome.tabs.sendMessage(tab.id, { type: 'STOP_AUTOMATION', postId });
    } catch (_) { }
  }
  return { success: true };
}
