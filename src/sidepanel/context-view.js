import { buildContextKey, getModalSchema } from "../core/modal-schemas.js";
import { els, state } from "./state.js";
import { sendToBoundTab } from "./tab-bridge.js";
import { switchActiveContextBucket } from "./tab-storage.js";
import { renderColumnSelectors, restoreCheckView } from "./columns-view.js";

let onInvalidateValidation = null;

export function registerContextInvalidateHook(fn) {
  onInvalidateValidation = fn || null;
}

export function setMode(mode) {
  if (mode === "fill" && els.tabFillBtn.disabled) return;
  state.mode = mode;
  const isFill = mode === "fill";
  els.tabFillBtn.classList.toggle("active", isFill);
  els.tabFillBtn.setAttribute("aria-selected", String(isFill));
  els.tabCheckBtn.classList.toggle("active", !isFill);
  els.tabCheckBtn.setAttribute("aria-selected", String(!isFill));
  els.fillPanel.classList.toggle("hidden", !isFill);
  els.checkPanel.classList.toggle("hidden", isFill);
}

export function renderContext() {
  const ctx = state.pageContext;
  if (!ctx || !ctx.detected) {
    els.contextDetails.classList.add("hidden");
    els.contextEmpty.classList.remove("hidden");
    els.modalBadge.textContent = "No Modal";
    els.modalBadge.className = "badge badge-neutral";
    els.tabFillBtn.disabled = false;
    els.tabFillBtn.title = "";
    return;
  }

  els.contextEmpty.classList.add("hidden");
  els.contextDetails.classList.remove("hidden");

  const schema = getModalSchema(ctx.modalType);
  els.modalBadge.textContent = schema ? schema.label : ctx.modalType;
  els.modalBadge.className =
    ctx.modalType === "attendance"
      ? "badge badge-attendance"
      : ctx.modalType === "tabulation"
        ? "badge badge-tabulation"
        : "badge badge-final";

  if (schema?.checkOnly) {
    els.tabFillBtn.disabled = true;
    els.tabFillBtn.title = "Check-only mode for Course Tabulation";
    if (state.mode !== "check") setMode("check");
  } else {
    els.tabFillBtn.disabled = false;
    els.tabFillBtn.title = "";
    setMode(state.mode);
  }

  const info = ctx.courseInfo || {};
  els.courseCodeLabel.textContent = info.courseCode || "Course";
  els.courseTitleLabel.textContent = info.courseTitle || "";
  els.courseSubMeta.textContent = [
    info.courseType,
    info.semester,
    info.usn,
    info.examineMethod,
    info.subjectPart,
    info.examinerType
  ].filter(Boolean).join(" · ");

  els.totalsChips.innerHTML = "";
  const chips = [];
  if (ctx.modalType === "attendance") {
    if (ctx.totals?.maxClasses != null) chips.push(`Classes: ${ctx.totals.maxClasses}`);
    if (ctx.totals?.maxMidSem != null) chips.push(`Mid-Sem: ${ctx.totals.maxMidSem}`);
    if (ctx.totals?.maxEvaluation != null) chips.push(`Eval: ${ctx.totals.maxEvaluation}`);
  } else if (ctx.modalType === "finalExam") {
    if (ctx.totals?.maxExamMark != null) chips.push(`Exam Total: ${ctx.totals.maxExamMark}`);
  } else if (ctx.modalType === "tabulation") {
    if (ctx.totals?.maxClasses != null) chips.push(`Classes: ${ctx.totals.maxClasses}`);
    if (ctx.totals?.maxMidSem != null) chips.push(`Mid-Sem: ${ctx.totals.maxMidSem}`);
    if (ctx.totals?.maxEvaluation != null) chips.push(`Eval: ${ctx.totals.maxEvaluation}`);
    if (ctx.totals?.maxExamPartA != null) chips.push(`Part A: ${ctx.totals.maxExamPartA}`);
    if (ctx.totals?.maxExamPartB != null) chips.push(`Part B: ${ctx.totals.maxExamPartB}`);
  }
  const firstPagination = ctx.tables?.[0]?.pagination;
  if (firstPagination?.totalPages > 1) {
    chips.push(`Page ${firstPagination.currentPage}/${firstPagination.totalPages}`);
  }
  chips.push(`Students: ${ctx.students.length}`);

  for (const text of chips) {
    const span = document.createElement("span");
    span.className = "chip";
    span.textContent = text;
    els.totalsChips.appendChild(span);
  }

  const regCount = ctx.tables.find((t) => t.tableId === "regular")?.studentCount ?? 0;
  const prevCount = ctx.tables.find((t) => t.tableId === "previous")?.studentCount ?? 0;
  const prevValue = state.tableFilter;

  els.tableFilterSelect.innerHTML = "";
  const scopeOptions = [
    { value: "all", label: `All (${regCount + prevCount})` },
    { value: "regular", label: `Regular (${regCount})` },
    { value: "previous", label: `Previous (${prevCount})` }
  ];
  for (const opt of scopeOptions) {
    const o = document.createElement("option");
    o.value = opt.value;
    o.textContent = opt.label;
    els.tableFilterSelect.appendChild(o);
  }
  els.tableFilterSelect.value = scopeOptions.some((o) => o.value === prevValue) ? prevValue : "all";
  state.tableFilter = els.tableFilterSelect.value;

  const dt = new Date(ctx.scrapedAt || Date.now());
  els.contextTimestamp.textContent = dt.toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit"
  });
  els.paginationWarning.classList.toggle("hidden", !ctx.pagination?.hasMultiplePages);
}

export async function fetchLiveContextOnly() {
  const res = await sendToBoundTab({ type: "GET_PAGE_CONTEXT" });
  if (!res?.ok) {
    throw new Error(res?.error || "Failed to read ORPS page context.");
  }
  state.pageContext = res.context;
  renderContext();
  return res;
}

export async function refreshContext() {
  els.contextError.classList.add("hidden");
  els.modalBadge.textContent = "Scanning...";
  els.modalBadge.className = "badge badge-neutral";

  try {
    const res = await fetchLiveContextOnly();
    state.isFilling = Boolean(res.isFillRunning);

    const nextKey = buildContextKey(state.pageContext);
    const switched = switchActiveContextBucket(nextKey);

    if (typeof onInvalidateValidation === "function") {
      onInvalidateValidation(false);
    }
    if (switched) {
      renderContext();
    }
    renderColumnSelectors();
    restoreCheckView();
  } catch (err) {
    state.pageContext = null;
    if (typeof onInvalidateValidation === "function") {
      onInvalidateValidation(false);
    }
    els.contextDetails.classList.add("hidden");
    els.contextEmpty.classList.add("hidden");
    els.contextError.textContent = `Cannot access bound tab: ${err.message}`;
    els.contextError.classList.remove("hidden");
    els.modalBadge.textContent = "Unavailable";
    els.modalBadge.className = "badge badge-error";
  }
}
