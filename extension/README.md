# Automate Commentor

A Chrome extension that automates Facebook comment replies and Messenger DMs for organic marketing. Replicates the functionality of the original Automate Commentor with cleaner code and a simpler UI.

## Features

- **Post-level automation** – Attach automation to individual Facebook posts
- **Comment detection** – Scans comments, handles lazy-loaded content
- **Keyword triggering** – Optional keyword filter; fallback replies for non-matching comments
- **Comment reply automation** – Tag users (@Name), multiple reply templates, random selection, simulated typing
- **Messenger DM automation** – Send CTA links via private message (not in comments)
- **Message segments & groups** – Reusable blocks (greeting, offer, CTA) with multiple variations
- **Scheduling & delays** – Min delay, random delay, pause after X replies, cooldown
- **Engagement-aware** – Resets timer when new comments appear
- **Controls** – Start, pause, resume, stop per post

## Installation

1. Open Chrome and go to `chrome://extensions/`
2. Enable **Developer mode** (toggle in the top-right)
3. Click **Load unpacked**
4. Select the `extension` folder
5. The Automate Commentor icon should appear in the toolbar

## How to Use

### 1. Add a Post — correct way (recommended)

Follow these steps so the post is linked correctly and View Post / Run work:

1. **Open your Facebook Page**  
   Log in to the Page connected to Post Profit Pro.

2. **Find the post you want to automate**  
   This must be the **same post** you want comments from.

3. **Click the three dots (⋯) on that post.**

4. **Click “Automate Commentor”**  
   This option is injected by Post Profit Pro in the post’s **⋯** menu. Clicking it:
   - **Captures the exact Post ID** for that post
   - **Opens the settings tab** with the post pre-linked (so View Post and Run use the correct post)

5. **Choose “Create New” or “Clone”** in the popup that appears.

6. **Click “Create New”** → the **Automate Commentor settings page** opens in a new tab.

7. **Enter your data** on the settings page (keywords, replies, DM message, delays, etc.).

8. **Click Save.**

After saving:
- **View Post** (in the popup or on the settings page) opens the Facebook post you automated.
- **Run** (▶ in the popup) starts the automation for that post (replies and DMs according to the automation engine).

If the post link is captured automatically from the menu, paste the Facebook post URL in the **“Post link”** field on the settings page (e.g. copy from the post’s “Copy link”), then Save.

- **Option B:** Click the **+** button in the popup and add a post manually (you’ll need to paste the post URL).

### 2. Configure the Post

- **Post name** – Label for the card
- **Keywords** – Comma-separated. If a comment contains a keyword, it gets the main reply + DM. Otherwise, it gets the fallback reply (if enabled).
- **Reply templates** – One per line. One is randomly chosen per comment.
- **Fallback reply** – For comments without the keyword (optional)
- **Tag user** – Add @Name in replies
- **Send DM** – Send a Messenger message with your CTA link
- **Message group** – Use pre-built segments, or simple text in **DM Message**
- **Delays** – Min delay (e.g., 60 sec), random extra delay (e.g., 30 sec)
- **Pause after N replies** – Then wait cooldown (e.g., 5 min)
- **Latest post engagement** – Reset delay when new comments appear (recommended)

### 3. Message Segments & Groups (Settings)

1. Click the **⋮⋮** icon in the popup
2. **Segments** – Create blocks (e.g., "Greeting", "Offer", "CTA link") with multiple variations per block. Use `{first_name}` in text.
3. **Groups** – Combine segments into full messages. Each send randomly picks one variation per segment.
4. Save segments and groups
5. In post config, select a **Message group** for the DM

### 4. Run Automation

1. Open the Facebook post (or have it in an open tab)
2. Click **▶** (Play) on the post card
3. Automation runs: replies to comments and sends DMs according to the config
4. Use **⏸** (Pause) to pause, **▶** again to resume
5. Use **🗑️** (Delete) to remove the automation

## Folder Structure

```
/extension
  /background    - Service worker (storage, messaging, Messenger DM)
  /content       - Facebook page script (post detection, comments, replies)
  /popup         - Popup UI (cards, config, settings)
  /icons         - Extension icons
  manifest.json
```

## Technical Notes

- **DOM-based only** – No Facebook Graph API
- **Manifest v3** – Uses `chrome.storage.local`, service worker
- **Facebook UI changes** – Selectors may need updates if Facebook changes structure
- **Messenger** – Opens messenger.com in a new tab, types and sends. Requires user to be logged into Messenger.

## Known Risks & Limitations

1. **Facebook UI** – DOM selectors depend on Facebook’s current layout. Updates to Facebook can break selectors.
2. **Rate limiting** – Too many replies/DMs can trigger Facebook’s spam or abuse systems. Use delays (e.g., 10–15 minutes between replies).
3. **Messenger** – Some users can’t receive DMs (privacy, etc.). Extension skips DM when not possible.
4. **Profile links** – Extracting user IDs for Messenger works for numeric IDs and some usernames. Some profile types may fail.
5. **Development use** – For personal/testing use. Automation of Facebook can conflict with their Terms of Service.

## Troubleshooting

- **"No post link set" / View Post does nothing** – Add the post the correct way: on Facebook, click **⋯** on the post → **Automate Commentor** → Create New → configure → Save. The tool captures the post ID and link automatically from the menu.
- **"Automate Commentor" not in the menu** – Click the **three dots (⋯)** on the post (not the page). Ensure you are on a Facebook page and refresh if needed.
- **"Use Automate Commentor" not visible** – Ensure you’re on a Facebook page and refresh. The button is injected near the post actions.
- **Replies not posting** – Confirm the post is visible and the comment input is available. Facebook’s structure may have changed.
- **DMs not sending** – Check that Messenger opens and you’re logged in. Some profiles can’t be messaged.
