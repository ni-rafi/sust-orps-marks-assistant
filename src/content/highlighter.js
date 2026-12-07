(() => {
  if (window.__ORPS_MARKS_TOOL_LOADED__) return;
  const ns = (window.__ORPS__ = window.__ORPS__ || {});

  function ensureHighlightStyles() {
    if (document.getElementById("orps-autofill-styles")) return;
    const style = document.createElement("style");
    style.id = "orps-autofill-styles";
    style.textContent = `
      td.orps-check-match {
        background-color: #dcfce7 !important;
        box-shadow: inset 3px 0 0 #16a34a !important;
      }
      td.orps-check-mismatch {
        background-color: #fee2e2 !important;
        box-shadow: inset 3px 0 0 #dc2626 !important;
        font-weight: bold !important;
      }
      tr.orps-row-flash td {
        outline: 2px solid #2563eb !important;
        background-color: #dbeafe !important;
        transition: background-color 0.3s ease;
      }
    `;
    document.head.appendChild(style);
  }

  ns.clearHighlights = function clearHighlights() {
    const highlighted = document.querySelectorAll("td.orps-check-match, td.orps-check-mismatch");
    for (const td of highlighted) {
      td.classList.remove("orps-check-match", "orps-check-mismatch");
      if (td.hasAttribute("data-orps-orig-title")) {
        const orig = td.getAttribute("data-orps-orig-title");
        if (orig === "") {
          td.removeAttribute("title");
        } else {
          td.setAttribute("title", orig);
        }
        td.removeAttribute("data-orps-orig-title");
      }
    }
    const flashed = document.querySelectorAll("tr.orps-row-flash");
    for (const tr of flashed) {
      tr.classList.remove("orps-row-flash");
    }
  };

  ns.applyHighlights = function applyHighlights(highlights) {
    ensureHighlightStyles();
    ns.clearHighlights();

    const found = ns.findVisibleModalGrids();
    if (!found || !Array.isArray(highlights)) {
      return { applied: 0 };
    }

    let applied = 0;
    for (const h of highlights) {
      const match = ns.findLiveRow(found, h.tableId, h.regNo);
      if (!match) continue;
      const td = ns.getCellByIndex(match.rowEl, h.cellIndex);
      if (!td) continue;

      if (!td.hasAttribute("data-orps-orig-title")) {
        td.setAttribute("data-orps-orig-title", td.getAttribute("title") || "");
      }
      td.classList.add(h.status === "match" ? "orps-check-match" : "orps-check-mismatch");
      if (h.tooltip) {
        td.setAttribute("title", h.tooltip);
      }
      applied++;
    }

    return { applied };
  };

  ns.scrollToStudentRow = function scrollToStudentRow(tableId, regNo) {
    ensureHighlightStyles();
    const found = ns.findVisibleModalGrids();
    if (!found) return { found: false };

    const match = ns.findLiveRow(found, tableId, regNo);
    if (!match) return { found: false };

    match.rowEl.scrollIntoView({ behavior: "smooth", block: "center" });
    match.rowEl.classList.add("orps-row-flash");
    setTimeout(() => {
      match.rowEl.classList.remove("orps-row-flash");
    }, 1500);

    return { found: true };
  };
})();
