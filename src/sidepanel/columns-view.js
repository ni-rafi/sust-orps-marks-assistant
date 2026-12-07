import {
  getModalSchema,
  getVisibleTabulationSubTabs,
  mergeSubTabHighlights
} from "../core/modal-schemas.js";
import { DEFAULT_CHECK_PLACEHOLDER, els, state } from "./state.js";
import { scheduleSaveTabSessionState } from "./tab-storage.js";
import { updateLineCount } from "./diff-table.js";

const hooks = {
  onRenderCheckReport: null,
  onInvalidateValidation: null
};

export function registerColumnsHooks({ onRenderCheckReport, onInvalidateValidation }) {
  hooks.onRenderCheckReport = onRenderCheckReport || null;
  hooks.onInvalidateValidation = onInvalidateValidation || null;
}

export function isTabulationContext() {
  return Boolean(state.pageContext?.detected && state.pageContext?.modalType === "tabulation");
}

export function getVisibleSubTabs() {
  return getVisibleTabulationSubTabs(state.pageContext?.availableColumns);
}

export function getActiveSubTabConfig() {
  const visible = getVisibleSubTabs();
  return visible.find((t) => t.id === state.activeSubTabId) || visible[0] || null;
}

export function getCheckBucket(useTabulation = isTabulationContext()) {
  if (!useTabulation) return state.standardCheck;
  if (!state.tabulationSubTabs[state.activeSubTabId]) {
    state.tabulationSubTabs[state.activeSubTabId] = { text: "", enabledCols: [], report: null, filter: "all" };
  }
  return state.tabulationSubTabs[state.activeSubTabId];
}

export function getActiveCheckHighlights() {
  if (isTabulationContext()) {
    return mergeSubTabHighlights(Object.values(state.tabulationSubTabs).map((b) => b.report));
  }
  return state.standardCheck.report?.highlights || [];
}

export function restoreCheckView() {
  const bucket = getCheckBucket();
  els.checkTextarea.value = bucket.text || "";
  updateLineCount(els.checkTextarea, els.checkLineCount);
  els.checkCleanNotice.classList.add("hidden");
  els.checkTextarea.placeholder = isTabulationContext()
    ? (getActiveSubTabConfig()?.placeholder || DEFAULT_CHECK_PLACEHOLDER)
    : DEFAULT_CHECK_PLACEHOLDER;

  state.checkFilter = bucket.filter || "all";
  state.lastCheckReport = bucket.report || null;
  if (bucket.report && typeof hooks.onRenderCheckReport === "function") {
    hooks.onRenderCheckReport(bucket.report);
  } else {
    els.checkResultsSection.classList.add("hidden");
  }
}

export function getSchemaColumnsForCurrentContext() {
  const modalType = state.pageContext?.modalType || "attendance";
  const cols = getModalSchema(modalType)?.columns || [];
  const available = state.pageContext?.availableColumns;
  if (Array.isArray(available) && available.length > 0) {
    return cols.filter((c) => available.includes(c.key));
  }
  return cols;
}

export function getCheckColumnsForCurrentContext() {
  const cols = getSchemaColumnsForCurrentContext();
  if (!isTabulationContext()) return cols;
  const activeTab = getActiveSubTabConfig();
  if (!activeTab) return cols;
  const tabKeySet = new Set(activeTab.columnKeys);
  return cols.filter((c) => tabKeySet.has(c.key));
}

export function updateColumnHint(hintEl, cols, selectedKeys) {
  const orderedLabels = cols.filter((c) => selectedKeys.includes(c.key)).map((c) => c.shortLabel);
  hintEl.textContent =
    orderedLabels.length > 0
      ? `Excel column order: Reg No | ${orderedLabels.join(" | ")}`
      : "Expected columns: Reg No";
}

export function renderColumnCheckboxes(containerEl, hintEl, cols, selectedKeys, onChange) {
  const validKeys = cols.map((c) => c.key);
  let active = (selectedKeys || []).filter((k) => validKeys.includes(k));
  if (active.length === 0) active = [...validKeys];

  containerEl.innerHTML = "";
  for (const col of cols) {
    const lbl = document.createElement("label");
    lbl.className = "checkbox-label";
    const cb = document.createElement("input");
    cb.type = "checkbox";
    cb.checked = active.includes(col.key);
    cb.value = col.key;
    cb.addEventListener("change", () => {
      const checked = Array.from(containerEl.querySelectorAll("input:checked")).map((i) => i.value);
      if (checked.length === 0) {
        cb.checked = true;
        return;
      }
      onChange(checked);
      updateColumnHint(hintEl, cols, checked);
      scheduleSaveTabSessionState();
    });
    const span = document.createElement("span");
    span.textContent = col.shortLabel;
    lbl.appendChild(cb);
    lbl.appendChild(span);
    containerEl.appendChild(lbl);
  }
  updateColumnHint(hintEl, cols, active);
  return active;
}

export function renderTabulationSubTabs() {
  if (!isTabulationContext()) {
    if (state.isTabulationUI) {
      getCheckBucket(true).text = els.checkTextarea.value;
      state.isTabulationUI = false;
      restoreCheckView();
    }
    els.tabulationSubTabs.classList.add("hidden");
    els.tabulationSubTabs.innerHTML = "";
    return;
  }

  const justEntered = !state.isTabulationUI;
  if (justEntered) {
    state.standardCheck.text = els.checkTextarea.value;
    state.isTabulationUI = true;
  }

  const visibleTabs = getVisibleSubTabs();
  if (!visibleTabs.some((t) => t.id === state.activeSubTabId)) {
    state.activeSubTabId = visibleTabs[0]?.id || "classMarks";
  }

  els.tabulationSubTabs.innerHTML = "";
  for (const tab of visibleTabs) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `subtab-btn${tab.id === state.activeSubTabId ? " active" : ""}`;
    btn.setAttribute("role", "tab");
    btn.setAttribute("aria-selected", String(tab.id === state.activeSubTabId));

    const labelSpan = document.createElement("span");
    labelSpan.textContent = tab.label;
    btn.appendChild(labelSpan);

    const tabReport = state.tabulationSubTabs[tab.id]?.report;
    if (tabReport) {
      const s = tabReport.summary;
      const dot = document.createElement("span");
      if (tabReport.blocked) {
        dot.className = "subtab-dot subtab-dot-bad";
        btn.title = `Blocked: ${tabReport.blockErrors?.length || 1} roster/input issue(s)`;
      } else {
        const hasIssues = s.mismatchedStudents > 0 || s.missingInExcel > 0 || s.extraInExcel > 0;
        dot.className = `subtab-dot ${hasIssues ? "subtab-dot-bad" : "subtab-dot-ok"}`;
        btn.title = `${s.exactMatchStudents} match, ${s.mismatchedStudents} mismatch, ${s.missingInExcel} missing, ${s.extraInExcel} extra`;
      }
      btn.appendChild(dot);
    }

    btn.addEventListener("click", () => {
      if (tab.id === state.activeSubTabId) return;
      getCheckBucket(true).text = els.checkTextarea.value;
      state.activeSubTabId = tab.id;
      renderColumnSelectors();
      restoreCheckView();
      scheduleSaveTabSessionState();
    });
    els.tabulationSubTabs.appendChild(btn);
  }
  els.tabulationSubTabs.classList.remove("hidden");
  if (justEntered) restoreCheckView();
}

export function renderColumnSelectors() {
  renderTabulationSubTabs();

  const fillCols = getSchemaColumnsForCurrentContext();
  state.fillEnabledCols = renderColumnCheckboxes(
    els.fillColumnsGroup,
    els.fillColumnHint,
    fillCols,
    state.fillEnabledCols,
    (next) => {
      state.fillEnabledCols = next;
      if (typeof hooks.onInvalidateValidation === "function") {
        hooks.onInvalidateValidation(true);
      }
    }
  );

  const checkCols = getCheckColumnsForCurrentContext();
  const checkBucket = getCheckBucket();
  checkBucket.enabledCols = renderColumnCheckboxes(
    els.checkColumnsGroup,
    els.checkColumnHint,
    checkCols,
    checkBucket.enabledCols,
    (next) => {
      checkBucket.enabledCols = next;
      state.checkEnabledCols = next;
    }
  );
  state.checkEnabledCols = checkBucket.enabledCols;
}
