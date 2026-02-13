# Original tool files – content.js, jquery.min.js, vendor.js

## content.js (root folder)

**Format:** Webpack bundle (minified). Entry module 19 loads modules 20, 33, 34. Module 20 is the main content script that runs on Facebook.

**What it does:**

1. **Page detection**  
   Uses regex for `facebook.com` and `facebook.com/groups`. Connects to the extension background via `chrome.runtime.connect({ name: "Popup-Background" })`.

2. **Post discovery**  
   - Finds posts with `div[aria-label="Actions for this post"]` and takes its **parent**.  
   - Assigns `data-postposition` (0, 1, 2, …) to each of those parents.  
   - Same idea as our extension: “Actions for this post” → parent = post row.

3. **Menu injection**  
   Injects a “Post Profits” menu item (class `postProfits`) into the popup menu that appears when you click ⋯ on a post. Uses the same kind of menu structure we target (`div[role="menu"]` and children).

4. **How they get the post URL (important)**  
   When the user clicks “Post Profits”:
   - They have the post element `e` (from the click’s parent chain).
   - They run:  
     `n(e).find(".xu06os2.x1ok221b")[1]` → take the **second** element with classes `xu06os2 x1ok221b`.  
     Then `.find('a[role="link"]')` → all links with `role="link"`.  
     Then they use the **last** link: `n(t[t.length - 1]).attr("href")`.
   - So: **post URL = last `a[role="link"]` inside the second `.xu06os2.x1ok221b` block in the post.**
   - That value (possibly relative, e.g. `/PageName/posts/123`) is passed as `post_id` to the settings page. They also build a full URL with `"https://www.facebook.com/" + e` when needed.

5. **Settings and flow**  
   - Open settings with `settings.html?user=...&post_id=<extracted href>&clone=true&postId=...` or similar.  
   - They use `general_post_urls` in storage and optional backend `appBaseBackendUrl`.  
   - Create New / Clone modal is shown (custom HTML with “Create New” / “Clone” buttons).  
   - For pages with multiple accounts they use a long class list to find the page selector and open settings with `&pages=...`.

**Summary:** The original tool does **not** use “Copy link” or the clipboard. It gets the permalink from the DOM: **second `.xu06os2.x1ok221b` in the post → last `a[role="link"]` → that link’s `href`.**

---

## jquery.min.js

Standard minified jQuery (e.g. 3.x). The original content script uses it as `n` or `jQuery` for:
- `n(selector)`, `n(e).find(...)`, `n.each`, `n(this).attr()`, `n(this).parent()`, etc.
- DOM manipulation and the injected menu HTML.

Our extension does not use jQuery; we use vanilla JS and `querySelector`/`querySelectorAll`.

---

## vendor.js

Very large minified bundle (~96k+ lines). Contains many third‑party libraries (likely jQuery, Lodash, Babel runtime, etc.). No readable, high-level “post link” or “permalink” logic; the Facebook-specific behaviour lives in **content.js**.

---

## Change made in our extension

In **extension/content/content.js**, the **original-tool-style** extraction was added to `extractPermalinkAggressively(post)`:

- New helper: **`extractPermalinkOriginalToolStyle(post)`**  
  - In the given `post` element:  
    - Find all `.xu06os2.x1ok221b`.  
    - Take the **second** one.  
    - Inside it, find all `a[role="link"]`.  
    - Take the **last** link’s `href`, normalize to absolute URL, and return it if it looks like a post permalink.
- This is run **first** in the aggressive extractor (before timestamp and other methods), so when Facebook’s DOM still matches that structure, we use the same link the original tool used.

This should improve permalink detection when the feed layout matches the original tool’s expectations.
