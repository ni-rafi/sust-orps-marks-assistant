(() => {
  if (window.__ORPS_MARKS_TOOL_LOADED__) return;
  const ns = (window.__ORPS__ = window.__ORPS__ || {});

  let isFillRunning = false;
  let abortFillRequested = false;

  function valuesMatchReadback(observedRaw, targetRaw) {
    const obsNum = ns.parseOptionalNumber(observedRaw);
    const tgtNum = ns.parseOptionalNumber(targetRaw);
    if (obsNum !== null && tgtNum !== null) {
      return Math.abs(obsNum - tgtNum) <= 0.001;
    }
    return ns.cleanText(observedRaw) === ns.cleanText(targetRaw);
  }

  async function waitForCellCommit(item, timeoutMs = 2000, pollIntervalMs = 80) {
    await ns.sleep(80);
    const deadline = Date.now() + timeoutMs;
    let lastObserved = "";
    let lastVisible = false;

    while (true) {
      const afterFound = ns.findVisibleModalGrids();
      const afterMatch = ns.findLiveRow(afterFound, item.tableId, item.regNo);
      const afterCell = afterMatch ? ns.getCellByIndex(afterMatch.rowEl, item.cellIndex) : null;
      lastObserved = afterCell ? ns.extractCellRawValue(afterCell) : "";
      lastVisible = afterCell?.querySelector("div.MGIC")?.style.visibility !== "hidden";

      if (lastVisible && valuesMatchReadback(lastObserved, item.targetValue)) {
        return { ok: true, observedValue: lastObserved, isCellVisible: true };
      }
      if (abortFillRequested || Date.now() >= deadline) {
        return { ok: false, observedValue: lastObserved, isCellVisible: lastVisible };
      }
      await ns.sleep(pollIntervalMs);
    }
  }

  function sendRuntimeMessageSafe(payload) {
    try {
      chrome.runtime.sendMessage(payload).catch(() => {});
    } catch (_) {
      // Side panel might have been closed mid-run
    }
  }

  function emitProgress(completed, total, passNumber, maxPasses, item, status, observedValue) {
    sendRuntimeMessageSafe({
      type: "FILL_PROGRESS",
      completed,
      total,
      passNumber,
      maxPasses,
      item,
      status,
      observedValue
    });
  }

  ns.isFillRunning = () => isFillRunning;
  ns.stopFill = () => {
    abortFillRequested = true;
  };

  ns.executeFillPlan = async function executeFillPlan(fillPlan, speedKey = "normal", options = {}) {
    if (isFillRunning) return;
    isFillRunning = true;
    abortFillRequested = false;

    const passNumber = options.passNumber || 1;
    const maxPasses = options.maxPasses || 1;
    const forceCleanBlur = Boolean(options.forceCleanBlur);

    const speed = ns.SPEED_PRESETS[speedKey] || ns.SPEED_PRESETS.normal;
    const total = fillPlan.length;
    let filled = 0;
    let unverified = 0;
    let failed = 0;
    const failures = [];

    try {
      for (let i = 0; i < total; i++) {
        if (abortFillRequested) break;

        const item = fillPlan[i];
        const found = ns.findVisibleModalGrids();
        const match = ns.findLiveRow(found, item.tableId, item.regNo);

        if (!match) {
          failed++;
          failures.push({ ...item, reason: "Student row not found in live DOM" });
          emitProgress(i + 1, total, passNumber, maxPasses, item, "row_missing", "");
          continue;
        }

        const cell = ns.getCellByIndex(match.rowEl, item.cellIndex);
        if (!cell) {
          failed++;
          failures.push({ ...item, reason: "Target cell not found in row" });
          emitProgress(i + 1, total, passNumber, maxPasses, item, "cell_missing", "");
          continue;
        }

        const regColIndex = ns.getRegColIndexForGrid(match.gridObj, found?.modalType);
        if (regColIndex !== null && item.cellIndex === regColIndex) {
          failed++;
          failures.push({ ...item, reason: "Refused to edit Registration No. column" });
          emitProgress(i + 1, total, passNumber, maxPasses, item, "protected_reg_col", ns.extractCellRawValue(cell));
          continue;
        }

        cell.scrollIntoView({ behavior: "auto", block: "nearest" });
        await new Promise((resolve) => requestAnimationFrame(resolve));

        const isPreviousTable = item.tableId === "previous";
        let editor = (forceCleanBlur || isPreviousTable) ? null : ns.findEditorOverlappingCell(cell);
        if (!editor) {
          const blurred = ns.blurStrayGridEditor(found?.modalRoot, false);
          if (blurred > 0) await ns.sleep(60);

          const blueSpan = cell.querySelector('span[qtitle="Change"], span[style*="color: blue"]');
          if (blueSpan) {
            ns.triggerClickSequence(blueSpan, false);
          } else {
            ns.triggerClickSequence(cell.querySelector("div.MGIC") || cell, true);
          }

          await ns.sleep(speed.openWaitMs);
          editor = await ns.findActiveGridEditor(cell);
        }

        if (!editor) {
          failed++;
          failures.push({ ...item, reason: "Cell editor did not open (may be locked/submitted)" });
          emitProgress(i + 1, total, passNumber, maxPasses, item, "no_editor", ns.extractCellRawValue(cell));
          await ns.sleep(200);
          continue;
        }

        await ns.commitEditorValue(editor, item.targetValue, {
          commitKey: isPreviousTable ? "Enter" : "Tab"
        });
        const commitResult = await waitForCellCommit(item, speed.commitTimeoutMs, speed.pollIntervalMs);

        if (commitResult.ok) {
          filled++;
          emitProgress(i + 1, total, passNumber, maxPasses, item, "ok", commitResult.observedValue);
        } else {
          unverified++;
          failures.push({
            ...item,
            reason: !commitResult.isCellVisible
              ? `Cell stayed hidden/uncommitted (got "${commitResult.observedValue || "(blank)"}")`
              : `Read-back mismatch (expected "${item.targetValue}", got "${commitResult.observedValue || "(blank)"}")`
          });
          emitProgress(i + 1, total, passNumber, maxPasses, item, "unverified", commitResult.observedValue);
        }
      }
    } finally {
      ns.blurStrayGridEditor(ns.findVisibleModalGrids()?.modalRoot, true);
      await ns.sleep(200);
      const cancelled = abortFillRequested;
      isFillRunning = false;
      abortFillRequested = false;

      sendRuntimeMessageSafe({
        type: "FILL_COMPLETE",
        total,
        filled,
        unverified,
        failed,
        cancelled,
        passNumber,
        maxPasses,
        failures
      });
    }
  };
})();
