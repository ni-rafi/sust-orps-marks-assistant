import { getModalSchema } from "./modal-schemas.js";
import { parseNumericValue } from "./parser.js";
import { filterStudentsByTable } from "./validator.js";

/**
 * Compare a single Excel value against the current ORPS page value.
 * Numeric comparison uses tolerance (e.g. 8 == 8.0 == 08.00), while blank vs "0" is strictly a mismatch.
 * @param {string} excelRaw
 * @param {string} pageRaw
 * @param {number} tolerance
 * @returns {{ status: "match"|"mismatch"|"skipped", excel: string, page: string, reason?: string }}
 */
export function compareCellValue(excelRaw, pageRaw, tolerance = 0.001) {
  const excel = String(excelRaw ?? "").trim();
  const page = String(pageRaw ?? "").trim();

  if (excel === "") {
    return { status: "skipped", excel: "", page };
  }

  if (page === "") {
    return { status: "mismatch", excel, page: "", reason: "empty_on_page" };
  }

  const parsedExcel = parseNumericValue(excel);
  const parsedPage = parseNumericValue(page);

  if (parsedExcel.valid && parsedPage.valid) {
    const diff = Math.abs(parsedExcel.value - parsedPage.value);
    if (diff <= tolerance) {
      return { status: "match", excel, page };
    }
    return { status: "mismatch", excel, page, reason: "value_differs" };
  }

  if (excel === page) {
    return { status: "match", excel, page };
  }

  return { status: "mismatch", excel, page, reason: "value_differs" };
}

/**
 * Compare pasted Excel marks against the loaded ORPS page context (read-only).
 * @param {ReturnType<import("./parser.js").parseExcelInput>} parsedData
 * @param {object} pageContext
 * @param {{ enabledColumns?: string[], tableFilter?: "all"|"regular"|"previous", tolerance?: number }} options
 */
export function compareAgainstContext(parsedData, pageContext, options = {}) {
  const {
    enabledColumns,
    tableFilter = "all",
    tolerance = 0.001
  } = options;

  const schema = getModalSchema(pageContext?.modalType);
  const filteredStudents = filterStudentsByTable(pageContext?.students, tableFilter);

  const activeColKeys =
    Array.isArray(enabledColumns) && enabledColumns.length > 0
      ? enabledColumns
      : schema
        ? schema.columns.map((c) => c.key)
        : [];

  const activeColSchemas = schema
    ? activeColKeys.map((k) => schema.columns.find((c) => c.key === k)).filter(Boolean)
    : [];

  const rows = [];
  const highlights = [];
  const seenRegs = new Set();

  let matchedStudents = 0;
  let exactMatchStudents = 0;
  let mismatchedStudents = 0;
  let missingInExcel = 0;
  let totalCellsChecked = 0;
  let cellMatches = 0;
  let cellMismatches = 0;

  for (const st of filteredStudents) {
    const excelRow = parsedData?.byRegNo?.get(st.regNo);
    if (!excelRow) {
      missingInExcel++;
      rows.push({
        regNo: st.regNo,
        tableId: st.tableId,
        tableLabel: st.tableLabel,
        rowIndex: st.rowIndex,
        status: "missing_in_excel",
        cells: {}
      });
      continue;
    }

    seenRegs.add(st.regNo);
    matchedStudents++;

    const cells = {};
    let hasMismatch = false;
    let hasMatch = false;

    for (const colSchema of activeColSchemas) {
      const excelVal = excelRow.values[colSchema.key] ?? "";
      const pageVal = st.values?.[colSchema.key] ?? "";
      const cellIndex = st.cellIndices?.[colSchema.key];
      const result = compareCellValue(excelVal, pageVal, tolerance);

      cells[colSchema.key] = {
        ...result,
        colLabel: colSchema.shortLabel,
        cellIndex
      };

      if (result.status === "match") {
        hasMatch = true;
        totalCellsChecked++;
        cellMatches++;
        if (cellIndex !== undefined && cellIndex !== null) {
          highlights.push({
            regNo: st.regNo,
            tableId: st.tableId,
            rowIndex: st.rowIndex,
            cellIndex,
            colKey: colSchema.key,
            status: "match",
            tooltip: `${colSchema.shortLabel} match — Excel: ${result.excel} | ORPS: ${result.page}`
          });
        }
      } else if (result.status === "mismatch") {
        hasMismatch = true;
        totalCellsChecked++;
        cellMismatches++;
        if (cellIndex !== undefined && cellIndex !== null) {
          highlights.push({
            regNo: st.regNo,
            tableId: st.tableId,
            rowIndex: st.rowIndex,
            cellIndex,
            colKey: colSchema.key,
            status: "mismatch",
            tooltip: `${colSchema.shortLabel} MISMATCH — Excel: ${result.excel} | ORPS: ${result.page === "" ? "(blank)" : result.page}`
          });
        }
      }
    }

    let rowStatus = "skipped";
    if (hasMismatch) {
      rowStatus = "mismatch";
      mismatchedStudents++;
    } else if (hasMatch) {
      rowStatus = "match";
      exactMatchStudents++;
    }

    rows.push({
      regNo: st.regNo,
      tableId: st.tableId,
      tableLabel: st.tableLabel,
      rowIndex: st.rowIndex,
      status: rowStatus,
      cells
    });
  }

  let extraInExcel = 0;
  if (parsedData?.byRegNo) {
    for (const [regNo, excelRow] of parsedData.byRegNo.entries()) {
      if (!seenRegs.has(regNo)) {
        extraInExcel++;
        const cells = {};
        for (const colSchema of activeColSchemas) {
          cells[colSchema.key] = {
            status: "extra",
            excel: excelRow.values[colSchema.key] ?? "",
            page: "",
            colLabel: colSchema.shortLabel
          };
        }
        rows.push({
          regNo,
          tableId: null,
          tableLabel: "Not on ORPS",
          rowIndex: -1,
          lineNumber: excelRow.lineNumber,
          status: "extra_in_excel",
          cells
        });
      }
    }
  }

  const blockErrors = [];
  if (filteredStudents.length === 0) {
    blockErrors.push({
      code: "NO_ORPS_STUDENTS",
      message: "No students found in the selected ORPS table scope."
    });
  }
  if (!parsedData || parsedData.rows.length === 0) {
    blockErrors.push({
      code: "EMPTY_INPUT",
      message: "No student rows found in pasted Excel data."
    });
  }
  for (const dup of parsedData?.duplicates || []) {
    blockErrors.push({
      code: "DUPLICATE_REG",
      regNo: dup.regNo,
      message: `Duplicate Reg No ${dup.regNo} in Excel (lines ${dup.lineNumbers.join(", ")}).`
    });
  }
  for (const malformed of parsedData?.malformedRows || []) {
    blockErrors.push({
      code: "MALFORMED_ROW",
      lineNumber: malformed.lineNumber,
      message: `Line ${malformed.lineNumber}: ${malformed.reason}`
    });
  }
  for (const row of rows) {
    if (row.status === "missing_in_excel") {
      blockErrors.push({
        code: "MISSING_IN_EXCEL",
        regNo: row.regNo,
        tableId: row.tableId,
        tableLabel: row.tableLabel,
        message: `Missing from Excel: Reg No ${row.regNo} exists on ORPS${row.tableLabel ? ` (${row.tableLabel})` : ""} but not in your Excel list.`
      });
    } else if (row.status === "extra_in_excel") {
      blockErrors.push({
        code: "EXTRA_IN_EXCEL",
        regNo: row.regNo,
        lineNumber: row.lineNumber,
        message: `Extra in Excel: Reg No ${row.regNo} (line ${row.lineNumber}) is not in the loaded ORPS table.`
      });
    }
  }

  const blocked = blockErrors.length > 0;

  return {
    blocked,
    blockErrors,
    summary: {
      totalStudentsInPage: filteredStudents.length,
      matchedStudents,
      exactMatchStudents,
      mismatchedStudents,
      missingInExcel,
      extraInExcel,
      totalCellsChecked,
      cellMatches,
      cellMismatches
    },
    columns: activeColSchemas.map((c) => ({ key: c.key, shortLabel: c.shortLabel, label: c.label })),
    rows,
    highlights: blocked ? [] : highlights,
    duplicates: parsedData?.duplicates || [],
    malformedRows: parsedData?.malformedRows || []
  };
}
