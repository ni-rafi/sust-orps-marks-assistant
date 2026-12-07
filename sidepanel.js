import { els, state } from "./src/sidepanel/state.js";
import {
  clearPageHighlights,
  connectPanelLifecyclePort,
  resolveBoundTabId
} from "./src/sidepanel/tab-bridge.js";
import {
  restoreTabSessionState,
  saveTabSessionStateNow,
  scheduleSaveTabSessionState
} from "./src/sidepanel/tab-storage.js";
import {
  applyCleanupToTextarea,
  handleSmartPaste,
  updateLineCount
} from "./src/sidepanel/diff-table.js";
import {
  getActiveCheckHighlights,
  getCheckBucket,
  registerColumnsHooks,
  renderColumnSelectors,
  renderTabulationSubTabs
} from "./src/sidepanel/columns-view.js";
import {
  refreshContext,
  registerContextInvalidateHook,
  setMode
} from "./src/sidepanel/context-view.js";
import { invalidateValidation } from "./src/sidepanel/fill-view.js";
import {
  renderCheckReport,
  renderDiffTable,
  runCheck,
  syncPageHighlights
} from "./src/sidepanel/check-controller.js";
import {
  handleFillComplete,
  handleFillProgress,
  retryRemainingMismatches,
  runValidation,
  startFill,
  stopFill
} from "./src/sidepanel/fill-controller.js";

registerColumnsHooks({
  onRenderCheckReport: renderCheckReport,
  onInvalidateValidation: invalidateValidation
});
registerContextInvalidateHook(invalidateValidation);

els.refreshContextBtn.addEventListener("click", refreshContext);

els.tableFilterSelect.addEventListener("change", () => {
  state.tableFilter = els.tableFilterSelect.value;
  invalidateValidation(true);
  scheduleSaveTabSessionState();
});

els.tabFillBtn.addEventListener("click", () => {
  setMode("fill");
  scheduleSaveTabSessionState();
});

els.tabCheckBtn.addEventListener("click", () => {
  setMode("check");
  scheduleSaveTabSessionState();
});

els.fillTextarea.addEventListener("input", () => {
  updateLineCount(els.fillTextarea, els.fillLineCount);
  els.fillCleanNotice.classList.add("hidden");
  invalidateValidation(true);
  scheduleSaveTabSessionState();
});

els.fillTextarea.addEventListener("paste", (e) => {
  handleSmartPaste(e, els.fillTextarea, els.fillLineCount, els.fillCleanNotice, () => {
    invalidateValidation(true);
    scheduleSaveTabSessionState();
  });
});

els.fillCleanBtn.addEventListener("click", () => {
  applyCleanupToTextarea(els.fillTextarea, els.fillLineCount, els.fillCleanNotice, () => {
    invalidateValidation(true);
    scheduleSaveTabSessionState();
  });
});

els.fillClearBtn.addEventListener("click", () => {
  els.fillTextarea.value = "";
  updateLineCount(els.fillTextarea, els.fillLineCount);
  els.fillCleanNotice.classList.add("hidden");
  state.fillSession = null;
  invalidateValidation(false);
  els.validationReport.classList.add("hidden");
  els.fillProgressSection.classList.add("hidden");
  els.retryMismatchesBtn.classList.add("hidden");
  saveTabSessionStateNow();
});

els.overwriteCheckbox.addEventListener("change", () => {
  invalidateValidation(true);
  scheduleSaveTabSessionState();
});
els.autoRetryCheckbox.addEventListener("change", scheduleSaveTabSessionState);
els.speedSelect.addEventListener("change", scheduleSaveTabSessionState);

els.validateBtn.addEventListener("click", runValidation);
els.startFillBtn.addEventListener("click", startFill);
els.stopFillBtn.addEventListener("click", stopFill);
els.retryMismatchesBtn.addEventListener("click", retryRemainingMismatches);
els.fillClearHighlightsBtn.addEventListener("click", clearPageHighlights);

els.checkTextarea.addEventListener("input", () => {
  getCheckBucket(state.isTabulationUI).text = els.checkTextarea.value;
  els.checkCleanNotice.classList.add("hidden");
  updateLineCount(els.checkTextarea, els.checkLineCount);
  scheduleSaveTabSessionState();
});

els.checkTextarea.addEventListener("paste", (e) => {
  handleSmartPaste(e, els.checkTextarea, els.checkLineCount, els.checkCleanNotice, () => {
    getCheckBucket(state.isTabulationUI).text = els.checkTextarea.value;
    scheduleSaveTabSessionState();
  });
});

els.checkCleanBtn.addEventListener("click", () => {
  applyCleanupToTextarea(els.checkTextarea, els.checkLineCount, els.checkCleanNotice, () => {
    getCheckBucket(state.isTabulationUI).text = els.checkTextarea.value;
    scheduleSaveTabSessionState();
  });
});

els.checkClearBtn.addEventListener("click", () => {
  const bucket = getCheckBucket();
  bucket.text = "";
  bucket.report = null;
  bucket.filter = "all";
  state.lastCheckReport = null;
  state.checkFilter = "all";

  els.checkTextarea.value = "";
  updateLineCount(els.checkTextarea, els.checkLineCount);
  els.checkCleanNotice.classList.add("hidden");
  els.checkResultsSection.classList.add("hidden");
  renderTabulationSubTabs();
  syncPageHighlights(getActiveCheckHighlights());
  saveTabSessionStateNow();
});

els.highlightToggleCheckbox.addEventListener("change", () => {
  syncPageHighlights(getActiveCheckHighlights());
});
els.runCheckBtn.addEventListener("click", runCheck);
els.clearHighlightsBtn.addEventListener("click", clearPageHighlights);

for (const btn of els.filterBtns) {
  btn.addEventListener("click", () => {
    const bucket = getCheckBucket();
    bucket.filter = btn.dataset.filter;
    state.checkFilter = bucket.filter;
    for (const b of els.filterBtns) {
      b.classList.toggle("active", b === btn);
    }
    if (bucket.report) {
      renderDiffTable(bucket.report);
      scheduleSaveTabSessionState();
    }
  });
}

chrome.runtime.onMessage.addListener((msg, sender) => {
  if (!msg || typeof msg.type !== "string") return;
  if (sender?.tab?.id && state.boundTabId && sender.tab.id !== state.boundTabId) return;

  if (msg.type === "FILL_PROGRESS") {
    handleFillProgress(msg);
  } else if (msg.type === "FILL_COMPLETE") {
    handleFillComplete(msg);
  }
});

if (chrome.tabs?.onUpdated) {
  chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
    if (!state.isFilling && tabId === state.boundTabId && changeInfo.status === "complete") {
      refreshContext();
    }
  });
}

document.addEventListener("DOMContentLoaded", async () => {
  await resolveBoundTabId();
  connectPanelLifecyclePort();
  await restoreTabSessionState();
  renderColumnSelectors();
  await refreshContext();
});
