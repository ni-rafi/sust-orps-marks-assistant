import test from "node:test";
import assert from "node:assert/strict";
import { parseExcelInput } from "../src/core/parser.js";
import { compareCellValue, compareAgainstContext } from "../src/core/checker.js";

test("compareCellValue matches numerically and treats blank vs 0 as mismatch", () => {
  assert.equal(compareCellValue("8", "08.00").status, "match");
  assert.equal(compareCellValue("11.5", "11.50").status, "match");
  assert.equal(compareCellValue("0", "00.00").status, "match");
  assert.equal(compareCellValue("", "10").status, "skipped");

  const blankVsZero = compareCellValue("0", "");
  assert.equal(blankVsZero.status, "mismatch");
  assert.equal(blankVsZero.reason, "empty_on_page");

  const diff = compareCellValue("12", "11.5");
  assert.equal(diff.status, "mismatch");
  assert.equal(diff.reason, "value_differs");
});

test("compareAgainstContext blocks detailed results & highlights when missing or extra Reg Nos exist", () => {
  const pageContext = {
    detected: true,
    modalType: "finalExam",
    students: [
      {
        regNo: "2024333006",
        tableId: "regular",
        tableLabel: "Regular Students",
        rowIndex: 0,
        values: { submittedMark: "10.50" },
        cellIndices: { submittedMark: 3 }
      },
      {
        regNo: "2024333007",
        tableId: "regular",
        tableLabel: "Regular Students",
        rowIndex: 1,
        values: { submittedMark: "17.50" },
        cellIndices: { submittedMark: 3 }
      },
      {
        regNo: "2020333022",
        tableId: "previous",
        tableLabel: "Previous Students",
        rowIndex: 0,
        values: { submittedMark: "16.50" },
        cellIndices: { submittedMark: 3 }
      }
    ]
  };

  const parsed = parseExcelInput(
    [
      "2024333006\t10.5",
      "2020333022\t15",
      "2025000001\t20"
    ].join("\n"),
    ["submittedMark"]
  );

  const report = compareAgainstContext(parsed, pageContext, {
    enabledColumns: ["submittedMark"],
    tableFilter: "all"
  });

  assert.equal(report.blocked, true);
  assert.equal(report.summary.totalStudentsInPage, 3);
  assert.equal(report.summary.exactMatchStudents, 1);
  assert.equal(report.summary.mismatchedStudents, 1);
  assert.equal(report.summary.missingInExcel, 1);
  assert.equal(report.summary.extraInExcel, 1);
  // Blocked reports suppress on-page highlights until roster is resolved
  assert.equal(report.highlights.length, 0);
  assert.ok(report.blockErrors.some((e) => e.code === "MISSING_IN_EXCEL" && e.regNo === "2024333007"));
  assert.ok(report.blockErrors.some((e) => e.code === "EXTRA_IN_EXCEL" && e.regNo === "2025000001"));
});

test("compareAgainstContext passes hard gate and builds highlights on exact 1-to-1 roster across tables", () => {
  const pageContext = {
    detected: true,
    modalType: "finalExam",
    students: [
      {
        regNo: "2024333006",
        tableId: "regular",
        tableLabel: "Regular Students",
        rowIndex: 0,
        values: { submittedMark: "10.50" },
        cellIndices: { submittedMark: 3 }
      },
      {
        regNo: "2020333022",
        tableId: "previous",
        tableLabel: "Previous Students",
        rowIndex: 0,
        values: { submittedMark: "16.50" },
        cellIndices: { submittedMark: 3 }
      }
    ]
  };

  const parsed = parseExcelInput(
    [
      "2024333006\t10.5",
      "2020333022\t15"
    ].join("\n"),
    ["submittedMark"]
  );

  const report = compareAgainstContext(parsed, pageContext, {
    enabledColumns: ["submittedMark"],
    tableFilter: "all"
  });

  assert.equal(report.blocked, false);
  assert.equal(report.blockErrors.length, 0);
  assert.equal(report.summary.exactMatchStudents, 1);
  assert.equal(report.summary.mismatchedStudents, 1);
  assert.equal(report.highlights.length, 2);

  const matchHighlight = report.highlights.find((h) => h.regNo === "2024333006");
  assert.equal(matchHighlight.status, "match");
  assert.equal(matchHighlight.tableId, "regular");

  const mismatchHighlight = report.highlights.find((h) => h.regNo === "2020333022");
  assert.equal(mismatchHighlight.status, "mismatch");
  assert.equal(mismatchHighlight.tableId, "previous");
});

test("compareAgainstContext blocks on duplicate Reg No and wrong-length Reg No typos", () => {
  const pageContext = {
    detected: true,
    modalType: "finalExam",
    students: [
      {
        regNo: "2024333006",
        tableId: "regular",
        rowIndex: 0,
        values: { submittedMark: "10.50" },
        cellIndices: { submittedMark: 3 }
      }
    ]
  };

  const dupParsed = parseExcelInput("2024333006\t10.5\n2024333006\t11", ["submittedMark"]);
  const dupReport = compareAgainstContext(dupParsed, pageContext, { enabledColumns: ["submittedMark"] });
  assert.equal(dupReport.blocked, true);
  assert.equal(dupReport.highlights.length, 0);
  assert.ok(dupReport.blockErrors.some((e) => e.code === "DUPLICATE_REG"));

  const typoParsed = parseExcelInput("2024333006\t10.5\n202433300\t11", ["submittedMark"]);
  const typoReport = compareAgainstContext(typoParsed, pageContext, { enabledColumns: ["submittedMark"] });
  assert.equal(typoReport.blocked, true);
  assert.equal(typoReport.highlights.length, 0);
  assert.ok(typoReport.blockErrors.some((e) => e.code === "MALFORMED_ROW"));
});

test("compareAgainstContext checks Tabulation 5 columns with 10-digit and 12-digit Reg Nos", () => {
  const tabulationContext = {
    detected: true,
    modalType: "tabulation",
    students: [
      {
        regNo: "2024333034",
        tableId: "regular",
        tableLabel: "Registered Students",
        rowIndex: 0,
        values: {
          present: "12",
          midSem: "14.00",
          evaluation: "07.50",
          examiner1: "11.00",
          examiner2: "13.50"
        },
        cellIndices: { present: 4, midSem: 8, evaluation: 12, examiner1: 17, examiner2: 21 }
      },
      {
        regNo: "202573201001",
        tableId: "regular",
        tableLabel: "Registered Students",
        rowIndex: 1,
        values: {
          present: "23",
          midSem: "14.50",
          evaluation: "08.50",
          examiner1: "14.00",
          examiner2: ""
        },
        cellIndices: { present: 4, midSem: 8, evaluation: 12, examiner1: 17, examiner2: 21 }
      }
    ]
  };

  const parsed = parseExcelInput(
    [
      "2024333034\t12\t14\t7.5\t11\t13.5",
      "202573201001\t23\t14.5\t9.0\t14\t0"
    ].join("\n"),
    ["present", "midSem", "evaluation", "examiner1", "examiner2"]
  );

  const report = compareAgainstContext(parsed, tabulationContext, {
    enabledColumns: ["present", "midSem", "evaluation", "examiner1", "examiner2"]
  });

  assert.equal(report.summary.exactMatchStudents, 1);
  assert.equal(report.summary.mismatchedStudents, 1);
  assert.equal(report.summary.cellMatches, 8);
  assert.equal(report.summary.cellMismatches, 2);

  const evalMismatch = report.highlights.find(
    (h) => h.regNo === "202573201001" && h.colKey === "evaluation"
  );
  assert.equal(evalMismatch.status, "mismatch");
  assert.equal(evalMismatch.cellIndex, 12);

  const blankVsZero = report.highlights.find(
    (h) => h.regNo === "202573201001" && h.colKey === "examiner2"
  );
  assert.equal(blankVsZero.status, "mismatch");
  assert.equal(blankVsZero.cellIndex, 21);
});
