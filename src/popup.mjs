import { cleanWatchUrl, readVisibleTranscript } from "./transcript.mjs";
import { buildPrompt } from "./prompt.mjs";

const byId = id => document.getElementById(id);
const editor = byId("transcript");
const readButton = byId("read");
const copyButton = byId("copy");
const readStatus = byId("read-status");
const actionStatus = byId("action-status");
const instructions = byId("instructions");
const manualCopy = byId("manual-copy");
const promptField = byId("prompt");
const numberFormat = new Intl.NumberFormat();
let source = null;
let version = 0;

function refreshDraft() {
  version++;
  let count = 0;
  for (const character of editor.value) count++;
  byId("count").textContent = numberFormat.format(count) + (count === 1 ? " character" : " characters");
  copyButton.disabled = !editor.value.trim();
  if (!readButton.disabled) {
    byId("read-label").textContent = count ? "Replace with visible transcript" : "Read visible transcript";
  }
  actionStatus.textContent = "";
  manualCopy.hidden = true;
  promptField.value = "";
}

function displaySource(nextSource) {
  source = nextSource;
  byId("source").hidden = !source;
  byId("source-title").textContent = source?.title || "";
  byId("source-url").textContent = source?.url || "";
}

function showReadHelp(message) {
  instructions.open = true;
  readStatus.textContent = message;
}

const panelMessages = {
  absent: "No visible transcript panel found. Follow the steps above, or paste your transcript below.",
  empty: "The panel is open, but no readable captions were found. Try again once captions appear, or paste them below.",
  hidden: "YouTube marks the expanded transcript panel or one of its containers as hidden. Close and reopen the panel, or paste the captions below.",
  "different-watch": "The transcript panel belongs to a different video layout. Reopen the panel for this video, or paste the captions below.",
  "not-in-view": "Found the expanded transcript panel, but couldn’t confirm it was on screen. Bring a caption row into view and try again, or paste it below."
};

editor.addEventListener("input", refreshDraft);

readButton.addEventListener("click", async () => {
  const startVersion = version;
  readButton.disabled = true;
  byId("read-label").textContent = "Reading visible panel…";
  readStatus.textContent = "";
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    const url = cleanWatchUrl(tab?.url);
    if (!url || !Number.isInteger(tab?.id)) {
      showReadHelp("Open a regular YouTube watch page to read its panel, or paste a transcript below.");
      return;
    }
    const [{ result } = {}] = await chrome.scripting.executeScript({
      target: { tabId: tab.id, frameIds: [0] },
      world: "ISOLATED",
      func: readVisibleTranscript,
      args: [url]
    });
    if (version !== startVersion) {
      readStatus.textContent = "You edited the draft while the panel was being read. Your edit was kept.";
      return;
    }
    if (result?.state === "changed") {
      showReadHelp("The video changed. Open its transcript panel and try again, or paste the text below.");
      return;
    }
    if (result?.state === "absent" || result?.state === "empty") {
      if (!editor.value.trim()) displaySource(result.source);
      showReadHelp(result.state === "empty" ? panelMessages.empty : (panelMessages[result.reason] || panelMessages.absent));
      return;
    }
    if (result?.state !== "read" || typeof result.text !== "string" || !result.text.trim()) {
      throw new Error("No usable read result");
    }
    displaySource(result.source);
    editor.value = result.text;
    refreshDraft();
    instructions.open = false;
    readStatus.textContent = "Visible text added. Review and edit it before copying.";
  } catch {
    showReadHelp("Couldn’t read this tab. Check the panel using the steps above, or paste a transcript below.");
  } finally {
    readButton.disabled = false;
    byId("read-label").textContent = editor.value ? "Replace with visible transcript" : "Read visible transcript";
  }
});

copyButton.addEventListener("click", async () => {
  const prompt = buildPrompt(editor.value, source);
  if (!prompt) return;
  const copyVersion = version;
  try {
    await navigator.clipboard.writeText(prompt);
    if (version !== copyVersion) return;
    manualCopy.hidden = true;
    promptField.value = "";
    actionStatus.textContent = "Prompt copied. Open ChatGPT, paste it into a message, and send.";
  } catch {
    if (version !== copyVersion) return;
    actionStatus.textContent = "Clipboard access failed. Copy the selected prompt with Ctrl+C or ⌘C.";
    manualCopy.hidden = false;
    promptField.value = prompt;
    promptField.focus();
    promptField.select();
  }
});

byId("open").addEventListener("click", async () => {
  try {
    await chrome.tabs.create({ url: "https://chatgpt.com/" });
  } catch {
    actionStatus.textContent = "Couldn’t open a tab. Open chatgpt.com yourself and paste your copied prompt.";
  }
});
