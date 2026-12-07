(() => {
  if (window.__ORPS_MARKS_TOOL_LOADED__) {
    return;
  }
  window.__ORPS_MARKS_TOOL_LOADED__ = true;

  const ns = (window.__ORPS__ = window.__ORPS__ || {});

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (!message || typeof message.type !== "string") return false;

    switch (message.type) {
      case "GET_PAGE_CONTEXT": {
        sendResponse({
          ok: true,
          context: ns.getPageContext(),
          isFillRunning: ns.isFillRunning()
        });
        return false;
      }
      case "APPLY_HIGHLIGHTS": {
        const res = ns.applyHighlights(message.highlights || []);
        sendResponse({ ok: true, ...res });
        return false;
      }
      case "CLEAR_HIGHLIGHTS": {
        ns.clearHighlights();
        sendResponse({ ok: true });
        return false;
      }
      case "SCROLL_TO_ROW": {
        const res = ns.scrollToStudentRow(message.tableId, message.regNo);
        sendResponse({ ok: true, ...res });
        return false;
      }
      case "START_FILL": {
        if (ns.isFillRunning()) {
          sendResponse({ ok: false, error: "Fill engine is already running." });
          return false;
        }
        const plan = Array.isArray(message.fillPlan) ? message.fillPlan : [];
        if (plan.length === 0) {
          sendResponse({ ok: false, error: "Empty fill plan." });
          return false;
        }
        ns.executeFillPlan(plan, message.speed || "normal", {
          passNumber: message.passNumber || 1,
          maxPasses: message.maxPasses || 1,
          forceCleanBlur: Boolean(message.forceCleanBlur)
        });
        sendResponse({ ok: true, started: true, total: plan.length });
        return false;
      }
      case "STOP_FILL": {
        ns.stopFill();
        sendResponse({ ok: true, stopping: true });
        return false;
      }
      default:
        return false;
    }
  });
})();
