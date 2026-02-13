# Automation Engine

Queue-based state machine that controls comment replies and Messenger DMs for the Automate Commentor extension. It does **not** touch the DOM; it coordinates via abstract services.

## Process (End-to-End)

| Step | Description | Where |
|------|-------------|--------|
| 1 | Tool initialization: extension loads on Facebook; detect logged in, page type | Content script load; URL checks (feed / post / permalink / group) |
| 2 | Post selection: user selects “Use this post”; store post URL, id, type | Popup + content: `bindPostToAutomation`, `postId`, `postUrl` |
| 3 | Configuration: keywords, replies, fallback, DM segments, delays; **validated before Start** | Popup `buildConfig`; content + popup validate at least one reply |
| 4 | Start: verify correct post open, **comments section exists**; state → RUNNING | Content `START_AUTOMATION`: URL + post match, comment-section check, then `engine.start()` |
| 5 | Load and expand comments: View more, scroll container until all visible | Content `expandAllComments` + `getMoreComments` (scroll / View more) |
| 6 | Comment detection: scan, extract text + commenter, unique ID per comment | `postAndCommentEngine` scan; `getCommentStableId` |
| 7 | New comment filtering: only unprocessed; add to queue; skip processed | Engine `enqueueComments`; `_processedIds`, `_repliedBaseIds`, `_repliedUserIds` |
| 8 | Comment processing one by one | Engine `processNext`; dequeue one, then reply → wait → repeat |
| 9 | Keyword evaluation: case-insensitive; main vs fallback | Engine: `keywordMatch`, `useMain` / fallback |
| 10 | Public reply: delay, click Reply, random message, type, post | `commentService.replyToComment` (content `replyToComment`) |
| 11 | Private message decision: main → DM allowed; fallback → DM skipped | Engine: `requiresDM` only when `useMain && config.sendDm` |
| 12 | Send DM: delay, open Messenger, build from segments, type, send | `messageService.sendDM` (content → background) |
| 13 | Mark comment as completed after reply (and DM if applicable); save ID | Engine: `_repliedIds`, `_repliedBaseIds`, `_repliedUserIds`; `_persist()` |
| 14 | Continuous monitoring: new comments → repeat 6–13 | `getMoreComments` after each reply; engagement observer `notifyNewEngagement` |
| 15 | Pause / Resume / Stop | Engine `pause()`, `resume()`, `stop()`; popup play/pause/stop |
| 16 | Failure handling: log; comment not marked completed; retry next run | Engine: on reply fail, `_processedIds.delete(comment.id)` |
| 17 | Safety: one comment → one reply; one reply → at most one DM; no bulk/instant/duplicate | Engine: `_repliedUserIds`, `_dmSentUserIds`; timing `beforeReply` / `markReplyStarted` |

## States

| State    | Meaning |
|----------|--------|
| `IDLE`   | Engine ready or idle; call `start()` to run. |
| `RUNNING`| Processing queue; delays are interruptible. |
| `PAUSED` | Stopped after current action; queue preserved; `resume()` continues. |
| `STOPPED`| Queue cleared; requires `start()` to run again. |

## API

```js
const engine = new AutomationEngine(postId, config, services);

engine.start();           // Begin processing queue
engine.pause();           // Pause after current action
engine.resume();          // Continue from queue
engine.stop();            // Clear queue, reset; need start() again
engine.enqueueComments(comments);  // Add comments (skips already processed)
engine.processNext();     // Internal; processes one item then schedules next
engine.getState();        // 'idle' | 'running' | 'paused' | 'stopped'
engine.getProcessedCommentIds();
engine.getQueueLength();
await engine.restoreState();  // Restore from chrome.storage (no auto-resume)
```

## Config (normalized)

- `keywords` – array (or comma-separated string); empty = match all
- `replies` – main reply templates
- `fallbackReplies` – templates when keyword doesn’t match
- `fallbackEnabled` – use fallback when no keyword match
- `messageGroupId` – optional message group for DM
- `minDelaySec`, `randomDelaySec` – delay after each comment
- `pauseAfter` – pause after N replies
- `pauseDurationSec` – cooldown duration
- `resetTimerOnNewComment` – when new comments are enqueued, reset delay timer (don’t interrupt current action)

## Services

- **commentService.replyToComment(comment, replyText)** – returns `Promise<boolean>`
- **messageService.sendDM(comment, messageText)** – returns `Promise<void>`
- **getDmMessage(comment)** – optional; returns DM text (e.g. from message group)

Comment objects are normalised to `{ id, text, userId, userName, userLink }`; services receive the original comment (or `_raw`) for DOM/API use.

## Persistence

Engine state (state, processedCommentIds, etc.) is saved to `chrome.storage.local` under `automate_engine_<postId>`. On reload, call `restoreState()`; the engine does **not** auto-resume.

## Example / test

Load in a page that has the engine script:

1. Include `automationEngine.js` then `automationEngine.example.js`.
2. In console: `automationEngineExample.runExample()` to run with mock comments and mock services.

Or wire the engine in the content script: inject the engine script before `content.js` in the manifest, then in content create an engine per post with real `commentService`/`messageService` that perform DOM actions and call `enqueueComments(getCommentsForPost(postElement))` when comments are fetched.
