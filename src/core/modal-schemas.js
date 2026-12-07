export const MODAL_SCHEMAS = {
  attendance: {
    id: "attendance",
    label: "Attendance / Performance Marks",
    columns: [
      {
        key: "present",
        label: "Present In Class",
        shortLabel: "Present",
        headerRegex: /present\s*in\s*class/i,
        totalKey: "maxClasses",
        totalLabel: "No. of Classes",
        min: 0
      },
      {
        key: "midSem",
        label: "Mid-Semester Mark (Obtained)",
        shortLabel: "Mid-Sem",
        headerRegex: /mid-?semester\s*mark\s*\(obtained\)/i,
        totalKey: "maxMidSem",
        totalLabel: "Mid-Semester Total",
        min: 0
      },
      {
        key: "evaluation",
        label: "Evaluation Marks",
        shortLabel: "Eval",
        headerRegex: /^evaluation\s*marks?$/i,
        totalKey: "maxEvaluation",
        totalLabel: "Evaluation Total",
        min: 0
      }
    ]
  },
  finalExam: {
    id: "finalExam",
    label: "Final Exam Marks",
    columns: [
      {
        key: "submittedMark",
        label: "Submitted Mark",
        shortLabel: "Mark",
        headerRegex: /submitted\s*mark/i,
        totalKey: "maxExamMark",
        totalLabel: "Exam Total Mark",
        min: 0
      }
    ]
  },
  tabulation: {
    id: "tabulation",
    label: "Course Tabulation (Check Only)",
    checkOnly: true,
    columns: [
      {
        key: "present",
        label: "Present In Class",
        shortLabel: "Present",
        groupRegex: /attendance\s*mark/i,
        expectedSpan: 3,
        totalKey: "maxClasses",
        totalLabel: "No. of Class",
        min: 0
      },
      {
        key: "midSem",
        label: "Mid-Semester Mark",
        shortLabel: "Mid-Sem",
        groupRegex: /mid-?semester\s*mark/i,
        expectedSpan: 4,
        totalKey: "maxMidSem",
        totalLabel: "Mid-Semester Total",
        min: 0
      },
      {
        key: "evaluation",
        label: "Evaluation Marks",
        shortLabel: "Eval",
        groupRegex: /evaluation\s*marks?/i,
        expectedSpan: 4,
        totalKey: "maxEvaluation",
        totalLabel: "Evaluation Total",
        min: 0,
        optional: true
      },
      {
        key: "examiner1",
        label: "1st Examiner Marks (Part A)",
        shortLabel: "1st Exam",
        groupRegex: /1st\s*examiner\s*marks?/i,
        expectedSpan: 4,
        totalKey: "maxExamPartA",
        totalLabel: "Part A Total",
        min: 0
      },
      {
        key: "examiner2",
        label: "2nd Examiner Marks (Part B)",
        shortLabel: "2nd Exam",
        groupRegex: /2nd\s*examiner\s*marks?/i,
        expectedSpan: 4,
        totalKey: "maxExamPartB",
        totalLabel: "Part B Total",
        min: 0
      },
      {
        key: "examiner3",
        label: "3rd Examiner Marks",
        shortLabel: "3rd Exam",
        groupRegex: /3rd\s*examiner\s*marks?/i,
        expectedSpan: 4,
        totalKey: "maxExamPartA",
        totalLabel: "3rd Examiner Total",
        min: 0,
        optional: true
      }
    ]
  }
};

/**
 * Return the schema definition for a given modal type.
 * @param {string} modalType
 * @returns {object|null}
 */
export function getModalSchema(modalType) {
  if (!modalType || typeof modalType !== "string") return null;
  return MODAL_SCHEMAS[modalType] || null;
}

/**
 * Detect modal type from grid column header texts.
 * @param {string[]} headerTexts
 * @returns {"attendance"|"finalExam"|"tabulation"|null}
 */
export function detectModalTypeFromHeaders(headerTexts) {
  if (!Array.isArray(headerTexts) || headerTexts.length === 0) return null;
  const normalized = headerTexts.map((h) => String(h || "").replace(/\s+/g, " ").trim());
  const hasRegNo = normalized.some((h) => /reg(istration)?\.?\s*no\.?/i.test(h));
  if (!hasRegNo) return null;

  if (normalized.some((h) => /1st\s*examiner\s*marks?/i.test(h))) {
    return "tabulation";
  }
  if (normalized.some((h) => /present\s*in\s*class/i.test(h))) {
    return "attendance";
  }
  if (normalized.some((h) => /submitted\s*mark/i.test(h))) {
    return "finalExam";
  }
  return null;
}

/**
 * Dynamically resolve the target sub-column cellindex for each visible Tabulation section.
 * Primary: maps visible blue "Change" spans left-to-right 1-to-1 to visible section headers.
 * Fallback: partitions visible columns after regColIndex by section span and picks second-to-last
 * (middle of 3 for Attendance, 3rd of 4 for Mid-Sem/Eval/Examiner sections).
 * @param {{
 *   sectionHeaders: Array<{ text: string, colspan?: number }>,
 *   visibleColIndices: number[],
 *   blueSpanColIndices?: number[],
 *   regColIndex: number
 * }} params
 * @returns {{ colIndices: Record<string, number>, availableColumns: string[] }}
 */
export function resolveTabulationColumns({
  sectionHeaders = [],
  visibleColIndices = [],
  blueSpanColIndices = [],
  regColIndex = 2
}) {
  const tabColumns = MODAL_SCHEMAS.tabulation.columns;
  const matchedCols = [];

  for (const sec of sectionHeaders) {
    const text = String(sec?.text || "").trim();
    if (!text) continue;
    const def = tabColumns.find((c) => c.groupRegex.test(text));
    if (def && !matchedCols.some((m) => m.key === def.key)) {
      matchedCols.push(def);
    }
  }

  const visibleSet = new Set(visibleColIndices);
  const visibleAfterReg = [...visibleSet].filter((idx) => idx > regColIndex).sort((a, b) => a - b);
  const blueAfterReg = [...new Set(blueSpanColIndices)]
    .filter((idx) => idx > regColIndex && visibleSet.has(idx))
    .sort((a, b) => a - b);

  const colIndices = {};
  const availableColumns = [];

  // Primary strategy: visible blue "Change" cells match visible sections 1-to-1
  if (matchedCols.length > 0 && blueAfterReg.length === matchedCols.length) {
    for (let i = 0; i < matchedCols.length; i++) {
      const def = matchedCols[i];
      colIndices[def.key] = blueAfterReg[i];
      availableColumns.push(def.key);
    }
    return { colIndices, availableColumns };
  }

  // Fallback strategy (e.g., finalized sheet without blue Change spans):
  // Partition visible columns after regColIndex by expected sub-column count and pick second-to-last
  let cursor = 0;
  for (const def of matchedCols) {
    const span = def.expectedSpan || 4;
    if (cursor + span > visibleAfterReg.length) {
      break;
    }
    const slice = visibleAfterReg.slice(cursor, cursor + span);
    colIndices[def.key] = slice[slice.length - 2];
    availableColumns.push(def.key);
    cursor += span;
  }

  return { colIndices, availableColumns };
}

export const TABULATION_SUBTABS = [
  {
    id: "classMarks",
    label: "Att / Mid / Eval",
    columnKeys: ["present", "midSem", "evaluation"],
    placeholder: "Paste Attendance / Mid-Sem / Eval rows from Excel\nExample:\n2024333001\t25\t11.5\t4"
  },
  {
    id: "examiner1",
    label: "1st Examiner",
    columnKeys: ["examiner1"],
    placeholder: "Paste 1st Examiner (Part A) rows from Excel\nExample:\n2024333001\t24.5"
  },
  {
    id: "examiner2",
    label: "2nd Examiner",
    columnKeys: ["examiner2"],
    placeholder: "Paste 2nd Examiner (Part B) rows from Excel\nExample:\n2024333001\t22"
  },
  {
    id: "examiner3",
    label: "3rd Examiner",
    columnKeys: ["examiner3"],
    optional: true,
    placeholder: "Paste 3rd Examiner rows from Excel\nExample:\n2024333001\t23"
  }
];

/**
 * Filter Tabulation sub-tabs to those that have at least one available column.
 * @param {string[]|undefined} availableColumns
 * @returns {Array<{id: string, label: string, columnKeys: string[], placeholder: string, optional?: boolean}>}
 */
export function getVisibleTabulationSubTabs(availableColumns) {
  if (Array.isArray(availableColumns) && availableColumns.length > 0) {
    const availSet = new Set(availableColumns);
    return TABULATION_SUBTABS
      .map((tab) => ({
        ...tab,
        columnKeys: tab.columnKeys.filter((k) => availSet.has(k))
      }))
      .filter((tab) => tab.columnKeys.length > 0);
  }
  return TABULATION_SUBTABS
    .filter((tab) => !tab.optional)
    .map((tab) => ({
      ...tab,
      columnKeys: [...tab.columnKeys]
    }));
}

/**
 * Merge and deduplicate highlight targets across multiple Tabulation sub-tab reports.
 * @param {Array<object|null|undefined>} reports
 * @returns {Array<object>}
 */
export function mergeSubTabHighlights(reports) {
  if (!Array.isArray(reports)) return [];
  const merged = new Map();
  for (const report of reports) {
    const highlights = report?.highlights;
    if (!Array.isArray(highlights)) continue;
    for (const h of highlights) {
      if (!h) continue;
      const key = `${h.tableId ?? ""}|${h.regNo ?? ""}|${h.cellIndex ?? ""}`;
      merged.set(key, h);
    }
  }
  return Array.from(merged.values());
}

/**
 * Build a stable context key identifying a specific ORPS modal/course/table
 * so opening multiple courses or tables on the same tab keeps data isolated.
 * @param {object|null|undefined} pageContext
 * @returns {string|null}
 */
export function buildContextKey(pageContext) {
  if (!pageContext?.detected || !pageContext?.modalType) {
    return null;
  }
  const norm = (v) => String(v ?? "").replace(/\s+/g, " ").trim().toUpperCase();
  const info = pageContext.courseInfo || {};
  const parts = [
    String(pageContext.modalType).trim(),
    norm(info.courseCode) || "UNKNOWN",
    norm(info.semester),
    norm(info.subjectPart),
    norm(info.examinerType)
  ];
  return parts.join("|");
}
