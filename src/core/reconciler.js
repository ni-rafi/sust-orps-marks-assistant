import { parseNumericValue } from "./parser.js";

export const MAX_AUTO_PASSES = 3;

/**
 * Build a stable unique key for an ORPS table cell.
 * @param {string} tableId
 * @param {string} regNo
 * @param {string} colKey
 * @returns {string}
 */
export function makeCellKey(tableId, regNo, colKey) {
  return `${tableId ?? ""}::${regNo ?? ""}::${colKey ?? ""}`;
}

/**
 * Step down execution speed on retry passes for higher GWT stability.
 * @param {string} currentSpeed
 * @returns {"fast"|"normal"|"safe"}
 */
export function nextRetrySpeed(currentSpeed) {
  if (currentSpeed === "fast") return "normal";
  if (currentSpeed === "normal") return "safe";
  return "safe";
}

/**
 * Capture a snapshot of all visible cell values across all columns before filling.
 * @param {object} pageContext
 * @returns {Map<string, { tableId: string, tableLabel: string, regNo: string, rowIndex: number, colKey: string, value: string }>}
 */
export function capturePageSnapshot(pageContext) {
  const snapshot = new Map();
  for (const st of pageContext?.students || []) {
    for (const [colKey, rawVal] of Object.entries(st.values || {})) {
      const key = makeCellKey(st.tableId, st.regNo, colKey);
      snapshot.set(key, {
        tableId: st.tableId,
        tableLabel: st.tableLabel,
        regNo: st.regNo,
        rowIndex: st.rowIndex,
        colKey,
        value: String(rawVal ?? "").trim()
      });
    }
  }
  return snapshot;
}

function valuesEquivalent(aRaw, bRaw, tolerance = 0.001) {
  const a = String(aRaw ?? "").trim();
  const b = String(bRaw ?? "").trim();
  if (a === "" && b === "") return true;
  if (a === "" || b === "") return false;

  const numA = parseNumericValue(a);
  const numB = parseNumericValue(b);
  if (numA.valid && numB.valid) {
    return Math.abs(numA.value - numB.value) <= tolerance;
  }
  return a === b;
}

/**
 * Detect unintended edits in non-targeted cells (unselected columns or intentionally skipped cells).
 * @param {Map<string, object>} beforeSnapshot
 * @param {object} afterPageContext
 * @param {Set<string>} targetedCellKeys
 * @returns {Array<{ regNo: string, tableId: string, tableLabel: string, rowIndex: number, colKey: string, beforeValue: string, afterValue: string }>}
 */
export function detectUnexpectedChanges(beforeSnapshot, afterPageContext, targetedCellKeys) {
  const unexpected = [];
  if (!beforeSnapshot) return unexpected;

  const afterStudentKeys = new Set(
    (afterPageContext?.students || []).map((st) => `${st.tableId ?? ""}::${st.regNo ?? ""}`)
  );
  const checkedBeforeStudents = new Set();

  for (const entry of beforeSnapshot.values()) {
    const studentKey = `${entry.tableId ?? ""}::${entry.regNo ?? ""}`;
    if (checkedBeforeStudents.has(studentKey)) continue;
    checkedBeforeStudents.add(studentKey);

    if (!afterStudentKeys.has(studentKey)) {
      unexpected.push({
        regNo: entry.regNo,
        tableId: entry.tableId,
        tableLabel: entry.tableLabel,
        rowIndex: entry.rowIndex,
        colKey: "regNo",
        beforeValue: entry.regNo,
        afterValue: "(missing)"
      });
    }
  }

  for (const st of afterPageContext?.students || []) {
    for (const [colKey, rawVal] of Object.entries(st.values || {})) {
      const key = makeCellKey(st.tableId, st.regNo, colKey);
      if (targetedCellKeys?.has(key)) continue;
      if (!beforeSnapshot.has(key)) continue;

      const beforeVal = beforeSnapshot.get(key).value;
      const afterVal = String(rawVal ?? "").trim();
      if (!valuesEquivalent(beforeVal, afterVal)) {
        unexpected.push({
          regNo: st.regNo,
          tableId: st.tableId,
          tableLabel: st.tableLabel,
          rowIndex: st.rowIndex,
          colKey,
          beforeValue: beforeVal,
          afterValue: afterVal
        });
      }
    }
  }
  return unexpected;
}

/**
 * Derive the delta retry plan and reconciliation stats from a live checkReport.
 * Never queues intentionally skipped cells (cells absent from targetedCellKeys).
 * @param {{
 *   checkReport: object,
 *   initialPlanByKey: Map<string, object>,
 *   targetedCellKeys: Set<string>,
 *   previousRetryKeys?: Set<string>|null
 * }} params
 */
export function buildReconciliationPlan({
  checkReport,
  initialPlanByKey,
  targetedCellKeys,
  previousRetryKeys = null
}) {
  const totalTargetedCount = targetedCellKeys?.size || 0;

  if (!checkReport || checkReport.blocked) {
    return {
      blocked: true,
      retryPlan: [],
      retryKeys: new Set(),
      skippedDiffs: [],
      matchedTargetedCount: 0,
      totalTargetedCount,
      madeProgress: false,
      isComplete: false
    };
  }

  const retryPlan = [];
  const retryKeys = new Set();
  const skippedDiffs = [];
  let matchedTargetedCount = 0;

  for (const row of checkReport.rows || []) {
    for (const [colKey, cell] of Object.entries(row.cells || {})) {
      const key = makeCellKey(row.tableId, row.regNo, colKey);
      if (targetedCellKeys?.has(key)) {
        if (cell.status === "match") {
          matchedTargetedCount++;
        } else if (cell.status === "mismatch") {
          const orig = initialPlanByKey?.get(key);
          if (orig) {
            retryPlan.push({
              ...orig,
              rowIndex: row.rowIndex,
              cellIndex: cell.cellIndex ?? orig.cellIndex,
              currentValue: cell.page
            });
            retryKeys.add(key);
          }
        }
      } else if (cell.status === "mismatch") {
        skippedDiffs.push({
          regNo: row.regNo,
          tableId: row.tableId,
          tableLabel: row.tableLabel,
          rowIndex: row.rowIndex,
          colKey,
          colLabel: cell.colLabel,
          excel: cell.excel,
          page: cell.page,
          cellIndex: cell.cellIndex
        });
      }
    }
  }

  const isComplete = retryPlan.length === 0;
  const madeProgress =
    previousRetryKeys == null ? true : retryKeys.size < previousRetryKeys.size;

  return {
    blocked: false,
    retryPlan,
    retryKeys,
    skippedDiffs,
    matchedTargetedCount,
    totalTargetedCount,
    madeProgress,
    isComplete
  };
}

/**
 * Annotate highlight tooltips for cells that were intentionally skipped (Overwrite OFF).
 * @param {Array<object>} highlights
 * @param {Array<object>} skippedDiffs
 * @returns {Array<object>}
 */
export function annotateReconciliationHighlights(highlights, skippedDiffs) {
  const skippedKeySet = new Set(
    (skippedDiffs || []).map((s) => makeCellKey(s.tableId, s.regNo, s.colKey))
  );
  return (highlights || []).map((h) => {
    if (!h) return h;
    const key = makeCellKey(h.tableId, h.regNo, h.colKey);
    if (skippedKeySet.has(key)) {
      const suffix = " (Skipped — Overwrite OFF)";
      const tooltip = h.tooltip || "";
      if (!tooltip.endsWith(suffix)) {
        return { ...h, tooltip: `${tooltip}${suffix}` };
      }
    }
    return { ...h };
  });
}
