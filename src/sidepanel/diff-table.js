import { cleanRawMarksText } from "../core/parser.js";
import { scrollToStudentOnPage } from "./tab-bridge.js";

export function updateLineCount(textarea, countEl) {
  const lines = textarea.value
    .split(/\r?\n/)
    .filter((l) => l.trim() !== "").length;
  countEl.textContent = `${lines} line${lines === 1 ? "" : "s"}`;
}

export function renderStatPills(containerEl, pills) {
  containerEl.innerHTML = "";
  for (const p of pills) {
    const div = document.createElement("div");
    div.className = `stat-pill ${p.cls || ""}`;
    const span = document.createElement("span");
    span.textContent = p.label;
    const strong = document.createElement("strong");
    strong.textContent = String(p.val);
    div.appendChild(span);
    div.appendChild(strong);
    containerEl.appendChild(div);
  }
}

export function renderClickableStudentIssueList(listEl, items, formatText) {
  listEl.innerHTML = "";
  for (const item of items) {
    const li = document.createElement("li");
    li.textContent = formatText(item);
    if (item.tableId && item.regNo) {
      li.className = "issue-clickable";
      li.title = "Click to scroll to this student on ORPS";
      li.addEventListener("click", () => scrollToStudentOnPage(item.tableId, item.regNo));
    }
    listEl.appendChild(li);
  }
}

export function populateDiffTable(
  headEl,
  bodyEl,
  report,
  rowPredicate,
  emptyMessage = "No rows match this filter."
) {
  headEl.innerHTML = "";
  const thReg = document.createElement("th");
  thReg.textContent = "Reg No";
  headEl.appendChild(thReg);

  for (const col of report.columns) {
    const th = document.createElement("th");
    th.textContent = col.shortLabel;
    headEl.appendChild(th);
  }

  const filteredRows = report.rows.filter(rowPredicate);

  bodyEl.innerHTML = "";
  if (filteredRows.length === 0) {
    const tr = document.createElement("tr");
    const td = document.createElement("td");
    td.colSpan = report.columns.length + 1;
    td.className = "muted-note";
    td.textContent = emptyMessage;
    tr.appendChild(td);
    bodyEl.appendChild(tr);
    return;
  }

  for (const row of filteredRows) {
    const tr = document.createElement("tr");
    const onPage = row.status !== "extra_in_excel";
    if (onPage) {
      tr.className = "diff-row-clickable";
      tr.title = "Click to scroll to this student on ORPS";
      tr.addEventListener("click", () => scrollToStudentOnPage(row.tableId, row.regNo));
    }

    const tdReg = document.createElement("td");
    tdReg.textContent = row.regNo;
    if (row.tableId === "previous") {
      const prevTag = document.createElement("span");
      prevTag.className = "tag-prev";
      prevTag.textContent = "PREV";
      tdReg.appendChild(prevTag);
    }
    tr.appendChild(tdReg);

    if (row.status === "missing_in_excel") {
      const td = document.createElement("td");
      td.colSpan = report.columns.length;
      td.innerHTML = `<span class="cell-badge cell-skipped">Missing in Excel</span>`;
      tr.appendChild(td);
    } else if (row.status === "extra_in_excel") {
      const td = document.createElement("td");
      td.colSpan = report.columns.length;
      td.innerHTML = `<span class="cell-badge cell-mismatch">Not in ORPS table (line ${row.lineNumber})</span>`;
      tr.appendChild(td);
    } else {
      for (const col of report.columns) {
        const td = document.createElement("td");
        const cell = row.cells[col.key];
        const badge = document.createElement("span");
        if (!cell || cell.status === "skipped") {
          badge.className = "cell-badge cell-skipped";
          badge.textContent = "—";
        } else if (cell.status === "match") {
          badge.className = "cell-badge cell-match";
          badge.textContent = `✓ ${cell.excel}`;
        } else {
          badge.className = "cell-badge cell-mismatch";
          const pageTxt = cell.page === "" ? "blank" : cell.page;
          badge.textContent = `${cell.excel} ≠ ${pageTxt}`;
        }
        td.appendChild(badge);
        tr.appendChild(td);
      }
    }

    bodyEl.appendChild(tr);
  }
}

export function formatCleanNotice(result, noticeEl) {
  noticeEl.classList.remove("hidden");
  if (result.suspiciousRows > 0) {
    noticeEl.className = "clean-badge clean-badge-warn";
    noticeEl.textContent = `Cleaned: ${result.keptRows} kept, ${result.suspiciousRows} wrong-length Reg No kept, ${result.totalRemoved} junk removed`;
  } else if (result.totalRemoved > 0 || result.changed) {
    noticeEl.className = "clean-badge";
    noticeEl.textContent = `Cleaned: ${result.keptRows} rows kept, ${result.totalRemoved} junk/blank lines removed`;
  } else {
    noticeEl.className = "clean-badge";
    noticeEl.textContent = `Already clean (${result.keptRows} rows)`;
  }
}

export function applyCleanupToTextarea(textarea, countEl, noticeEl, onAfterUpdate) {
  const result = cleanRawMarksText(textarea.value);
  textarea.value = result.cleanedText;
  updateLineCount(textarea, countEl);
  formatCleanNotice(result, noticeEl);
  if (typeof onAfterUpdate === "function") {
    onAfterUpdate();
  }
}

export function handleSmartPaste(event, textarea, countEl, noticeEl, onAfterUpdate) {
  const pasted = event.clipboardData?.getData("text");
  if (!pasted) return;

  const start = textarea.selectionStart ?? textarea.value.length;
  const end = textarea.selectionEnd ?? textarea.value.length;
  const before = textarea.value.slice(0, start);
  const after = textarea.value.slice(end);
  const sepBefore = before && !before.endsWith("\n") && !pasted.startsWith("\n") ? "\n" : "";
  const sepAfter = after && !pasted.endsWith("\n") && !after.startsWith("\n") ? "\n" : "";
  const combined = `${before}${sepBefore}${pasted}${sepAfter}${after}`;

  const result = cleanRawMarksText(combined);
  if (result.totalRemoved > 0 || result.changed) {
    event.preventDefault();
    textarea.value = result.cleanedText;
    updateLineCount(textarea, countEl);
    formatCleanNotice(result, noticeEl);
    if (typeof onAfterUpdate === "function") {
      onAfterUpdate();
    }
  }
}
