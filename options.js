/**
 * Script de la page Options (options.html).
 * Permet de configurer :
 * - Le mode par défaut (Compte ou API) et le thème (Clair / Sombre)
 * - Les clés API (Anthropic, OpenAI, Google Gemini) stockées dans chrome.storage.local
 * - Les listes de modèles personnalisables par IA
 * - L'ajout et la suppression d'IA personnalisées (nom + URL + paramètre optionnel)
 */

(function initOptionsPage() {
  let settings = mergeSettings({});

  const dom = {
    saveToast: document.getElementById('save-toast'),
    defaultMode: document.getElementById('default-mode'),
    themeSelect: document.getElementById('theme-select'),

    keyClaude: document.getElementById('key-claude'),
    keyChatgpt: document.getElementById('key-chatgpt'),
    keyGemini: document.getElementById('key-gemini'),

    modelsClaude: document.getElementById('models-claude'),
    modelsChatgpt: document.getElementById('models-chatgpt'),
    modelsGemini: document.getElementById('models-gemini'),

    resetModelsBtn: document.getElementById('reset-models-btn'),
    saveMainBtn: document.getElementById('save-main-btn'),

    customForm: document.getElementById('custom-ai-form'),
    customName: document.getElementById('custom-name'),
    customUrl: document.getElementById('custom-url'),
    customQparam: document.getElementById('custom-qparam'),
    customList: document.getElementById('custom-ai-list')
  };

  let toastTimer = null;

  function showSavedToast(text = 'Enregistré ✓') {
    dom.saveToast.textContent = text;
    dom.saveToast.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      dom.saveToast.classList.add('hidden');
    }, 2200);
  }

  function applyTheme() {
    document.documentElement.setAttribute('data-theme', settings.theme === 'light' ? 'light' : 'dark');
  }

  function parseModelLines(text, fallbackList) {
    const items = String(text || '')
      .split(/[\n,]/)
      .map((s) => s.trim())
      .filter(Boolean);
    return items.length > 0 ? items : [...fallbackList];
  }

  function populateForm() {
    dom.defaultMode.value = settings.mode;
    dom.themeSelect.value = settings.theme;

    dom.keyClaude.value = settings.apiKeys.claude || '';
    dom.keyChatgpt.value = settings.apiKeys.chatgpt || '';
    dom.keyGemini.value = settings.apiKeys.gemini || '';

    dom.modelsClaude.value = (settings.models.claude || DEFAULT_MODELS.claude).join('\n');
    dom.modelsChatgpt.value = (settings.models.chatgpt || DEFAULT_MODELS.chatgpt).join('\n');
    dom.modelsGemini.value = (settings.models.gemini || DEFAULT_MODELS.gemini).join('\n');

    applyTheme();
    renderCustomAis();
  }

  function renderCustomAis() {
    dom.customList.innerHTML = '';

    if (!settings.customAis || settings.customAis.length === 0) {
      dom.customList.innerHTML = '<p class="hint">Aucune IA personnalisée ajoutée pour le moment.</p>';
      return;
    }

    for (const ai of settings.customAis) {
      const item = document.createElement('div');
      item.className = 'custom-item';

      const info = document.createElement('div');
      info.className = 'custom-item-info';

      const name = document.createElement('span');
      name.className = 'custom-item-name';
      name.textContent = ai.name;

      const url = document.createElement('span');
      url.className = 'custom-item-url';
      url.textContent = ai.url + (ai.queryParam ? ` (paramètre : ?${ai.queryParam}=)` : '');

      info.appendChild(name);
      info.appendChild(url);

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'btn-danger';
      delBtn.textContent = 'Supprimer';
      delBtn.addEventListener('click', async () => {
        settings.customAis = settings.customAis.filter((c) => c.id !== ai.id);
        settings.checkedAis = settings.checkedAis.filter((id) => id !== ai.id);
        await persistSettings('IA supprimée ✓');
        renderCustomAis();
      });

      item.appendChild(info);
      item.appendChild(delBtn);
      dom.customList.appendChild(item);
    }
  }

  async function persistSettings(toastMessage = 'Enregistré ✓') {
    await chrome.storage.local.set({ settings });
    // Demande au Service Worker de resynchroniser règles DNR, scripts et menus contextuels
    chrome.runtime.sendMessage({ type: 'SYNC_SETTINGS' }).catch(() => {});
    showSavedToast(toastMessage);
  }

  // Enregistrement des paramètres principaux
  async function saveMainSettings() {
    settings.mode = dom.defaultMode.value;
    settings.theme = dom.themeSelect.value;

    settings.apiKeys = {
      claude: dom.keyClaude.value.trim(),
      chatgpt: dom.keyChatgpt.value.trim(),
      gemini: dom.keyGemini.value.trim()
    };

    settings.models = {
      claude: parseModelLines(dom.modelsClaude.value, DEFAULT_MODELS.claude),
      chatgpt: parseModelLines(dom.modelsChatgpt.value, DEFAULT_MODELS.chatgpt),
      gemini: parseModelLines(dom.modelsGemini.value, DEFAULT_MODELS.gemini)
    };

    // Vérifie que les modèles sélectionnés existent encore dans les listes
    for (const provider of ['claude', 'chatgpt', 'gemini']) {
      if (!settings.models[provider].includes(settings.selectedModels[provider])) {
        settings.selectedModels[provider] = settings.models[provider][0];
      }
    }

    applyTheme();
    await persistSettings('Paramètres enregistrés ✓');
  }

  // Événements
  dom.saveMainBtn.addEventListener('click', saveMainSettings);

  dom.defaultMode.addEventListener('change', saveMainSettings);
  dom.themeSelect.addEventListener('change', saveMainSettings);

  dom.resetModelsBtn.addEventListener('click', async () => {
    dom.modelsClaude.value = DEFAULT_MODELS.claude.join('\n');
    dom.modelsChatgpt.value = DEFAULT_MODELS.chatgpt.join('\n');
    dom.modelsGemini.value = DEFAULT_MODELS.gemini.join('\n');
    await saveMainSettings();
  });

  // Boutons Afficher / Masquer les clés API
  document.querySelectorAll('.toggle-secret').forEach((btn) => {
    btn.addEventListener('click', () => {
      const input = document.getElementById(btn.dataset.target);
      if (!input) return;
      const isPassword = input.type === 'password';
      input.type = isPassword ? 'text' : 'password';
      btn.textContent = isPassword ? 'Masquer' : 'Afficher';
    });
  });

  // Ajout d'une IA personnalisée
  dom.customForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = dom.customName.value.trim();
    const rawUrl = dom.customUrl.value.trim();
    const queryParam = dom.customQparam.value.trim().replace(/^[?&]/, '');

    if (!name || !rawUrl) return;

    let normalizedUrl = rawUrl;
    try {
      const parsed = new URL(rawUrl);
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
        throw new Error('Protocole non supporté');
      }
      normalizedUrl = parsed.toString();
    } catch {
      alert('Veuillez saisir une URL valide commençant par https://');
      return;
    }

    const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'custom';
    const id = `custom-${slug}-${Date.now().toString(36).slice(-4)}`;

    settings.customAis.push({
      id,
      name,
      url: normalizedUrl,
      queryParam: queryParam || null
    });

    dom.customName.value = '';
    dom.customUrl.value = '';
    dom.customQparam.value = '';

    await persistSettings(`${name} ajoutée ✓`);
    renderCustomAis();
  });

  // Chargement initial
  async function boot() {
    const data = await chrome.storage.local.get('settings');
    settings = mergeSettings(data.settings);
    populateForm();
  }

  boot();
})();
