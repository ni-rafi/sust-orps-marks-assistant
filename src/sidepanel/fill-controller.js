import { parseExcelInput } from "../core/parser.js";
import {
  MAX_AUTO_PASSES,
  annotateReconciliationHighlights,
  capturePageSnapshot,
  makeCellKey,
  nextRetrySpeed
} from "../core/reconciler.js";
import { els, sleep, state } from "./state.js";
import { applyPageHighlightsDirect, clearPageHighlights } from "./tab-bridge.js";
import { saveTabSessionStateNow } from "./tab-storage.js";
import { fetchLiveContextOnly } from "./context-view.js";
import {
  appendFillLogHeader,
  invalidateValidation,
  renderFillVerification,
  setFillControlsLocked
} from "./fill-view.js";
import { syncFillResultsToCheckTab } from "./check-controller.js";
import {
  clearActivePassResolver,
  handleFillComplete,
  handleFillProgress,
  runSingleFillPass,
  runValidation,
  runVerificationAndReconcile,
  stopFill
} from "./fill-runner.js";

export { runValidation, stopFill, handleFillProgress, handleFillComplete };

export async function startFill() {
  if (!state.lastValidation?.canFill || state.isFilling) return;

  const plan = state.lastValidation.fillPlan;
  const rawText = els.fillTextarea.value;
  const enabledCols = [...state.fillEnabledCols];
  const tableFilter = state.tableFilter;
  const maxPasses = els.autoRetryCheckbox.checked ? MAX_AUTO_PASSES : 1;
  let currentSpeed = els.speedSelect.value;

  state.stopFillRequested = false;
  setFillControlsLocked(true);

  els.fillProgressSection.classList.remove("hidden");
  els.fillPhaseTitle.textContent = "Preparing fill...";
  els.fillProgressBar.style.width = "0%";
  els.fillProgressText.textContent = `0 / ${plan.length}`;
  els.fillResultSummary.classList.add("hidden");
  els.fillVerifySection.classList.add("hidden");
  els.retryMismatchesBtn.classList.add("hidden");
  els.fillLogList.innerHTML = "";
  els.fillLogDetails.open = false;

  try {
    await clearPageHighlights();
    await fetchLiveContextOnly();

    const beforeSnapshot = capturePageSnapshot(state.pageContext);
    const initialPlanByKey = new Map();
    const targetedCellKeys = new Set();
    for (const item of plan) {
      const key = makeCellKey(item.tableId, item.regNo, item.colKey);
      initialPlanByKey.set(key, { ...item });
      targetedCellKeys.add(key);
    }

    const session = {
      rawText,
      enabledCols,
      tableFilter,
      parsedData: parseExcelInput(rawText, enabledCols),
      beforeSnapshot,
      initialPlanByKey,
      targetedCellKeys,
      passesCompleted: 0,
      lastCheckReport: null,
      lastReconcile: null
    };

    let currentPlan = plan;
    let previousRetryKeys = null;
    let checkReport = null;
    let reconcile = null;
    let unexpectedChanges = [];
    let cancelled = false;
    let stoppedByCircuitBreaker = false;

    for (let pass = 1; pass <= maxPasses; pass++) {
      if (state.stopFillRequested) {
        cancelled = true;
        break;
      }

      els.fillPhaseTitle.textContent =
        pass === 1
          ? `Pass 1/${maxPasses} — Filling (${currentSpeed})...`
          : `Pass ${pass}/${maxPasses} — Retrying ${currentPlan.length} cell(s) (${currentSpeed})...`;
      appendFillLogHeader(
        pass === 1
          ? `Pass 1/${maxPasses} (${currentPlan.length} cells, ${currentSpeed})`
          : `Pass ${pass}/${maxPasses} (${currentPlan.length} retry cells, ${currentSpeed})`
      );

      const passResult = await runSingleFillPass({
        fillPlan: currentPlan,
        speed: currentSpeed,
        passNumber: pass,
        maxPasses,
        forceCleanBlur: pass > 1
      });
      session.passesCompleted = pass;

      if (passResult.cancelled || state.stopFillRequested) {
        cancelled = true;
        break;
      }

      els.fillPhaseTitle.textContent = "Verifying full table...";
      await sleep(300);
      ({ checkReport, reconcile, unexpectedChanges } = await runVerificationAndReconcile(
        session,
        previousRetryKeys
      ));

      if (reconcile.blocked || reconcile.isComplete || pass >= maxPasses) break;
      if (pass >= 2 && !reconcile.madeProgress) {
        stoppedByCircuitBreaker = true;
        break;
      }

      previousRetryKeys = reconcile.retryKeys;
      currentPlan = reconcile.retryPlan;
      currentSpeed = nextRetrySpeed(currentSpeed);
    }

    if (!checkReport) {
      els.fillPhaseTitle.textContent = "Verifying full table...";
      await sleep(200);
      ({ checkReport, reconcile, unexpectedChanges } = await runVerificationAndReconcile(
        session,
        previousRetryKeys
      ));
    }

    session.lastCheckReport = checkReport;
    session.lastReconcile = reconcile;
    state.fillSession = session;

    const annotatedHighlights = annotateReconciliationHighlights(
      checkReport?.highlights,
      reconcile?.skippedDiffs
    );
    await applyPageHighlightsDirect(annotatedHighlights);

    els.fillPhaseTitle.textContent = "Fill & Verify Summary";
    renderFillVerification({
      session,
      checkReport,
      reconcile,
      unexpectedChanges,
      cancelled,
      stoppedByCircuitBreaker
    });
    syncFillResultsToCheckTab(session, checkReport);
    invalidateValidation(false);
    await saveTabSessionStateNow();
  } catch (err) {
    els.fillPhaseTitle.textContent = "Fill Error";
    els.fillResultSummary.className = "banner banner-error";
    els.fillResultSummary.textContent = `Error during fill/verify: ${err.message}`;
    els.fillResultSummary.classList.remove("hidden");
  } finally {
    clearActivePassResolver();
    state.stopFillRequested = false;
    setFillControlsLocked(false);
  }
}

export async function retryRemainingMismatches() {
  const session = state.fillSession;
  const retryPlan = session?.lastReconcile?.retryPlan;
  if (!session || state.isFilling || !Array.isArray(retryPlan) || retryPlan.length === 0) return;

  state.stopFillRequested = false;
  setFillControlsLocked(true);
  els.fillResultSummary.classList.add("hidden");
  els.retryMismatchesBtn.classList.add("hidden");

  try {
    await clearPageHighlights();
    const nextPass = session.passesCompleted + 1;
    els.fillPhaseTitle.textContent = `Manual Retry (Pass ${nextPass}) — ${retryPlan.length} cell(s) (safe)...`;
    appendFillLogHeader(`Manual Retry Pass ${nextPass} (${retryPlan.length} cells, safe)`);

    const passResult = await runSingleFillPass({
      fillPlan: retryPlan,
      speed: "safe",
      passNumber: nextPass,
      maxPasses: nextPass,
      forceCleanBlur: true
    });
    session.passesCompleted = nextPass;

    els.fillPhaseTitle.textContent = "Verifying full table...";
    await sleep(300);
    const { checkReport, reconcile, unexpectedChanges } = await runVerificationAndReconcile(
      session,
      session.lastReconcile?.retryKeys
    );

    session.lastCheckReport = checkReport;
    session.lastReconcile = reconcile;

    const annotatedHighlights = annotateReconciliationHighlights(
      checkReport?.highlights,
      reconcile?.skippedDiffs
    );
    await applyPageHighlightsDirect(annotatedHighlights);

    els.fillPhaseTitle.textContent = "Fill & Verify Summary";
    renderFillVerification({
      session,
      checkReport,
      reconcile,
      unexpectedChanges,
      cancelled: Boolean(passResult.cancelled || state.stopFillRequested),
      stoppedByCircuitBreaker: false
    });
    syncFillResultsToCheckTab(session, checkReport);
    await saveTabSessionStateNow();
  } catch (err) {
    els.fillPhaseTitle.textContent = "Retry Error";
    els.fillResultSummary.className = "banner banner-error";
    els.fillResultSummary.textContent = `Error retrying mismatches: ${err.message}`;
    els.fillResultSummary.classList.remove("hidden");
  } finally {
    clearActivePassResolver();
    state.stopFillRequested = false;
    setFillControlsLocked(false);
  }
}
