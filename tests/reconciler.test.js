import test from "node:test";
import assert from "node:assert/strict";
import { parseExcelInput } from "../src/core/parser.js";
import { compareAgainstContext } from "../src/core/checker.js";
import {
  MAX_AUTO_PASSES,
  makeCellKey,
  nextRetrySpeed,
  capturePageSnapshot,
  detectUnexpectedChanges,
  buildReconciliationPlan,
  annotateReconciliationHighlights
} from "../src/core/reconciler.js";

test("MAX_AUTO_PASSES is 3 and nextRetrySpeed steps down fast -> normal -> safe -> safe", () => {
  assert.equal(MAX_AUTO_PASSES, 3);
  assert.equal(nextRetrySpeed("fast"), "normal");
  assert.equal(nextRetrySpeed("normal"), "safe");
  assert.equal(nextRetrySpeed("safe"), "safe");
  assert.equal(nextRetrySpeed("unknown"), "safe");
});

test("buildReconciliationPlan returns isComplete=true when all targeted cells match", () => {
  const pageContext = {
    detected: true,
    modalType: "attendance",
    students: [
      {
        regNo: "2024333001",
        tableId: "regular",
        tableLabel: "Regular Students",
        rowIndex: 0,
        values: { present: "25", midSem: "12.00", evaluation: "4" },
        cellIndices: { present: 3, midSem: 4, evaluation: 5 }
      }
    ]
  };
  const parsed = parseExcelInput("2024333001\t25\t12\t4", ["present", "midSem", "evaluation"]);
  const checkReport = compareAgainstContext(parsed, pageContext, {
    enabledColumns: ["present", "midSem", "evaluation"]
  });

  const initialPlanByKey = new Map();
  const targetedCellKeys = new Set();
  for (const [colKey, cellIndex, targetValue] of [
    ["present", 3, "25"],
    ["midSem", 4, "12"],
    ["evaluation", 5, "4"]
  ]) {
    const key = makeCellKey("regular", "2024333001", colKey);
    targetedCellKeys.add(key);
    initialPlanByKey.set(key, {
      regNo: "2024333001",
      tableId: "regular",
      rowIndex: 0,
      colKey,
      cellIndex,
      targetValue
    });
  }

  const res = buildReconciliationPlan({
    checkReport,
    initialPlanByKey,
    targetedCellKeys
  });

  assert.equal(res.blocked, false);
  assert.equal(res.isComplete, true);
  assert.equal(res.retryPlan.length, 0);
  assert.equal(res.skippedDiffs.length, 0);
  assert.equal(res.matchedTargetedCount, 3);
  assert.equal(res.totalTargetedCount, 3);
});

test("buildReconciliationPlan retries only failed/wrong targeted cells and never overwrites intentionally skipped cells", () => {
  // Student 1: present was targeted (originally blank) and succeeded; midSem was intentionally skipped (had 10, Excel 12)
  // Student 2: present was targeted (originally blank) and stayed blank; midSem was targeted (originally blank) and got wrong value 9 (Excel 11.5)
  const pageContext = {
    detected: true,
    modalType: "attendance",
    students: [
      {
        regNo: "2024333001",
        tableId: "regular",
        tableLabel: "Regular Students",
        rowIndex: 0,
        values: { present: "25", midSem: "10" },
        cellIndices: { present: 3, midSem: 4 }
      },
      {
        regNo: "2024333002",
        tableId: "regular",
        tableLabel: "Regular Students",
        rowIndex: 1,
        values: { present: "", midSem: "9" },
        cellIndices: { present: 3, midSem: 4 }
      }
    ]
  };

  const parsed = parseExcelInput(
    ["2024333001\t25\t12", "2024333002\t22\t11.5"].join("\n"),
    ["present", "midSem"]
  );
  const checkReport = compareAgainstContext(parsed, pageContext, {
    enabledColumns: ["present", "midSem"]
  });

  const initialPlanByKey = new Map();
  const targetedCellKeys = new Set();
  const targetedItems = [
    { regNo: "2024333001", tableId: "regular", rowIndex: 0, colKey: "present", cellIndex: 3, targetValue: "25" },
    { regNo: "2024333002", tableId: "regular", rowIndex: 1, colKey: "present", cellIndex: 3, targetValue: "22" },
    { regNo: "2024333002", tableId: "regular", rowIndex: 1, colKey: "midSem", cellIndex: 4, targetValue: "11.5" }
  ];
  for (const item of targetedItems) {
    const key = makeCellKey(item.tableId, item.regNo, item.colKey);
    targetedCellKeys.add(key);
    initialPlanByKey.set(key, item);
  }

  const res = buildReconciliationPlan({
    checkReport,
    initialPlanByKey,
    targetedCellKeys
  });

  assert.equal(res.isComplete, false);
  assert.equal(res.matchedTargetedCount, 1);
  assert.equal(res.totalTargetedCount, 3);
  assert.equal(res.retryPlan.length, 2);
  assert.deepEqual(
    res.retryPlan.map((i) => `${i.regNo}:${i.colKey}:${i.currentValue}->${i.targetValue}`),
    ["2024333002:present:->22", "2024333002:midSem:9->11.5"]
  );

  // Intentionally skipped cell (2024333001 midSem) must appear in skippedDiffs, NOT retryPlan
  assert.equal(res.skippedDiffs.length, 1);
  assert.equal(res.skippedDiffs[0].regNo, "2024333001");
  assert.equal(res.skippedDiffs[0].colKey, "midSem");
  assert.equal(res.skippedDiffs[0].excel, "12");
  assert.equal(res.skippedDiffs[0].page, "10");
});

test("buildReconciliationPlan circuit breaker tracks madeProgress across passes", () => {
  const makeReport = (val2) => {
    const ctx = {
      detected: true,
      modalType: "finalExam",
      students: [
        {
          regNo: "2024333001",
          tableId: "regular",
          tableLabel: "Regular Students",
          rowIndex: 0,
          values: { submittedMark: "" },
          cellIndices: { submittedMark: 3 }
        },
        {
          regNo: "2024333002",
          tableId: "regular",
          tableLabel: "Regular Students",
          rowIndex: 1,
          values: { submittedMark: val2 },
          cellIndices: { submittedMark: 3 }
        }
      ]
    };
    const parsed = parseExcelInput("2024333001\t10\n2024333002\t15", ["submittedMark"]);
    return compareAgainstContext(parsed, ctx, { enabledColumns: ["submittedMark"] });
  };

  const initialPlanByKey = new Map([
    [makeCellKey("regular", "2024333001", "submittedMark"), { regNo: "2024333001", tableId: "regular", colKey: "submittedMark", cellIndex: 3, targetValue: "10" }],
    [makeCellKey("regular", "2024333002", "submittedMark"), { regNo: "2024333002", tableId: "regular", colKey: "submittedMark", cellIndex: 3, targetValue: "15" }]
  ]);
  const targetedCellKeys = new Set(initialPlanByKey.keys());

  // Pass 1 -> previousRetryKeys is null => madeProgress = true
  const pass1 = buildReconciliationPlan({
    checkReport: makeReport(""),
    initialPlanByKey,
    targetedCellKeys,
    previousRetryKeys: null
  });
  assert.equal(pass1.retryKeys.size, 2);
  assert.equal(pass1.madeProgress, true);

  // Pass 2 fixes 1 cell (2 -> 1) => madeProgress = true
  const pass2 = buildReconciliationPlan({
    checkReport: makeReport("15"),
    initialPlanByKey,
    targetedCellKeys,
    previousRetryKeys: pass1.retryKeys
  });
  assert.equal(pass2.retryKeys.size, 1);
  assert.equal(pass2.madeProgress, true);

  // Pass 3 fixes 0 cells (1 -> 1) => madeProgress = false (circuit breaker trips)
  const pass3 = buildReconciliationPlan({
    checkReport: makeReport("15"),
    initialPlanByKey,
    targetedCellKeys,
    previousRetryKeys: pass2.retryKeys
  });
  assert.equal(pass3.retryKeys.size, 1);
  assert.equal(pass3.madeProgress, false);
});

test("capturePageSnapshot & detectUnexpectedChanges catch edits in unselected columns while ignoring targeted and equivalent numeric cells", () => {
  const beforeCtx = {
    students: [
      {
        regNo: "2024333001",
        tableId: "regular",
        tableLabel: "Regular Students",
        rowIndex: 0,
        values: { present: "", midSem: "11.5", evaluation: "4" }
      },
      {
        regNo: "2024333002",
        tableId: "regular",
        tableLabel: "Regular Students",
        rowIndex: 1,
        values: { present: "", midSem: "10", evaluation: "5" }
      }
    ]
  };
  const beforeSnapshot = capturePageSnapshot(beforeCtx);

  const targetedCellKeys = new Set([
    makeCellKey("regular", "2024333001", "present"),
    makeCellKey("regular", "2024333002", "present")
  ]);

  const afterCtx = {
    students: [
      {
        regNo: "2024333001",
        tableId: "regular",
        tableLabel: "Regular Students",
        rowIndex: 0,
        // midSem reformatted from "11.5" -> "11.50" (equivalent, not unexpected)
        values: { present: "25", midSem: "11.50", evaluation: "4" }
      },
      {
        regNo: "2024333002",
        tableId: "regular",
        tableLabel: "Regular Students",
        rowIndex: 1,
        // midSem accidentally changed from "10" -> "22" via Tab bleed!
        values: { present: "22", midSem: "22", evaluation: "5" }
      }
    ]
  };

  const unexpected = detectUnexpectedChanges(beforeSnapshot, afterCtx, targetedCellKeys);
  assert.equal(unexpected.length, 1);
  assert.equal(unexpected[0].regNo, "2024333002");
  assert.equal(unexpected[0].colKey, "midSem");
  assert.equal(unexpected[0].beforeValue, "10");
  assert.equal(unexpected[0].afterValue, "22");
});

test("annotateReconciliationHighlights marks skipped-diff tooltips clearly", () => {
  const highlights = [
    { tableId: "regular", regNo: "2024333001", colKey: "present", status: "match", tooltip: "Present match" },
    { tableId: "regular", regNo: "2024333001", colKey: "midSem", status: "mismatch", tooltip: "Mid-Sem MISMATCH" }
  ];
  const skippedDiffs = [
    { tableId: "regular", regNo: "2024333001", colKey: "midSem" }
  ];

  const annotated = annotateReconciliationHighlights(highlights, skippedDiffs);
  assert.equal(annotated[0].tooltip, "Present match");
  assert.equal(annotated[1].tooltip, "Mid-Sem MISMATCH (Skipped — Overwrite OFF)");
});

test("detectUnexpectedChanges flags a student whose Reg No disappeared from Previous Students after fill", () => {
  const beforeCtx = {
    students: [
      {
        regNo: "2020333015",
        tableId: "previous",
        tableLabel: "Previous Students",
        rowIndex: 0,
        values: { submittedMark: "" }
      },
      {
        regNo: "2024333001",
        tableId: "regular",
        tableLabel: "Regular Students",
        rowIndex: 0,
        values: { submittedMark: "" }
      }
    ]
  };
  const beforeSnapshot = capturePageSnapshot(beforeCtx);
  const targetedCellKeys = new Set([
    makeCellKey("previous", "2020333015", "submittedMark"),
    makeCellKey("regular", "2024333001", "submittedMark")
  ]);

  const afterCtx = {
    students: [
      {
        regNo: "2024333001",
        tableId: "regular",
        tableLabel: "Regular Students",
        rowIndex: 0,
        values: { submittedMark: "22" }
      }
    ]
  };

  const unexpected = detectUnexpectedChanges(beforeSnapshot, afterCtx, targetedCellKeys);
  assert.equal(unexpected.length, 1);
  assert.equal(unexpected[0].tableId, "previous");
  assert.equal(unexpected[0].regNo, "2020333015");
  assert.equal(unexpected[0].colKey, "regNo");
  assert.equal(unexpected[0].beforeValue, "2020333015");
  assert.equal(unexpected[0].afterValue, "(missing)");
});
