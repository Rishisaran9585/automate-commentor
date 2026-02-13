/**
 * Automate Commentor - Settings page (opened in new tab from Facebook post)
 * Reads postUrl, postId, title from URL params; VIEW POST opens the post; Save stores config.
 */

const bg = chrome?.runtime;

function send(type, data = {}) {
  if (!bg) return Promise.reject(new Error('No extension'));
  return bg.sendMessage({ type, ...data });
}

function getUrlParams() {
  const params = new URLSearchParams(window.location.search);
  const postId = params.get('postId') || '';
  return {
    postUrl: params.get('postUrl') || '',
    postId: postId || `post_${Date.now()}`,
    title: params.get('title') || 'Untitled Post',
    clone: params.get('clone') === '1',
  };
}

// Tag helpers: add/remove chips
function addTag(containerId, inputId, list) {
  const container = document.getElementById(containerId);
  const input = document.getElementById(inputId);
  if (!container || !input) return;
  const value = input.value.trim();
  if (!value) return;
  if (list.includes(value)) return;
  list.push(value);
  input.value = '';
  renderTags(containerId, list, list);
}

function removeTag(containerId, list, index) {
  list.splice(index, 1);
  renderTags(containerId, list, list);
}

function renderTags(containerId, list, refList) {
  const container = document.getElementById(containerId);
  if (!container) return;
  container.innerHTML = list.map((item, i) =>
    `<span class="tag-chip">${escapeHtml(item)}<button type="button" class="tag-remove" data-i="${i}" aria-label="Remove">×</button></span>`
  ).join('');
  container.querySelectorAll('.tag-remove').forEach(btn => {
    btn.addEventListener('click', () => removeTag(containerId, refList, parseInt(btn.dataset.i, 10)));
  });
}

function escapeHtml(s) {
  if (!s) return '';
  const d = document.createElement('div');
  d.textContent = s;
  return d.innerHTML;
}

let keywordsList = [];
let repliesList = [];
let fallbackList = [];

function initTagInputs() {
  document.getElementById('keywordsInput')?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      addTag('keywordsTags', 'keywordsInput', keywordsList);
    }
  });
  document.getElementById('repliesInput')?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      addTag('repliesTags', 'repliesInput', repliesList);
    }
  });
  document.getElementById('fallbackInput')?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      addTag('fallbackTags', 'fallbackInput', fallbackList);
    }
  });
}

document.getElementById('fallbackEnabled')?.addEventListener('change', function () {
  document.querySelector('.fallback-group').style.display = this.checked ? 'block' : 'none';
});

function isPostPermalinkUrl(url) {
  if (!url || !url.startsWith('http')) return false;
  const u = url.split('#')[0];
  if (/^https?:\/\/(www\.)?facebook\.com\/?(\?.*)?$/i.test(u.replace(/#.*/, ''))) return false;
  return /story_fbid=|pfbid[0-9a-zA-Z]|permalink\.php\?.*story_fbid|\.com\/[^/]+\/posts\/|\.com\/posts\/\d+|\/videos\/\d+|\/watch\/|\/reel\//i.test(u);
}

/** Normalize for comparison so we can tell if two permalinks point to the same post. */
function normalizeUrlForCompare(url) {
  if (!url || typeof url !== 'string') return '';
  let u = url.trim().split('#')[0];
  u = u.replace(/\&comment_id=\d+/gi, '').replace(/\?comment_id=\d+&/g, '?').replace(/\?comment_id=\d+$/g, '');
  u = u.replace(/\&__cft__\[[^\]]*\]=[^&]*/g, '').replace(/\&__tn__=[^&]*/g, '');
  u = u.replace(/\?&/g, '?').replace(/&&/g, '&').replace(/\?$/g, '');
  return u.toLowerCase();
}

function urlsReferToSamePost(url1, url2) {
  const a = normalizeUrlForCompare(url1);
  const b = normalizeUrlForCompare(url2);
  if (!a || !b) return false;
  return a === b;
}

document.getElementById('btnViewPost')?.addEventListener('click', async () => {
  let postUrl = document.getElementById('postUrl').value.trim();
  if (!postUrl && document.getElementById('postId').value) {
    const pending = await send('GET_PENDING_PERMALINK', { postId: document.getElementById('postId').value }).catch(() => '');
    if (pending) postUrl = pending;
  }
  if (!postUrl || !postUrl.startsWith('http')) {
    alert('No post link set. Use "Automate Commentor" from the post\'s … menu on Facebook, then save your settings.');
    return;
  }
  if (!isPostPermalinkUrl(postUrl)) {
    alert('Stored link is not a post permalink (it may be a profile page). Use "Automate Commentor" from the post\'s … menu on Facebook to link the correct post.');
    return;
  }
  try {
    if (typeof chrome !== 'undefined' && chrome.tabs && chrome.tabs.create) {
      await chrome.tabs.create({ url: postUrl });
    } else {
      window.open(postUrl, '_blank');
    }
  } catch (e) {
    window.open(postUrl, '_blank');
  }
});

async function loadMessageGroups() {
  const raw = await send('GET_MESSAGE_GROUPS').catch(() => []);
  const groups = Array.isArray(raw) ? raw : [];
  const sel = document.getElementById('messageGroup');
  if (!sel) return;
  sel.innerHTML = '<option value="">— None —</option>' +
    groups.map(g => `<option value="${escapeHtml(g.id || '')}">${escapeHtml(g.name || 'Unnamed')}</option>`).join('');
}

async function loadFromClone(params) {
  const posts = await send('GET_POSTS').then(d => d || {}).catch(() => ({}));
  const entries = Object.values(posts);
  if (entries.length === 0) return;
  const last = entries[entries.length - 1];
  const post = typeof last === 'object' && last.id ? last : entries[0];
  fillForm(post);
  document.getElementById('postId').value = params.postId;
  document.getElementById('postUrl').value = params.postUrl;
  document.getElementById('postTitle').value = params.title;
}

function fillForm(post) {
  if (!post) return;
  document.getElementById('postId').value = post.id || '';
  document.getElementById('postUrl').value = post.postUrl || post.permalink || '';
  document.getElementById('postTitle').value = post.name || '';
  document.getElementById('description').value = post.description || '';
  keywordsList = (post.keywords || '').split(/[,\n]/).map(s => s.trim()).filter(Boolean);
  repliesList = Array.isArray(post.replyTemplates) ? [...post.replyTemplates] : (post.replyTemplates || '').split('\n').map(s => s.trim()).filter(Boolean);
  fallbackList = Array.isArray(post.fallbackTemplates) ? [...post.fallbackTemplates] : (post.fallbackTemplates || '').split('\n').map(s => s.trim()).filter(Boolean);
  renderTags('keywordsTags', keywordsList, keywordsList);
  renderTags('repliesTags', repliesList, repliesList);
  renderTags('fallbackTags', fallbackList, fallbackList);
  document.getElementById('fallbackEnabled').checked = post.fallbackEnabled !== false;
  document.querySelector('.fallback-group').style.display = post.fallbackEnabled !== false ? 'block' : 'none';
  document.getElementById('messageGroup').value = post.messageGroupId || '';
  const tagYes = document.querySelector('input[name="tagUser"][value="yes"]');
  const tagNo = document.querySelector('input[name="tagUser"][value="no"]');
  if (post.tagUser !== false) tagYes.checked = true; else tagNo.checked = true;
  document.getElementById('minDelay').value = post.minDelaySeconds ?? 60;
  document.getElementById('randomDelay').value = post.randomDelaySeconds ?? 30;
  document.getElementById('pauseAfter').value = post.pauseAfterReplies ?? '';
  document.getElementById('cooldown').value = post.cooldownMinutes ?? '';
  const randomDelayPauseEl = document.getElementById('randomDelayPause');
  if (randomDelayPauseEl) randomDelayPauseEl.checked = post.randomDelayPause === true;
  const engYes = document.querySelector('input[name="engagement"][value="yes"]');
  const engNo = document.querySelector('input[name="engagement"][value="no"]');
  if (post.engagementAware !== false) engYes.checked = true; else engNo.checked = true;
}

document.getElementById('settingsForm')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const postId = document.getElementById('postId').value || `post_${Date.now()}`;
  let postUrlVal = document.getElementById('postUrl').value.trim();
  if (!postUrlVal) {
    const pending = await send('GET_PENDING_PERMALINK', { postId }).catch(() => '');
    if (pending) postUrlVal = pending;
  }
  const post = {
    id: postId,
    name: document.getElementById('postTitle').value.trim() || 'Untitled',
    postUrl: postUrlVal,
    description: document.getElementById('description').value.trim(),
    keywords: keywordsList.join(','),
    replyTemplates: repliesList.join('\n'),
    fallbackEnabled: document.getElementById('fallbackEnabled').checked,
    fallbackTemplates: fallbackList.join('\n'),
    tagUser: document.querySelector('input[name="tagUser"]:checked')?.value === 'yes',
    sendDm: true,
    messageGroupId: document.getElementById('messageGroup').value || '',
    dmMessage: '',
    minDelaySeconds: parseInt(document.getElementById('minDelay').value, 10) || 60,
    randomDelaySeconds: parseInt(document.getElementById('randomDelay').value, 10) || 30,
    pauseAfterReplies: parseInt(document.getElementById('pauseAfter').value, 10) || 0,
    cooldownMinutes: parseInt(document.getElementById('cooldown').value, 10) || 5,
    randomDelayPause: document.getElementById('randomDelayPause')?.checked === true,
    engagementAware: document.querySelector('input[name="engagement"]:checked')?.value === 'yes',
  };
  await send('SAVE_POST', { post });
  document.getElementById('postId').value = post.id;
  alert('Settings saved.');
  const tab = await chrome.tabs.getCurrent();
  if (tab?.id) chrome.tabs.remove(tab.id);
});

async function init() {
  const params = getUrlParams();
  const { postUrl, postId, title, clone } = params;
  document.getElementById('postId').value = postId;
  document.getElementById('postUrl').value = postUrl || '';
  document.getElementById('postTitle').value = title;
  document.getElementById('description').value = '';

  initTagInputs();
  await loadMessageGroups();

  const fallbackEl = document.getElementById('fallbackEnabled');
  const fallbackGroup = document.querySelector('.fallback-group');
  if (fallbackGroup) fallbackGroup.style.display = fallbackEl?.checked ? 'block' : 'none';

  if (clone) {
    await loadFromClone(params);
    const pendingForClone = await send('GET_PENDING_PERMALINK', { postId }).catch(() => '');
    if (pendingForClone) document.getElementById('postUrl').value = pendingForClone;
    renderTags('keywordsTags', keywordsList, keywordsList);
    renderTags('repliesTags', repliesList, repliesList);
    renderTags('fallbackTags', fallbackList, fallbackList);
  } else if (postId) {
    // When opened from Facebook (postUrl in URL): start empty; only fill from storage if stored post is THE SAME post.
    const openedWithPostUrl = postUrl && postUrl.startsWith('http');
    if (openedWithPostUrl) {
      keywordsList = [];
      repliesList = [];
      fallbackList = [];
      renderTags('keywordsTags', keywordsList, keywordsList);
      renderTags('repliesTags', repliesList, repliesList);
      renderTags('fallbackTags', fallbackList, fallbackList);
    }

    let post = await send('GET_POST', { postId }).catch(() => null);
    if (openedWithPostUrl && post) {
      const storedUrl = (post.postUrl || post.permalink || '').trim();
      if (!storedUrl || !urlsReferToSamePost(storedUrl, postUrl)) post = null;
    }
    let url = (post && (post.postUrl || post.permalink)) || postUrl || '';
    if (!url) {
      const pendingUrl = await send('GET_PENDING_PERMALINK', { postId }).catch(() => '');
      if (pendingUrl) url = pendingUrl;
    }
    const storedUrl = (post && (post.postUrl || post.permalink)) ? (post.postUrl || post.permalink).trim() : '';
    const samePost = openedWithPostUrl && storedUrl && urlsReferToSamePost(storedUrl, postUrl);
    if (post && samePost) {
      document.getElementById('postId').value = post.id || postId;
      document.getElementById('postTitle').value = post.name || title;
      document.getElementById('description').value = post.description || '';
      fillForm(post);
      if (url) document.getElementById('postUrl').value = url;
    } else if (!openedWithPostUrl && post) {
      document.getElementById('postId').value = post.id || postId;
      document.getElementById('postTitle').value = post.name || title;
      document.getElementById('description').value = post.description || '';
      fillForm(post);
      if (url) document.getElementById('postUrl').value = url;
    } else {
      document.getElementById('postUrl').value = url || '';
      document.getElementById('postTitle').value = title;
      document.getElementById('description').value = '';
      if (!openedWithPostUrl) {
        repliesList = ['Please check DM', 'I sent you'];
        renderTags('repliesTags', repliesList, repliesList);
      }
    }
  } else {
    repliesList = ['Please check DM', 'I sent you'];
    renderTags('repliesTags', repliesList, repliesList);
  }

  if (postUrl && postUrl.startsWith('http')) {
    document.getElementById('postUrl').value = postUrl;
  }
}

init();
