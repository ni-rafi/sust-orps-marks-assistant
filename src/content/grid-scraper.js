(() => {
  if (window.__ORPS_MARKS_TOOL_LOADED__) return;
  const ns = (window.__ORPS__ = window.__ORPS__ || {});

  function getVisibleDataColumnIndices(gridEl) {
    const ths = Array.from(gridEl.querySelectorAll("div.MDUB table.MKIC tr.MLIC > th"));
    const visible = [];
    ths.forEach((th, idx) => {
      const w = ns.cleanText(th.style.width);
      if (w === "0px" || parseFloat(w) === 0) return;
      visible.push(idx);
    });
    return visible;
  }

  function resolveTabulationColIndices(gridEl, groupHeaders, regColIndex) {
    const tabCols = ns.SCHEMA_DEFS.tabulation.columns;
    const matchedCols = [];
    for (const sec of groupHeaders) {
      if (!sec.text) continue;
      const def = tabCols.find((c) => c.groupRegex.test(sec.text));
      if (def && !matchedCols.some((m) => m.key === def.key)) {
        matchedCols.push(def);
      }
    }

    const visibleIndices = getVisibleDataColumnIndices(gridEl);
    const visibleSet = new Set(visibleIndices);
    const visibleAfterReg = visibleIndices.filter((idx) => idx > regColIndex).sort((a, b) => a - b);

    const firstRow = gridEl.querySelector("div.MDUB table.MKIC tr.MMIC");
    const blueAfterReg = [];
    if (firstRow) {
      Array.from(firstRow.querySelectorAll(":scope > td")).forEach((td, domIdx) => {
        const attrIdx = td.getAttribute("cellindex");
        const idx = attrIdx !== null ? Number(attrIdx) : domIdx;
        if (idx <= regColIndex || !visibleSet.has(idx)) return;
        if (td.querySelector('span[qtitle="Change"], span[style*="color: blue"]')) {
          blueAfterReg.push(idx);
        }
      });
    }

    const colIndices = {};
    const availableColumns = [];

    if (matchedCols.length > 0 && blueAfterReg.length === matchedCols.length) {
      for (let i = 0; i < matchedCols.length; i++) {
        const def = matchedCols[i];
        colIndices[def.key] = blueAfterReg[i];
        availableColumns.push(def.key);
      }
      return { colIndices, availableColumns };
    }

    let cursor = 0;
    for (const def of matchedCols) {
      const span = def.expectedSpan || 4;
      if (cursor + span > visibleAfterReg.length) break;
      const slice = visibleAfterReg.slice(cursor, cursor + span);
      colIndices[def.key] = slice[slice.length - 2];
      availableColumns.push(def.key);
      cursor += span;
    }

    return { colIndices, availableColumns };
  }

  function scrapeGridRows(gridObj, schema) {
    const { gridEl, headerInfo, tableId, tableLabel } = gridObj;
    const regHeader = headerInfo.leafHeaders.find((h) => /reg(istration)?\.?\s*no\.?/i.test(h.text));
    const statusHeader = headerInfo.leafHeaders.find((h) => /^status$/i.test(h.text));
    const regColIndex = regHeader ? regHeader.index : schema.id === "tabulation" ? 2 : null;
    const statusColIndex = statusHeader ? statusHeader.index : null;

    let colIndices = {};
    let availableColumns = [];

    if (schema.id === "tabulation") {
      const resolved = resolveTabulationColIndices(gridEl, headerInfo.groupHeaders, regColIndex);
      colIndices = resolved.colIndices;
      availableColumns = resolved.availableColumns;
    } else {
      for (const colDef of schema.columns) {
        const found = headerInfo.leafHeaders.find((h) => colDef.headerRegex.test(h.text));
        if (found) {
          colIndices[colDef.key] = found.index;
          availableColumns.push(colDef.key);
        }
      }
    }

    const rowEls = Array.from(gridEl.querySelectorAll("div.MDUB table.MKIC tr.MMIC"));
    const students = [];

    rowEls.forEach((tr, rowIndex) => {
      const regCell = ns.getCellByIndex(tr, regColIndex);
      const regNo = ns.extractCellRawValue(regCell);
      if (!/^\d{6,}$/.test(regNo)) return;

      const statusCell = ns.getCellByIndex(tr, statusColIndex);
      const status = ns.extractCellRawValue(statusCell);

      const values = {};
      for (const colKey of availableColumns) {
        const cell = ns.getCellByIndex(tr, colIndices[colKey]);
        values[colKey] = ns.extractCellRawValue(cell);
      }

      students.push({
        regNo,
        tableId,
        tableLabel,
        rowIndex,
        status,
        values,
        cellIndices: { ...colIndices }
      });
    });

    const pagination = ns.scrapePagination(gridEl);
    return {
      tableInfo: {
        tableId,
        label: tableLabel,
        studentCount: students.length,
        pagination
      },
      availableColumns,
      students
    };
  }

  ns.getPageContext = function getPageContext() {
    const found = ns.findVisibleModalGrids();
    if (!found) {
      return {
        detected: false,
        modalType: null,
        courseInfo: {},
        totals: {},
        tables: [],
        availableColumns: [],
        pagination: { hasMultiplePages: false },
        students: [],
        scrapedAt: Date.now()
      };
    }

    const schema = ns.SCHEMA_DEFS[found.modalType];
    const { courseInfo, totals } = ns.scrapeModalMetadata(found.modalRoot);
    const tables = [];
    const students = [];
    let availableColumns = [];
    let hasMultiplePages = false;

    for (const gridObj of found.grids) {
      const scraped = scrapeGridRows(gridObj, schema);
      tables.push(scraped.tableInfo);
      if (availableColumns.length === 0 && scraped.availableColumns.length > 0) {
        availableColumns = scraped.availableColumns;
      }
      if (scraped.tableInfo.pagination.totalPages > 1) {
        hasMultiplePages = true;
      }
      students.push(...scraped.students);
    }

    return {
      detected: true,
      modalType: found.modalType,
      courseInfo,
      totals,
      tables,
      availableColumns,
      pagination: { hasMultiplePages },
      students,
      scrapedAt: Date.now()
    };
  };

  ns.findLiveRow = function findLiveRow(foundModal, tableId, regNo) {
    if (!foundModal) return null;
    const gridObj =
      foundModal.grids.find((g) => g.tableId === tableId) || foundModal.grids[0];
    if (!gridObj) return null;

    const regHeader = gridObj.headerInfo.leafHeaders.find((h) =>
      /reg(istration)?\.?\s*no\.?/i.test(h.text)
    );
    const regColIndex = regHeader ? regHeader.index : foundModal.modalType === "tabulation" ? 2 : null;
    if (regColIndex === null) return null;

    const rows = Array.from(gridObj.gridEl.querySelectorAll("div.MDUB table.MKIC tr.MMIC"));
    for (const tr of rows) {
      const regCell = ns.getCellByIndex(tr, regColIndex);
      if (ns.extractCellRawValue(regCell) === regNo) {
        return { gridObj, rowEl: tr };
      }
    }
    return null;
  };
})();
