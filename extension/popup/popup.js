/**
 * Automate Commentor - Popup Script
 * Page-based navigation: Home, Segments, Groups, General
 */

const bg = chrome.runtime;

// ============ PAGES ============
const PAGES = { HOME: 'home', INSTRUCTION: 'instruction', SEGMENTS: 'segments', SEGMENT_FORM: 'segment-form', GROUPS: 'groups', GROUP_FORM: 'group-form', GENERAL: 'general', CHANGE_PASSWORD: 'change-password' };
let currentSegmentId = null;
let currentGroupId = null;

function showPage(pageId) {
  document.querySelectorAll('.page').forEach(p => {
    p.classList.toggle('hidden', p.dataset.page !== pageId);
  });
}

function escapeHtml(s) {
  if (!s) return '';
  const d = document.createElement('div');
  d.textContent = s;
  return d.innerHTML;
}

/** Show a toast message (replaces alert for non-blocking feedback). type: 'success' | 'error' | 'info' */
function showToast(message, type = 'info') {
  const container = document.getElementById('toastContainer');
  if (!container) return;
  const el = document.createElement('div');
  el.className = `toast toast--${type}`;
  el.setAttribute('role', 'alert');
  el.textContent = message;
  container.appendChild(el);
  requestAnimationFrame(() => el.classList.add('toast--visible'));
  const t = setTimeout(() => {
    el.classList.remove('toast--visible');
    setTimeout(() => el.remove(), 300);
  }, 3200);
  el.addEventListener('click', () => {
    clearTimeout(t);
    el.classList.remove('toast--visible');
    setTimeout(() => el.remove(), 300);
  });
}

function send(type, data = {}) {
  return bg.sendMessage({ type, ...data });
}

// ============ HOME / CARDS ============
async function loadAndRenderCards() {
  const posts = await send('GET_POSTS').catch(() => ({}));
  const active = await send('GET_ACTIVE_AUTOMATIONS').catch(() => ({}));
  const container = document.getElementById('cardsList');

  if (!posts || Object.keys(posts).length === 0) {
    container.innerHTML = '<div class="empty-state">No automations yet. Click + to add a post, or use "Use Automate Commentor" on a Facebook post.</div>';
    return;
  }

  container.innerHTML = Object.entries(posts).map(([id, post]) => {
    const state = active[id]?.state || 'stopped';
    const repliesSent = active[id]?.repliesSent ?? post.repliesSent ?? 0;
    const processedCount = active[id]?.processedCount ?? 0;
    const totalComments = processedCount || '—';
    const isRunning = state === 'running';
    const isPaused = state === 'paused';
    const title = (post.name || 'Untitled').slice(0, 80);
    const description = (post.description || '').slice(0, 120);
    return `
      <div class="post-card" data-post-id="${id}">
        <div class="card-left">
          <div class="card-title">${escapeHtml(title)}</div>
          <div class="card-desc">${escapeHtml(description)}</div>
          <div class="card-actions"><button type="button" class="btn-view" data-view-post="${id}" title="Open this post in a new tab">👁 View Post</button></div>
          <div class="card-footer">
            <button class="btn-reset" data-reset="${id}" title="Clear already-replied list so you can run automation again on all comments">🔄 Reset</button>
            <button class="btn-edit" data-edit="${id}" title="Edit">✏️</button>
            <button class="btn-delete" data-delete="${id}" title="Delete">🗑️</button>
          </div>
        </div>
        <div class="card-right">
          <span class="card-status-badge card-status-badge--${isRunning ? 'running' : isPaused ? 'paused' : 'stopped'}">${isRunning ? 'Running' : isPaused ? 'Paused' : 'Stopped'}</span>
          <button class="btn-play ${isPaused ? 'paused' : ''}" data-play="${id}" aria-label="${isRunning ? 'Pause' : 'Start'}">${isRunning ? '⏸' : '▶'}</button>
          <span class="card-status">${repliesSent}/${totalComments}</span>
        </div>
      </div>
    `;
  }).join('');

  container.querySelectorAll('[data-play]').forEach(btn => btn.addEventListener('click', () => handlePlay(btn.dataset.play)));
  container.querySelectorAll('[data-reset]').forEach(btn => btn.addEventListener('click', () => handleReset(btn.dataset.reset)));
  container.querySelectorAll('[data-edit]').forEach(btn => btn.addEventListener('click', () => openConfigInNewTab(btn.dataset.edit)));
  container.querySelectorAll('[data-delete]').forEach(btn => btn.addEventListener('click', () => handleDelete(btn.dataset.delete)));
  container.querySelectorAll('[data-view-post]').forEach(btn => btn.addEventListener('click', () => handleViewPost(btn.dataset.viewPost)));
}

function isFacebookPostUrl(url) {
  if (!url || !url.startsWith('http') || !url.includes('facebook.com')) return false;
  if (/^https?:\/\/(www\.)?facebook\.com\/?(\?.*)?$/i.test(url.replace(/#.*/, ''))) return false;
  return /permalink|story_fbid|pfbid|posts\/\d+|fbid=|groups\/\d+\/permalink|share\/p\/|\/reel\//i.test(url);
}

async function handleViewPost(postId) {
  if (!postId) return;
  const posts = await send('GET_POSTS').catch(() => ({}));
  const post = posts[postId];
  let url = (post && (post.postUrl || post.permalink || '')).trim();
  if (!url || !url.startsWith('http')) {
    const pending = await send('GET_PENDING_PERMALINK', { postId }).catch(() => '');
    if (pending && pending.startsWith('http')) {
      url = pending;
      if (post) {
        post.postUrl = url;
        await send('SAVE_POST', { post }).catch(() => { });
      }
    }
  }
  if (!url || !url.startsWith('http')) {
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (tab?.url && isFacebookPostUrl(tab.url)) {
        url = tab.url.split('#')[0];
        if (post) {
          post.postUrl = url;
          await send('SAVE_POST', { post }).catch(() => { });
        }
      }
    } catch (_) { }
  }
  if (!url || !url.startsWith('http')) {
    showToast('No post URL set. Edit this post (✏️) and add the Facebook post link.', 'error');
    return;
  }
  try {
    chrome.tabs.create({ url });
  } catch (_) {
    window.open(url, '_blank');
  }
}

async function handleReset(postId) {
  if (!postId) return;
  if (!confirm('Clear "already replied" list for this post? You can run automation again on all comments.')) return;
  await send('RESET_POST_PROCESSED', { postId }).catch(() => { });
  showToast('Already-replied list cleared. You can run automation again.', 'success');
  loadAndRenderCards();
}

async function handlePlay(postId) {
  const posts = await send('GET_POSTS');
  const active = await send('GET_ACTIVE_AUTOMATIONS');
  const post = posts[postId];
  if (!post) return;
  const current = active[postId]?.state || 'stopped';

  if (current === 'running') {
    await send('SET_AUTOMATION_STATE', { postId, state: 'paused' });
    await send('SEND_STOP_TO_AUTOMATION_TAB', { postId });
  } else if (current === 'paused' || current === 'stopped') {
    let postUrl = (post.postUrl || post.permalink || '').trim();
    if (!postUrl) {
      const pending = await send('GET_PENDING_PERMALINK', { postId }).catch(() => '');
      if (pending && pending.startsWith('http')) {
        postUrl = pending;
        post.postUrl = postUrl;
        await send('SAVE_POST', { post }).catch(() => { });
      }
    }
    if (!postUrl) {
      try {
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        if (tab?.url && isFacebookPostUrl(tab.url)) {
          postUrl = tab.url.split('#')[0];
          post.postUrl = postUrl;
          await send('SAVE_POST', { post }).catch(() => { });
        }
      } catch (_) { }
    }
    if (!postUrl) {
      showToast('No post URL set. Edit this post (✏️) and add the Facebook post link.', 'error');
      return;
    }
    const config = buildConfig(post);
    const hasReplies = (config.replyTemplates && config.replyTemplates.length > 0);
    const hasFallbacks = (config.fallbackTemplates && config.fallbackTemplates.length > 0);
    if (!hasReplies && !hasFallbacks) {
      showToast('Add at least one reply message (main or fallback) in Edit before starting.', 'error');
      return;
    }
    await send('SET_AUTOMATION_STATE', { postId, state: 'running' });
    const result = await send('START_AUTOMATION_IN_PINNED_TAB', {
      postId,
      config,
      postUrl,
      postName: post.name || 'Post',
      postDescription: post.description || '',
    }).catch((e) => ({ success: false, error: e?.message || 'Failed to start' }));
    if (result && result.success === false && result.error) {
      showToast(result.error, 'error');
      await send('SET_AUTOMATION_STATE', { postId, state: 'stopped' });
      return;
    }
  }
  loadAndRenderCards();
}

function buildConfig(post) {
  const replies = post.replyTemplates;
  const fallbacks = post.fallbackTemplates;
  return {
    id: post.id,
    keywords: post.keywords || '',
    replyTemplates: Array.isArray(replies) ? replies : (replies || '').split('\n').map(s => s.trim()).filter(Boolean),
    fallbackTemplates: Array.isArray(fallbacks) ? fallbacks : (fallbacks || '').split('\n').map(s => s.trim()).filter(Boolean),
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

async function sendToTab(type, data) {
  const tabs = await chrome.tabs.query({ url: ['*://www.facebook.com/*', '*://facebook.com/*'] });
  for (const tab of tabs) {
    try { await chrome.tabs.sendMessage(tab.id, { type, ...data }); } catch (_) { }
  }
}

async function handleDelete(postId) {
  if (!confirm('Remove this automation?')) return;
  await send('DELETE_POST', { postId });
  await send('SEND_STOP_TO_AUTOMATION_TAB', { postId });
  loadAndRenderCards();
}

// ============ SEGMENTS PAGE ============
async function loadSegmentsPage() {
  const segments = (await send('GET_MESSAGE_SEGMENTS')) || [];
  const container = document.getElementById('segmentsList');
  if (segments.length === 0) {
    container.innerHTML = '<div class="empty-state">No segments yet. Click Add to create one.</div>';
    return;
  }
  container.innerHTML = segments.map(s => `
    <div class="list-item" data-id="${s.id}">
      <span class="list-item-name">${escapeHtml(s.name || 'Untitled')}</span>
      <button class="btn-edit-small" data-edit-seg="${s.id}">✏️ Edit</button>
      <button class="btn-delete-small" data-del-seg="${s.id}">🗑️</button>
    </div>
  `).join('');
  container.querySelectorAll('[data-edit-seg]').forEach(btn => btn.addEventListener('click', () => openSegmentForm(btn.dataset.editSeg)));
  container.querySelectorAll('[data-del-seg]').forEach(btn => btn.addEventListener('click', () => deleteSegment(btn.dataset.delSeg)));
}

async function deleteSegment(id) {
  const segs = (await send('GET_MESSAGE_SEGMENTS')) || [];
  await send('SAVE_MESSAGE_SEGMENTS', { segments: segs.filter(x => x.id !== id) });
  loadSegmentsPage();
}

function openSegmentForm(segmentId = null) {
  currentSegmentId = segmentId;
  document.getElementById('segmentFormTitle').textContent = segmentId ? 'Edit Message Segment' : 'Create Message Segment';
  if (segmentId) {
    send('GET_MESSAGE_SEGMENTS').then(segs => {
      const s = (segs || []).find(x => x.id === segmentId);
      if (s) {
        document.getElementById('segmentTitle').value = s.name || '';
        document.getElementById('segmentVariations').value = (s.variations || []).join('\n');
      }
    });
  } else {
    document.getElementById('segmentTitle').value = '';
    document.getElementById('segmentVariations').value = '';
  }
  showPage(PAGES.SEGMENT_FORM);
}

// Segment form: placeholder chips
document.querySelectorAll('.chip')?.forEach(chip => {
  chip.addEventListener('click', () => {
    const ta = document.getElementById('segmentVariations');
    const insert = chip.dataset.insert;
    const start = ta.selectionStart;
    const end = ta.selectionEnd;
    ta.value = ta.value.slice(0, start) + insert + ta.value.slice(end);
    ta.focus();
  });
});

async function saveSegment() {
  const title = document.getElementById('segmentTitle').value.trim() || 'Untitled';
  const variations = document.getElementById('segmentVariations').value.split('\n').map(s => s.trim()).filter(Boolean);
  const segments = (await send('GET_MESSAGE_SEGMENTS')) || [];
  if (currentSegmentId) {
    const idx = segments.findIndex(s => s.id === currentSegmentId);
    if (idx >= 0) {
      segments[idx] = { ...segments[idx], name: title, variations };
    }
  } else {
    segments.push({ id: `seg_${Date.now()}`, name: title, variations });
  }
  await send('SAVE_MESSAGE_SEGMENTS', { segments });
  showToast('Message segment saved.', 'success');
  showPage(PAGES.SEGMENTS);
  loadSegmentsPage();
}

// ============ GROUPS PAGE ============
async function loadGroupsPage() {
  const groups = (await send('GET_MESSAGE_GROUPS')) || [];
  const container = document.getElementById('groupsList');
  if (groups.length === 0) {
    container.innerHTML = '<div class="empty-state">No groups yet. Click Add to create one.</div>';
    return;
  }
  container.innerHTML = groups.map(g => `
    <div class="list-item" data-id="${g.id}">
      <span class="list-item-name">${escapeHtml(g.name || 'Untitled')}</span>
      <button class="btn-edit-small" data-edit-grp="${g.id}">✏️ Edit</button>
      <button class="btn-delete-small" data-del-grp="${g.id}">🗑️</button>
    </div>
  `).join('');
  container.querySelectorAll('[data-edit-grp]').forEach(btn => btn.addEventListener('click', () => openGroupForm(btn.dataset.editGrp)));
  container.querySelectorAll('[data-del-grp]').forEach(btn => btn.addEventListener('click', () => deleteGroup(btn.dataset.delGrp)));
}

async function deleteGroup(id) {
  const grps = (await send('GET_MESSAGE_GROUPS')) || [];
  await send('SAVE_MESSAGE_GROUPS', { groups: grps.filter(x => x.id !== id) });
  loadGroupsPage();
}

let messageSetBlocks = [];

function openGroupForm(groupId = null) {
  currentGroupId = groupId;
  document.getElementById('groupFormTitle').textContent = groupId ? 'Edit Message Group' : 'Create Message Group';
  const titleEl = document.getElementById('groupTitle');
  if (groupId) {
    send('GET_MESSAGE_GROUPS').then(grps => {
      const g = (grps || []).find(x => x.id === groupId);
      if (g) {
        titleEl.value = g.name || '';
        messageSetBlocks = Array.isArray(g.blocks) && g.blocks.length ? g.blocks.map(b => ({ ...b })) : [];
        renderMessageSetBlocks();
      }
    });
  } else {
    titleEl.value = '';
    messageSetBlocks = [];
    renderMessageSetBlocks();
  }
  document.getElementById('blockDropdown').classList.add('hidden');
  document.getElementById('keywordsDropdown').classList.add('hidden');
  showPage(PAGES.GROUP_FORM);
}

function renderMessageSetBlocks() {
  const container = document.getElementById('messageSetBlocks');
  send('GET_MESSAGE_SEGMENTS').then(segs => {
    const segments = segs || [];
    container.innerHTML = messageSetBlocks.map((b, i) => {
      let inner = '';
      if (b.type === 'segment') {
        const opts = segments.map(s => `<option value="${s.id}" ${b.segmentId === s.id ? 'selected' : ''}>${escapeHtml(s.name || s.id)}</option>`).join('');
        inner = `<select class="block-segment-select form-control" data-i="${i}">${opts || '<option>No segments</option>'}</select>`;
      } else if (b.type === 'static') {
        if (b.editing === true) {
          inner = `
            <div class="static-text-editor">
              <textarea class="form-control static-text-input" data-i="${i}" rows="2" placeholder="I am Jon Vaughn">${escapeHtml(b.text || '')}</textarea>
              <div class="static-text-actions">
                <button type="button" class="btn btn-sm btn-done static-done" data-i="${i}">✓ Done</button>
              </div>
            </div>
          `;
        } else {
          inner = `<span class="static-preview">"${escapeHtml((b.text || '').slice(0, 40))}${(b.text || '').length > 40 ? '...' : ''}"</span>`;
        }
      } else if (b.type === 'keyword') {
        const removeBtn = `<button type="button" class="remove-block remove-block-keyword" data-i="${i}" aria-label="Remove">×</button>`;
        inner = `<span class="keyword-display">${escapeHtml(b.keyword || '')}</span>${removeBtn}`;
        return `<div class="msg-block msg-block-${b.type}" data-i="${i}">${inner}</div>`;
      } else {
        inner = '';
      }
      return `<div class="msg-block msg-block-${b.type}" data-i="${i}">${inner}<button class="remove-block" data-i="${i}">🗑️</button></div>`;
    }).join('');

    container.querySelectorAll('.remove-block').forEach(btn => {
      btn.addEventListener('click', () => {
        const i = parseInt(btn.dataset.i, 10);
        messageSetBlocks.splice(i, 1);
        renderMessageSetBlocks();
      });
    });
    container.querySelectorAll('.block-segment-select').forEach(sel => {
      sel.addEventListener('change', () => {
        const i = parseInt(sel.dataset.i, 10);
        if (messageSetBlocks[i]?.type === 'segment') messageSetBlocks[i].segmentId = sel.value;
      });
    });
    container.querySelectorAll('.static-text-input').forEach(ta => {
      ta.addEventListener('input', () => {
        const i = parseInt(ta.dataset.i, 10);
        if (messageSetBlocks[i]?.type === 'static') messageSetBlocks[i].text = ta.value;
      });
    });
    container.querySelectorAll('.static-done').forEach(btn => {
      btn.addEventListener('click', () => {
        const i = parseInt(btn.dataset.i, 10);
        if (messageSetBlocks[i]?.type === 'static') {
          const ta = container.querySelector(`.static-text-input[data-i="${i}"]`);
          if (ta) messageSetBlocks[i].text = ta.value;
          messageSetBlocks[i].editing = false;
        }
        renderMessageSetBlocks();
      });
    });
    container.querySelectorAll('.static-preview').forEach(sp => {
      sp.addEventListener('click', () => {
        const i = parseInt(sp.closest('.msg-block')?.dataset.i, 10);
        if (messageSetBlocks[i]?.type === 'static') {
          messageSetBlocks[i].editing = true;
          renderMessageSetBlocks();
        }
      });
    });
  });
}

document.getElementById('btnAddBlock')?.addEventListener('click', (e) => {
  e.stopPropagation();
  const dd = document.getElementById('blockDropdown');
  const kw = document.getElementById('keywordsDropdown');
  kw.classList.add('hidden');
  dd.classList.toggle('hidden');
});

document.addEventListener('click', () => {
  document.getElementById('blockDropdown')?.classList.add('hidden');
  document.getElementById('keywordsDropdown')?.classList.add('hidden');
});

document.getElementById('blockDropdown')?.addEventListener('click', async (e) => {
  const opt = e.target.closest('.dropdown-item[data-type]');
  if (!opt) return;
  const type = opt.dataset.type;
  const dd = document.getElementById('blockDropdown');
  const kw = document.getElementById('keywordsDropdown');

  if (type === 'keyword') {
    e.stopPropagation(); // prevent document click from closing the sub-menu
    dd.classList.add('hidden');
    kw.classList.toggle('hidden');
    return;
  }
  dd.classList.add('hidden');
  kw.classList.add('hidden');

  if (type === 'segment') {
    const segments = (await send('GET_MESSAGE_SEGMENTS')) || [];
    if (segments.length === 0) {
      showToast('Create a message segment first (Menu → Segments).', 'info');
      return;
    }
    messageSetBlocks.push({ type: 'segment', segmentId: segments[0].id });
  } else if (type === 'static') {
    messageSetBlocks.push({ type: 'static', text: '', editing: true });
  }
  renderMessageSetBlocks();
});

document.getElementById('keywordsDropdown')?.addEventListener('click', (e) => {
  const opt = e.target.closest('.keyword-insert');
  if (!opt) return;
  const v = opt.dataset.var;
  messageSetBlocks.push({ type: 'keyword', keyword: v });
  document.getElementById('keywordsDropdown').classList.add('hidden');
  document.getElementById('blockDropdown').classList.add('hidden');
  renderMessageSetBlocks();
});

function buildContentFromBlocks(blocks) {
  if (!blocks || !blocks.length) return '';
  const parts = [];
  for (const b of blocks) {
    if (b.type === 'segment' && b.segmentId) parts.push(`[Segment: ${b.segmentId}]`);
    else if (b.type === 'static' && b.text) parts.push(b.text);
    else if (b.type === 'keyword' && b.keyword) parts.push(b.keyword);
  }
  return parts.join(' ');
}

async function saveGroup() {
  const title = document.getElementById('groupTitle').value.trim() || 'Untitled';
  const blocks = messageSetBlocks.map(b => ({ ...b, editing: undefined }));
  const content = buildContentFromBlocks(blocks);
  const segmentIds = blocks.filter(b => b.type === 'segment').map(b => b.segmentId);
  const groups = (await send('GET_MESSAGE_GROUPS')) || [];
  if (currentGroupId) {
    const idx = groups.findIndex(g => g.id === currentGroupId);
    if (idx >= 0) groups[idx] = { ...groups[idx], name: title, content, segmentIds, blocks };
  } else {
    groups.push({ id: `grp_${Date.now()}`, name: title, content, segmentIds, blocks });
  }
  await send('SAVE_MESSAGE_GROUPS', { groups });
  showToast('Message group saved.', 'success');
  showPage(PAGES.GROUPS);
  loadGroupsPage();
}

// ============ GENERAL PAGE ============
async function loadGeneralPage() {
  const settings = (await send('GET_SETTINGS')) || {};
  const list = settings.savedPosts || [];
  document.getElementById('generalPostUrl').value = '';
  const container = document.getElementById('generalSavedList');
  container.innerHTML = list.map((item, i) => `
    <div class="saved-item">
      <span>${escapeHtml(item.name || item.url || 'Item')}</span>
      <button class="btn-delete-small" data-del-gen="${i}">🗑️</button>
    </div>
  `).join('');
  container.querySelectorAll('[data-del-gen]').forEach(btn => {
    btn.addEventListener('click', () => removeGeneralSaved(parseInt(btn.dataset.delGen, 10)));
  });
}

async function removeGeneralSaved(index) {
  const settings = (await send('GET_SETTINGS')) || {};
  const list = settings.savedPosts || [];
  list.splice(index, 1);
  await send('SAVE_SETTINGS', { settings: { ...settings, savedPosts: list } });
  loadGeneralPage();
}

document.getElementById('btnSaveGeneralUrl')?.addEventListener('click', async () => {
  const url = document.getElementById('generalPostUrl').value.trim();
  if (!url) return;
  const settings = (await send('GET_SETTINGS')) || {};
  const list = settings.savedPosts || [];
  list.push({ name: url.replace(/^https?:\/\//, '').split('/')[0] || 'Post', url });
  await send('SAVE_SETTINGS', { settings: { ...settings, savedPosts: list } });
  document.getElementById('generalPostUrl').value = '';
  loadGeneralPage();
});

document.getElementById('btnGeneralStart')?.addEventListener('click', () => {
  showPage(PAGES.HOME);
  loadAndRenderCards();
});

// ============ CONFIG MODAL (Add/Edit Post) ============
const configModal = document.getElementById('configModal');
const fallbackGroup = document.querySelector('.fallback-group');

/** Open the post's settings page in a new tab (Edit from card). */
async function openConfigInNewTab(postId) {
  if (!postId) return;
  const post = await send('GET_POST', { postId }).catch(() => null);
  const postUrl = post?.postUrl || '';
  const title = (post?.name || 'Post').slice(0, 200);
  const params = new URLSearchParams({ postId, postUrl, title });
  const url = chrome.runtime.getURL(`settings/settings.html?${params.toString()}`);
  await send('OPEN_SETTINGS_TAB', { url }).catch(() => { window.open(url, '_blank'); });
  window.close();
}

async function openConfigModal(postId = null) {
  document.getElementById('configTitle').textContent = postId ? 'Edit Post Automation' : 'Add Post Automation';
  document.getElementById('configPostId').value = postId || '';

  if (postId) {
    const post = await send('GET_POST', { postId });
    if (post) {
      document.getElementById('configName').value = post.name || '';
      document.getElementById('configUrl').value = post.postUrl || '';
      document.getElementById('configKeywords').value = post.keywords || '';
      document.getElementById('configReplies').value = Array.isArray(post.replyTemplates)
        ? post.replyTemplates.join('\n')
        : (post.replyTemplates || '');
      document.getElementById('configFallback').checked = post.fallbackEnabled !== false;
      document.getElementById('configFallbackReplies').value = Array.isArray(post.fallbackTemplates)
        ? post.fallbackTemplates.join('\n')
        : (post.fallbackTemplates || '');
      document.getElementById('configTagUser').checked = post.tagUser !== false;
      document.getElementById('configSendDm').checked = post.sendDm !== false;
      document.getElementById('configMessageGroup').value = post.messageGroupId || '';
      document.getElementById('configDmMessage').value = post.dmMessage || '';
      document.getElementById('configMinDelay').value = post.minDelaySeconds || 60;
      document.getElementById('configRandomDelay').value = post.randomDelaySeconds || 30;
      document.getElementById('configPauseAfter').value = post.pauseAfterReplies || 0;
      document.getElementById('configCooldown').value = post.cooldownMinutes || 5;
      document.getElementById('configEngagement').checked = post.engagementAware !== false;
    }
  } else {
    document.getElementById('configName').value = '';
    document.getElementById('configUrl').value = '';
    document.getElementById('configKeywords').value = '';
    document.getElementById('configReplies').value = 'I sent you a DM with more info!\nCheck your messages for the link.';
    document.getElementById('configFallback').checked = true;
    document.getElementById('configFallbackReplies').value = 'Wrong keyword, try again.';
    document.getElementById('configTagUser').checked = true;
    document.getElementById('configSendDm').checked = true;
    document.getElementById('configMessageGroup').value = '';
    document.getElementById('configDmMessage').value = 'Here is your link!';
    document.getElementById('configMinDelay').value = 60;
    document.getElementById('configRandomDelay').value = 30;
    document.getElementById('configPauseAfter').value = 0;
    document.getElementById('configCooldown').value = 5;
    document.getElementById('configEngagement').checked = true;
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab?.url && /facebook\.com/.test(tab.url)) document.getElementById('configUrl').value = tab.url;
  }

  fallbackGroup.classList.toggle('hidden', !document.getElementById('configFallback').checked);
  const groups = await send('GET_MESSAGE_GROUPS');
  const sel = document.getElementById('configMessageGroup');
  sel.innerHTML = '<option value="">— Simple text below —</option>' +
    (groups || []).map(g => `<option value="${g.id}">${escapeHtml(g.name || 'Unnamed')}</option>`).join('');
  configModal.classList.remove('hidden');
}

document.getElementById('configFallback')?.addEventListener('change', () => {
  fallbackGroup.classList.toggle('hidden', !document.getElementById('configFallback').checked);
});

async function saveConfig() {
  const postId = document.getElementById('configPostId').value;
  const id = postId || `post_${Date.now()}`;
  const post = {
    id, name: document.getElementById('configName').value.trim() || 'Untitled',
    postUrl: document.getElementById('configUrl').value.trim(),
    description: document.getElementById('configName').value.trim(),
    keywords: document.getElementById('configKeywords').value.trim(),
    replyTemplates: document.getElementById('configReplies').value,
    fallbackEnabled: document.getElementById('configFallback').checked,
    fallbackTemplates: document.getElementById('configFallbackReplies').value,
    tagUser: document.getElementById('configTagUser').checked,
    sendDm: document.getElementById('configSendDm').checked,
    messageGroupId: document.getElementById('configMessageGroup').value || '',
    dmMessage: document.getElementById('configDmMessage').value,
    minDelaySeconds: parseInt(document.getElementById('configMinDelay').value, 10) || 60,
    randomDelaySeconds: parseInt(document.getElementById('configRandomDelay').value, 10) || 30,
    pauseAfterReplies: parseInt(document.getElementById('configPauseAfter').value, 10) || 0,
    cooldownMinutes: parseInt(document.getElementById('configCooldown').value, 10) || 5,
    engagementAware: document.getElementById('configEngagement').checked,
  };
  await send('SAVE_POST', { post });
  configModal.classList.add('hidden');
  showToast(postId ? 'Automation updated.' : 'Automation added.', 'success');
  loadAndRenderCards();
}

// ============ EVENT BINDINGS ============
document.getElementById('btnAdd')?.addEventListener('click', () => showPage(PAGES.INSTRUCTION));
document.getElementById('btnCreateMyPro')?.addEventListener('click', () => {
  chrome.tabs.create({ url: 'https://www.facebook.com/' });
  showPage(PAGES.HOME);
  openConfigModal(null);
});

document.getElementById('btnMenu')?.addEventListener('click', (e) => {
  e.stopPropagation();
  document.getElementById('menuDropdown').classList.toggle('hidden');
});
document.addEventListener('click', () => document.getElementById('menuDropdown')?.classList.add('hidden'));
document.getElementById('menuDropdown')?.addEventListener('click', (e) => {
  document.getElementById('menuDropdown').classList.add('hidden');
  const action = e.target.closest('.dropdown-item')?.dataset.action;
  if (action === 'segments') { showPage(PAGES.SEGMENTS); loadSegmentsPage(); }
  else if (action === 'groups') { showPage(PAGES.GROUPS); loadGroupsPage(); }
  else if (action === 'general') { showPage(PAGES.GENERAL); loadGeneralPage(); }
  else if (action === 'change-password') { showPage(PAGES.CHANGE_PASSWORD); }
  else if (['manage-account', 'logout'].includes(action)) showToast('Account features require login.', 'info');
});

document.getElementById('btnAddSegment')?.addEventListener('click', () => openSegmentForm(null));
document.getElementById('btnSegmentBack')?.addEventListener('click', () => { showPage(PAGES.SEGMENTS); loadSegmentsPage(); });
document.getElementById('btnSaveSegment')?.addEventListener('click', saveSegment);

document.getElementById('btnAddGroup')?.addEventListener('click', () => openGroupForm(null));
document.getElementById('btnGroupBack')?.addEventListener('click', () => { showPage(PAGES.GROUPS); loadGroupsPage(); });
document.getElementById('btnSaveGroup')?.addEventListener('click', saveGroup);

document.getElementById('btnSaveConfig')?.addEventListener('click', saveConfig);
document.getElementById('btnCancelConfig')?.addEventListener('click', () => configModal.classList.add('hidden'));

// ============ CHANGE PASSWORD ============
document.getElementById('changePasswordForm')?.addEventListener('submit', (e) => {
  e.preventDefault();
  const current = document.getElementById('changePasswordCurrent').value;
  const newPwd = document.getElementById('changePasswordNew').value;
  const confirmPwd = document.getElementById('changePasswordConfirm').value;
  if (!current || !newPwd || !confirmPwd) {
    showToast('Please fill in all fields.', 'error');
    return;
  }
  if (newPwd !== confirmPwd) {
    showToast('New password and confirmation do not match.', 'error');
    return;
  }
  showToast('Password update requires login. Not available in offline mode.', 'info');
  document.getElementById('changePasswordCurrent').value = '';
  document.getElementById('changePasswordNew').value = '';
  document.getElementById('changePasswordConfirm').value = '';
});

// ============ FACEBOOK PAGE DETECTION ============
/** Returns true if the current tab is a Facebook page (www.facebook.com, facebook.com, m.facebook.com). */
async function isCurrentTabFacebook() {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.url) return false;
    const u = new URL(tab.url);
    const host = u.hostname.toLowerCase();
    return host === 'www.facebook.com' || host === 'facebook.com' || host === 'm.facebook.com';
  } catch {
    return false;
  }
}

// ============ INIT ============
async function init() {
  const isFacebook = await isCurrentTabFacebook();
  showPage(isFacebook ? PAGES.HOME : PAGES.INSTRUCTION);
  await loadAndRenderCards();

  const version = (chrome.runtime?.getManifest && chrome.runtime.getManifest().version) || '1.0.0';
  document.querySelectorAll('.popup-version').forEach(el => { el.textContent = version; });

  const pending = await send('GET_PENDING_ADD_POST');
  if (pending) {
    showPage(PAGES.HOME);
    openConfigModal(null);
    document.getElementById('configPostId').value = pending.postId;
    document.getElementById('configUrl').value = pending.postUrl || '';
    document.getElementById('configName').value = pending.postTitle || 'New Post';
  }
}

init();
