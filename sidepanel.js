/**
 * Logique principale du Side Panel Multi-IA.
 * Gère les deux modes (Mode 1 : Compte via iframe/popup, Mode 2 : API streaming),
 * l'envoi simultané vers plusieurs IA, l'historique, les prompts rapides,
 * le contexte de page et le menu contextuel.
 */

(function initSidePanel() {
  // -------------------------------------------------------------------------
  // État applicatif
  // -------------------------------------------------------------------------
  let settings = mergeSettings({});
  let allAis = getAllAis(settings);
  let activeAiId = 'claude';

  // Suivi des iframes (Mode 1)
  const iframeState = {}; // { [aiId]: { wrapper, iframe, overlay, status: 'idle'|'loading'|'ready'|'warning', host } }
  const pendingIframeRequests = new Map(); // requestId -> { resolve, timer }
  let requestCounter = 0;

  // Suivi du chat API (Mode 2)
  let conversationsByAi = {}; // { [aiId]: Conversation[] }
  let activeConvIdByAi = {};  // { [aiId]: string }
  const activeAbortControllers = new Map(); // aiId -> AbortController
  const streamingAis = new Set();

  // Contenu de la page courante (optionnel)
  let attachedPage = null; // { title, url, text } | null

  // -------------------------------------------------------------------------
  // Références DOM
  // -------------------------------------------------------------------------
  const dom = {
    aiTabs: document.getElementById('ai-tabs'),
    modeToggleBtn: document.getElementById('mode-toggle-btn'),
    themeToggleBtn: document.getElementById('theme-toggle-btn'),
    themeIcon: document.getElementById('theme-icon'),
    optionsBtn: document.getElementById('options-btn'),

    statusBanner: document.getElementById('status-banner'),
    statusBannerText: document.getElementById('status-banner-text'),
    statusBannerAction: document.getElementById('status-banner-action'),
    statusBannerClose: document.getElementById('status-banner-close'),

    accountView: document.getElementById('account-view'),
    iframeStatusDot: document.getElementById('iframe-status-dot'),
    iframeStatusText: document.getElementById('iframe-status-text'),
    iframeReloadBtn: document.getElementById('iframe-reload-btn'),
    openPopupBtn: document.getElementById('open-popup-btn'),
    iframesHost: document.getElementById('iframes-host'),

    apiView: document.getElementById('api-view'),
    apiModelSelect: document.getElementById('api-model-select'),
    apiNewChatBtn: document.getElementById('api-new-chat-btn'),
    apiHistoryBtn: document.getElementById('api-history-btn'),
    apiHistoryDrawer: document.getElementById('api-history-drawer'),
    historyAiName: document.getElementById('history-ai-name'),
    historyCloseBtn: document.getElementById('history-close-btn'),
    apiHistoryList: document.getElementById('api-history-list'),
    apiChatMessages: document.getElementById('api-chat-messages'),

    quickPrompts: document.getElementById('quick-prompts'),
    includePageBtn: document.getElementById('include-page-btn'),
    pageContextBadge: document.getElementById('page-context-badge'),
    pageContextLabel: document.getElementById('page-context-label'),
    pageContextRemove: document.getElementById('page-context-remove'),
    targetSingleBtn: document.getElementById('target-single-btn'),
    targetAllBtn: document.getElementById('target-all-btn'),
    targetAiChecks: document.getElementById('target-ai-checks'),
    promptInput: document.getElementById('prompt-input'),
    sendBtn: document.getElementById('send-btn'),
    stopBtn: document.getElementById('stop-btn')
  };

  // -------------------------------------------------------------------------
  // Utilitaires généraux
  // -------------------------------------------------------------------------
  function getAiById(id) {
    return allAis.find((a) => a.id === id) || allAis[0];
  }

  function getHostFromUrl(url) {
    try {
      return new URL(url).hostname;
    } catch {
      return '';
    }
  }

  function buildUrlWithQuery(ai, prompt) {
    if (!ai.queryParam || !prompt) return ai.url;
    try {
      const u = new URL(ai.url);
      u.searchParams.set(ai.queryParam, prompt);
      return u.toString();
    } catch {
      return ai.url;
    }
  }

  function generateId() {
    return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  }

  async function saveSettings() {
    await chrome.storage.local.set({ settings });
  }

  async function saveConversations() {
    await chrome.storage.local.set({ conversationsByAi });
  }

  function showBanner(message, { isError = false, actionLabel = '', onAction = null, autoHideMs = 0 } = {}) {
    dom.statusBannerText.textContent = message;
    dom.statusBanner.classList.toggle('error', isError);
    dom.statusBanner.classList.remove('hidden');

    if (actionLabel && typeof onAction === 'function') {
      dom.statusBannerAction.textContent = actionLabel;
      dom.statusBannerAction.classList.remove('hidden');
      dom.statusBannerAction.onclick = () => {
        onAction();
        hideBanner();
      };
    } else {
      dom.statusBannerAction.classList.add('hidden');
      dom.statusBannerAction.onclick = null;
    }

    if (autoHideMs > 0) {
      setTimeout(() => {
        if (dom.statusBannerText.textContent === message) {
          hideBanner();
        }
      }, autoHideMs);
    }
  }

  function hideBanner() {
    dom.statusBanner.classList.add('hidden');
  }

  function autoResizeTextarea() {
    dom.promptInput.style.height = 'auto';
    dom.promptInput.style.height = Math.min(dom.promptInput.scrollHeight, 130) + 'px';
  }

  // -------------------------------------------------------------------------
  // Thème, Mode et Onglets
  // -------------------------------------------------------------------------
  function applyTheme() {
    const theme = settings.theme === 'light' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', theme);
    dom.themeIcon.textContent = theme === 'dark' ? '☀️' : '🌙';
  }

  function applyModeUI() {
    const isApi = settings.mode === 'api';
    dom.modeToggleBtn.textContent = isApi ? 'API' : 'Compte';
    dom.modeToggleBtn.classList.toggle('is-api', isApi);
    dom.accountView.classList.toggle('hidden', isApi);
    dom.apiView.classList.toggle('hidden', !isApi);

    if (isApi) {
      renderApiToolbar();
      renderApiChat();
    } else {
      ensureIframe(activeAiId);
      activateIframeView(activeAiId);
    }
  }

  function renderTabs() {
    dom.aiTabs.innerHTML = '';
    for (const ai of allAis) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'ai-tab' + (ai.id === activeAiId ? ' active' : '');
      btn.setAttribute('role', 'tab');
      btn.setAttribute('aria-selected', String(ai.id === activeAiId));
      btn.dataset.aiId = ai.id;

      const isBusy = streamingAis.has(ai.id);
      btn.innerHTML =
        `<span class="tab-icon">${getAiIconSvg(ai.id)}</span>` +
        `<span>${window.MultiIaMarkdown.escapeHtml(ai.name)}</span>` +
        (isBusy ? `<span class="tab-spinner" title="Réponse en cours..."></span>` : '');

      btn.addEventListener('click', () => selectAiTab(ai.id));
      dom.aiTabs.appendChild(btn);
    }
  }

  function selectAiTab(aiId) {
    if (!allAis.some((a) => a.id === aiId)) {
      aiId = allAis[0].id;
    }
    activeAiId = aiId;
    renderTabs();

    if (settings.mode === 'account') {
      ensureIframe(aiId);
      activateIframeView(aiId);
    } else {
      dom.apiHistoryDrawer.classList.add('hidden');
      renderApiToolbar();
      renderApiChat();
    }
  }

  // -------------------------------------------------------------------------
  // Sélecteur de cible (IA active vs Toutes) & Prompts rapides
  // -------------------------------------------------------------------------
  function renderQuickPrompts() {
    dom.quickPrompts.innerHTML = '';
    for (const qp of QUICK_PROMPTS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'quick-chip';
      btn.textContent = qp.label;
      btn.addEventListener('click', () => {
        const current = dom.promptInput.value.trim();
        dom.promptInput.value = current ? `${qp.prefix}${current}` : qp.prefix;
        autoResizeTextarea();
        dom.promptInput.focus();
      });
      dom.quickPrompts.appendChild(btn);
    }
  }

  function renderTargetControls() {
    const isAll = settings.targetMode === 'all';
    dom.targetSingleBtn.classList.toggle('active', !isAll);
    dom.targetAllBtn.classList.toggle('active', isAll);
    dom.targetAiChecks.classList.toggle('hidden', !isAll);

    dom.targetAiChecks.innerHTML = '';
    for (const ai of allAis) {
      const label = document.createElement('label');
      label.className = 'target-check-label';

      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = settings.checkedAis.includes(ai.id);
      cb.addEventListener('change', () => {
        if (cb.checked) {
          if (!settings.checkedAis.includes(ai.id)) settings.checkedAis.push(ai.id);
        } else {
          settings.checkedAis = settings.checkedAis.filter((id) => id !== ai.id);
        }
        saveSettings();
      });

      label.appendChild(cb);
      label.appendChild(document.createTextNode(ai.name));
      dom.targetAiChecks.appendChild(label);
    }
  }

  function getTargetAiIds() {
    if (settings.targetMode === 'single') {
      return [activeAiId];
    }
    const validIds = settings.checkedAis.filter((id) => allAis.some((a) => a.id === id));
    return validIds.length > 0 ? validIds : [activeAiId];
  }

  // -------------------------------------------------------------------------
  // MODE 1 : COMPTE (iframes + communication postMessage + fallback popup)
  // -------------------------------------------------------------------------
  function ensureIframe(aiId) {
    if (iframeState[aiId]) return iframeState[aiId];
    const ai = getAiById(aiId);

    const wrapper = document.createElement('div');
    wrapper.className = 'ai-iframe-wrapper';
    wrapper.dataset.aiId = ai.id;

    const overlay = document.createElement('div');
    overlay.className = 'iframe-loading-overlay';
    overlay.innerHTML = `<div class="spinner-lg"></div><div>Chargement de ${window.MultiIaMarkdown.escapeHtml(ai.name)}...</div>`;

    const iframe = document.createElement('iframe');
    iframe.className = 'ai-iframe';
    iframe.src = ai.url;
    iframe.allow = 'clipboard-read; clipboard-write; microphone';

    const state = {
      wrapper,
      iframe,
      overlay,
      status: 'loading',
      host: getHostFromUrl(ai.url)
    };
    iframeState[ai.id] = state;

    iframe.addEventListener('load', () => {
      // Laisse un court délai au content script pour envoyer FRAME_READY
      setTimeout(() => {
        if (state.status === 'loading') {
          overlay.classList.add('hidden');
          state.status = 'warning';
          if (activeAiId === ai.id) updateIframeStatusBar();
        }
      }, 2200);
    });

    wrapper.appendChild(overlay);
    wrapper.appendChild(iframe);
    dom.iframesHost.appendChild(wrapper);
    return state;
  }

  function activateIframeView(aiId) {
    for (const [id, st] of Object.entries(iframeState)) {
      st.wrapper.classList.toggle('active', id === aiId);
    }
    updateIframeStatusBar();
  }

  function updateIframeStatusBar() {
    const ai = getAiById(activeAiId);
    const st = iframeState[activeAiId];
    if (!st) return;

    dom.iframeStatusDot.classList.remove('ready', 'error');
    if (st.status === 'ready') {
      dom.iframeStatusDot.classList.add('ready');
      dom.iframeStatusText.textContent = `${ai.name} prêt (iframe connectée)`;
    } else if (st.status === 'loading') {
      dom.iframeStatusText.textContent = `Chargement de ${ai.name}...`;
    } else {
      dom.iframeStatusDot.classList.add('error');
      dom.iframeStatusText.textContent = `${ai.name} — si bloqué, utilisez ↗ Popup`;
    }
  }

  // Écoute des réponses envoyées par content.js depuis les iframes
  window.addEventListener('message', (event) => {
    const msg = event.data;
    if (!msg || msg.source !== 'multi-ia-content') return;

    if (msg.type === 'FRAME_READY') {
      // Identifie l'IA correspondante par ID ou domaine
      const matchedAi = allAis.find((a) => {
        if (msg.aiId && msg.aiId !== 'generic' && a.id === msg.aiId) return true;
        const h = getHostFromUrl(a.url);
        return h && msg.host && (msg.host === h || msg.host.endsWith('.' + h));
      });
      if (matchedAi && iframeState[matchedAi.id]) {
        const st = iframeState[matchedAi.id];
        st.status = 'ready';
        st.overlay.classList.add('hidden');
        if (activeAiId === matchedAi.id) updateIframeStatusBar();
      }
      return;
    }

    if ((msg.type === 'PROMPT_RESULT' || msg.type === 'PONG_AI_FRAME') && msg.requestId) {
      const pending = pendingIframeRequests.get(msg.requestId);
      if (pending) {
        clearTimeout(pending.timer);
        pendingIframeRequests.delete(msg.requestId);
        pending.resolve(msg);
      }
    }
  });

  /**
   * Envoie un message postMessage à l'iframe d'une IA et attend sa réponse.
   */
  function sendToIframe(aiId, prompt) {
    return new Promise((resolve) => {
      const st = ensureIframe(aiId);
      if (!st.iframe.contentWindow) {
        return resolve({ ok: false, error: 'Iframe non disponible.' });
      }

      const requestId = `req-${++requestCounter}`;
      const timer = setTimeout(() => {
        pendingIframeRequests.delete(requestId);
        resolve({
          ok: false,
          timeout: true,
          error: 'Aucune réponse de l\'iframe (site non chargé, non connecté ou bloqué).'
        });
      }, 6500);

      pendingIframeRequests.set(requestId, { resolve, timer });

      try {
        st.iframe.contentWindow.postMessage({
          source: 'multi-ia-sidepanel',
          type: 'INJECT_AND_SEND_PROMPT',
          requestId,
          prompt
        }, '*');
      } catch (err) {
        clearTimeout(timer);
        pendingIframeRequests.delete(requestId);
        resolve({ ok: false, error: err?.message || 'Erreur postMessage.' });
      }
    });
  }

  /**
   * Envoie un prompt en Mode 1 (Compte) vers une IA donnée :
   * 1. Tente d'abord une fenêtre popup déjà ouverte pour cette IA.
   * 2. Sinon envoie dans l'iframe via content script.
   * 3. Si l'iframe ne répond pas et que le site accepte ?q=, pré-remplit via l'URL.
   */
  async function dispatchAccountPromptToAi(aiId, prompt) {
    const ai = getAiById(aiId);
    const targetHost = getHostFromUrl(ai.url);

    // 1. Tente la fenêtre popup si l'utilisateur en a ouvert une pour cette IA
    const popupRes = await chrome.runtime.sendMessage({
      type: 'SEND_PROMPT_TO_POPUP',
      targetAiId: ai.id,
      targetHost,
      prompt
    }).catch(() => ({ ok: false }));

    if (popupRes && popupRes.ok) {
      return { ai, ok: true, via: 'popup' };
    }

    // 2. Tente l'iframe dans le Side Panel
    const st = ensureIframe(ai.id);
    const iframeRes = await sendToIframe(ai.id, prompt);
    if (iframeRes && iframeRes.ok) {
      st.status = 'ready';
      st.overlay.classList.add('hidden');
      if (activeAiId === ai.id) updateIframeStatusBar();
      return { ai, ok: true, via: 'iframe' };
    }

    // 3. Repli par paramètre d'URL (?q=...) si supporté et prompt pas trop long
    if (ai.queryParam && prompt.length <= 1800) {
      st.iframe.src = buildUrlWithQuery(ai, prompt);
      return { ai, ok: true, via: 'url-param' };
    }

    return {
      ai,
      ok: false,
      error: iframeRes?.error || `Impossible d'envoyer à ${ai.name}.`
    };
  }

  async function handleAccountSend(finalPrompt) {
    const targets = getTargetAiIds();
    hideBanner();

    dom.sendBtn.disabled = true;
    const results = await Promise.all(
      targets.map((aiId) => dispatchAccountPromptToAi(aiId, finalPrompt))
    );
    dom.sendBtn.disabled = false;

    const failed = results.filter((r) => !r.ok);
    if (failed.length === 0) {
      const names = results.map((r) => r.ai.name).join(', ');
      showBanner(`Envoyé à ${names}.`, { autoHideMs: 2500 });
    } else {
      const firstFail = failed[0];
      const failNames = failed.map((r) => r.ai.name).join(', ');
      showBanner(
        `Échec sur ${failNames} : ${firstFail.error}`,
        {
          isError: true,
          actionLabel: `Ouvrir ${firstFail.ai.name} en popup`,
          onAction: () => openPopupForAi(firstFail.ai.id, finalPrompt)
        }
      );
    }
  }

  async function openPopupForAi(aiId, prefillPrompt = '') {
    const ai = getAiById(aiId);
    const url = prefillPrompt && ai.queryParam && prefillPrompt.length <= 1800
      ? buildUrlWithQuery(ai, prefillPrompt)
      : ai.url;

    const res = await chrome.runtime.sendMessage({
      type: 'OPEN_POPUP_WINDOW',
      aiId: ai.id,
      url
    });

    if (!res || !res.ok) {
      showBanner(`Impossible d'ouvrir la popup : ${res?.error || 'erreur inconnue'}`, { isError: true });
    }
  }

  // -------------------------------------------------------------------------
  // MODE 2 : API (Conversations, Streaming, Markdown, Historique)
  // -------------------------------------------------------------------------
  function getConversations(aiId) {
    if (!Array.isArray(conversationsByAi[aiId])) {
      conversationsByAi[aiId] = [];
    }
    return conversationsByAi[aiId];
  }

  function getOrCreateActiveConversation(aiId) {
    const list = getConversations(aiId);
    let conv = list.find((c) => c.id === activeConvIdByAi[aiId]);
    if (!conv) {
      if (list.length > 0) {
        conv = list[0];
      } else {
        conv = {
          id: generateId(),
          title: 'Nouvelle conversation',
          updatedAt: Date.now(),
          messages: []
        };
        list.unshift(conv);
      }
      activeConvIdByAi[aiId] = conv.id;
    }
    return conv;
  }

  function createNewConversation(aiId) {
    const list = getConversations(aiId);
    const conv = {
      id: generateId(),
      title: 'Nouvelle conversation',
      updatedAt: Date.now(),
      messages: []
    };
    list.unshift(conv);
    activeConvIdByAi[aiId] = conv.id;
    saveConversations();
    renderApiChat();
    renderHistoryList();
  }

  function renderApiToolbar() {
    const ai = getAiById(activeAiId);
    const models = settings.models[ai.id] || [];
    dom.apiModelSelect.innerHTML = '';

    if (!ai.supportsApi) {
      const opt = document.createElement('option');
      opt.textContent = 'Mode Compte uniquement';
      dom.apiModelSelect.appendChild(opt);
      dom.apiModelSelect.disabled = true;
      return;
    }

    dom.apiModelSelect.disabled = false;
    const selected = settings.selectedModels[ai.id] || models[0] || '';

    for (const m of models) {
      const opt = document.createElement('option');
      opt.value = m;
      opt.textContent = m;
      if (m === selected) opt.selected = true;
      dom.apiModelSelect.appendChild(opt);
    }
  }

  function renderHistoryList() {
    const ai = getAiById(activeAiId);
    dom.historyAiName.textContent = ai.name;
    const list = getConversations(activeAiId);
    dom.apiHistoryList.innerHTML = '';

    if (list.length === 0) {
      dom.apiHistoryList.innerHTML = '<div style="padding:8px;color:var(--text-muted);font-size:12px;">Aucune conversation enregistrée.</div>';
      return;
    }

    for (const conv of list) {
      const item = document.createElement('div');
      item.className = 'history-item' + (conv.id === activeConvIdByAi[activeAiId] ? ' active' : '');

      const title = document.createElement('span');
      title.className = 'history-item-title';
      title.textContent = conv.title || 'Conversation';
      title.addEventListener('click', () => {
        activeConvIdByAi[activeAiId] = conv.id;
        dom.apiHistoryDrawer.classList.add('hidden');
        renderApiChat();
      });

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'history-delete-btn';
      delBtn.title = 'Supprimer cette conversation';
      delBtn.textContent = '🗑';
      delBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        conversationsByAi[activeAiId] = list.filter((c) => c.id !== conv.id);
        if (activeConvIdByAi[activeAiId] === conv.id) {
          activeConvIdByAi[activeAiId] = conversationsByAi[activeAiId][0]?.id || null;
        }
        saveConversations();
        renderHistoryList();
        renderApiChat();
      });

      item.appendChild(title);
      item.appendChild(delBtn);
      dom.apiHistoryList.appendChild(item);
    }
  }

  function renderApiChat() {
    const ai = getAiById(activeAiId);
    dom.apiChatMessages.innerHTML = '';

    if (!ai.supportsApi) {
      dom.apiChatMessages.innerHTML = `
        <div class="chat-empty">
          <h3>${window.MultiIaMarkdown.escapeHtml(ai.name)}</h3>
          <p>Cette IA personnalisée s'utilise en <strong>Mode Compte</strong> (iframe / popup).</p>
          <button type="button" class="mini-btn" id="switch-to-account-inline">Passer en Mode Compte</button>
        </div>`;
      const btn = document.getElementById('switch-to-account-inline');
      if (btn) btn.addEventListener('click', toggleMode);
      return;
    }

    const apiKey = settings.apiKeys[ai.id];
    const conv = getOrCreateActiveConversation(ai.id);

    if (conv.messages.length === 0) {
      const missingKeyHtml = !apiKey
        ? `<p style="color:var(--warning);">Clé API ${ai.name} non configurée.</p>
           <button type="button" class="mini-btn" id="open-options-inline">Configurer la clé API</button>`
        : `<p>Posez votre première question à ${ai.name} (modèle : <code>${window.MultiIaMarkdown.escapeHtml(settings.selectedModels[ai.id] || '')}</code>).</p>`;

      dom.apiChatMessages.innerHTML = `
        <div class="chat-empty">
          ${getAiIconSvg(ai.id)}
          <h3>Chat API — ${window.MultiIaMarkdown.escapeHtml(ai.name)}</h3>
          ${missingKeyHtml}
        </div>`;
      const optBtn = document.getElementById('open-options-inline');
      if (optBtn) optBtn.addEventListener('click', () => chrome.runtime.openOptionsPage());
      return;
    }

    for (const msg of conv.messages) {
      dom.apiChatMessages.appendChild(createMessageNode(msg));
    }
    dom.apiChatMessages.scrollTop = dom.apiChatMessages.scrollHeight;
  }

  function createMessageNode(msg) {
    const row = document.createElement('div');
    row.className = `msg-row ${msg.role}`;

    const bubble = document.createElement('div');
    bubble.className = 'msg-bubble' + (msg.isError ? ' error-bubble' : '');

    if (msg.role === 'user') {
      bubble.textContent = msg.content;
    } else {
      bubble.classList.add('md-content');
      if (msg.isStreaming && !msg.content) {
        bubble.innerHTML = '<span class="typing-dots"></span>';
      } else {
        bubble.innerHTML = window.MultiIaMarkdown.render(msg.content);
      }
    }

    row.appendChild(bubble);

    if (msg.role === 'assistant' && !msg.isStreaming && msg.content) {
      const actions = document.createElement('div');
      actions.className = 'msg-actions';

      const copyBtn = document.createElement('button');
      copyBtn.type = 'button';
      copyBtn.className = 'msg-copy-btn';
      copyBtn.textContent = '📋 Copier';
      copyBtn.addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(msg.content);
          copyBtn.textContent = '✓ Copié';
          setTimeout(() => { copyBtn.textContent = '📋 Copier'; }, 1500);
        } catch {
          copyBtn.textContent = 'Erreur';
        }
      });

      actions.appendChild(copyBtn);
      row.appendChild(actions);
    }

    return row;
  }

  // Délégation pour les boutons "Copier" à l'intérieur des blocs de code Markdown
  dom.apiChatMessages.addEventListener('click', async (e) => {
    const btn = e.target.closest('.md-copy-code-btn');
    if (!btn) return;
    const rawCode = decodeURIComponent(btn.dataset.code || '');
    try {
      await navigator.clipboard.writeText(rawCode);
      btn.textContent = 'Copié !';
      setTimeout(() => { btn.textContent = 'Copier'; }, 1400);
    } catch {
      btn.textContent = 'Erreur';
    }
  });

  function updateStreamingControls() {
    const isAnyStreaming = streamingAis.size > 0;
    dom.stopBtn.classList.toggle('hidden', !isAnyStreaming);
    renderTabs();
  }

  async function sendApiPromptToSingleAi(aiId, finalPrompt) {
    const ai = getAiById(aiId);
    if (!ai.supportsApi) return;

    const conv = getOrCreateActiveConversation(ai.id);
    if (conv.messages.length === 0) {
      conv.title = finalPrompt.replace(/\s+/g, ' ').trim().slice(0, 46) || 'Conversation';
    }

    conv.messages.push({ role: 'user', content: finalPrompt });
    const assistantMsg = { role: 'assistant', content: '', isStreaming: true, isError: false };
    conv.messages.push(assistantMsg);
    conv.updatedAt = Date.now();

    const controller = new AbortController();
    activeAbortControllers.set(ai.id, controller);
    streamingAis.add(ai.id);
    updateStreamingControls();

    if (activeAiId === ai.id) {
      renderApiChat();
    }

    const historyForApi = conv.messages
      .slice(0, -1)
      .filter((m) => !m.isError)
      .map((m) => ({ role: m.role, content: m.content }));

    const model = settings.selectedModels[ai.id] || (settings.models[ai.id]?.[0]) || '';
    const apiKey = settings.apiKeys[ai.id] || '';

    try {
      const fullText = await window.MultiIaApi.streamChat({
        aiId: ai.id,
        apiKey,
        model,
        messages: historyForApi,
        signal: controller.signal,
        onChunk: (_delta, accumulated) => {
          assistantMsg.content = accumulated;
          if (activeAiId === ai.id) {
            const lastBubble = dom.apiChatMessages.querySelector('.msg-row.assistant:last-child .msg-bubble');
            if (lastBubble) {
              lastBubble.innerHTML = window.MultiIaMarkdown.render(accumulated);
              dom.apiChatMessages.scrollTop = dom.apiChatMessages.scrollHeight;
            }
          }
        }
      });

      assistantMsg.content = fullText || '(Réponse vide)';
      assistantMsg.isStreaming = false;
    } catch (err) {
      assistantMsg.isStreaming = false;
      if (err.name === 'AbortError') {
        assistantMsg.content = (assistantMsg.content || '') + '\n\n_[Génération arrêtée]_';
      } else {
        assistantMsg.isError = true;
        assistantMsg.content = err?.message || 'Erreur lors de l\'appel API.';
      }
    } finally {
      activeAbortControllers.delete(ai.id);
      streamingAis.delete(ai.id);
      conv.updatedAt = Date.now();
      await saveConversations();
      updateStreamingControls();
      if (activeAiId === ai.id) {
        renderApiChat();
      }
    }
  }

  async function handleApiSend(finalPrompt) {
    const targets = getTargetAiIds();
    await Promise.allSettled(
      targets.map((aiId) => sendApiPromptToSingleAi(aiId, finalPrompt))
    );
  }

  // -------------------------------------------------------------------------
  // Envoi unifié (Mode 1 ou Mode 2) + Contexte de la page
  // -------------------------------------------------------------------------
  async function handleSend() {
    const rawPrompt = dom.promptInput.value.trim();
    if (!rawPrompt && !attachedPage) return;

    let finalPrompt = rawPrompt;
    if (attachedPage) {
      const header = `Contexte de la page actuelle (${attachedPage.title || attachedPage.url}) :\nURL : ${attachedPage.url}\n\n---\n${attachedPage.text}\n---\n\n`;
      finalPrompt = header + (rawPrompt || 'Résume cette page.');
    }

    // Réinitialise le champ de saisie et le contexte attaché
    dom.promptInput.value = '';
    autoResizeTextarea();
    clearAttachedPage();

    if (settings.mode === 'api') {
      await handleApiSend(finalPrompt);
    } else {
      await handleAccountSend(finalPrompt);
    }
  }

  async function toggleAttachPageContent() {
    if (attachedPage) {
      clearAttachedPage();
      return;
    }

    dom.includePageBtn.disabled = true;
    dom.includePageBtn.textContent = '⏳ Lecture...';

    const res = await chrome.runtime.sendMessage({ type: 'GET_PAGE_CONTENT' }).catch(() => null);

    dom.includePageBtn.disabled = false;
    dom.includePageBtn.textContent = '📄 Page actuelle';

    if (!res || !res.ok) {
      showBanner(res?.error || 'Impossible de lire le contenu de la page.', { isError: true, autoHideMs: 4500 });
      return;
    }

    attachedPage = {
      title: res.title,
      url: res.url,
      text: res.text
    };
    dom.includePageBtn.classList.add('active');
    dom.pageContextLabel.textContent = `📄 ${res.title || res.url} (${res.text.length} car.)`;
    dom.pageContextBadge.classList.remove('hidden');
  }

  function clearAttachedPage() {
    attachedPage = null;
    dom.includePageBtn.classList.remove('active');
    dom.pageContextBadge.classList.add('hidden');
  }

  // -------------------------------------------------------------------------
  // Menu contextuel (clic droit -> pré-remplissage)
  // -------------------------------------------------------------------------
  function applyContextPrompt(payload) {
    if (!payload || !payload.text) return;

    if (payload.targetAiId === 'all') {
      settings.targetMode = 'all';
      renderTargetControls();
    } else if (payload.targetAiId && allAis.some((a) => a.id === payload.targetAiId)) {
      settings.targetMode = 'single';
      renderTargetControls();
      selectAiTab(payload.targetAiId);
    }

    dom.promptInput.value = payload.text;
    autoResizeTextarea();
    dom.promptInput.focus();
  }

  async function consumePendingContextPrompt() {
    const data = await chrome.storage.local.get('pendingContextPrompt');
    if (data.pendingContextPrompt) {
      await chrome.storage.local.remove('pendingContextPrompt');
      // N'applique que si la demande date de moins de 60 secondes
      if (Date.now() - (data.pendingContextPrompt.timestamp || 0) < 60000) {
        applyContextPrompt(data.pendingContextPrompt);
      }
    }
  }

  chrome.runtime.onMessage.addListener((msg) => {
    if (msg && msg.type === 'CONTEXT_PROMPT_READY' && msg.payload) {
      chrome.storage.local.remove('pendingContextPrompt');
      applyContextPrompt(msg.payload);
    }
  });

  // -------------------------------------------------------------------------
  // Actions utilisateur & Événements
  // -------------------------------------------------------------------------
  function toggleMode() {
    settings.mode = settings.mode === 'account' ? 'api' : 'account';
    saveSettings();
    applyModeUI();
  }

  dom.modeToggleBtn.addEventListener('click', toggleMode);

  dom.themeToggleBtn.addEventListener('click', () => {
    settings.theme = settings.theme === 'dark' ? 'light' : 'dark';
    applyTheme();
    saveSettings();
  });

  dom.optionsBtn.addEventListener('click', () => {
    chrome.runtime.openOptionsPage();
  });

  dom.statusBannerClose.addEventListener('click', hideBanner);

  dom.iframeReloadBtn.addEventListener('click', () => {
    const st = iframeState[activeAiId];
    const ai = getAiById(activeAiId);
    if (st) {
      st.status = 'loading';
      st.overlay.classList.remove('hidden');
      st.iframe.src = ai.url;
      updateIframeStatusBar();
    }
  });

  dom.openPopupBtn.addEventListener('click', () => {
    openPopupForAi(activeAiId, dom.promptInput.value.trim());
  });

  dom.apiModelSelect.addEventListener('change', () => {
    settings.selectedModels[activeAiId] = dom.apiModelSelect.value;
    saveSettings();
  });

  dom.apiNewChatBtn.addEventListener('click', () => {
    createNewConversation(activeAiId);
  });

  dom.apiHistoryBtn.addEventListener('click', () => {
    const isHidden = dom.apiHistoryDrawer.classList.contains('hidden');
    if (isHidden) {
      renderHistoryList();
      dom.apiHistoryDrawer.classList.remove('hidden');
    } else {
      dom.apiHistoryDrawer.classList.add('hidden');
    }
  });

  dom.historyCloseBtn.addEventListener('click', () => {
    dom.apiHistoryDrawer.classList.add('hidden');
  });

  dom.includePageBtn.addEventListener('click', toggleAttachPageContent);
  dom.pageContextRemove.addEventListener('click', clearAttachedPage);

  dom.targetSingleBtn.addEventListener('click', () => {
    settings.targetMode = 'single';
    saveSettings();
    renderTargetControls();
  });

  dom.targetAllBtn.addEventListener('click', () => {
    settings.targetMode = 'all';
    saveSettings();
    renderTargetControls();
  });

  dom.promptInput.addEventListener('input', autoResizeTextarea);
  dom.promptInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  });

  dom.sendBtn.addEventListener('click', handleSend);

  dom.stopBtn.addEventListener('click', () => {
    for (const controller of activeAbortControllers.values()) {
      controller.abort();
    }
  });

  // Synchronisation en direct si l'utilisateur modifie les paramètres dans options.html
  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName === 'local' && changes.settings) {
      settings = mergeSettings(changes.settings.newValue);
      allAis = getAllAis(settings);
      if (!allAis.some((a) => a.id === activeAiId)) {
        activeAiId = allAis[0].id;
      }
      applyTheme();
      renderTabs();
      renderTargetControls();
      applyModeUI();
    }
  });

  // -------------------------------------------------------------------------
  // Démarrage
  // -------------------------------------------------------------------------
  async function boot() {
    const stored = await chrome.storage.local.get(['settings', 'conversationsByAi']);
    settings = mergeSettings(stored.settings);
    conversationsByAi = stored.conversationsByAi || {};
    allAis = getAllAis(settings);

    applyTheme();
    renderQuickPrompts();
    renderTabs();
    renderTargetControls();
    applyModeUI();

    await consumePendingContextPrompt();
  }

  boot();
})();
