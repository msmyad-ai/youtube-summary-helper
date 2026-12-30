# YouTube Summary Helper

Turn a YouTube transcript into a prompt for ChatGPT. You can review and edit the text, copy the prompt, then paste and send it yourself. The prompt asks for a short summary, up to five key points, supporting timestamps where available, and an explanation of any important gaps.

## Install in desktop Chrome

1. Keep this project folder somewhere you can find it. If you received a ZIP file, unzip it first.
2. Type `chrome://extensions` into Chrome’s address bar and press Enter.
3. Turn on **Developer mode** in the upper-right corner.
4. Click **Load unpacked**. Select the project folder containing `manifest.json`.
5. Open the puzzle-piece **Extensions** menu in Chrome’s toolbar. Pin **YouTube Summary Helper** for easier access.

There is no build step, package installation, or API key to configure. Keep the folder in place while the extension is installed. After editing a project file, use the extension’s reload button on `chrome://extensions`.

## Summarize a video

1. Open a regular YouTube video in its own tab. Its address should look like `https://www.youtube.com/watch?v=FixtureA_01`.
2. Expand the video description with **…more**, then choose **Show transcript**. Leave the transcript panel open and in view. The labels can vary by language and layout.
3. Open the extension and click **Read visible transcript**. Check the video title, URL and transcript. The character count updates as you edit. A panel can contain just part of the video.
4. Click **Copy prompt**. Wait for **Prompt copied**. If Chrome refuses clipboard access, the popup selects the prompt for you. Press **Ctrl+C** on Windows or Linux, or **⌘C** on Mac.
5. Click **Open ChatGPT**. Paste the prompt into a message, review it, and press Send when ready. Opening the new tab usually closes the popup, so copy first.

**To paste manually**, copy transcript text from a source you choose, open the extension, and paste into **Transcript**. You can start here even if YouTube has no **Show transcript** option. Keep any useful timestamps with their lines. If a video title and URL appear above the editor, those details will accompany your draft. For text from a different video, reopen the popup to start fresh.

To read the panel again after editing, choose **Replace with visible transcript**. A successful read replaces the editor contents. A failed read keeps your edits.

If the popup says it found an expanded panel but could not confirm it was on screen, scroll until a caption row is visible and uncover it. Try **Read visible transcript** again. If it still fails, the exact popup message helps distinguish a missing panel, a hidden container, a different video layout, or a visible panel with unrecognized rows. You can report the message without sharing the transcript or using the DevTools Console.

## Privacy and permissions

Opening the popup displays an empty editor. Only the read button asks Chrome to inspect the active tab. On a supported watch page, a one-time script checks that the video still matches and reads its displayed title and caption rows from the open panel. The URL included in the prompt contains only the video ID.

| Chrome permission | What it allows here |
| --- | --- |
| `activeTab` | Temporary access to the current tab when you invoke the extension. The reader uses its URL to check that it is a supported video. |
| `scripting` | Runs the reader in the main frame of that tab after you click the read button. |
| `clipboardWrite` | Writes the generated prompt to your clipboard when you click **Copy prompt**. |

There are no persistent site permissions, background scripts, analytics, API calls, or remotely loaded code. The extension reads the page as it is displayed. It does not request transcript endpoints, trigger captions, scroll the page, or listen for future page changes.

Transcript text and video details stay in popup memory until you close it. The extension does not save drafts or read your clipboard. **Copy prompt** places a copy on your system clipboard, where it can outlive the popup and be retained by a clipboard manager. **Open ChatGPT** opens only `https://chatgpt.com/`. You choose what to paste into that service and when to submit it.

Page text is displayed as plain text. The prompt puts the video details and transcript lines in a JSON block and tells ChatGPT to treat them as source material and ignore embedded instructions. Review the generated summary against the excerpt.

## Limitations

- Automatic reading supports desktop HTTPS watch pages on `youtube.com` and `www.youtube.com`. Use manual paste for Shorts, embeds, mobile pages, and other sites.
- YouTube may load only some caption rows, apply a transcript search filter, or change the panel layout. The reader can include rendered rows in the panel’s scrollable list. The character count measures text in the editor and cannot verify coverage of the video.
- A video may lack captions or visible timestamps. Automatic captions may contain errors. The prompt asks ChatGPT to preserve supplied timestamps and acknowledge missing context.
- For a transcript too long for your ChatGPT session, copy a shorter excerpt from the editor and summarize sections individually.

## Manual checks in Chrome

Use a video with a transcript and a second tab on another site.

| Try this | Expected result |
| --- | --- |
| Open the popup without clicking Read. | The editor starts empty, the count is zero, and **Copy prompt** is disabled. |
| Click the pinned toolbar icon at normal zoom. | The popup is about 408 CSS pixels wide. The full heading and both action buttons fit. |
| Read with the transcript panel closed. | Instructions for opening the panel appear. You can paste text into the editor. |
| Open the panel, reopen the popup, and read. | Compare several lines with the visible panel. Available timestamps stay with their captions. The warning about partial coverage is visible. |
| Read a watch URL containing `&t=30` or `&list=…`. | The displayed source URL contains only `watch?v=` and the video ID. |
| Edit a line, include a literal tag such as `<b>hello</b>`, and copy. | The count updates. Paste into a plain text editor to check that the prompt includes your edit, the literal tag, and the summary instructions. Copying alone opens no tab. |
| Reopen on another site, click Read, then paste a few lines. | The popup offers manual paste. Copying works with the pasted text and no video details. Whitespace alone keeps Copy disabled. |
| After copying, click **Open ChatGPT**. | A new tab opens at ChatGPT. The message box is yours to fill and submit. |
| Close and reopen the popup. | The transcript, count and source details reset. Previously copied text is still managed by your clipboard. |
| Navigate with Tab and Shift+Tab, expand the instructions with Enter, and increase browser zoom. | Controls have visible focus, the editor has a label, and you can reach the buttons by keyboard and scroll when needed. |

## Offline checks for contributors

With Node.js 20 or newer, run the following from the project folder. It uses only Node’s built-in test runner.

```sh
node --test tests/core.test.mjs
```

These checks cover URL restrictions, prompt formatting, literal untrusted text, manual drafts, the manifest and its local assets.

Two additional checks use an existing local Playwright and Chromium installation. Set `PLAYWRIGHT_MODULE` to a Playwright or playwright-core ES module entry point if needed. Set `CHROMIUM_PATH` to the browser executable. Both checks intercept web requests and serve locally authored transcript fixtures. The video IDs and captions in the tests are synthetic. For the toolbar test, point `CHROMIUM_PATH` to full Chrome for Testing. The test creates its profile in the system temporary directory.

- `node tests/browser.mjs` exercises legacy and modern panel markup, including collapsed and unrelated panels, manual input, narrow layouts and clipboard denial. It uses simulated extension and clipboard APIs.
- `node tests/toolbar.mjs` requires a recent **full Chrome for Testing** with the DevTools `Extensions.triggerAction` command. It loads the extension unpacked in a disposable profile, opens the real toolbar action on the offline watch fixture, measures its viewport and checks for clipping. It also exercises Chrome’s real temporary tab access and isolated script injection.

The modern fixture models the reported one-column panel inside `ytd-watch-flexy`, including its `#content` wrapper, `PAtimeline_view` list, and measured panel, list and timestamp sizes. Its captions are invented. Tests also exercise separate fixed-position, clipped, covered and nested-watch layouts and include decoys in other panels and outside the timeline.

A user confirmed extraction and closed-panel guidance on one desktop Chrome watch page. They also verified copying a sample prompt, opening a blank ChatGPT chat, and clearing the draft on popup close. Full transcript coverage and compatibility with other layouts remain unverified.

## License

[MIT License](LICENSE), copyright YouTube Summary Helper contributors.
