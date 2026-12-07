(() => {
  if (window.__ORPS_MARKS_TOOL_LOADED__) return;
  const ns = (window.__ORPS__ = window.__ORPS__ || {});

  ns.findVisibleModalGrids = function findVisibleModalGrids() {
    const allGrids = Array.from(document.querySelectorAll("div.MITB"));
    const matched = [];

    for (const gridEl of allGrids) {
      if (!ns.isElementVisible(gridEl)) continue;
      const headerInfo = ns.getHeaderTextsFromGrid(gridEl);
      const modalType = ns.detectModalType(gridEl, headerInfo);
      if (!modalType) continue;
      matched.push({ gridEl, headerInfo, modalType });
    }

    if (matched.length === 0) return null;

    const primaryType = matched[0].modalType;
    const modalRoot = matched[0].gridEl.closest(".MMCC, .MJDC, .MATE") || document;
    const scopedGrids = matched.filter(
      (m) => m.modalType === primaryType && (modalRoot === document || modalRoot.contains(m.gridEl))
    );

    return {
      modalType: primaryType,
      modalRoot,
      grids: scopedGrids.map((g, idx) => ({
        ...g,
        ...ns.resolveTableIdentity(g.gridEl, idx)
      }))
    };
  };

  ns.scrapePagination = function scrapePagination(gridEl) {
    const toolbar = gridEl.parentElement?.querySelector(".MFAC");
    if (!toolbar) {
      return { currentPage: 1, totalPages: 1, totalRecords: null, displayText: "" };
    }

    let totalPages = 1;
    let displayText = "";
    let totalRecords = null;

    const labels = Array.from(toolbar.querySelectorAll(".MLNB"));
    for (const lbl of labels) {
      const txt = ns.cleanText(lbl.textContent);
      const ofMatch = txt.match(/^of\s+(\d+)$/i);
      if (ofMatch) totalPages = Number(ofMatch[1]) || 1;
      const dispMatch = txt.match(/^Displaying\s+\d+\s*-\s*\d+\s+of\s+(\d+)$/i);
      if (dispMatch) {
        displayText = txt;
        totalRecords = Number(dispMatch[1]);
      } else if (/^No data to display$/i.test(txt)) {
        displayText = txt;
        totalRecords = 0;
      }
    }

    const pageInput = toolbar.querySelector("input.gwt-TextBox");
    const currentPage =
      pageInput && /^\d+$/.test(pageInput.value.trim()) ? Number(pageInput.value.trim()) : 1;

    return { currentPage, totalPages, totalRecords, displayText };
  };

  function findInputForLabel(labelEl, modalRoot) {
    const forId = labelEl.getAttribute("for");
    if (forId) {
      const byId = document.getElementById(forId);
      if (byId) return byId;
    }
    const insideMht = labelEl.closest(".MHT")?.querySelector("input");
    if (insideMht) return insideMht;

    let siblingTd = labelEl.closest("td")?.nextElementSibling;
    while (siblingTd) {
      const inp = siblingTd.querySelector("input");
      if (inp) return inp;
      siblingTd = siblingTd.nextElementSibling;
    }

    const row = labelEl.closest("tr");
    if (row && modalRoot.contains(row)) {
      const inputs = row.querySelectorAll("input");
      if (inputs.length === 1) return inputs[0];
    }
    return null;
  }

  function readNumericTotalForLabel(lbl, modalRoot, fallbackNextVal) {
    const inp = findInputForLabel(lbl, modalRoot);
    if (inp) {
      const num = ns.parseOptionalNumber(inp.value);
      if (num !== null) return num;
    }
    return ns.parseOptionalNumber(fallbackNextVal);
  }

  ns.scrapeModalMetadata = function scrapeModalMetadata(modalRoot) {
    const courseInfo = {
      courseCode: "",
      courseTitle: "",
      courseType: "",
      semester: "",
      subjectPart: "",
      examinerType: "",
      usn: "",
      examineMethod: ""
    };
    const totals = {
      maxClasses: null,
      maxMidSem: null,
      maxEvaluation: null,
      maxExamMark: null,
      maxExamPartA: null,
      maxExamPartB: null
    };

    const labels = Array.from(modalRoot.querySelectorAll("fieldset.MJSB label.MJT"));
    for (const lbl of labels) {
      const key = ns.cleanText(lbl.textContent).replace(/[:*]+$/, "").trim();
      const nextTdLabel = lbl.closest("td")?.nextElementSibling?.querySelector("label");
      const nextVal = nextTdLabel ? ns.cleanText(nextTdLabel.textContent) : "";

      if (/^Course Code-Title$/i.test(key) && nextVal) {
        const dashIdx = nextVal.indexOf("-");
        if (dashIdx > 0) {
          courseInfo.courseCode = nextVal.slice(0, dashIdx).trim();
          courseInfo.courseTitle = nextVal.slice(dashIdx + 1).trim();
        } else {
          courseInfo.courseCode = nextVal;
        }
      } else if (/^Course Code$/i.test(key) && nextVal) courseInfo.courseCode = nextVal;
      else if (/^Course Title$/i.test(key) && nextVal) courseInfo.courseTitle = nextVal;
      else if (/^Course Type$/i.test(key) && nextVal) courseInfo.courseType = nextVal;
      else if (/^Semester(\/Year)?$/i.test(key) && nextVal) courseInfo.semester = nextVal;
      else if (/^Subject Part$/i.test(key) && nextVal) courseInfo.subjectPart = nextVal;
      else if (/^Examiner Type$/i.test(key) && nextVal) courseInfo.examinerType = nextVal;
      else if (/^USN$/i.test(key) && nextVal) courseInfo.usn = nextVal;
      else if (/^Examine Method$/i.test(key) && nextVal) courseInfo.examineMethod = nextVal;
      else if (/^No\.\s*of\s*Class(es)?$/i.test(key)) {
        const val = readNumericTotalForLabel(lbl, modalRoot, nextVal);
        if (val !== null) totals.maxClasses = val;
      } else if (/Mid-?Semester\s*Marks?\s*\((Total|Taken)\)/i.test(key)) {
        const val = readNumericTotalForLabel(lbl, modalRoot, nextVal);
        if (val !== null) totals.maxMidSem = val;
      } else if (/Evaluation\s*Marks?(\s*\(Taken\))?$/i.test(key)) {
        const val = readNumericTotalForLabel(lbl, modalRoot, nextVal);
        if (val !== null) totals.maxEvaluation = val;
      } else if (/Exam\s*Total\s*Mark/i.test(key)) {
        const val = readNumericTotalForLabel(lbl, modalRoot, nextVal);
        if (val !== null) totals.maxExamMark = val;
      } else if (/Final\s*Exam\s*Mark\s*P-?A/i.test(key)) {
        const val = readNumericTotalForLabel(lbl, modalRoot, nextVal);
        if (val !== null) totals.maxExamPartA = val;
      } else if (/Final\s*Exam\s*Mark\s*P-?B/i.test(key)) {
        const val = readNumericTotalForLabel(lbl, modalRoot, nextVal);
        if (val !== null) totals.maxExamPartB = val;
      }
    }

    return { courseInfo, totals };
  };
})();
