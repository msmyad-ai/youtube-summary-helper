// Optional offline integration check using an already-installed Playwright and Chromium.
// All page requests are answered from this directory or aborted.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { readVisibleTranscript } from "../src/transcript.mjs";
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
const root = new URL("../", import.meta.url);
const watchUrl = "https://www.youtube.com/watch?v=FixtureA_01";
const fixture = await readFile(new URL("tests/watch.html", root), "utf8");
const modernUrl = "https://www.youtube.com/watch?v=FixtureB_02";
const modernFixture = await readFile(new URL("tests/modern-watch.html", root), "utf8");
const assets = new Map([
  ["/popup.html", "text/html"], ["/popup.css", "text/css"], ["/icons/helper-128.png", "image/png"],
  ["/src/popup.mjs", "text/javascript"], ["/src/transcript.mjs", "text/javascript"],
  ["/src/prompt.mjs", "text/javascript"]
]);
const browser = await chromium.launch({
  chromiumSandbox: true,
  executablePath: process.env.CHROMIUM_PATH || undefined,
  args: ["--disable-gpu", "--disable-background-networking", "--host-resolver-rules=MAP * ~NOTFOUND"]
});
try {
  const context = await browser.newContext({ viewport: { width: 408, height: 600 }, serviceWorkers: "block" });
  await context.route("**/*", async route => {
    const url = new URL(route.request().url());
    if (url.href === modernUrl) return route.fulfill({ contentType: "text/html", body: modernFixture });
    if (url.origin === "https://www.youtube.com" && url.pathname === "/watch")
      return route.fulfill({ contentType: "text/html", body: fixture });
    if (url.origin === "https://popup.test" && assets.has(url.pathname))
      return route.fulfill({
        contentType: assets.get(url.pathname),
        body: await readFile(new URL(url.pathname.slice(1), root))
      });
    return route.abort();
  });
  const video = await context.newPage();
  await video.goto(watchUrl + "&t=12&list=example");
  const popup = await context.newPage();
  const errors = [];
  popup.on("pageerror", error => errors.push(error.message));
  await popup.exposeFunction("readOfflinePanel", async url => video.evaluate(readVisibleTranscript, url));
  await popup.addInitScript(activeUrl => {
    const state = window.fixtureState = { activeUrl, queries: 0, targets: [], copied: [], opened: [] };
    window.chrome ??= {};
    window.chrome.tabs = {
      query: async () => { state.queries++; return [{ id: 12, url: state.activeUrl }]; },
      create: async options => { state.opened.push(options); }
    };
    window.chrome.scripting = {
      executeScript: async ({ target, world, args, func }) => {
        state.targets.push({ target, world, name: func.name });
        if (state.readError) throw new Error("Simulated denied access");
        return [{ result: await window.readOfflinePanel(args[0]) }];
      }
    };
    Object.defineProperty(navigator, "clipboard", { value: {
      writeText: async text => {
        if (state.copyError) throw new Error("Simulated clipboard denial");
        state.copied.push(text);
      }
    } });
  }, video.url());
  await popup.goto("https://popup.test/popup.html");
  assert.deepEqual(errors, []);
  const read = popup.locator("#read");
  const editor = popup.getByRole("textbox", { name: "Transcript", exact: true });
  const copy = popup.getByRole("button", { name: "Copy prompt" });
  const status = popup.locator("#read-status");
  const state = () => popup.evaluate(() => window.fixtureState);
  const readOnce = async () => {
    await read.click();
    await popup.waitForFunction(() => !document.querySelector("#read").disabled);
  };
  assert.equal((await state()).queries, 0);
  assert.equal(await copy.isDisabled(), true);
  await readOnce();
  assert.deepEqual((await state()).targets, [{
    target: { tabId: 12, frameIds: [0] }, world: "ISOLATED", name: "readVisibleTranscript"
  }]);
  assert.equal(await editor.inputValue(), "0:03 First line.\nWithout a time.\n<img onerror=alert(1)>\n1:02:09 Another layout.");
  assert.equal(await popup.locator("#source-title").innerText(), "Testing <em>captions</em>");
  assert.equal(await popup.locator("#source-url").innerText(), watchUrl);

  await editor.fill("0:03 Edited 🐈");
  assert.equal(await popup.locator("#count").innerText(), "13 characters");
  await copy.click();
  const data = JSON.parse((await state()).copied[0].split("Source data (JSON):\n")[1]);
  assert.deepEqual(data, { title: "Testing <em>captions</em>", url: watchUrl, transcript: ["0:03 Edited 🐈"] });
  assert.deepEqual((await state()).opened, []);
  await popup.getByRole("button", { name: "Open ChatGPT" }).click();
  assert.deepEqual((await state()).opened, [{ url: "https://chatgpt.com/" }]);
  assert.equal((await state()).copied.length, 1);

  const panel = video.locator("#captions");
  await panel.evaluate(el => { el.style.display = "none"; });
  await readOnce();
  assert.match(await status.innerText(), /No visible transcript panel/);
  assert.equal(await popup.locator("details").getAttribute("open"), "");
  await panel.evaluate(el => { el.style.cssText = "transform: translateX(5000px)"; });
  assert.equal((await video.evaluate(readVisibleTranscript, watchUrl)).state, "absent");
  await panel.evaluate(el => { el.style.cssText = ""; el.replaceChildren("Unsupported layout"); });
  await readOnce();
  assert.match(await status.innerText(), /no readable captions/);
  await video.evaluate(() => document.querySelector("ytd-watch-flexy").setAttribute("video-id", "other"));
  await readOnce();
  assert.match(await status.innerText(), /video changed/);
  await video.evaluate(() => history.replaceState(null, "", "/shorts/FixtureA_01"));
  assert.equal((await video.evaluate(readVisibleTranscript, watchUrl)).state, "changed");
  await popup.evaluate(() => { window.fixtureState.readError = true; });
  await readOnce();
  assert.match(await status.innerText(), /Couldn’t read/);
  assert.equal(await editor.inputValue(), "0:03 Edited 🐈");

  await popup.reload();
  assert.equal(await editor.inputValue(), "");
  await popup.evaluate(() => { window.fixtureState.activeUrl = "chrome://extensions"; });
  await readOnce();
  assert.deepEqual((await state()).targets, []);
  assert.match(await status.innerText(), /regular YouTube watch page/);
  await editor.fill("Manual text");
  await popup.evaluate(() => { window.fixtureState.copyError = true; });
  await copy.click();
  assert.equal(await popup.locator("#manual-copy").isVisible(), true);
  const selected = await popup.locator("#prompt").evaluate(el => el.value.slice(el.selectionStart, el.selectionEnd));
  assert.deepEqual(JSON.parse(selected.split("Source data (JSON):\n")[1]), { transcript: ["Manual text"] });
  await editor.fill("  ");
  assert.equal(await copy.isDisabled(), true);
  assert.equal(await popup.locator("#manual-copy").isVisible(), false);
  for (const width of [280, 320, 408]) {
    await popup.setViewportSize({ width, height: 500 });
    assert.ok(await popup.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  }

  await video.goto(modernUrl);
  const readModern = () => video.evaluate(readVisibleTranscript, modernUrl);
  const modernPanel = video.locator('[target-id="PAmodern_transcript_view"]');
  const expectedText = "0:02 First caption.\nAnother caption.";
  assert.equal((await readModern()).text, expectedText);
  // One-column panel with real boxes. Fixed descendants escape a static
  // overflow-clipping ancestor when their containing block is the viewport.
  await video.setViewportSize({ width: 475, height: 640 });
  await modernPanel.evaluate(panel => {
    const wrapper = document.createElement("div");
    wrapper.id = "clip";
    wrapper.style.cssText = "width:0;height:0;overflow:hidden";
    document.querySelector("ytd-watch-flexy").append(wrapper);
    wrapper.append(panel);
    panel.setAttribute("is-sync-scroll-panel", "");
    panel.style.cssText = "order:0;position:fixed;left:8px;top:8px;width:431px;height:460px;background:white";
    panel.querySelector('[data-target-id="PAtimeline_view"]').style.cssText = "width:429px;height:390px";
  });
  const timestampIsOnScreen = await modernPanel.locator(".ytwTranscriptSegmentViewModelTimestamp").first().evaluate(el => {
    const r = el.getBoundingClientRect();
    return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
  });
  assert.ok(timestampIsOnScreen, "Chrome paints the timestamp outside the ancestor's empty clip box");
  assert.equal((await readModern()).text, expectedText, "Read the painted one-column panel");
  await video.locator("#clip").evaluate(el => { el.style.position = "relative"; el.style.transform = "translate(0)"; });
  const clipped = await readModern();
  assert.equal(clipped.state, "absent", "A real containing block clips the same panel");
  assert.equal(clipped.reason, "not-in-view");
  await popup.evaluate(url => { window.fixtureState.activeUrl = url; }, modernUrl);
  await readOnce();
  assert.match(await status.innerText(), /Found the expanded transcript panel/);
  await video.locator("#clip").evaluate(el => { el.style.cssText = ""; });
  await modernPanel.evaluate(panel => {
    const grid = document.createElement("ytd-watch-grid");
    grid.style.display = "block";
    panel.before(grid);
    grid.append(panel);
  });
  assert.equal((await readModern()).text, expectedText, "The panel belongs to the same video through a nested watch layout");
  await video.locator("ytd-watch-grid").evaluate(grid => grid.setAttribute("video-id", "other"));
  const otherWatch = await readModern();
  assert.equal(otherWatch.state, "absent", "A nested watch for a different video is excluded");
  assert.equal(otherWatch.reason, "different-watch");
  // Restore the fixture before checking independent hidden and empty states.
  await video.reload();
  for (const visibility of ["ENGAGEMENT_PANEL_VISIBILITY_HIDDEN", "ENGAGEMENT_PANEL_VISIBILITY_COLLAPSED", ""]) {
    await modernPanel.evaluate((el, value) => el.setAttribute("visibility", value), visibility);
    assert.equal((await readModern()).state, "absent");
  }
  await modernPanel.evaluate(el => {
    el.setAttribute("visibility", "ENGAGEMENT_PANEL_VISIBILITY_EXPANDED");
    el.hidden = true;
  });
  assert.equal((await readModern()).state, "absent");
  await modernPanel.evaluate(el => { el.hidden = false; el.style.display = "contents"; });
  assert.equal((await readModern()).text, expectedText);
  const timeline = modernPanel.locator('[data-target-id="PAtimeline_view"]');
  await timeline.evaluate(el => { el.style.display = "contents"; });
  assert.equal((await readModern()).text, expectedText, "A visible segment can confirm a boxless expanded panel");
  await video.evaluate(() => {
    const cover = document.createElement("div");
    cover.id = "cover";
    cover.style.cssText = "position:fixed;inset:0;background:white;z-index:1000";
    document.body.append(cover);
  });
  assert.equal((await readModern()).state, "absent", "Fully covered rows cannot confirm visibility");
  await video.locator("#cover").evaluate(el => el.remove());
  await timeline.evaluate(el => { el.style.display = ""; });
  await modernPanel.evaluate(el => { el.style.display = ""; });
  await modernPanel.locator('[data-target-id="PAtimeline_view"]').evaluate(el => el.setAttribute("data-target-id", "other"));
  assert.equal((await readModern()).state, "empty");
  await modernPanel.evaluate(el => el.remove());
  assert.equal((await readModern()).state, "absent");
  assert.deepEqual(errors, []);
  console.log("Passed offline Chromium checks for extraction, popup actions, error recovery, draft lifetime and narrow layouts.");
} finally {
  await browser.close();
}
