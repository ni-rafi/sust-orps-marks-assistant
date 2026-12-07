import { CONTENT_SCRIPT_FILES, state } from "./state.js";

let lifecyclePort = null;

export async function resolveBoundTabId() {
  const params = new URLSearchParams(window.location.search);
  const raw = params.get("tabId");
  const parsed = raw ? Number(raw) : NaN;
  if (Number.isInteger(parsed) && parsed > 0) {
    state.boundTabId = parsed;
    return parsed;
  }

  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  state.boundTabId = tab?.id || null;
  return state.boundTabId;
}

export function connectPanelLifecyclePort() {
  if (!state.boundTabId || lifecyclePort) return;
  try {
    lifecyclePort = chrome.runtime.connect({ name: `sidepanel:${state.boundTabId}` });
    lifecyclePort.onDisconnect.addListener(() => {
      lifecyclePort = null;
    });
  } catch {
    lifecyclePort = null;
  }
}

function formatTabError(err) {
  const msg = String(err?.message || err || "");
  if (/cannot access contents of url|missing host permission|extension manifest must request permission/i.test(msg)) {
    return new Error(
      "Tab access not active. Click the ORPS Marks Assistant toolbar icon once on this ORPS tab to reconnect."
    );
  }
  return err instanceof Error ? err : new Error(msg);
}

export async function sendToBoundTab(message) {
  const tabId = state.boundTabId || (await resolveBoundTabId());
  if (!tabId) {
    throw new Error("No bound browser tab found.");
  }

  try {
    return await chrome.tabs.sendMessage(tabId, message);
  } catch (sendErr) {
    try {
      await chrome.scripting.executeScript({
        target: { tabId },
        files: CONTENT_SCRIPT_FILES
      });
      return await chrome.tabs.sendMessage(tabId, message);
    } catch (injectErr) {
      throw formatTabError(injectErr || sendErr);
    }
  }
}

export async function clearPageHighlights() {
  try {
    await sendToBoundTab({ type: "CLEAR_HIGHLIGHTS" });
  } catch {
    // ignore if tab is unavailable
  }
}

export async function applyPageHighlightsDirect(highlights) {
  if (!Array.isArray(highlights) || highlights.length === 0) {
    await clearPageHighlights();
    return;
  }
  try {
    await sendToBoundTab({
      type: "APPLY_HIGHLIGHTS",
      highlights
    });
  } catch (err) {
    console.warn("[ORPS] Failed to apply page highlights:", err);
  }
}

export function scrollToStudentOnPage(tableId, regNo) {
  if (!tableId || !regNo) return;
  sendToBoundTab({
    type: "SCROLL_TO_ROW",
    tableId,
    regNo
  }).catch(() => {});
}
