import { getModalSchema } from "./modal-schemas.js";
import { parseNumericValue } from "./parser.js";

/**
 * Filter page students by selected table scope.
 * @param {Array} students
 * @param {"all"|"regular"|"previous"} tableFilter
 * @returns {Array}
 */
export function filterStudentsByTable(students, tableFilter = "all") {
  if (!Array.isArray(students)) return [];
  if (tableFilter === "regular" || tableFilter === "previous") {
    return students.filter((s) => s.tableId === tableFilter);
  }
  return students;
}

function formatRegList(regNos, limit = 10) {
  if (regNos.length <= limit) return regNos.join(", ");
  return `${regNos.slice(0, limit).join(", ")} (+${regNos.length - limit} more)`;
}

/**
 * Validate parsed Excel data against live ORPS modal context before running Fill.
 * Produces hardErrors (which block fill), warnings (informational), and an ordered fillPlan.
 * @param {ReturnType<import("./parser.js").parseExcelInput>} parsedData
 * @param {object} pageContext
 * @param {{ enabledColumns?: string[], overwriteExisting?: boolean, tableFilter?: "all"|"regular"|"previous" }} options
 */
export function validateForFill(parsedData, pageContext, options = {}) {
  const {
    enabledColumns,
    overwriteExisting = false,
    tableFilter = "all"
  } = options;

  const hardErrors = [];
  const warnings = [];
  const fillPlan = [];

  const schema = getModalSchema(pageContext?.modalType);
  if (!pageContext?.detected || !schema) {
    hardErrors.push({
      code: "NO_MODAL",
      message: "No supported ORPS marks entry modal detected on the active tab."
    });
    return {
      canFill: false,
      summary: {
        matchedStudents: 0,
        cellsToFill: 0,
        cellsToSkipExisting: 0,
        cellsToSkipBlank: 0,
        extraInExcelCount: 0,
        missingInExcelCount: 0,
        hardErrorCount: hardErrors.length,
        warningCount: 0
      },
      hardErrors,
      warnings,
      fillPlan
    };
  }

  if (schema.checkOnly) {
    hardErrors.push({
      code: "CHECK_ONLY_MODAL",
      message: `Auto-Fill is disabled for ${schema.label} (Check-only mode).`
    });
    return {
      canFill: false,
      summary: {
        matchedStudents: 0,
        cellsToFill: 0,
        cellsToSkipExisting: 0,
        cellsToSkipBlank: 0,
        extraInExcelCount: 0,
        missingInExcelCount: 0,
        hardErrorCount: hardErrors.length,
        warningCount: 0
      },
      hardErrors,
      warnings,
      fillPlan
    };
  }

  const activeColKeys =
    Array.isArray(enabledColumns) && enabledColumns.length > 0
      ? enabledColumns
      : schema.columns.map((c) => c.key);

  const activeColSchemas = activeColKeys
    .map((key) => schema.columns.find((c) => c.key === key))
    .filter(Boolean);

  if (activeColSchemas.length === 0) {
    hardErrors.push({
      code: "NO_COLUMNS",
      message: "Select at least one target column to fill."
    });
  }

  const filteredStudents = filterStudentsByTable(pageContext.students, tableFilter);
  if (filteredStudents.length === 0) {
    hardErrors.push({
      code: "NO_STUDENTS_ON_PAGE",
      message: "No student rows found in the selected ORPS table."
    });
  }

  if (!parsedData || parsedData.rows.length === 0) {
    hardErrors.push({
      code: "EMPTY_INPUT",
      message: "No valid student rows found in the pasted Excel input."
    });
  }

  if (parsedData?.malformedRows?.length > 0) {
    for (const bad of parsedData.malformedRows) {
      hardErrors.push({
        code: "MALFORMED_ROW",
        lineNumber: bad.lineNumber,
        message: `Line ${bad.lineNumber}: ${bad.reason}`
      });
    }
  }

  if (parsedData?.duplicates?.length > 0) {
    for (const dup of parsedData.duplicates) {
      hardErrors.push({
        code: "DUPLICATE_REG",
        regNo: dup.regNo,
        message: `Duplicate registration number ${dup.regNo} (lines ${dup.lineNumbers.join(", ")})`
      });
    }
  }

  const pageStudentMap = new Map();
  for (const st of filteredStudents) {
    pageStudentMap.set(st.regNo, st);
  }

  let matchedStudents = 0;
  let cellsToSkipExisting = 0;
  let cellsToSkipBlank = 0;
  let cellsToOverwrite = 0;
  const submittedMatchedRegs = [];

  for (const st of filteredStudents) {
    const excelRow = parsedData?.byRegNo?.get(st.regNo);
    if (!excelRow) continue;

    matchedStudents++;
    if (/submitted/i.test(st.status || "")) {
      submittedMatchedRegs.push(st.regNo);
    }

    for (const colSchema of activeColSchemas) {
      const targetRaw = excelRow.values[colSchema.key] ?? "";
      if (targetRaw === "") {
        cellsToSkipBlank++;
        continue;
      }

      const parsedNum = parseNumericValue(targetRaw);
      if (!parsedNum.valid) {
        hardErrors.push({
          code: "NON_NUMERIC",
          regNo: st.regNo,
          lineNumber: excelRow.lineNumber,
          colKey: colSchema.key,
          message: `Line ${excelRow.lineNumber} (${st.regNo}): ${colSchema.shortLabel} "${targetRaw}" is not a valid number.`
        });
        continue;
      }

      const num = parsedNum.value;
      const minBound = colSchema.min ?? 0;
      if (num < minBound) {
        hardErrors.push({
          code: "NEGATIVE_VALUE",
          regNo: st.regNo,
          lineNumber: excelRow.lineNumber,
          colKey: colSchema.key,
          message: `Line ${excelRow.lineNumber} (${st.regNo}): ${colSchema.shortLabel} (${num}) cannot be less than ${minBound}.`
        });
        continue;
      }

      const maxBound = pageContext.totals?.[colSchema.totalKey];
      if (typeof maxBound === "number" && Number.isFinite(maxBound) && num > maxBound) {
        hardErrors.push({
          code: "EXCEEDS_MAX",
          regNo: st.regNo,
          lineNumber: excelRow.lineNumber,
          colKey: colSchema.key,
          message: `Line ${excelRow.lineNumber} (${st.regNo}): ${colSchema.shortLabel} (${num}) exceeds ${colSchema.totalLabel} (${maxBound}).`
        });
        continue;
      }

      const currentValue = String(st.values?.[colSchema.key] ?? "").trim();
      const cellIndex = st.cellIndices?.[colSchema.key];

      if (cellIndex === undefined || cellIndex === null) {
        hardErrors.push({
          code: "MISSING_COLUMN",
          regNo: st.regNo,
          colKey: colSchema.key,
          message: `Could not locate "${colSchema.label}" column in table "${st.tableLabel}".`
        });
        continue;
      }

      if (currentValue !== "" && !overwriteExisting) {
        cellsToSkipExisting++;
        continue;
      }

      if (currentValue !== "" && overwriteExisting) {
        cellsToOverwrite++;
      }

      fillPlan.push({
        regNo: st.regNo,
        tableId: st.tableId,
        tableLabel: st.tableLabel,
        rowIndex: st.rowIndex,
        colKey: colSchema.key,
        colLabel: colSchema.shortLabel,
        cellIndex,
        currentValue,
        targetValue: targetRaw
      });
    }
  }

  if (parsedData?.rows?.length > 0 && filteredStudents.length > 0 && matchedStudents === 0) {
    hardErrors.push({
      code: "NO_MATCHES",
      message: "None of the pasted registration numbers match the visible ORPS student rows."
    });
  }

  // Strict 1-to-1 student roster checks (blocking hard errors)
  const extraRegs = [];
  if (parsedData?.byRegNo) {
    for (const regNo of parsedData.byRegNo.keys()) {
      if (!pageStudentMap.has(regNo)) {
        extraRegs.push(regNo);
      }
    }
  }
  if (extraRegs.length > 0 && filteredStudents.length > 0) {
    hardErrors.push({
      code: "EXTRA_IN_EXCEL",
      regNos: extraRegs,
      message: `${extraRegs.length} student(s) in Excel are NOT on the ORPS page: ${formatRegList(extraRegs)}`
    });
  }

  const missingOnExcel = [];
  for (const st of filteredStudents) {
    if (!parsedData?.byRegNo?.has(st.regNo)) {
      missingOnExcel.push(st.regNo);
    }
  }
  if (missingOnExcel.length > 0 && matchedStudents > 0) {
    hardErrors.push({
      code: "MISSING_IN_EXCEL",
      regNos: missingOnExcel,
      message: `${missingOnExcel.length} student(s) on the ORPS page are MISSING from Excel: ${formatRegList(missingOnExcel)}`
    });
  }

  if (pageContext.pagination?.hasMultiplePages) {
    warnings.push({
      code: "MULTI_PAGE",
      message: "ORPS table has multiple pages. Only the currently visible page will be filled."
    });
  }

  if (submittedMatchedRegs.length > 0) {
    warnings.push({
      code: "SUBMITTED_ROWS",
      message: `${submittedMatchedRegs.length} matched student(s) show status SUBMITTED; ORPS may block inline edits on submitted records.`
    });
  }

  if (cellsToSkipExisting > 0) {
    warnings.push({
      code: "SKIP_EXISTING",
      message: `${cellsToSkipExisting} cell(s) already have values on ORPS and will be skipped (enable "Overwrite existing values" to update them).`
    });
  }

  if (cellsToOverwrite > 0) {
    warnings.push({
      code: "OVERWRITE_EXISTING",
      message: `${cellsToOverwrite} existing cell value(s) on ORPS will be overwritten.`
    });
  }

  if (hardErrors.length === 0 && fillPlan.length === 0) {
    warnings.push({
      code: "NOTHING_TO_FILL",
      message: "All matched cells are either blank in Excel or already filled on ORPS. Nothing queued to fill."
    });
  }

  const canFill = hardErrors.length === 0 && fillPlan.length > 0;

  return {
    canFill,
    summary: {
      matchedStudents,
      cellsToFill: fillPlan.length,
      cellsToSkipExisting,
      cellsToSkipBlank,
      cellsToOverwrite,
      extraInExcelCount: extraRegs.length,
      missingInExcelCount: missingOnExcel.length,
      hardErrorCount: hardErrors.length,
      warningCount: warnings.length
    },
    hardErrors,
    warnings,
    fillPlan
  };
}
