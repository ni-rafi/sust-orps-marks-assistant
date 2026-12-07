(() => {
  if (window.__ORPS_MARKS_TOOL_LOADED__) return;
  const ns = (window.__ORPS__ = window.__ORPS__ || {});

  ns.SPEED_PRESETS = {
    fast: { openWaitMs: 100, commitTimeoutMs: 1200, pollIntervalMs: 80 },
    normal: { openWaitMs: 180, commitTimeoutMs: 2000, pollIntervalMs: 80 },
    safe: { openWaitMs: 280, commitTimeoutMs: 3000, pollIntervalMs: 100 }
  };

  ns.sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  function isExcludedControlInput(inp) {
    if (!inp) return true;
    if (inp.disabled || inp.readOnly || inp.type === "hidden") return true;
    if (inp.classList.contains("MFK")) return true;
    if (inp.closest("fieldset")) return true;
    if (inp.closest(".MFAC")) return true;
    return false;
  }

  function rectDistanceScore(rectA, rectB) {
    const cxA = rectA.left + rectA.width / 2;
    const cyA = rectA.top + rectA.height / 2;
    const cxB = rectB.left + rectB.width / 2;
    const cyB = rectB.top + rectB.height / 2;
    return Math.hypot(cxA - cxB, cyA - cyB);
  }

  ns.findEditorOverlappingCell = function findEditorOverlappingCell(cell) {
    if (!cell) return null;
    const cellRect = cell.getBoundingClientRect();
    const candidates = Array.from(
      document.querySelectorAll('input[type="text"], input:not([type]), textarea')
    ).filter((inp) => !isExcludedControlInput(inp) && ns.isElementVisible(inp) && inp.offsetWidth >= 20);

    let closest = null;
    let bestDist = Infinity;
    for (const inp of candidates) {
      const inpRect = inp.getBoundingClientRect();
      const cx = inpRect.left + inpRect.width / 2;
      const cy = inpRect.top + inpRect.height / 2;
      const centerInside =
        cx >= cellRect.left - 6 &&
        cx <= cellRect.right + 6 &&
        cy >= cellRect.top - 6 &&
        cy <= cellRect.bottom + 6;
      if (centerInside) {
        const dist = rectDistanceScore(inpRect, cellRect);
        if (dist < bestDist) {
          bestDist = dist;
          closest = inp;
        }
      }
    }
    return closest;
  };

  ns.findActiveGridEditor = async function findActiveGridEditor(cell, maxAttempts = 15, intervalMs = 100) {
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      const overlapping = ns.findEditorOverlappingCell(cell);
      if (overlapping) return overlapping;
      await ns.sleep(intervalMs);
    }
    return null;
  };

  ns.triggerClickSequence = function triggerClickSequence(el, includeDoubleClick = false) {
    const opts = { bubbles: true, cancelable: true, view: window };
    el.dispatchEvent(new MouseEvent("mousedown", opts));
    el.dispatchEvent(new MouseEvent("mouseup", opts));
    el.click();
    if (includeDoubleClick) {
      el.dispatchEvent(new MouseEvent("dblclick", opts));
    }
  };

  function setNativeInputValue(input, value) {
    const proto =
      input.tagName === "TEXTAREA"
        ? window.HTMLTextAreaElement.prototype
        : window.HTMLInputElement.prototype;
    const descriptor = Object.getOwnPropertyDescriptor(proto, "value");
    if (descriptor && descriptor.set) {
      descriptor.set.call(input, value);
    } else {
      input.value = value;
    }
  }

  function dispatchKeyEvent(target, type, { key, code, keyCode }) {
    if (!target) return;
    const evt = new KeyboardEvent(type, {
      key,
      code,
      keyCode,
      which: keyCode,
      bubbles: true,
      cancelable: true
    });
    try {
      if (evt.keyCode !== keyCode) {
        Object.defineProperty(evt, "keyCode", { get: () => keyCode });
      }
      if (evt.which !== keyCode) {
        Object.defineProperty(evt, "which", { get: () => keyCode });
      }
    } catch (_) {
      // ignore if non-configurable
    }
    target.dispatchEvent(evt);
  }

  ns.getRegColIndexForGrid = function getRegColIndexForGrid(gridObj, modalType) {
    if (!gridObj?.headerInfo?.leafHeaders) return null;
    const regHeader = gridObj.headerInfo.leafHeaders.find((h) =>
      /reg(istration)?\.?\s*no\.?/i.test(h.text)
    );
    return regHeader ? regHeader.index : modalType === "tabulation" ? 2 : null;
  };

  function isInputOverRegNoCell(inp) {
    if (!inp || typeof ns.findVisibleModalGrids !== "function") return false;
    const found = ns.findVisibleModalGrids();
    if (!found) return false;
    const inpRect = inp.getBoundingClientRect();
    const cx = inpRect.left + inpRect.width / 2;
    const cy = inpRect.top + inpRect.height / 2;

    for (const gridObj of found.grids) {
      const regColIndex = ns.getRegColIndexForGrid(gridObj, found.modalType);
      if (regColIndex === null) continue;
      const rows = gridObj.gridEl.querySelectorAll("div.MDUB table.MKIC tr.MMIC");
      for (const tr of rows) {
        const regCell = ns.getCellByIndex(tr, regColIndex);
        if (!regCell) continue;
        const r = regCell.getBoundingClientRect();
        if (cx >= r.left - 6 && cx <= r.right + 6 && cy >= r.top - 6 && cy <= r.bottom + 6) {
          return true;
        }
      }
    }
    return false;
  }

  ns.blurStrayGridEditor = function blurStrayGridEditor(modalRoot, forceNeutralClick = false) {
    const scope = modalRoot || document;
    const candidates = Array.from(
      scope.querySelectorAll('input[type="text"], input:not([type]), textarea')
    ).filter(
      (inp) =>
        !isExcludedControlInput(inp) &&
        ns.isElementVisible(inp) &&
        inp.offsetWidth >= 20 &&
        !isInputOverRegNoCell(inp)
    );

    for (const inp of candidates) {
      inp.dispatchEvent(new FocusEvent("blur", { bubbles: false, cancelable: false }));
      inp.dispatchEvent(new FocusEvent("focusout", { bubbles: true, cancelable: false }));
      inp.blur();
    }

    if (candidates.length > 0 || forceNeutralClick) {
      const neutralTarget = scope.querySelector("fieldset.MJSB legend, div.MBIJ, div.MJHJ");
      if (neutralTarget) {
        ns.triggerClickSequence(neutralTarget, false);
      }
    }
    return candidates.length;
  };

  ns.commitEditorValue = async function commitEditorValue(input, targetValue, options = {}) {
    await ns.sleep(160);

    input.focus();
    input.dispatchEvent(new FocusEvent("focus", { bubbles: false }));
    input.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
    if (typeof input.select === "function") {
      input.select();
    }
    await ns.sleep(40);

    let inserted = false;
    try {
      inserted = document.execCommand("insertText", false, targetValue);
    } catch (_) {
      inserted = false;
    }

    if (!inserted || input.value !== targetValue) {
      setNativeInputValue(input, targetValue);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    }
    dispatchKeyEvent(input, "keyup", { key: "0", code: "Digit0", keyCode: 48 });
    input.dispatchEvent(new Event("change", { bubbles: true }));

    await ns.sleep(50);

    const commitKey = options.commitKey === "Enter" ? "Enter" : "Tab";
    if (commitKey === "Enter") {
      dispatchKeyEvent(input, "keydown", { key: "Enter", code: "Enter", keyCode: 13 });
      dispatchKeyEvent(input, "keypress", { key: "Enter", code: "Enter", keyCode: 13 });
      dispatchKeyEvent(input, "keyup", { key: "Enter", code: "Enter", keyCode: 13 });
      await ns.sleep(40);
      if (document.contains(input) && ns.isElementVisible(input)) {
        input.dispatchEvent(new FocusEvent("blur", { bubbles: false, cancelable: false }));
        input.dispatchEvent(new FocusEvent("focusout", { bubbles: true, cancelable: false }));
        input.blur();
      }
    } else {
      dispatchKeyEvent(input, "keydown", { key: "Tab", code: "Tab", keyCode: 9 });
      dispatchKeyEvent(input, "keypress", { key: "Tab", code: "Tab", keyCode: 9 });
      dispatchKeyEvent(input, "keyup", { key: "Tab", code: "Tab", keyCode: 9 });

      input.dispatchEvent(new FocusEvent("blur", { bubbles: false, cancelable: false }));
      input.dispatchEvent(new FocusEvent("focusout", { bubbles: true, cancelable: false }));
      input.blur();
    }
  };
})();
