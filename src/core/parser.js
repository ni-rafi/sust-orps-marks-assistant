export const REG_NO_REGEX = /^(\d{10}|\d{12})$/;
const SUSPICIOUS_REG_NO_REGEX = /^\d{7,15}$/;
const STRICT_NUMBER_REGEX = /^[+-]?(\d+(\.\d+)?|\.\d+)$/;

/**
 * Normalize Bengali digits (০-৯), NBSP, and zero-width characters to plain ASCII.
 * @param {string} str
 * @returns {string}
 */
export function normalizeBengaliDigits(str) {
  return String(str ?? "")
    .replace(/[\u09E6-\u09EF]/g, (ch) => String(ch.charCodeAt(0) - 0x09E6))
    .replace(/\u00A0/g, " ")
    .replace(/[\u200B-\u200D\uFEFF]/g, "");
}

/**
 * Clean raw pasted Excel/PDF/Word sheet text by stripping headers, page markers,
 * footers, and blank lines while keeping valid 10/12-digit Reg No rows (plus
 * suspicious wrong-length numeric Reg Nos so typos are flagged instead of dropped).
 * @param {string} rawText
 * @returns {{
 *   cleanedText: string,
 *   keptRows: number,
 *   suspiciousRows: number,
 *   removedBlankLines: number,
 *   removedNoiseLines: number,
 *   totalRemoved: number,
 *   changed: boolean
 * }}
 */
export function cleanRawMarksText(rawText) {
  const original = String(rawText ?? "");
  const normalizedText = normalizeBengaliDigits(original);
  const rawLines = normalizedText.split(/\r?\n/);

  const cleanedLines = [];
  let keptRows = 0;
  let suspiciousRows = 0;
  let removedBlankLines = 0;
  let removedNoiseLines = 0;

  for (const rawLine of rawLines) {
    const trimmedLine = rawLine.trim();
    if (!trimmedLine) {
      removedBlankLines++;
      continue;
    }

    let cells;
    if (rawLine.includes("\t")) {
      cells = rawLine.split("\t").map((c) => c.trim());
    } else if (rawLine.includes(",")) {
      cells = rawLine.split(",").map((c) => c.trim());
    } else if (/^\d+/.test(trimmedLine)) {
      cells = trimmedLine.split(/\s+/);
    } else {
      cells = [trimmedLine];
    }

    while (cells.length > 0 && cells[cells.length - 1] === "") {
      cells.pop();
    }

    const firstNonEmptyIdx = cells.findIndex((c) => c !== "");
    if (firstNonEmptyIdx === -1) {
      removedBlankLines++;
      continue;
    }
    if (firstNonEmptyIdx > 0) {
      cells = cells.slice(firstNonEmptyIdx);
    }
    if (cells.length === 1 && /^\d+\s+/.test(cells[0])) {
      cells = cells[0].split(/\s+/);
    }

    const firstCol = cells[0] || "";
    if (REG_NO_REGEX.test(firstCol)) {
      cleanedLines.push(cells.join("\t"));
      keptRows++;
    } else if (SUSPICIOUS_REG_NO_REGEX.test(firstCol)) {
      cleanedLines.push(cells.join("\t"));
      suspiciousRows++;
    } else {
      removedNoiseLines++;
    }
  }

  const cleanedText = cleanedLines.join("\n");
  return {
    cleanedText,
    keptRows,
    suspiciousRows,
    removedBlankLines,
    removedNoiseLines,
    totalRemoved: removedBlankLines + removedNoiseLines,
    changed: cleanedText !== original
  };
}

/**
 * Parse a trimmed string into a finite number strictly.
 * Rejects empty strings, partial numbers like "12..5", or text like "12abc".
 * @param {string|number} raw
 * @returns {{ valid: boolean, value: number|null }}
 */
export function parseNumericValue(raw) {
  const str = String(raw ?? "").trim();
  if (!str || !STRICT_NUMBER_REGEX.test(str)) {
    return { valid: false, value: null };
  }
  const num = Number(str);
  if (!Number.isFinite(num)) {
    return { valid: false, value: null };
  }
  return { valid: true, value: num };
}

/**
 * Split a single line by tabs (preferred for Excel) or commas if no tabs exist.
 * @param {string} line
 * @returns {string[]}
 */
function splitLineColumns(line) {
  if (line.includes("\t")) {
    return line.split("\t");
  }
  return line.split(",");
}

/**
 * Parse pasted Excel/CSV text into structured student mark rows.
 * Preserves blank cells as "" and "0" as "0".
 * @param {string} rawText
 * @param {string[]} mappedColumnKeys
 * @returns {{
 *   rows: Array<{ lineNumber: number, regNo: string, values: Record<string, string> }>,
 *   byRegNo: Map<string, { lineNumber: number, regNo: string, values: Record<string, string> }>,
 *   duplicates: Array<{ regNo: string, lineNumbers: number[] }>,
 *   malformedRows: Array<{ lineNumber: number, raw: string, reason: string }>,
 *   skippedHeader: boolean,
 *   headerRow: string[]|null
 * }}
 */
export function parseExcelInput(rawText, mappedColumnKeys = []) {
  const text = normalizeBengaliDigits(rawText);
  const rawLines = text.split(/\r?\n/);

  const rows = [];
  const byRegNo = new Map();
  const regOccurrences = new Map();
  const malformedRows = [];

  let skippedHeader = false;
  let headerRow = null;
  let seenFirstNonEmpty = false;

  for (let i = 0; i < rawLines.length; i++) {
    const rawLine = rawLines[i];
    const lineNumber = i + 1;
    if (!rawLine || rawLine.trim() === "") {
      continue;
    }

    const cols = splitLineColumns(rawLine);
    const firstCol = String(cols[0] ?? "").trim();

    if (!seenFirstNonEmpty) {
      seenFirstNonEmpty = true;
      if (!/^\d+$/.test(firstCol) && /[a-zA-Z\u0980-\u09FF]/.test(firstCol)) {
        skippedHeader = true;
        headerRow = cols.map((c) => String(c ?? "").trim());
        continue;
      }
    }

    if (!REG_NO_REGEX.test(firstCol)) {
      const reason = !firstCol
        ? "Missing registration number"
        : /^\d+$/.test(firstCol)
          ? `Invalid registration number "${firstCol}" (expected 10 or 12 digits)`
          : `Invalid registration number "${firstCol}"`;
      malformedRows.push({
        lineNumber,
        raw: rawLine.trim(),
        reason
      });
      continue;
    }

    const values = {};
    for (let colIdx = 0; colIdx < mappedColumnKeys.length; colIdx++) {
      const key = mappedColumnKeys[colIdx];
      const cellRaw = cols[colIdx + 1];
      values[key] = cellRaw === undefined || cellRaw === null ? "" : String(cellRaw).trim();
    }

    const entry = { lineNumber, regNo: firstCol, values };
    rows.push(entry);

    if (!regOccurrences.has(firstCol)) {
      regOccurrences.set(firstCol, [lineNumber]);
      byRegNo.set(firstCol, entry);
    } else {
      regOccurrences.get(firstCol).push(lineNumber);
    }
  }

  const duplicates = [];
  for (const [regNo, lineNumbers] of regOccurrences.entries()) {
    if (lineNumbers.length > 1) {
      duplicates.push({ regNo, lineNumbers });
    }
  }

  return {
    rows,
    byRegNo,
    duplicates,
    malformedRows,
    skippedHeader,
    headerRow
  };
}
