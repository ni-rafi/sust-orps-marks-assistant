const ORIGINS_STORAGE_KEY = "openPanelOrigins";
const livePanelPorts = new Map();
const panelOrigins = new Map();

function getOriginSafe(url) {
  if (!url) return "";
  try {
    return new URL(url).origin;
  } catch {
    return "";
  }
}

function persistPanelOrigins() {
  if (!chrome?.storage?.session) return;
  const obj = Object.fromEntries(panelOrigins.entries());
  chrome.storage.session.set({ [ORIGINS_STORAGE_KEY]: obj }).catch(() => {});
}

async function hydratePanelOrigins() {
  if (!chrome?.storage?.session) return;
  try {
    const res = await chrome.storage.session.get(ORIGINS_STORAGE_KEY);
    const saved = res?.[ORIGINS_STORAGE_KEY];
    if (saved && typeof saved === "object") {
      for (const [k, origin] of Object.entries(saved)) {
        const tabId = Number(k);
        if (Number.isInteger(tabId) && typeof origin === "string") {
          panelOrigins.set(tabId, origin);
        }
      }
    }
  } catch {
    // ignore storage errors on startup
  }
}

function configureTabScopedSidePanel() {
  if (!chrome?.sidePanel) return;
  if (chrome.sidePanel.setPanelBehavior) {
    chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: false }).catch((err) => {
      console.warn("[ORPS Background] Failed to set sidePanel behavior:", err);
    });
  }
  if (chrome.sidePanel.setOptions) {
    chrome.sidePanel.setOptions({ enabled: false }).catch((err) => {
      console.warn("[ORPS Background] Failed to disable global sidePanel:", err);
    });
  }
}

configureTabScopedSidePanel();
hydratePanelOrigins();

chrome.runtime.onInstalled.addListener(() => {
  configureTabScopedSidePanel();
});

chrome.runtime.onStartup.addListener(() => {
  configureTabScopedSidePanel();
  hydratePanelOrigins();
});

chrome.runtime.onConnect.addListener((port) => {
  if (!port?.name?.startsWith("sidepanel:")) return;
  const tabId = Number(port.name.slice("sidepanel:".length));
  if (!Number.isInteger(tabId)) return;

  livePanelPorts.set(tabId, port);
  port.onDisconnect.addListener(() => {
    if (livePanelPorts.get(tabId) === port) {
      livePanelPorts.delete(tabId);
    }
  });
});

chrome.action.onClicked.addListener((tab) => {
  if (!tab?.id || !chrome?.sidePanel) return;
  const tabId = tab.id;

  if (livePanelPorts.has(tabId)) {
    chrome.sidePanel.setOptions({ tabId, enabled: false }).catch(() => {});
    panelOrigins.delete(tabId);
    persistPanelOrigins();
    return;
  }

  // Must invoke setOptions & open synchronously to preserve the user gesture
  chrome.sidePanel.setOptions({
    tabId,
    path: `sidepanel.html?tabId=${tabId}`,
    enabled: true
  }).catch(() => {});

  chrome.sidePanel.open({ tabId }).catch((err) => {
    console.warn("[ORPS Background] Failed to open tab sidePanel:", err);
  });

  const origin = getOriginSafe(tab.url);
  if (origin) {
    panelOrigins.set(tabId, origin);
    persistPanelOrigins();
  }
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (!panelOrigins.has(tabId) || changeInfo.status !== "loading") return;

  const savedOrigin = panelOrigins.get(tabId);
  const nextOrigin = getOriginSafe(tab?.url);

  if (savedOrigin && nextOrigin !== savedOrigin) {
    chrome.sidePanel?.setOptions({ tabId, enabled: false }).catch(() => {});
    panelOrigins.delete(tabId);
    persistPanelOrigins();
    chrome.storage?.session?.remove(`tabState:${tabId}`).catch(() => {});
  }
});

chrome.tabs.onRemoved.addListener((tabId) => {
  livePanelPorts.delete(tabId);
  if (panelOrigins.delete(tabId)) {
    persistPanelOrigins();
  }
  chrome.storage?.session?.remove(`tabState:${tabId}`).catch(() => {});
});
