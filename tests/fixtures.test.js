import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  buildContextKey,
  detectModalTypeFromHeaders,
  resolveTabulationColumns,
  getVisibleTabulationSubTabs,
  mergeSubTabHighlights
} from "../src/core/modal-schemas.js";
import { parseExcelInput } from "../src/core/parser.js";
import { validateForFill } from "../src/core/validator.js";
import { compareAgainstContext } from "../src/core/checker.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");

function stripTags(html) {
  return html.replace(/<[^>]+>/g, " ").replace(/&nbsp;/gi, " ").replace(/\s+/g, " ").trim();
}

test("manifest.json is valid store-ready MV3 sidePanel configuration with icons and modular content scripts", () => {
  const manifestPath = path.join(rootDir, "manifest.json");
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));

  assert.equal(manifest.manifest_version, 3);
  assert.ok(manifest.permissions.includes("sidePanel"));
  assert.ok(manifest.permissions.includes("activeTab"));
  assert.ok(manifest.permissions.includes("scripting"));
  assert.ok(manifest.permissions.includes("storage"));
  assert.equal(manifest.content_scripts, undefined);
  assert.equal(manifest.side_panel?.default_path, "sidepanel.html");
  assert.equal(manifest.background?.service_worker, "background.js");
  assert.equal(manifest.action?.default_popup, undefined);

  for (const size of ["16", "48", "128"]) {
    const iconRel = manifest.icons?.[size];
    assert.ok(iconRel, `Expected manifest.icons.${size}`);
    assert.ok(fs.existsSync(path.join(rootDir, iconRel)), `Missing icon file ${iconRel}`);
    assert.equal(manifest.action?.default_icon?.[size], iconRel);
  }

  for (const rel of [
    "src/content/dom-utils.js",
    "src/content/metadata-scraper.js",
    "src/content/grid-scraper.js",
    "src/content/highlighter.js",
    "src/content/editor-driver.js",
    "src/content/fill-runner.js",
    "src/content/main.js"
  ]) {
    assert.ok(fs.existsSync(path.join(rootDir, rel)), `Missing content module ${rel}`);
  }
});

test("Synthetic Final Exam HTML fixture headers & student rows parse accurately for Checker and Validator", () => {
  const html = `
    <fieldset class="MJSB">
      <input id="x-widget-35-input" type="text" value="30" />
    </fieldset>
    <table>
      <tr class="MOHC">
        <td><span class="gwt-InlineHTML"></span></td>
        <td><span class="gwt-InlineHTML">SL</span></td>
        <td><span class="gwt-InlineHTML">Registration No.</span></td>
        <td><span class="gwt-InlineHTML">Submitted Mark</span></td>
      </tr>
      <tr class="MMIC">
        <td cellindex="0"><div></div></td>
        <td cellindex="1"><div>1</div></td>
        <td cellindex="2"><div class="MGIC">2099000001</div></td>
        <td cellindex="3"><span qtitle="Change" style="color: blue;"></span></td>
      </tr>
      <tr class="MMIC">
        <td cellindex="0"><div></div></td>
        <td cellindex="1"><div>2</div></td>
        <td cellindex="2"><div class="MGIC">2099000002</div></td>
        <td cellindex="3"><span qtitle="Change" style="color: blue;"></span></td>
      </tr>
      <tr class="MMIC">
        <td cellindex="0"><div></div></td>
        <td cellindex="1"><div>3</div></td>
        <td cellindex="2"><div class="MGIC">2099000003</div></td>
        <td cellindex="3"><span qtitle="Change" style="color: blue;">21.50</span></td>
      </tr>
    </table>
  `;

  // Extract Final Exam grid headers
  const headerMatches = [...html.matchAll(/<tr class="MOHC"[^>]*>(.*?)<\/tr>/gs)];
  const finalGridHeaders = headerMatches
    .map((m) =>
      [...m[1].matchAll(/<span class="gwt-InlineHTML"[^>]*>(.*?)<\/span>/gs)].map((s) =>
        stripTags(s[1])
      )
    )
    .find((hdrs) => hdrs.some((h) => /Submitted Mark/i.test(h)));

  assert.ok(finalGridHeaders, "Expected Final Exam grid header row in HTML snapshot");
  assert.equal(detectModalTypeFromHeaders(finalGridHeaders), "finalExam");

  const regIdx = finalGridHeaders.findIndex((h) => /Registration No/i.test(h));
  const markIdx = finalGridHeaders.findIndex((h) => /Submitted Mark/i.test(h));
  assert.equal(regIdx, 2);
  assert.equal(markIdx, 3);

  // Extract Exam Total Mark input value (attribute order independent)
  const totalTagMatch = html.match(/<input[^>]*id="x-widget-35-input"[^>]*>/i);
  assert.ok(totalTagMatch, "Expected Exam Total Mark input in snapshot");
  const totalValMatch = totalTagMatch[0].match(/value="([^"]*)"/i);
  assert.ok(totalValMatch, "Expected value attribute on Exam Total Mark input");
  assert.equal(Number(totalValMatch[1]), 30);

  // Extract student rows from Final Exam grid
  const rowMatches = [...html.matchAll(/<tr class="MMIC[^"]*"[^>]*>(.*?)<\/tr>/gs)];
  const students = [];
  for (const rm of rowMatches) {
    const rowHtml = rm[1];
    const regMatch = rowHtml.match(/<td cellindex="2"[^>]*>.*?<div[^>]*>(20\d{8})<\/div>/s);
    if (!regMatch) continue;
    const markMatch = rowHtml.match(/<td cellindex="3"[^>]*>.*?<span[^>]*>(.*?)<\/span>/s);
    students.push({
      regNo: regMatch[1],
      tableId: "regular",
      tableLabel: "Regular Students",
      rowIndex: students.length,
      status: "",
      values: { submittedMark: markMatch ? stripTags(markMatch[1]) : "" },
      cellIndices: { submittedMark: markIdx }
    });
  }

  assert.ok(students.length > 0, "Expected at least 1 student row in Final Exam HTML snapshot");

  const pageContext = {
    detected: true,
    modalType: "finalExam",
    totals: { maxExamMark: 30 },
    pagination: { hasMultiplePages: false },
    students
  };

  // Validate out-of-range mark against extracted Exam Total Mark (30)
  const badParsed = parseExcelInput(`${students[0].regNo}\t31`, ["submittedMark"]);
  const badReport = validateForFill(badParsed, pageContext, { enabledColumns: ["submittedMark"] });
  assert.equal(badReport.canFill, false);
  assert.ok(badReport.hardErrors.some((e) => e.code === "EXCEEDS_MAX"));

  // Partial roster (missing other ORPS students) is blocked by strict 1-to-1 matching
  const partialParsed = parseExcelInput(`${students[0].regNo}\t24.5`, ["submittedMark"]);
  const partialReport = validateForFill(partialParsed, pageContext, { enabledColumns: ["submittedMark"] });
  assert.equal(partialReport.canFill, false);
  assert.ok(partialReport.hardErrors.some((e) => e.code === "MISSING_IN_EXCEL"));

  // Full roster with valid marks queues only empty cells (2 of 3) cleanly
  const fullExcel = students.map((s) => `${s.regNo}\t24.5`).join("\n");
  const goodParsed = parseExcelInput(fullExcel, ["submittedMark"]);
  const goodReport = validateForFill(goodParsed, pageContext, { enabledColumns: ["submittedMark"] });
  assert.equal(goodReport.canFill, true);
  assert.equal(goodReport.fillPlan.length, 2);

  // Partial Excel list is blocked on Check Marks before detailed results/highlights
  const partialCheckReport = compareAgainstContext(
    parseExcelInput(`${students[0].regNo}\t0`, ["submittedMark"]),
    pageContext,
    { enabledColumns: ["submittedMark"] }
  );
  assert.equal(partialCheckReport.blocked, true);
  assert.equal(partialCheckReport.highlights.length, 0);
  assert.ok(partialCheckReport.blockErrors.some((e) => e.code === "MISSING_IN_EXCEL"));

  // Full roster passes Check hard gate and detects blank vs 0 mismatch on empty cell
  const fullCheckExcel = students.map((s) => `${s.regNo}\t0`).join("\n");
  const checkReport = compareAgainstContext(
    parseExcelInput(fullCheckExcel, ["submittedMark"]),
    pageContext,
    { enabledColumns: ["submittedMark"] }
  );
  assert.equal(checkReport.blocked, false);
  assert.ok(checkReport.summary.mismatchedStudents >= 1);
});

test("Attendance/Performance modal headers map correctly", () => {
  const attendanceHeaders = [
    "",
    "Registration No.",
    "Present In Class",
    "Mid-Semester Mark(Obtained)",
    "Evaluation Marks",
    "Attendance Marks",
    "Calculated Mid-Semester Mark",
    "Calculated Evaluation Marks",
    "Status",
    "Submit Date"
  ];
  assert.equal(detectModalTypeFromHeaders(attendanceHeaders), "attendance");
});

test("Tabulation 2-row headers and dynamic sub-column resolution handle standard, shifted, and optional layouts", () => {
  const tabulationHeaders = [
    "",
    "Attendance Mark",
    "Mid-Semester Mark",
    "Evaluation Marks",
    "1st Examiner Marks",
    "2nd Examiner Marks",
    "",
    "",
    "",
    "Reg. No.",
    "Total"
  ];
  assert.equal(detectModalTypeFromHeaders(tabulationHeaders), "tabulation");

  const standardSections = [
    { text: "Attendance Mark", colspan: 3 },
    { text: "Mid-Semester Mark", colspan: 4 },
    { text: "Evaluation Marks", colspan: 4 },
    { text: "1st Examiner Marks", colspan: 4 },
    { text: "2nd Examiner Marks", colspan: 4 }
  ];

  // Standard HTML layout: col 14 ("Yes") and cols 23-26 (3rd Examiner) are 0px hidden
  const visibleStandard = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 15, 16, 17, 18, 19, 20, 21, 22, 27];

  // Primary strategy (blue Change spans)
  const primaryStd = resolveTabulationColumns({
    sectionHeaders: standardSections,
    visibleColIndices: visibleStandard,
    blueSpanColIndices: [4, 8, 12, 17, 21],
    regColIndex: 2
  });
  assert.deepEqual(primaryStd.colIndices, {
    present: 4,
    midSem: 8,
    evaluation: 12,
    examiner1: 17,
    examiner2: 21
  });
  assert.deepEqual(primaryStd.availableColumns, [
    "present",
    "midSem",
    "evaluation",
    "examiner1",
    "examiner2"
  ]);

  // Fallback strategy (finalized sheet without blue spans)
  const fallbackStd = resolveTabulationColumns({
    sectionHeaders: standardSections,
    visibleColIndices: visibleStandard,
    blueSpanColIndices: [],
    regColIndex: 2
  });
  assert.deepEqual(fallbackStd.colIndices, primaryStd.colIndices);

  // Shifted layout (e.g., Reg. No. at 3, Attendance at 4-6, Mid-Sem 7-10, etc.)
  const visibleShifted = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 16, 17, 18, 19, 20, 21, 22, 23, 28];
  const fallbackShifted = resolveTabulationColumns({
    sectionHeaders: standardSections,
    visibleColIndices: visibleShifted,
    blueSpanColIndices: [],
    regColIndex: 3
  });
  assert.deepEqual(fallbackShifted.colIndices, {
    present: 5,
    midSem: 9,
    evaluation: 13,
    examiner1: 18,
    examiner2: 22
  });

  // 3rd Examiner visible + Evaluation omitted
  const visible3rdNoEval = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23];
  const sections3rdNoEval = [
    { text: "Attendance Mark", colspan: 3 },
    { text: "Mid-Semester Mark", colspan: 4 },
    { text: "1st Examiner Marks", colspan: 4 },
    { text: "2nd Examiner Marks", colspan: 4 },
    { text: "3rd Examiner Marks", colspan: 4 }
  ];
  const resolved3rdNoEval = resolveTabulationColumns({
    sectionHeaders: sections3rdNoEval,
    visibleColIndices: visible3rdNoEval,
    blueSpanColIndices: [],
    regColIndex: 2
  });
  assert.deepEqual(resolved3rdNoEval.colIndices, {
    present: 4,
    midSem: 8,
    examiner1: 13,
    examiner2: 17,
    examiner3: 21
  });
  assert.deepEqual(resolved3rdNoEval.availableColumns, [
    "present",
    "midSem",
    "examiner1",
    "examiner2",
    "examiner3"
  ]);
});

test("getVisibleTabulationSubTabs adapts to standard and optional column sets", () => {
  const stdTabs = getVisibleTabulationSubTabs([
    "present",
    "midSem",
    "evaluation",
    "examiner1",
    "examiner2"
  ]);
  assert.deepEqual(
    stdTabs.map((t) => t.id),
    ["classMarks", "examiner1", "examiner2"]
  );
  assert.deepEqual(stdTabs[0].columnKeys, ["present", "midSem", "evaluation"]);
  assert.deepEqual(stdTabs[1].columnKeys, ["examiner1"]);
  assert.deepEqual(stdTabs[2].columnKeys, ["examiner2"]);

  const tabsWith3rdNoEval = getVisibleTabulationSubTabs([
    "present",
    "midSem",
    "examiner1",
    "examiner2",
    "examiner3"
  ]);
  assert.deepEqual(
    tabsWith3rdNoEval.map((t) => t.id),
    ["classMarks", "examiner1", "examiner2", "examiner3"]
  );
  assert.deepEqual(tabsWith3rdNoEval[0].columnKeys, ["present", "midSem"]);
  assert.deepEqual(tabsWith3rdNoEval[3].columnKeys, ["examiner3"]);
});

test("mergeSubTabHighlights combines disjoint Tabulation sub-tab checks without overwriting", () => {
  const pageContext = {
    detected: true,
    modalType: "tabulation",
    totals: {},
    pagination: { hasMultiplePages: false },
    students: [
      {
        regNo: "2024333001",
        tableId: "regular",
        tableLabel: "Regular Students",
        rowIndex: 0,
        status: "",
        values: {
          present: "25",
          midSem: "12",
          evaluation: "4",
          examiner1: "24.5",
          examiner2: "20"
        },
        cellIndices: {
          present: 4,
          midSem: 8,
          evaluation: 12,
          examiner1: 17,
          examiner2: 21
        }
      }
    ]
  };

  const r1 = compareAgainstContext(
    parseExcelInput("2024333001\t25\t12\t4", ["present", "midSem", "evaluation"]),
    pageContext,
    { enabledColumns: ["present", "midSem", "evaluation"] }
  );
  const r2 = compareAgainstContext(
    parseExcelInput("2024333001\t24.5", ["examiner1"]),
    pageContext,
    { enabledColumns: ["examiner1"] }
  );
  const r3 = compareAgainstContext(
    parseExcelInput("2024333001\t21", ["examiner2"]),
    pageContext,
    { enabledColumns: ["examiner2"] }
  );

  const merged = mergeSubTabHighlights([r1, r2, r3]);
  assert.equal(merged.length, 5);
  assert.deepEqual(
    merged.map((h) => h.cellIndex),
    [4, 8, 12, 17, 21]
  );
  const exam2Highlight = merged.find((h) => h.cellIndex === 21);
  assert.equal(exam2Highlight?.status, "mismatch");
});

test("buildContextKey isolates by modalType, courseCode, semester, subjectPart, and examinerType", () => {
  assert.equal(buildContextKey(null), null);
  assert.equal(buildContextKey({ detected: false, modalType: "attendance" }), null);

  const attCee201 = buildContextKey({
    detected: true,
    modalType: "attendance",
    courseInfo: { courseCode: "CEE 201", semester: "1st Semester 2024" }
  });
  const finCee201PartA = buildContextKey({
    detected: true,
    modalType: "finalExam",
    courseInfo: {
      courseCode: "CEE 201",
      semester: "1st Semester 2024",
      subjectPart: "Part A",
      examinerType: "1st Examiner"
    }
  });
  const finCee201PartB = buildContextKey({
    detected: true,
    modalType: "finalExam",
    courseInfo: {
      courseCode: "CEE 201",
      semester: "1st Semester 2024",
      subjectPart: "Part B",
      examinerType: "2nd Examiner"
    }
  });
  const attCee301 = buildContextKey({
    detected: true,
    modalType: "attendance",
    courseInfo: { courseCode: "CEE 301", semester: "1st Semester 2024" }
  });
  const tabCee201 = buildContextKey({
    detected: true,
    modalType: "tabulation",
    courseInfo: { courseCode: "  cee   201 ", semester: "1st Semester 2024" }
  });

  const keys = new Set([attCee201, finCee201PartA, finCee201PartB, attCee301, tabCee201]);
  assert.equal(keys.size, 5);
  assert.equal(
    buildContextKey({
      detected: true,
      modalType: "tabulation",
      courseInfo: { courseCode: "CEE 201", semester: "1st Semester 2024" }
    }),
    tabCee201
  );
});

test("editor-driver and fill-runner use Enter commit for Previous Students, protect Reg No column, and avoid Escape", () => {
  const editorSrc = fs.readFileSync(path.join(rootDir, "src/content/editor-driver.js"), "utf8");
  const runnerSrc = fs.readFileSync(path.join(rootDir, "src/content/fill-runner.js"), "utf8");

  assert.match(editorSrc, /commitKey === "Enter"/);
  assert.match(editorSrc, /keyCode:\s*13/);
  assert.match(editorSrc, /isInputOverRegNoCell/);
  assert.doesNotMatch(editorSrc, /"Escape"/);
  assert.match(runnerSrc, /item\.tableId === "previous"/);
  assert.match(runnerSrc, /commitKey:\s*isPreviousTable \? "Enter" : "Tab"/);
  assert.match(runnerSrc, /protected_reg_col/);
});
