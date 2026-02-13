# Notes from original tool files (common.js, funnels.js, socialLink.js, vendor.js, worker.js)

## What each file does

| File | Purpose |
|------|--------|
| **common.js** | App shell: auth, dashboard nav, "Create my X" button (opens Facebook profile), logout, footer/links. Uses `kyubiSettings.json`, chrome.storage `["store"]`. |
| **funnels.js** | Funnel/cards list UI. Reads `chrome.storage.local ["settings"]` (array of cards). Each card has: `post_url`, `card_title`, `card_description`, `active`, `totalComments`, `replyCount`, `user`, `pages`, `tabId`. View Post = `chrome.tabs.create({ url: t.post_url })`. Edit opens `settings.html?user=...&post_id=<post_url>&edit=true` (param name is `post_id` but value is the **post URL**). Start/stop uses `r.postMessage({ action: "startReplying", payload: t, ... })`. |
| **socialLink.js** | Logged-in UI, migration links, footer. No post URL logic. |
| **vendor.js** | Large minified bundle (e.g. jQuery). No readable post-capture logic. |
| **worker.js** | Service worker for push notifications only. No Facebook/post logic. |

## Takeaways for our extension

1. **Original uses `post_url` on every card** – View Post and automation both use it. We already mirror this with `postUrl` / `permalink`.
2. **Settings open with post URL in query** – They use `post_id=<post_url>` when opening the settings page. We do the same with `postUrl` in URL params.
3. **No Facebook DOM logic in these files** – The code that runs **on Facebook** (injecting the menu item and capturing the post link when the user clicks it) is **not** in common.js, funnels.js, socialLink.js, vendor.js, or worker.js. It would live in a content script or another bundle that runs on `facebook.com`. So we can’t copy “how they get the link” from these five files.

## Recommendation

- Keep our extraction logic (deep scan, shadow DOM, HTML regex, build from page + id).
- Add a **manual fallback**: when we show “Could not detect this post’s link”, let the user **paste** the post URL (e.g. from ⋯ → Copy link) and click “Use this link” so the Create New / Clone flow continues with that URL.
