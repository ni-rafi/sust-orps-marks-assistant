import { parseExcelInput } from "../core/parser.js";
import { validateForFill } from "../core/validator.js";
import { compareAgainstContext } from "../core/checker.js";
import { buildReconciliationPlan, detectUnexpectedChanges } from "../core/reconciler.js";
import { els, state } from "./state.js";
import { sendToBoundTab } from "./tab-bridge.js";
import { saveTabSessionStateNow } from "./tab-storage.js";
import { fetchLiveContextOnly, refreshContext } from "./context-view.js";
import { renderValidationReport, setFillControlsLocked } from "./fill-view.js";

let activePassResolver = null;

export function clearActivePassResolver() {
  activePassResolver = null;
}

export async function runValidation() {
  await refreshContext();

  if (!state.pageContext?.detected) {
    els.validationReport.classList.remove("hidden");
    els.validationBanner.className = "banner banner-error";
    els.validationBanner.textContent = "No ORPS marks modal detected on this tab.";
    els.validationStats.innerHTML = "";
    els.validationErrorsWrap.classList.add("hidden");
    els.validationWarningsWrap.classList.add("hidden");
    els.startFillBtn.disabled = true;
    return;
  }

  const parsed = parseExcelInput(els.fillTextarea.value, state.fillEnabledCols);
  const report = validateForFill(parsed, state.pageContext, {
    enabledColumns: state.fillEnabledCols,
    overwriteExisting: els.overwriteCheckbox.checked,
    tableFilter: state.tableFilter
  });

  state.lastValidation = report;
  els.fillStaleNotice.classList.add("hidden");
  renderValidationReport(report);
  await saveTabSessionStateNow();
}

export function runSingleFillPass({ fillPlan, speed, passNumber, maxPasses, forceCleanBlur }) {
  els.fillProgressBar.style.width = "0%";
  els.fillProgressText.textContent = `0 / ${fillPlan.length}`;

  return new Promise((resolve, reject) => {
    activePassResolver = resolve;
    sendToBoundTab({
      type: "START_FILL",
      fillPlan,
      speed,
      passNumber,
      maxPasses,
      forceCleanBlur
    })
      .then((res) => {
        if (!res?.ok) {
          if (activePassResolver === resolve) activePassResolver = null;
          reject(new Error(res?.error || "Failed to start fill engine."));
        }
      })
      .catch((err) => {
        if (activePassResolver === resolve) activePassResolver = null;
        reject(err);
      });
  });
}

export async function runVerificationAndReconcile(session, previousRetryKeys = null) {
  await fetchLiveContextOnly();
  const checkReport = compareAgainstContext(session.parsedData, state.pageContext, {
    enabledColumns: session.enabledCols,
    tableFilter: session.tableFilter
  });
  const reconcile = buildReconciliationPlan({
    checkReport,
    initialPlanByKey: session.initialPlanByKey,
    targetedCellKeys: session.targetedCellKeys,
    previousRetryKeys
  });
  const unexpectedChanges = detectUnexpectedChanges(
    session.beforeSnapshot,
    state.pageContext,
    session.targetedCellKeys
  );
  return { checkReport, reconcile, unexpectedChanges };
}

export async function stopFill() {
  state.stopFillRequested = true;
  try {
    await sendToBoundTab({ type: "STOP_FILL" });
    els.stopFillBtn.disabled = true;
  } catch {
    // ignore
  }
}

export function handleFillProgress(msg) {
  const pct = msg.total > 0 ? Math.round((msg.completed / msg.total) * 100) : 0;
  els.fillProgressBar.style.width = `${pct}%`;
  els.fillProgressText.textContent = `${msg.completed} / ${msg.total}`;

  const li = document.createElement("li");
  const isOk = msg.status === "ok";
  li.className = isOk ? "log-ok" : "log-bad";
  li.textContent = isOk
    ? `✓ ${msg.item.regNo} [${msg.item.colLabel}] = ${msg.observedValue}`
    : `✗ ${msg.item.regNo} [${msg.item.colLabel}] (${msg.status}${msg.observedValue ? `, got "${msg.observedValue}"` : ""})`;
  els.fillLogList.prepend(li);
}

export async function handleFillComplete(msg) {
  if (activePassResolver) {
    const resolve = activePassResolver;
    activePassResolver = null;
    resolve(msg);
    return;
  }

  setFillControlsLocked(false);
  els.fillResultSummary.classList.remove("hidden");
  if (msg.cancelled) {
    els.fillResultSummary.className = "banner banner-warn";
    els.fillResultSummary.textContent = `Stopped early: ${msg.filled} filled, ${msg.unverified} unverified, ${msg.failed} failed.`;
  } else if (msg.unverified > 0 || msg.failed > 0) {
    els.fillResultSummary.className = "banner banner-warn";
    els.fillResultSummary.textContent = `Done with issues: ${msg.filled} filled, ${msg.unverified} unverified, ${msg.failed} failed.`;
  } else {
    els.fillResultSummary.className = "banner banner-success";
    els.fillResultSummary.textContent = `Completed! All ${msg.filled} cell(s) filled and verified.`;
  }
  await refreshContext();
}
