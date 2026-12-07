import test from "node:test";
import assert from "node:assert/strict";
import { parseExcelInput } from "../src/core/parser.js";
import { validateForFill } from "../src/core/validator.js";

function makeAttendanceContext() {
  return {
    detected: true,
    modalType: "attendance",
    courseInfo: { courseCode: "CEE 0732 2131", courseTitle: "Mechanics of Solids I" },
    totals: { maxClasses: 27, maxMidSem: 20, maxEvaluation: 10, maxExamMark: null },
    pagination: { hasMultiplePages: false },
    students: [
      {
        regNo: "2023333001",
        tableId: "regular",
        tableLabel: "Regular Students",
        rowIndex: 0,
        status: "",
        values: { present: "", midSem: "", evaluation: "" },
        cellIndices: { present: 2, midSem: 3, evaluation: 4 }
      },
      {
        regNo: "2023333002",
        tableId: "regular",
        tableLabel: "Regular Students",
        rowIndex: 1,
        status: "SUBMITTED",
        values: { present: "27", midSem: "", evaluation: "9.5" },
        cellIndices: { present: 2, midSem: 3, evaluation: 4 }
      },
      {
        regNo: "2020333022",
        tableId: "previous",
        tableLabel: "Previous Students",
        rowIndex: 0,
        status: "",
        values: { present: "", midSem: "", evaluation: "" },
        cellIndices: { present: 3, midSem: 4, evaluation: 5 }
      }
    ]
  };
}

test("validateForFill queues empty cells across regular and previous tables when valid", () => {
  const ctx = makeAttendanceContext();
  const parsed = parseExcelInput(
    "2023333001\t26\t14\t9\n2023333002\t27\t15\t9.5\n2020333022\t20\t12\t8",
    ["present", "midSem", "evaluation"]
  );

  const report = validateForFill(parsed, ctx, {
    enabledColumns: ["present", "midSem", "evaluation"],
    overwriteExisting: false,
    tableFilter: "all"
  });

  assert.equal(report.canFill, true);
  assert.equal(report.hardErrors.length, 0);
  assert.equal(report.summary.matchedStudents, 3);
  // 2023333001 (3) + 2023333002 (only midSem empty = 1) + 2020333022 (3) = 7
  assert.equal(report.summary.cellsToFill, 7);
  assert.equal(report.summary.cellsToSkipExisting, 2);
  assert.ok(report.warnings.some((w) => w.code === "SUBMITTED_ROWS"));
  assert.ok(report.warnings.some((w) => w.code === "SKIP_EXISTING"));

  // Verify Previous student gets cellIndex 3 for present
  const prevItem = report.fillPlan.find((p) => p.regNo === "2020333022" && p.colKey === "present");
  assert.equal(prevItem.cellIndex, 3);
});

test("validateForFill queues existing cells when overwriteExisting is true", () => {
  const ctx = makeAttendanceContext();
  const parsed = parseExcelInput(
    [
      "2023333001\t26\t14\t9",
      "2023333002\t25\t15\t9",
      "2020333022\t20\t12\t8"
    ].join("\n"),
    ["present", "midSem", "evaluation"]
  );

  const report = validateForFill(parsed, ctx, {
    enabledColumns: ["present", "midSem", "evaluation"],
    overwriteExisting: true
  });

  assert.equal(report.canFill, true);
  assert.equal(report.summary.cellsToFill, 9);
  assert.equal(report.summary.cellsToOverwrite, 2);
});

test("validateForFill blocks on out-of-range, negative, non-numeric, and duplicate values", () => {
  const ctx = makeAttendanceContext();
  const parsed = parseExcelInput(
    [
      "2023333001\t28\t-1\tabc",
      "2023333001\t25\t10\t5",
      "2023333002\t25\t10\t5",
      "2020333022\t20\t10\t5"
    ].join("\n"),
    ["present", "midSem", "evaluation"]
  );

  const report = validateForFill(parsed, ctx, {
    enabledColumns: ["present", "midSem", "evaluation"]
  });

  assert.equal(report.canFill, false);
  const codes = report.hardErrors.map((e) => e.code);
  assert.ok(codes.includes("DUPLICATE_REG"));
  assert.ok(codes.includes("EXCEEDS_MAX"));
  assert.ok(codes.includes("NEGATIVE_VALUE"));
  assert.ok(codes.includes("NON_NUMERIC"));
});

test("validateForFill enforces strict 1-to-1 Reg No matching in both directions", () => {
  const ctx = makeAttendanceContext();
  ctx.pagination.hasMultiplePages = true;

  // 0 matches
  const noMatchParsed = parseExcelInput("2099999999\t20", ["present"]);
  const blocked = validateForFill(noMatchParsed, ctx, { enabledColumns: ["present"] });
  assert.equal(blocked.canFill, false);
  assert.ok(blocked.hardErrors.some((e) => e.code === "NO_MATCHES"));

  // Extra in Excel (all page students present + 1 extra)
  const extraParsed = parseExcelInput(
    "2023333001\t20\n2023333002\t21\n2020333022\t22\n2099999999\t15",
    ["present"]
  );
  const extraReport = validateForFill(extraParsed, ctx, { enabledColumns: ["present"], overwriteExisting: true });
  assert.equal(extraReport.canFill, false);
  assert.equal(extraReport.summary.extraInExcelCount, 1);
  assert.ok(extraReport.hardErrors.some((e) => e.code === "EXTRA_IN_EXCEL"));

  // Missing from Excel (only 1 of 3 page students provided)
  const missingParsed = parseExcelInput("2023333001\t20", ["present"]);
  const missingReport = validateForFill(missingParsed, ctx, { enabledColumns: ["present"] });
  assert.equal(missingReport.canFill, false);
  assert.equal(missingReport.summary.missingInExcelCount, 2);
  assert.ok(missingReport.hardErrors.some((e) => e.code === "MISSING_IN_EXCEL"));

  // Both extra and missing at once
  const bothParsed = parseExcelInput("2023333001\t20\n2099999999\t15", ["present"]);
  const bothReport = validateForFill(bothParsed, ctx, { enabledColumns: ["present"] });
  assert.equal(bothReport.canFill, false);
  assert.ok(bothReport.hardErrors.some((e) => e.code === "EXTRA_IN_EXCEL"));
  assert.ok(bothReport.hardErrors.some((e) => e.code === "MISSING_IN_EXCEL"));

  // Out-of-order exact 1-to-1 match passes and pairs marks strictly by regNo (MULTI_PAGE remains warning)
  const reorderedParsed = parseExcelInput(
    "2020333022\t22\n2023333001\t20\n2023333002\t21",
    ["present"]
  );
  const okReport = validateForFill(reorderedParsed, ctx, { enabledColumns: ["present"], overwriteExisting: true });
  assert.equal(okReport.canFill, true);
  assert.ok(okReport.warnings.some((w) => w.code === "MULTI_PAGE"));
  assert.equal(okReport.fillPlan.find((p) => p.regNo === "2020333022").targetValue, "22");
  assert.equal(okReport.fillPlan.find((p) => p.regNo === "2023333001").targetValue, "20");
});

test("validateForFill blocks Tabulation modal as Check-only", () => {
  const tabCtx = {
    detected: true,
    modalType: "tabulation",
    students: [
      {
        regNo: "2024333034",
        tableId: "regular",
        rowIndex: 0,
        values: { present: "" },
        cellIndices: { present: 4 }
      }
    ]
  };
  const parsed = parseExcelInput("2024333034\t12", ["present"]);
  const report = validateForFill(parsed, tabCtx, { enabledColumns: ["present"] });

  assert.equal(report.canFill, false);
  assert.ok(report.hardErrors.some((e) => e.code === "CHECK_ONLY_MODAL"));
});
