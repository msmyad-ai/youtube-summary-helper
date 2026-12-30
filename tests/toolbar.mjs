// Offline test of Chrome's actual action popup. Use a local Chrome for Testing
// with Extensions.triggerAction support. Its disposable profile uses the system temporary directory.
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { tmpdir } from "node:os";
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
const project = fileURLToPath(new URL("../", import.meta.url));
const profile = await mkdtemp(path.join(tmpdir(), "youtube-summary-helper-toolbar-"));
const watchUrl = "https://www.youtube.com/watch?v=FixtureB_02";
const fixture = await readFile(path.join(project, "tests/modern-watch.html"), "utf8");
let context;
try {
  context = await chromium.launchPersistentContext(profile, {
    executablePath: process.env.CHROMIUM_PATH || undefined,
    channel: "chromium", headless: true, viewport: null, chromiumSandbox: true,
    ignoreDefaultArgs: ["--disable-extensions"],
    args: ["--enable-unsafe-extension-debugging", "--disable-gpu", "--disable-crashpad-for-testing",
      "--disable-background-networking", "--no-proxy-server", "--host-resolver-rules=MAP * ~NOTFOUND",
      "--disable-extensions-except=" + project, "--load-extension=" + project]
  });
  await context.route(/^https?:/, route => {
    if (route.request().url() === watchUrl)
      return route.fulfill({ contentType: "text/html", body: fixture });
    return route.abort();
  });
  const browserSession = await context.browser().newBrowserCDPSession();
  const { extensions } = await browserSession.send("Extensions.getExtensions");
  const extension = extensions.find(item => item.name === "YouTube Summary Helper" && item.enabled);
  assert.ok(extension, "Chrome loaded the unpacked manifest");
  // A same-extension tab can inspect the toolbar view without focusing or resizing it.
  const inspector = await context.newPage();
  await inspector.goto("chrome-extension://" + extension.id + "/popup.html");
  const video = await context.newPage();
  await video.setViewportSize({ width: 475, height: 640 });
  await video.goto(watchUrl);
  await video.bringToFront();
  const { targetInfos } = await browserSession.send("Target.getTargets", { filter: [{ type: "tab" }] });
  const videoTab = targetInfos.find(tab => tab.url === watchUrl);
  assert.ok(videoTab, "Found offline tab in " + JSON.stringify(targetInfos));
  await browserSession.send("Extensions.triggerAction", { id: extension.id, targetId: videoTab.targetId });
  await inspector.waitForFunction(() => {
    const [view] = chrome.extension.getViews({ type: "popup" });
    return view?.document.readyState === "complete" && view.innerWidth > 0;
  }, null, { timeout: 5000 });
  const getSize = () => inspector.evaluate(() => {
    const [view] = chrome.extension.getViews({ type: "popup" });
    const doc = view.document;
    const heading = doc.createRange();
    heading.selectNodeContents(doc.querySelector("h1"));
    return {
      viewport: view.innerWidth,
      content: doc.documentElement.scrollWidth,
      headingRight: heading.getBoundingClientRect().right,
      openButtonRight: doc.getElementById("open").getBoundingClientRect().right
    };
  });
  // Let the native host finish negotiating its size after styles and icons load.
  await inspector.waitForFunction(() => {
    const [view] = chrome.extension.getViews({ type: "popup" });
    return view?.innerWidth >= 380;
  }, null, { timeout: 3000 }).catch(() => {});
  const size = await getSize();
  assert.ok(size.viewport >= 380 && size.viewport <= 420, "Native popup dimensions: " + JSON.stringify(size));
  assert.ok(size.content <= size.viewport && size.headingRight <= size.viewport && size.openButtonRight <= size.viewport);
  await inspector.evaluate(() => chrome.extension.getViews({ type: "popup" })[0].document.getElementById("read").click());
  await inspector.waitForFunction(() => {
    const [view] = chrome.extension.getViews({ type: "popup" });
    return view?.document.getElementById("read-status").textContent;
  }, null, { timeout: 5000 });
  const observed = await inspector.evaluate(() => {
    const doc = chrome.extension.getViews({ type: "popup" })[0].document;
    return { text: doc.getElementById("transcript").value, status: doc.getElementById("read-status").textContent };
  });
  assert.equal(observed.text, "0:02 First caption.\nAnother caption.", observed.status);
  console.log("Unpacked Chrome toolbar popup measured " + size.viewport + " CSS px. Read the local fixture through activeTab and scripting.");
} finally {
  try { await context?.close(); } finally { await rm(profile, { recursive: true, force: true }); }
}
