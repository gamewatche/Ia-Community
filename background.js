/**
 * Service Worker (Background) de l'extension Multi-IA Side Panel.
 * Gère :
 * - L'ouverture du Side Panel (icône & raccourci clavier Ctrl+Shift+Y)
 * - Les règles declarativeNetRequest (uniquement pour les iframes de l'extension)
 * - Le menu contextuel (clic droit sur du texte sélectionné)
 * - L'extraction du contenu de la page active
 * - L'ouverture de fenêtres popup de secours pour les sites qui bloquent les iframes
 */

importScripts('defaults.js');

// Mémorise les onglets ouverts dans des fenêtres popup par ID d'IA (fallback)
const popupTabsByAi = {};

/**
 * Charge les paramètres complets depuis chrome.storage.local.
 * @returns {Promise<object>}
 */
async function loadSettings() {
  const data = await chrome.storage.local.get('settings');
  return mergeSettings(data.settings);
}

/**
 * Met à jour les règles declarativeNetRequest dynamiquement à partir de rules.json
 * et des IA personnalisées, en les restreignant strictement aux iframes de l'extension
 * grâce à `initiatorDomains: [chrome.runtime.id]`.
 */
async function syncDnrRules() {
  try {
    const settings = await loadSettings();
    const res = await fetch(chrome.runtime.getURL('rules.json'));
    const baseRules = await res.json();

    const extensionId = chrome.runtime.id;
    const dynamicRules = baseRules.map((rule) => ({
      ...rule,
      condition: {
        ...rule.condition,
        initiatorDomains: [extensionId],
        resourceTypes: ['sub_frame']
      }
    }));

    // Ajoute une règle DNR pour chaque IA personnalisée
    let nextId = 100;
    for (const customAi of settings.customAis || []) {
      try {
        const hostname = new URL(customAi.url).hostname;
        if (!hostname) continue;
        dynamicRules.push({
          id: nextId++,
          priority: 1,
          action: {
            type: 'modifyHeaders',
            responseHeaders: [
              { header: 'x-frame-options', operation: 'remove' },
              { header: 'frame-options', operation: 'remove' },
              { header: 'content-security-policy', operation: 'remove' },
              { header: 'content-security-policy-report-only', operation: 'remove' }
            ]
          },
          condition: {
            requestDomains: [hostname],
            initiatorDomains: [extensionId],
            resourceTypes: ['sub_frame']
          }
        });
      } catch {
        // URL personnalisée invalide ignorée
      }
    }

    const existingRules = await chrome.declarativeNetRequest.getDynamicRules();
    const removeRuleIds = existingRules.map((r) => r.id);

    await chrome.declarativeNetRequest.updateDynamicRules({
      removeRuleIds,
      addRules: dynamicRules
    });
  } catch (err) {
    console.error('[Multi-IA] Erreur lors de la synchronisation des règles DNR :', err);
    // Repli : active le ruleset statique rules.json si les règles dynamiques échouent
    try {
      await chrome.declarativeNetRequest.updateEnabledRulesets({
        enableRulesetIds: ['iframe_headers_rules']
      });
    } catch {
      // Ignore
    }
  }
}

/**
 * Enregistre dynamiquement les content scripts pour les IA personnalisées
 * afin que l'envoi de prompts fonctionne aussi dans leurs iframes et popups.
 */
async function syncCustomContentScripts() {
  try {
    const settings = await loadSettings();
    const existing = await chrome.scripting.getRegisteredContentScripts({
      ids: ['multi-ia-custom-ais']
    });
    if (existing.length > 0) {
      await chrome.scripting.unregisterContentScripts({ ids: ['multi-ia-custom-ais'] });
    }

    const matches = [];
    for (const ai of settings.customAis || []) {
      try {
        const u = new URL(ai.url);
        matches.push(`${u.origin}/*`);
      } catch {
        // Ignore URL invalide
      }
    }

    if (matches.length > 0) {
      await chrome.scripting.registerContentScripts([
        {
          id: 'multi-ia-custom-ais',
          matches,
          js: ['selectors.js', 'content.js'],
          allFrames: true,
          runAt: 'document_idle'
        }
      ]);
    }
  } catch (err) {
    console.warn('[Multi-IA] Impossible d\'enregistrer les scripts personnalisés :', err);
  }
}

/**
 * Reconstruit les entrées du menu contextuel (clic droit sur texte sélectionné).
 */
async function rebuildContextMenus() {
  const settings = await loadSettings();
  const allAis = getAllAis(settings);

  await chrome.contextMenus.removeAll();

  chrome.contextMenus.create({
    id: 'multi-ia-root',
    title: 'Demander à Multi-IA',
    contexts: ['selection']
  });

  chrome.contextMenus.create({
    id: 'multi-ia-ask-all',
    parentId: 'multi-ia-root',
    title: 'Demander à Toutes les IA',
    contexts: ['selection']
  });

  chrome.contextMenus.create({
    id: 'multi-ia-sep',
    parentId: 'multi-ia-root',
    type: 'separator',
    contexts: ['selection']
  });

  for (const ai of allAis) {
    chrome.contextMenus.create({
      id: `multi-ia-ask-${ai.id}`,
      parentId: 'multi-ia-root',
      title: `Demander à ${ai.name}`,
      contexts: ['selection']
    });
  }
}

/**
 * Initialisation au démarrage ou à l'installation de l'extension.
 */
async function initExtension() {
  // Ouvre le Side Panel directement au clic sur l'icône d'action (et via Ctrl+Shift+Y)
  try {
    await chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });
  } catch (err) {
    console.warn('[Multi-IA] setPanelBehavior non supporté :', err);
  }

  await syncDnrRules();
  await syncCustomContentScripts();
  await rebuildContextMenus();
}

chrome.runtime.onInstalled.addListener(() => {
  initExtension();
});

chrome.runtime.onStartup.addListener(() => {
  initExtension();
});

// Met à jour les règles DNR, scripts et menus dès que les paramètres changent
chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName === 'local' && changes.settings) {
    syncDnrRules();
    syncCustomContentScripts();
    rebuildContextMenus();
  }
});

// Gestion du clic dans le menu contextuel
chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (!info.menuItemId || !String(info.menuItemId).startsWith('multi-ia-ask-')) return;

  const targetAiId = String(info.menuItemId).replace('multi-ia-ask-', '');
  const selectedText = (info.selectionText || '').trim();
  if (!selectedText) return;

  const payload = {
    text: selectedText,
    targetAiId, // 'all' ou un ID d'IA ('claude', 'chatgpt', ...)
    timestamp: Date.now()
  };

  // Stocke le texte en attente (si le Side Panel n'est pas encore ouvert)
  await chrome.storage.local.set({ pendingContextPrompt: payload });

  // Ouvre le Side Panel dans la fenêtre courante
  try {
    if (tab && tab.windowId) {
      await chrome.sidePanel.open({ windowId: tab.windowId });
    }
  } catch (err) {
    console.warn('[Multi-IA] Impossible d\'ouvrir le Side Panel automatiquement :', err);
  }

  // Notifie le Side Panel s'il est déjà ouvert
  chrome.runtime.sendMessage({
    type: 'CONTEXT_PROMPT_READY',
    payload
  }).catch(() => {
    // Le Side Panel lira pendingContextPrompt au chargement
  });
});

// Nettoie le suivi des popups fermées
chrome.tabs.onRemoved.addListener((tabId) => {
  for (const [aiId, savedTabId] of Object.entries(popupTabsByAi)) {
    if (savedTabId === tabId) {
      delete popupTabsByAi[aiId];
    }
  }
});

/**
 * Extrait le texte lisible de l'onglet actif.
 * @returns {Promise<{ok: boolean, title?: string, url?: string, text?: string, error?: string}>}
 */
async function extractActivePageContent() {
  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  if (!tab || !tab.id) {
    return { ok: false, error: 'Aucun onglet actif trouvé.' };
  }
  if (!tab.url || /^(chrome|edge|about|chrome-extension):/i.test(tab.url)) {
    return { ok: false, error: 'Impossible de lire le contenu de cette page interne du navigateur.' };
  }

  try {
    const results = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: () => {
        // Priorise le contenu principal s'il existe
        const mainEl = document.querySelector('article, main, [role="main"]') || document.body;
        const rawText = (mainEl ? mainEl.innerText : '') || '';
        const cleaned = rawText
          .replace(/\n{3,}/g, '\n\n')
          .replace(/[ \t]{2,}/g, ' ')
          .trim();
        const MAX_CHARS = 12000;
        const truncated = cleaned.length > MAX_CHARS
          ? cleaned.slice(0, MAX_CHARS) + '\n[... contenu tronqué]'
          : cleaned;
        return {
          title: document.title || '',
          url: window.location.href,
          text: truncated
        };
      }
    });

    const data = results?.[0]?.result;
    if (!data || !data.text) {
      return { ok: false, error: 'Aucun texte extractible sur cette page.' };
    }
    return { ok: true, ...data };
  } catch (err) {
    return {
      ok: false,
      error: `Accès refusé à la page : ${err?.message || 'permission manquante'}`
    };
  }
}

/**
 * Ouvre (ou met au premier plan) une fenêtre popup pour une IA donnée.
 * Utile en secours si un site bloque l'affichage ou la connexion en iframe.
 * @param {string} aiId
 * @param {string} url
 * @returns {Promise<{ok: boolean, tabId?: number}>}
 */
async function openOrFocusPopup(aiId, url) {
  const existingTabId = popupTabsByAi[aiId];
  if (existingTabId) {
    try {
      const tab = await chrome.tabs.get(existingTabId);
      if (tab && tab.windowId) {
        await chrome.windows.update(tab.windowId, { focused: true });
        return { ok: true, tabId: existingTabId };
      }
    } catch {
      delete popupTabsByAi[aiId];
    }
  }

  const win = await chrome.windows.create({
    url,
    type: 'popup',
    width: 480,
    height: 760
  });

  const tabId = win.tabs?.[0]?.id;
  if (tabId) {
    popupTabsByAi[aiId] = tabId;
  }
  return { ok: true, tabId };
}

// Gestion des messages internes (Side Panel / Options -> Background)
chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (!msg || typeof msg !== 'object') return;

  if (msg.type === 'GET_PAGE_CONTENT') {
    extractActivePageContent().then(sendResponse);
    return true;
  }

  if (msg.type === 'OPEN_POPUP_WINDOW') {
    openOrFocusPopup(msg.aiId, msg.url)
      .then(sendResponse)
      .catch((err) => sendResponse({ ok: false, error: err?.message }));
    return true;
  }

  if (msg.type === 'SEND_PROMPT_TO_POPUP') {
    const tabId = popupTabsByAi[msg.targetAiId];
    if (!tabId) {
      sendResponse({ ok: false, error: 'Aucune fenêtre popup ouverte pour cette IA.' });
      return;
    }

    chrome.tabs.sendMessage(tabId, {
      type: 'INJECT_AND_SEND_PROMPT',
      targetAiId: msg.targetAiId,
      targetHost: msg.targetHost,
      prompt: msg.prompt
    })
      .then((res) => sendResponse(res || { ok: false, error: 'Pas de réponse du popup.' }))
      .catch((err) => sendResponse({ ok: false, error: err?.message || 'Erreur popup.' }));
    return true;
  }

  if (msg.type === 'SYNC_SETTINGS') {
    Promise.all([syncDnrRules(), syncCustomContentScripts(), rebuildContextMenus()])
      .then(() => sendResponse({ ok: true }))
      .catch((err) => sendResponse({ ok: false, error: err?.message }));
    return true;
  }
});
