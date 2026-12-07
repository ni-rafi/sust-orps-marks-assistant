import { makeCellKey } from "../core/reconciler.js";
import { els, state } from "./state.js";
import {
  populateDiffTable,
  renderClickableStudentIssueList,
  renderStatPills
} from "./diff-table.js";

export function invalidateValidation(showStaleBanner) {
  const hadValidation = Boolean(state.lastValidation);
  state.lastValidation = null;
  els.startFillBtn.disabled = true;
  if (showStaleBanner) {
    state.fillSession = null;
    els.retryMismatchesBtn.classList.add("hidden");
  }
  if (showStaleBanner && hadValidation) {
    els.fillStaleNotice.classList.remove("hidden");
  } else {
    els.fillStaleNotice.classList.add("hidden");
  }
}

export function renderValidationReport(report) {
  els.validationReport.classList.remove("hidden");
  const { summary, hardErrors, warnings, canFill } = report;

  if (canFill) {
    els.validationBanner.className = "banner banner-success";
    els.validationBanner.textContent = `Ready to fill ${summary.cellsToFill} cell(s) across ${summary.matchedStudents} student(s).`;
  } else {
    els.validationBanner.className = "banner banner-error";
    if (hardErrors.length > 0) {
      const hasRosterMismatch = hardErrors.some(
        (e) => e.code === "EXTRA_IN_EXCEL" || e.code === "MISSING_IN_EXCEL"
      );
      if (hasRosterMismatch) {
        const parts = [];
        if (summary.extraInExcelCount > 0) parts.push(`${summary.extraInExcelCount} extra in Excel`);
        if (summary.missingInExcelCount > 0) parts.push(`${summary.missingInExcelCount} missing from Excel`);
        const otherErrs = hardErrors.filter(
          (e) => e.code !== "EXTRA_IN_EXCEL" && e.code !== "MISSING_IN_EXCEL"
        ).length;
        const suffix = otherErrs > 0 ? ` and ${otherErrs} other error(s)` : "";
        els.validationBanner.textContent = `Blocked: Student list mismatch (${parts.join(", ")})${suffix}. Fix before filling.`;
      } else {
        els.validationBanner.textContent = `Blocked: ${hardErrors.length} error(s) found. Fix input before filling.`;
      }
    } else {
      els.validationBanner.textContent = "Nothing queued to fill.";
    }
  }

  els.startFillBtn.disabled = !canFill || state.isFilling;

  renderStatPills(els.validationStats, [
    { label: "Matched Students", val: summary.matchedStudents, cls: "" },
    { label: "Cells to Fill", val: summary.cellsToFill, cls: canFill ? "pill-ok" : "" },
    { label: "Skipped (Existing)", val: summary.cellsToSkipExisting, cls: "" },
    {
      label: "Errors / Warnings",
      val: `${summary.hardErrorCount} / ${summary.warningCount}`,
      cls: hardErrors.length > 0 ? "pill-bad" : ""
    }
  ]);

  if (hardErrors.length > 0) {
    els.validationErrorsWrap.classList.remove("hidden");
    els.validationErrorsList.innerHTML = "";
    for (const err of hardErrors) {
      const li = document.createElement("li");
      li.textContent = err.message;
      els.validationErrorsList.appendChild(li);
    }
  } else {
    els.validationErrorsWrap.classList.add("hidden");
  }

  if (warnings.length > 0) {
    els.validationWarningsWrap.classList.remove("hidden");
    els.validationWarningsList.innerHTML = "";
    for (const w of warnings) {
      const li = document.createElement("li");
      li.textContent = w.message;
      els.validationWarningsList.appendChild(li);
    }
  } else {
    els.validationWarningsWrap.classList.add("hidden");
  }
}

export function setFillControlsLocked(locked) {
  state.isFilling = locked;
  els.validateBtn.disabled = locked;
  els.startFillBtn.disabled = locked || !state.lastValidation?.canFill;
  els.retryMismatchesBtn.disabled = locked;
  els.overwriteCheckbox.disabled = locked;
  els.autoRetryCheckbox.disabled = locked;
  els.speedSelect.disabled = locked;
  els.fillTextarea.disabled = locked;
  els.tableFilterSelect.disabled = locked;
  els.refreshContextBtn.disabled = locked;
  els.fillKeepActiveHint.classList.toggle("hidden", !locked);
  if (locked) {
    els.stopFillBtn.disabled = false;
    els.stopFillBtn.classList.remove("hidden");
  } else {
    els.stopFillBtn.disabled = false;
    els.stopFillBtn.classList.add("hidden");
  }
}

export function appendFillLogHeader(text) {
  const li = document.createElement("li");
  li.className = "log-pass-header";
  li.textContent = text;
  els.fillLogList.prepend(li);
}

export function renderFillVerification({
  session,
  checkReport,
  reconcile,
  unexpectedChanges,
  cancelled,
  stoppedByCircuitBreaker
}) {
  els.fillVerifySection.classList.remove("hidden");
  els.fillResultSummary.classList.remove("hidden");

  const passesRun = session.passesCompleted;
  const matchedTargeted = reconcile?.matchedTargetedCount ?? 0;
  const totalTargeted = reconcile?.totalTargetedCount ?? session.targetedCellKeys.size;
  const remainingCount = reconcile?.retryPlan?.length ?? 0;
  const skippedDiffCount = reconcile?.skippedDiffs?.length ?? 0;
  const unexpectedCount = unexpectedChanges?.length ?? 0;

  if (reconcile?.blocked) {
    els.fillResultSummary.className = "banner banner-error";
    els.fillResultSummary.textContent = `Verification blocked after ${passesRun} pass(es): roster or input mismatch detected.`;
  } else if (cancelled) {
    els.fillResultSummary.className = "banner banner-warn";
    els.fillResultSummary.textContent = `Stopped early after ${passesRun} pass(es): ${matchedTargeted}/${totalTargeted} verified, ${remainingCount} mismatch(es) remaining.`;
  } else if (remainingCount === 0 && unexpectedCount === 0) {
    els.fillResultSummary.className = "banner banner-success";
    els.fillResultSummary.textContent =
      skippedDiffCount > 0
        ? `Verified ${matchedTargeted}/${totalTargeted} targeted cell(s) in ${passesRun} pass(es). (${skippedDiffCount} skipped cell(s) differ.)`
        : `Completed & Verified! All ${matchedTargeted}/${totalTargeted} cell(s) match ORPS (${passesRun} pass${passesRun === 1 ? "" : "es"}).`;
  } else {
    els.fillResultSummary.className = "banner banner-warn";
    const notes = [];
    if (remainingCount > 0) notes.push(`${remainingCount} mismatch(es) remain`);
    if (unexpectedCount > 0) notes.push(`${unexpectedCount} unexpected change(s)`);
    if (stoppedByCircuitBreaker) notes.push("stopped early (no progress on retry — cells may be locked)");
    els.fillResultSummary.textContent = `Verified after ${passesRun} pass(es): ${matchedTargeted}/${totalTargeted} matched — ${notes.join("; ")}.`;
  }

  renderStatPills(els.fillVerifyPills, [
    {
      label: "Verified Cells",
      val: `${matchedTargeted}/${totalTargeted}`,
      cls: remainingCount === 0 && totalTargeted > 0 ? "pill-ok" : ""
    },
    { label: "Mismatches", val: remainingCount, cls: remainingCount > 0 ? "pill-bad" : "" },
    { label: "Skipped (Differs)", val: skippedDiffCount, cls: skippedDiffCount > 0 ? "pill-warn" : "" },
    { label: "Passes Run", val: passesRun, cls: "" }
  ]);

  if (remainingCount > 0 && !reconcile?.blocked) {
    els.retryMismatchesBtn.textContent = `Retry Mismatches (${remainingCount})`;
    els.retryMismatchesBtn.classList.remove("hidden");
  } else {
    els.retryMismatchesBtn.classList.add("hidden");
  }

  if (unexpectedCount > 0) {
    els.fillUnexpectedWrap.classList.remove("hidden");
    renderClickableStudentIssueList(
      els.fillUnexpectedList,
      unexpectedChanges,
      (u) => `${u.regNo} [${u.colKey}]: "${u.beforeValue || "(blank)"}" → "${u.afterValue || "(blank)"}"`
    );
  } else {
    els.fillUnexpectedWrap.classList.add("hidden");
  }

  if (skippedDiffCount > 0) {
    els.fillSkippedDiffsWrap.classList.remove("hidden");
    renderClickableStudentIssueList(
      els.fillSkippedDiffsList,
      reconcile.skippedDiffs,
      (s) => `${s.regNo} [${s.colLabel}]: Excel ${s.excel} vs ORPS ${s.page || "(blank)"}`
    );
  } else {
    els.fillSkippedDiffsWrap.classList.add("hidden");
  }

  if (remainingCount > 0 && checkReport && !reconcile?.blocked) {
    const mismatchKeys = reconcile.retryKeys;
    els.fillMismatchTableWrap.classList.remove("hidden");
    populateDiffTable(
      els.fillDiffTableHead,
      els.fillDiffTableBody,
      checkReport,
      (row) =>
        Object.entries(row.cells || {}).some(
          ([colKey, c]) =>
            c.status === "mismatch" &&
            mismatchKeys.has(makeCellKey(row.tableId, row.regNo, colKey))
        ),
      "No remaining mismatches."
    );
  } else {
    els.fillMismatchTableWrap.classList.add("hidden");
  }
}
