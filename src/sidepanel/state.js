export const CONTENT_SCRIPT_FILES = [
  "src/content/dom-utils.js",
  "src/content/metadata-scraper.js",
  "src/content/grid-scraper.js",
  "src/content/highlighter.js",
  "src/content/editor-driver.js",
  "src/content/fill-runner.js",
  "src/content/main.js"
];

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export function createCheckBucket() {
  return { text: "", enabledCols: [], report: null, filter: "all" };
}

export function createDefaultTabulationSubTabs() {
  return {
    classMarks: createCheckBucket(),
    examiner1: createCheckBucket(),
    examiner2: createCheckBucket(),
    examiner3: createCheckBucket()
  };
}

export function createContextState() {
  return {
    mode: "fill",
    tableFilter: "all",
    fillText: "",
    fillEnabledCols: [],
    overwriteExisting: false,
    autoRetry: true,
    speed: "normal",
    activeSubTabId: "classMarks",
    standardCheck: createCheckBucket(),
    tabulationSubTabs: createDefaultTabulationSubTabs()
  };
}

export const state = {
  boundTabId: null,
  activeContextKey: null,
  contextBuckets: {},
  pageContext: null,
  tableFilter: "all",
  mode: "fill",
  fillEnabledCols: [],
  checkEnabledCols: [],
  lastValidation: null,
  lastCheckReport: null,
  checkFilter: "all",
  isFilling: false,
  stopFillRequested: false,
  fillSession: null,
  isTabulationUI: false,
  activeSubTabId: "classMarks",
  standardCheck: createCheckBucket(),
  tabulationSubTabs: createDefaultTabulationSubTabs()
};

export const els = {
  modalBadge: document.getElementById("modalBadge"),
  refreshContextBtn: document.getElementById("refreshContextBtn"),
  contextEmpty: document.getElementById("contextEmpty"),
  contextDetails: document.getElementById("contextDetails"),
  contextError: document.getElementById("contextError"),
  courseCodeLabel: document.getElementById("courseCodeLabel"),
  courseTitleLabel: document.getElementById("courseTitleLabel"),
  courseSubMeta: document.getElementById("courseSubMeta"),
  totalsChips: document.getElementById("totalsChips"),
  tableFilterSelect: document.getElementById("tableFilterSelect"),
  contextTimestamp: document.getElementById("contextTimestamp"),
  paginationWarning: document.getElementById("paginationWarning"),

  tabFillBtn: document.getElementById("tabFillBtn"),
  tabCheckBtn: document.getElementById("tabCheckBtn"),
  fillPanel: document.getElementById("fillPanel"),
  checkPanel: document.getElementById("checkPanel"),

  fillColumnsGroup: document.getElementById("fillColumnsGroup"),
  fillColumnHint: document.getElementById("fillColumnHint"),
  fillTextarea: document.getElementById("fillTextarea"),
  fillCleanBtn: document.getElementById("fillCleanBtn"),
  fillClearBtn: document.getElementById("fillClearBtn"),
  fillLineCount: document.getElementById("fillLineCount"),
  fillCleanNotice: document.getElementById("fillCleanNotice"),
  fillStaleNotice: document.getElementById("fillStaleNotice"),
  overwriteCheckbox: document.getElementById("overwriteCheckbox"),
  autoRetryCheckbox: document.getElementById("autoRetryCheckbox"),
  speedSelect: document.getElementById("speedSelect"),
  validateBtn: document.getElementById("validateBtn"),
  startFillBtn: document.getElementById("startFillBtn"),
  stopFillBtn: document.getElementById("stopFillBtn"),
  validationReport: document.getElementById("validationReport"),
  validationBanner: document.getElementById("validationBanner"),
  validationStats: document.getElementById("validationStats"),
  validationErrorsWrap: document.getElementById("validationErrorsWrap"),
  validationErrorsList: document.getElementById("validationErrorsList"),
  validationWarningsWrap: document.getElementById("validationWarningsWrap"),
  validationWarningsList: document.getElementById("validationWarningsList"),
  fillProgressSection: document.getElementById("fillProgressSection"),
  fillPhaseTitle: document.getElementById("fillPhaseTitle"),
  fillProgressText: document.getElementById("fillProgressText"),
  fillProgressBar: document.getElementById("fillProgressBar"),
  fillKeepActiveHint: document.getElementById("fillKeepActiveHint"),
  fillResultSummary: document.getElementById("fillResultSummary"),
  fillVerifySection: document.getElementById("fillVerifySection"),
  fillVerifyPills: document.getElementById("fillVerifyPills"),
  fillVerifyActions: document.getElementById("fillVerifyActions"),
  retryMismatchesBtn: document.getElementById("retryMismatchesBtn"),
  fillClearHighlightsBtn: document.getElementById("fillClearHighlightsBtn"),
  fillUnexpectedWrap: document.getElementById("fillUnexpectedWrap"),
  fillUnexpectedList: document.getElementById("fillUnexpectedList"),
  fillSkippedDiffsWrap: document.getElementById("fillSkippedDiffsWrap"),
  fillSkippedDiffsList: document.getElementById("fillSkippedDiffsList"),
  fillMismatchTableWrap: document.getElementById("fillMismatchTableWrap"),
  fillDiffTableHead: document.getElementById("fillDiffTableHead"),
  fillDiffTableBody: document.getElementById("fillDiffTableBody"),
  fillLogDetails: document.getElementById("fillLogDetails"),
  fillLogList: document.getElementById("fillLogList"),

  checkColumnsGroup: document.getElementById("checkColumnsGroup"),
  checkColumnHint: document.getElementById("checkColumnHint"),
  tabulationSubTabs: document.getElementById("tabulationSubTabs"),
  checkTextarea: document.getElementById("checkTextarea"),
  checkCleanBtn: document.getElementById("checkCleanBtn"),
  checkClearBtn: document.getElementById("checkClearBtn"),
  checkLineCount: document.getElementById("checkLineCount"),
  checkCleanNotice: document.getElementById("checkCleanNotice"),
  highlightToggleCheckbox: document.getElementById("highlightToggleCheckbox"),
  runCheckBtn: document.getElementById("runCheckBtn"),
  clearHighlightsBtn: document.getElementById("clearHighlightsBtn"),
  checkResultsSection: document.getElementById("checkResultsSection"),
  checkBanner: document.getElementById("checkBanner"),
  checkSummaryPills: document.getElementById("checkSummaryPills"),
  checkBlockErrorsWrap: document.getElementById("checkBlockErrorsWrap"),
  checkBlockErrorsList: document.getElementById("checkBlockErrorsList"),
  checkParseIssues: document.getElementById("checkParseIssues"),
  checkParseIssuesList: document.getElementById("checkParseIssuesList"),
  checkDetailsWrap: document.getElementById("checkDetailsWrap"),
  filterBtns: Array.from(document.querySelectorAll(".filter-btn")),
  diffTableHead: document.getElementById("diffTableHead"),
  diffTableBody: document.getElementById("diffTableBody")
};

export const DEFAULT_CHECK_PLACEHOLDER = els.checkTextarea.placeholder;
