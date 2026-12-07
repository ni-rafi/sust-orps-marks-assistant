(() => {
  if (window.__ORPS_MARKS_TOOL_LOADED__) return;
  const ns = (window.__ORPS__ = window.__ORPS__ || {});

  ns.SCHEMA_DEFS = {
    attendance: {
      id: "attendance",
      columns: [
        { key: "present", label: "Present In Class", headerRegex: /present\s*in\s*class/i },
        { key: "midSem", label: "Mid-Semester Mark (Obtained)", headerRegex: /mid-?semester\s*mark\s*\(obtained\)/i },
        { key: "evaluation", label: "Evaluation Marks", headerRegex: /^evaluation\s*marks?$/i }
      ]
    },
    finalExam: {
      id: "finalExam",
      columns: [
        { key: "submittedMark", label: "Submitted Mark", headerRegex: /submitted\s*mark/i }
      ]
    },
    tabulation: {
      id: "tabulation",
      columns: [
        { key: "present", label: "Present In Class", groupRegex: /attendance\s*mark/i, expectedSpan: 3 },
        { key: "midSem", label: "Mid-Semester Mark", groupRegex: /mid-?semester\s*mark/i, expectedSpan: 4 },
        { key: "evaluation", label: "Evaluation Marks", groupRegex: /evaluation\s*marks?/i, expectedSpan: 4 },
        { key: "examiner1", label: "1st Examiner Marks (Part A)", groupRegex: /1st\s*examiner\s*marks?/i, expectedSpan: 4 },
        { key: "examiner2", label: "2nd Examiner Marks (Part B)", groupRegex: /2nd\s*examiner\s*marks?/i, expectedSpan: 4 },
        { key: "examiner3", label: "3rd Examiner Marks", groupRegex: /3rd\s*examiner\s*marks?/i, expectedSpan: 4 }
      ]
    }
  };

  ns.cleanText = function cleanText(text) {
    return String(text ?? "")
      .replace(/\u00a0/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  };

  ns.isElementVisible = function isElementVisible(el) {
    if (!el || el.nodeType !== 1) return false;
    if (el.closest(".MAK")) return false;
    const style = window.getComputedStyle(el);
    if (style.display === "none" || style.visibility === "hidden" || style.opacity === "0") {
      return false;
    }
    return el.getClientRects().length > 0;
  };

  ns.parseOptionalNumber = function parseOptionalNumber(raw) {
    const cleaned = ns.cleanText(raw);
    if (!/^[+-]?(\d+(\.\d+)?|\.\d+)$/.test(cleaned)) return null;
    const num = Number(cleaned);
    return Number.isFinite(num) ? num : null;
  };

  ns.extractCellRawValue = function extractCellRawValue(cell) {
    if (!cell) return "";
    const span = cell.querySelector('span[qtitle="Change"], span[style*="color: blue"]');
    if (span) {
      return ns.cleanText(span.textContent);
    }
    const mgic = cell.querySelector("div.MGIC");
    return ns.cleanText(mgic ? mgic.textContent : cell.textContent);
  };

  ns.getCellByIndex = function getCellByIndex(row, targetIndex) {
    if (targetIndex === null || targetIndex === undefined) return null;
    return (
      row.querySelector(`td[cellindex="${targetIndex}"]`) ||
      row.children[targetIndex] ||
      null
    );
  };

  ns.getHeaderTextsFromGrid = function getHeaderTextsFromGrid(gridEl) {
    const mohcRows = Array.from(gridEl.querySelectorAll("div.MPHC tr.MOHC, tr.MOHC"));
    if (mohcRows.length === 0) {
      return { groupHeaders: [], leafHeaders: [], allHeaders: [] };
    }

    const groupHeaders =
      mohcRows.length >= 2
        ? Array.from(mohcRows[0].querySelectorAll(":scope > td")).map((td) => ({
            text: ns.cleanText(td.textContent),
            colspan: Number(td.getAttribute("colspan")) || 1
          }))
        : [];

    const leafRow = mohcRows[mohcRows.length - 1];
    const leafHeaders = Array.from(leafRow.querySelectorAll(":scope > td")).map((td, idx) => {
      const span = td.querySelector("span.gwt-InlineHTML");
      return {
        index: idx,
        text: ns.cleanText(span ? span.textContent : td.textContent)
      };
    });

    const allHeaders = mohcRows.flatMap((row) =>
      Array.from(row.querySelectorAll(":scope > td")).map((td) => {
        const span = td.querySelector("span.gwt-InlineHTML");
        return ns.cleanText(span ? span.textContent : td.textContent);
      })
    );

    return { groupHeaders, leafHeaders, allHeaders };
  };

  ns.detectModalType = function detectModalType(gridEl, headerInfo) {
    const texts = headerInfo.allHeaders;
    const hasReg = texts.some((t) => /reg(istration)?\.?\s*no\.?/i.test(t));
    if (!hasReg) return null;

    const panelTitle = ns.cleanText(gridEl.closest(".MDXB")?.querySelector(".MKYB")?.textContent);
    if (
      /Course Wise Tabulation Details Information/i.test(panelTitle) ||
      texts.some((t) => /1st\s*examiner\s*marks?/i.test(t))
    ) {
      return "tabulation";
    }
    if (texts.some((t) => /present\s*in\s*class/i.test(t))) return "attendance";
    if (texts.some((t) => /submitted\s*mark/i.test(t))) return "finalExam";
    return null;
  };

  ns.resolveTableIdentity = function resolveTableIdentity(gridEl, orderIndex) {
    const outerWrapper = gridEl.closest(".MDXB")?.parentElement;
    let prevEl = outerWrapper ? outerWrapper.previousElementSibling : null;
    while (prevEl) {
      const txt = ns.cleanText(prevEl.textContent);
      if (/previous\s+student\s+information/i.test(txt)) {
        return { tableId: "previous", tableLabel: "Previous Students" };
      }
      if (/^registered\s+student\s+list$/i.test(txt)) {
        return { tableId: "regular", tableLabel: "Registered Students" };
      }
      if (/^student\s+information$/i.test(txt)) {
        return { tableId: "regular", tableLabel: "Regular Students" };
      }
      const labelEl = prevEl.querySelector("label.MJT");
      if (labelEl) {
        const labelTxt = ns.cleanText(labelEl.textContent);
        if (/previous\s+student\s+information/i.test(labelTxt)) {
          return { tableId: "previous", tableLabel: "Previous Students" };
        }
        if (/registered\s+student\s+list/i.test(labelTxt)) {
          return { tableId: "regular", tableLabel: "Registered Students" };
        }
        if (/student\s+information/i.test(labelTxt)) {
          return { tableId: "regular", tableLabel: "Regular Students" };
        }
      }
      prevEl = prevEl.previousElementSibling;
    }

    if (orderIndex === 0) {
      return { tableId: "regular", tableLabel: "Regular Students" };
    }
    return { tableId: "previous", tableLabel: "Previous Students" };
  };
})();
