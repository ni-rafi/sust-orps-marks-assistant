import test from "node:test";
import assert from "node:assert/strict";
import { cleanRawMarksText, parseExcelInput, parseNumericValue } from "../src/core/parser.js";

test("parseNumericValue accepts valid numbers and rejects malformed strings", () => {
  assert.deepEqual(parseNumericValue("27"), { valid: true, value: 27 });
  assert.deepEqual(parseNumericValue(" 11.50 "), { valid: true, value: 11.5 });
  assert.deepEqual(parseNumericValue("0"), { valid: true, value: 0 });
  assert.deepEqual(parseNumericValue(".5"), { valid: true, value: 0.5 });

  assert.equal(parseNumericValue("").valid, false);
  assert.equal(parseNumericValue("abc").valid, false);
  assert.equal(parseNumericValue("12..5").valid, false);
  assert.equal(parseNumericValue("12a").valid, false);
});

test("parseExcelInput handles tab-separated, CRLF, header auto-skip, and blank vs 0", () => {
  const input = [
    "Reg No\tPresent\tMid-Sem\tEval",
    "2023333001\t27\t11.5\t4",
    "",
    "2023333002\t0\t\t9.5"
  ].join("\r\n");

  const parsed = parseExcelInput(input, ["present", "midSem", "evaluation"]);

  assert.equal(parsed.skippedHeader, true);
  assert.deepEqual(parsed.headerRow, ["Reg No", "Present", "Mid-Sem", "Eval"]);
  assert.equal(parsed.rows.length, 2);
  assert.equal(parsed.duplicates.length, 0);
  assert.equal(parsed.malformedRows.length, 0);

  assert.deepEqual(parsed.byRegNo.get("2023333001").values, {
    present: "27",
    midSem: "11.5",
    evaluation: "4"
  });

  // Preserves "0" distinct from ""
  assert.deepEqual(parsed.byRegNo.get("2023333002").values, {
    present: "0",
    midSem: "",
    evaluation: "9.5"
  });
});

test("parseExcelInput supports comma-separated input and subset column mapping", () => {
  const input = "2024333006, 10.5\n2024333007, 17.5";
  const parsed = parseExcelInput(input, ["submittedMark"]);

  assert.equal(parsed.skippedHeader, false);
  assert.equal(parsed.rows.length, 2);
  assert.equal(parsed.byRegNo.get("2024333006").values.submittedMark, "10.5");
  assert.equal(parsed.byRegNo.get("2024333007").values.submittedMark, "17.5");
});

test("parseExcelInput detects duplicate registration numbers and malformed rows", () => {
  const input = [
    "2023333001\t27",
    "bad_reg\t20",
    "2023333001\t25"
  ].join("\n");

  const parsed = parseExcelInput(input, ["present"]);
  assert.equal(parsed.rows.length, 2);
  assert.equal(parsed.duplicates.length, 1);
  assert.deepEqual(parsed.duplicates[0], {
    regNo: "2023333001",
    lineNumbers: [1, 3]
  });
  assert.equal(parsed.malformedRows.length, 1);
  assert.equal(parsed.malformedRows[0].lineNumber, 2);
  // First occurrence preserved in byRegNo
  assert.equal(parsed.byRegNo.get("2023333001").values.present, "27");
});

test("cleanRawMarksText strips Bangla multi-page headers/blank lines and normalizes formatting", () => {
  const dirty = [
    "রেজিস্ট্রেশন/কোড নং\tসর্বমোট প্রাপ্ত নম্বর",
    "\t",
    "\t",
    "2024333013\t11",
    "202573201040\t14.5",
    "\t",
    "নামঃ\t",
    "(Page 2 of 4)\t",
    "\t",
    "কোর্স নম্বরঃ  \t",
    "মোট নম্বরঃ  \t",
    "রেজিস্ট্রেশন/কোড নং\tসর্বমোট প্রাপ্ত নম্বর",
    "\t",
    "202573201066\t12.5",
    "202573201095\t12"
  ].join("\n");

  const res = cleanRawMarksText(dirty);
  assert.equal(res.keptRows, 4);
  assert.equal(res.suspiciousRows, 0);
  assert.equal(res.removedBlankLines, 5);
  assert.equal(res.removedNoiseLines, 6);
  assert.equal(res.totalRemoved, 11);
  assert.equal(
    res.cleanedText,
    [
      "2024333013\t11",
      "202573201040\t14.5",
      "202573201066\t12.5",
      "202573201095\t12"
    ].join("\n")
  );
});

test("cleanRawMarksText converts Bengali digits, space-separated PDF rows, and flags wrong-length Reg Nos", () => {
  const dirty = [
    "২০২৫৭৩২০১০৪০\t১৪.৫",
    "\t2024333013   11\t",
    "20257320104\t13", // 11-digit typo must be preserved so validation/check catches it
    "নামঃ  test"
  ].join("\n");

  const res = cleanRawMarksText(dirty);
  assert.equal(res.keptRows, 2);
  assert.equal(res.suspiciousRows, 1);
  assert.equal(res.removedNoiseLines, 1);
  assert.equal(
    res.cleanedText,
    [
      "202573201040\t14.5",
      "2024333013\t11",
      "20257320104\t13"
    ].join("\n")
  );

  const parsed = parseExcelInput(res.cleanedText, ["submittedMark"]);
  assert.equal(parsed.rows.length, 2);
  assert.equal(parsed.malformedRows.length, 1);
  assert.match(parsed.malformedRows[0].reason, /10 or 12 digits/);
});
