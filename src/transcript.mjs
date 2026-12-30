// The popup validates the tab before it asks Chrome for a main-frame injection.
export function cleanWatchUrl(raw) {
  let url;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  const ids = url.searchParams.getAll("v");
  const allowedOrigin = url.origin === "https://www.youtube.com" || url.origin === "https://youtube.com";
  if (!allowedOrigin || url.username || url.password || url.pathname !== "/watch" ||
      ids.length !== 1 || !/^[a-zA-Z0-9_-]{11}$/.test(ids[0])) {
    return null;
  }
  return url.origin + "/watch?v=" + ids[0];
}

// Chrome serializes this function into its isolated world. Keep its helpers local.
export function readVisibleTranscript(expectedUrl) {
  const expected = new URL(expectedUrl);
  const current = new URL(location.href);
  const videoId = expected.searchParams.get("v");
  if (current.origin !== expected.origin || current.pathname !== "/watch" ||
      current.searchParams.getAll("v").length !== 1 || current.searchParams.get("v") !== videoId) {
    return { state: "changed" };
  }

  const visibility = new WeakMap();
  function shown(element) {
    if (!element) return true;
    if (visibility.has(element)) return visibility.get(element);
    const style = getComputedStyle(element);
    const visible = !element.hidden && !element.inert &&
      element.getAttribute("aria-hidden") !== "true" &&
      !["ENGAGEMENT_PANEL_VISIBILITY_HIDDEN", "ENGAGEMENT_PANEL_VISIBILITY_COLLAPSED"]
        .includes(element.getAttribute("visibility")) &&
      style.display !== "none" && style.visibility !== "hidden" && style.visibility !== "collapse" &&
      style.contentVisibility !== "hidden" && Number(style.opacity) !== 0 && shown(element.parentElement);
    visibility.set(element, visible);
    return visible;
  }

  function visibleText(root) {
    if (!root || !shown(root) || !root.getClientRects().length) return "";
    const parts = [];
    function collect(node) {
      if (node.nodeType === Node.TEXT_NODE) {
        parts.push(node.nodeValue);
        return;
      }
      if (node.nodeType !== Node.ELEMENT_NODE || !shown(node) ||
          node.matches("script, style, template, svg, [role='tooltip']")) return;
      if (node.matches("br, div, p")) parts.push(" ");
      for (const child of node.childNodes) collect(child);
      if (node.matches("div, p")) parts.push(" ");
    }
    collect(root);
    return parts.join("").replace(/\s+/gu, " ").trim();
  }

  const watchSelector = "ytd-watch-flexy, ytd-watch-grid";
  const visibleWatches = Array.from(document.querySelectorAll(watchSelector)).filter(shown);
  const watch = visibleWatches.find(el => el.getAttribute("video-id") === videoId) || visibleWatches[0];
  const displayedId = watch?.getAttribute("video-id");
  if (displayedId && displayedId !== videoId) return { state: "changed" };
  const scope = watch || document;
  const titleNodes = scope.querySelectorAll("ytd-watch-metadata h1, #above-the-fold #title h1, h1.title");
  const title = Array.from(titleNodes, visibleText).find(Boolean) || "";
  const source = { title, url: "https://www.youtube.com/watch?v=" + videoId };
  const engagement = "ytd-engagement-panel-section-list-renderer";
  const modernPanel = engagement + '[target-id="PAmodern_transcript_view"][visibility="ENGAGEMENT_PANEL_VISIBILITY_EXPANDED"]';
  const allowedPanels = [
    engagement + '[target-id="engagement-panel-searchable-transcript"]',
    engagement + '[target-id="engagement-panel-transcript"]',
    modernPanel
  ].join(",");
  // Engagement panels can be mounted outside the watch element.
  const panels = document.querySelectorAll(allowedPanels + ", ytd-transcript-renderer, ytd-transcript-search-panel-renderer");
  const timeline = 'yt-section-list-renderer[data-target-id="PAtimeline_view"]';
  const rowSelector = "ytd-transcript-segment-renderer, transcript-segment-view-model, yt-transcript-segment-view-model";
  const textSelector = ".segment-text, .ytwTranscriptSegmentViewModelText, .ytTranscriptSegmentViewModelText";
  const timeSelector = ".segment-timestamp, .ytwTranscriptSegmentViewModelTimestamp, .ytTranscriptSegmentViewModelTimestamp";

  // Ask Chrome which element occupies a point, without reading the hit's text.
  // This respects actual clipping, fixed positioning, transforms and overlays.
  function hitInside(probe, owner) {
    if (!shown(probe)) return false;
    for (const box of probe.getClientRects()) {
      const left = Math.max(box.left, 0), right = Math.min(box.right, innerWidth);
      const top = Math.max(box.top, 0), bottom = Math.min(box.bottom, innerHeight);
      if (left >= right || top >= bottom) continue;
      const hit = document.elementFromPoint((left + right) / 2, (top + bottom) / 2);
      if (hit && probe.contains(hit) && hit.closest(engagement) === owner) return true;
    }
    return false;
  }

  function belongsToRegion(row, region, owner, modern) {
    return row.closest(engagement) === owner &&
      (!modern || row.closest("yt-section-list-renderer") === region);
  }

  function modernCaption(row) {
    // Attributed strings also label timestamps, chapters and controls. Accept a
    // single visible non-timestamp span only within this specific transcript row.
    const candidates = Array.from(row.querySelectorAll("span.ytAttributedStringHost"))
      .filter(span => span.closest(rowSelector) === row && !span.closest(timeSelector) && shown(span));
    return candidates.length === 1 ? visibleText(candidates[0]) : "";
  }

  let foundPanel = false;
  let reason;
  for (const panel of panels) {
    const owner = panel.closest(engagement);
    if (owner && !owner.matches(allowedPanels)) continue;
    const modern = panel.matches(modernPanel);
    if (!modern && owner?.matches(modernPanel)) continue;
    if (!shown(panel)) {
      if (modern) reason ??= "hidden";
      continue;
    }
    const panelWatch = panel.closest(watchSelector);
    const owningId = panel.closest("ytd-watch-flexy[video-id], ytd-watch-grid[video-id]")?.getAttribute("video-id");
    if (owningId ? owningId !== videoId : panelWatch && !watch?.contains(panelWatch)) {
      if (modern) reason ??= "different-watch";
      continue;
    }
    const regions = modern
      ? Array.from(panel.querySelectorAll(timeline)).filter(region => region.closest(engagement) === panel && shown(region))
      : [panel];
    const rows = [];
    for (const region of regions) {
      for (const row of region.querySelectorAll(modern ? "transcript-segment-view-model" : rowSelector)) {
        if (belongsToRegion(row, region, owner, modern) && shown(row)) rows.push(row);
      }
    }
    // A wrapper may have no box, or only a sliver of its scrollport may show.
    // Check caption/timestamp geometry in already-qualified rows before reading text.
    const markerSelector = timeSelector + ", " + textSelector + (modern ? ", span.ytAttributedStringHost" : "");
    const panelOnScreen = hitInside(panel, owner) || regions.some(region => hitInside(region, owner)) ||
      rows.some(row => Array.from(row.querySelectorAll(markerSelector)).some(marker => hitInside(marker, owner)));
    if (!panelOnScreen) {
      if (modern) reason = "not-in-view";
      continue;
    }
    foundPanel = true;
    const lines = [];
    for (const row of rows) {
      const caption = visibleText(row.querySelector(textSelector)) || (modern && modernCaption(row));
      if (!caption) continue;
      const time = visibleText(row.querySelector(timeSelector));
      lines.push(/^(?:\p{Nd}+:){1,2}\p{Nd}{2}$/u.test(time) ? time + " " + caption : caption);
    }
    if (lines.length) return { state: "read", source, text: lines.join("\n") };
  }
  return { state: foundPanel ? "empty" : "absent", reason, source };
}
