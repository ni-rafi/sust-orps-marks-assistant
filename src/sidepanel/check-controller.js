import { parseExcelInput } from "../core/parser.js";
import { compareAgainstContext } from "../core/checker.js";
import { els, state } from "./state.js";
import { clearPageHighlights, sendToBoundTab } from "./tab-bridge.js";
import { saveTabSessionStateNow } from "./tab-storage.js";
import {
  populateDiffTable,
  renderClickableStudentIssueList,
  renderStatPills,
  updateLineCount
} from "./diff-table.js";
import {
  getActiveCheckHighlights,
  getCheckBucket,
  getCheckColumnsForCurrentContext,
  isTabulationContext,
  renderColumnCheckboxes,
  renderTabulationSubTabs
} from "./columns-view.js";
import { refreshContext } from "./context-view.js";

export function renderDiffTable(report) {
  populateDiffTable(els.diffTableHead, els.diffTableBody, report, (row) => {
    if (state.checkFilter === "all") return true;
    if (state.checkFilter === "mismatch") return row.status === "mismatch";
    if (state.checkFilter === "match") return row.status === "match";
    if (state.checkFilter === "missing") {
      return row.status === "missing_in_excel" || row.status === "extra_in_excel";
    }
    return true;
  });
}

export function renderCheckReport(report) {
  els.checkResultsSection.classList.remove("hidden");
  els.checkBanner.classList.remove("hidden");
  const { summary, duplicates, malformedRows, blocked, blockErrors = [] } = report;

  if (blocked) {
    const mismatchParts = [];
    if (summary.missingInExcel > 0) mismatchParts.push(`${summary.missingInExcel} missing from Excel`);
    if (summary.extraInExcel > 0) mismatchParts.push(`${summary.extraInExcel} extra in Excel`);
    const otherCount = blockErrors.filter(
      (e) => e.code !== "MISSING_IN_EXCEL" && e.code !== "EXTRA_IN_EXCEL"
    ).length;

    els.checkBanner.className = "banner banner-error";
    if (mismatchParts.length > 0) {
      const suffix = otherCount > 0 ? ` and ${otherCount} other issue(s)` : "";
      els.checkBanner.textContent = `Blocked: Student list mismatch (${mismatchParts.join(", ")})${suffix}. Fix before checking.`;
    } else {
      els.checkBanner.textContent = `Blocked: ${blockErrors.length} input issue(s) found. Fix before checking.`;
    }

    renderStatPills(els.checkSummaryPills, [
      { label: "Matched Students", val: summary.matchedStudents, cls: "" },
      { label: "Missing in Excel", val: summary.missingInExcel, cls: summary.missingInExcel > 0 ? "pill-bad" : "" },
      { label: "Extra in Excel", val: summary.extraInExcel, cls: summary.extraInExcel > 0 ? "pill-bad" : "" },
      {
        label: "Duplicates / Invalid",
        val: duplicates.length + malformedRows.length,
        cls: duplicates.length + malformedRows.length > 0 ? "pill-bad" : ""
      }
    ]);

    els.checkBlockErrorsWrap.classList.remove("hidden");
    renderClickableStudentIssueList(els.checkBlockErrorsList, blockErrors, (err) => err.message);
    els.checkParseIssues.classList.add("hidden");
    els.checkDetailsWrap.classList.add("hidden");
    return;
  }

  els.checkBlockErrorsWrap.classList.add("hidden");
  els.checkDetailsWrap.classList.remove("hidden");

  if (summary.mismatchedStudents === 0) {
    els.checkBanner.className = "banner banner-success";
    els.checkBanner.textContent = `All ${summary.matchedStudents} student(s) verified (100% roster match) — 0 mismatches.`;
  } else {
    els.checkBanner.className = "banner banner-warn";
    els.checkBanner.textContent = `Roster verified (${summary.matchedStudents} student(s)) — ${summary.mismatchedStudents} student(s) have mark mismatches.`;
  }

  renderStatPills(els.checkSummaryPills, [
    { label: "Exact Match", val: summary.exactMatchStudents, cls: "pill-ok" },
    { label: "Mismatches", val: summary.mismatchedStudents, cls: summary.mismatchedStudents > 0 ? "pill-bad" : "" },
    { label: "Missing in Excel", val: summary.missingInExcel, cls: "" },
    { label: "Extra in Excel", val: summary.extraInExcel, cls: "" }
  ]);

  const notes = [];
  for (const d of duplicates) {
    notes.push(`Duplicate Reg No ${d.regNo} on lines ${d.lineNumbers.join(", ")} (first used)`);
  }
  for (const m of malformedRows) {
    notes.push(`Line ${m.lineNumber}: ${m.reason}`);
  }
  if (notes.length > 0) {
    els.checkParseIssues.classList.remove("hidden");
    els.checkParseIssuesList.innerHTML = "";
    for (const n of notes) {
      const li = document.createElement("li");
      li.textContent = n;
      els.checkParseIssuesList.appendChild(li);
    }
  } else {
    els.checkParseIssues.classList.add("hidden");
  }

  for (const btn of els.filterBtns) {
    btn.classList.toggle("active", btn.dataset.filter === state.checkFilter);
  }
  renderDiffTable(report);
}

export async function syncPageHighlights(highlights) {
  if (!els.highlightToggleCheckbox.checked || !Array.isArray(highlights) || highlights.length === 0) {
    await clearPageHighlights();
    return;
  }
  try {
    await sendToBoundTab({ type: "APPLY_HIGHLIGHTS", highlights });
  } catch (err) {
    console.warn("[ORPS Check] Failed to highlight page cells:", err);
  }
}

export async function runCheck() {
  const wasTabulation = state.isTabulationUI;
  const typedText = els.checkTextarea.value;
  getCheckBucket(wasTabulation).text = typedText;

  await refreshContext();
  if (!state.pageContext?.detected) {
    alert("No ORPS marks modal detected on this tab.");
    return;
  }

  const bucket = getCheckBucket();
  if (!wasTabulation && isTabulationContext() && typedText.trim() && !bucket.text) {
    bucket.text = typedText;
    els.checkTextarea.value = typedText;
    updateLineCount(els.checkTextarea, els.checkLineCount);
  }

  const parsed = parseExcelInput(els.checkTextarea.value, bucket.enabledCols);
  const report = compareAgainstContext(parsed, state.pageContext, {
    enabledColumns: bucket.enabledCols,
    tableFilter: state.tableFilter
  });

  bucket.text = els.checkTextarea.value;
  bucket.report = report;
  bucket.filter = report.summary.mismatchedStudents > 0 ? "mismatch" : "all";

  state.lastCheckReport = report;
  state.checkFilter = bucket.filter;
  state.checkEnabledCols = bucket.enabledCols;

  renderTabulationSubTabs();
  renderCheckReport(report);
  await syncPageHighlights(getActiveCheckHighlights());
  await saveTabSessionStateNow();
}

export function syncFillResultsToCheckTab(session, checkReport) {
  if (isTabulationContext() || !session || !checkReport) return;
  const bucket = state.standardCheck;
  bucket.text = session.rawText;
  bucket.enabledCols = [...session.enabledCols];
  bucket.report = checkReport;
  bucket.filter = checkReport.summary.mismatchedStudents > 0 ? "mismatch" : "all";

  els.checkTextarea.value = bucket.text;
  updateLineCount(els.checkTextarea, els.checkLineCount);
  els.checkCleanNotice.classList.add("hidden");

  const checkCols = getCheckColumnsForCurrentContext();
  bucket.enabledCols = renderColumnCheckboxes(
    els.checkColumnsGroup,
    els.checkColumnHint,
    checkCols,
    bucket.enabledCols,
    (next) => {
      bucket.enabledCols = next;
      state.checkEnabledCols = next;
    }
  );
  state.checkEnabledCols = bucket.enabledCols;
  state.checkFilter = bucket.filter;
  state.lastCheckReport = checkReport;
  renderCheckReport(checkReport);
}
