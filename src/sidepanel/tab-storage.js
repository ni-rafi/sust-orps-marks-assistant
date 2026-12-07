import {
  createCheckBucket,
  createContextState,
  createDefaultTabulationSubTabs,
  els,
  state
} from "./state.js";
import { updateLineCount } from "./diff-table.js";

const DEFAULT_CONTEXT_KEY = "__default__";
let saveTimer = null;

function cloneBucket(bucket) {
  const src = bucket || createCheckBucket();
  return {
    text: String(src.text || ""),
    enabledCols: Array.isArray(src.enabledCols) ? [...src.enabledCols] : [],
    report: src.report || null,
    filter: src.filter || "all"
  };
}

export function captureCurrentContextSnapshot() {
  if (state.isTabulationUI) {
    const activeBucket = state.tabulationSubTabs[state.activeSubTabId];
    if (activeBucket) activeBucket.text = els.checkTextarea.value;
  } else {
    state.standardCheck.text = els.checkTextarea.value;
  }

  return {
    mode: state.mode,
    tableFilter: state.tableFilter,
    fillText: els.fillTextarea.value,
    fillEnabledCols: [...state.fillEnabledCols],
    overwriteExisting: els.overwriteCheckbox.checked,
    autoRetry: els.autoRetryCheckbox.checked,
    speed: els.speedSelect.value,
    activeSubTabId: state.activeSubTabId,
    standardCheck: cloneBucket(state.standardCheck),
    tabulationSubTabs: {
      classMarks: cloneBucket(state.tabulationSubTabs.classMarks),
      examiner1: cloneBucket(state.tabulationSubTabs.examiner1),
      examiner2: cloneBucket(state.tabulationSubTabs.examiner2),
      examiner3: cloneBucket(state.tabulationSubTabs.examiner3)
    }
  };
}

export function applyContextSnapshotToUI(rawSnapshot) {
  const snap = { ...createContextState(), ...(rawSnapshot || {}) };

  state.mode = snap.mode === "check" ? "check" : "fill";
  state.tableFilter = snap.tableFilter || "all";
  state.fillEnabledCols = Array.isArray(snap.fillEnabledCols) ? [...snap.fillEnabledCols] : [];
  state.activeSubTabId = snap.activeSubTabId || "classMarks";
  state.standardCheck = cloneBucket(snap.standardCheck);

  const defSubTabs = createDefaultTabulationSubTabs();
  const srcSubTabs = snap.tabulationSubTabs || {};
  state.tabulationSubTabs = {
    classMarks: cloneBucket(srcSubTabs.classMarks || defSubTabs.classMarks),
    examiner1: cloneBucket(srcSubTabs.examiner1 || defSubTabs.examiner1),
    examiner2: cloneBucket(srcSubTabs.examiner2 || defSubTabs.examiner2),
    examiner3: cloneBucket(srcSubTabs.examiner3 || defSubTabs.examiner3)
  };

  els.fillTextarea.value = snap.fillText || "";
  updateLineCount(els.fillTextarea, els.fillLineCount);
  els.fillCleanNotice.classList.add("hidden");
  els.fillStaleNotice.classList.add("hidden");

  els.overwriteCheckbox.checked = Boolean(snap.overwriteExisting);
  els.autoRetryCheckbox.checked = snap.autoRetry !== false;
  els.speedSelect.value = snap.speed || "normal";

  // Reset transient fill/validation UI for the incoming context
  state.lastValidation = null;
  state.fillSession = null;
  els.startFillBtn.disabled = true;
  els.validationReport.classList.add("hidden");
  els.fillProgressSection.classList.add("hidden");
  els.fillVerifySection.classList.add("hidden");
  els.retryMismatchesBtn.classList.add("hidden");
}

export async function saveTabSessionStateNow() {
  if (!state.boundTabId || !chrome?.storage?.session) return;
  const key = state.activeContextKey || DEFAULT_CONTEXT_KEY;
  state.contextBuckets[key] = captureCurrentContextSnapshot();

  const storageKey = `tabState:${state.boundTabId}`;
  try {
    await chrome.storage.session.set({
      [storageKey]: {
        lastContextKey: key,
        contexts: state.contextBuckets
      }
    });
  } catch {
    // ignore storage quota or session unavailability
  }
}

export function scheduleSaveTabSessionState() {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    saveTimer = null;
    saveTabSessionStateNow();
  }, 150);
}

export function switchActiveContextBucket(nextContextKey) {
  if (!nextContextKey) return false;
  const prevKey = state.activeContextKey;
  if (prevKey === nextContextKey) return false;

  if (prevKey) {
    state.contextBuckets[prevKey] = captureCurrentContextSnapshot();
  }
  state.activeContextKey = nextContextKey;

  if (state.contextBuckets[nextContextKey]) {
    applyContextSnapshotToUI(state.contextBuckets[nextContextKey]);
  } else if (prevKey) {
    applyContextSnapshotToUI(createContextState());
  }
  scheduleSaveTabSessionState();
  return true;
}

export async function restoreTabSessionState() {
  if (!state.boundTabId || !chrome?.storage?.session) return;
  const storageKey = `tabState:${state.boundTabId}`;
  try {
    const res = await chrome.storage.session.get(storageKey);
    const saved = res?.[storageKey];
    if (!saved || typeof saved !== "object") return;

    state.contextBuckets = saved.contexts && typeof saved.contexts === "object" ? { ...saved.contexts } : {};
    const initialKey = saved.lastContextKey || DEFAULT_CONTEXT_KEY;
    state.activeContextKey = initialKey;
    if (state.contextBuckets[initialKey]) {
      applyContextSnapshotToUI(state.contextBuckets[initialKey]);
    }
  } catch {
    // ignore storage read errors
  }
}
