/**
 * Configuration par défaut partagée entre le Side Panel, la page Options et le Service Worker.
 * Définit les IA intégrées, les modèles API disponibles et les prompts rapides.
 */

const BUILTIN_AIS = [
  {
    id: 'claude',
    name: 'Claude',
    url: 'https://claude.ai/new',
    baseUrl: 'https://claude.ai',
    queryParam: 'q',
    color: '#d97757',
    supportsApi: true,
    builtin: true
  },
  {
    id: 'chatgpt',
    name: 'ChatGPT',
    url: 'https://chatgpt.com/',
    baseUrl: 'https://chatgpt.com',
    queryParam: 'q',
    color: '#10a37f',
    supportsApi: true,
    builtin: true
  },
  {
    id: 'gemini',
    name: 'Gemini',
    url: 'https://gemini.google.com/app',
    baseUrl: 'https://gemini.google.com',
    queryParam: null,
    color: '#4285f4',
    supportsApi: true,
    builtin: true
  }
];

/**
 * Listes de modèles par défaut pour le Mode 2 (API).
 * L'utilisateur peut modifier ou enrichir ces listes depuis la page Options.
 */
const DEFAULT_MODELS = {
  claude: [
    'claude-sonnet-4-20250514',
    'claude-3-7-sonnet-latest',
    'claude-3-5-haiku-latest',
    'claude-opus-4-20250514'
  ],
  chatgpt: [
    'gpt-4o-mini',
    'gpt-4o',
    'o3-mini',
    'gpt-4.1-mini',
    'gpt-4.1'
  ],
  gemini: [
    'gemini-2.5-flash',
    'gemini-2.5-pro',
    'gemini-2.0-flash'
  ]
};

/**
 * Prompts rapides affichés au-dessus de la zone de saisie.
 */
const QUICK_PROMPTS = [
  {
    id: 'summarize',
    label: 'Résume',
    prefix: 'Résume de manière claire et concise le texte suivant :\n\n'
  },
  {
    id: 'explain',
    label: 'Explique simplement',
    prefix: 'Explique simplement et avec des exemples concrets :\n\n'
  },
  {
    id: 'translate',
    label: 'Traduis en français',
    prefix: 'Traduis en français naturel et fidèle le texte suivant :\n\n'
  },
  {
    id: 'fix',
    label: 'Corrige',
    prefix: 'Corrige l\'orthographe, la grammaire et améliore la clarté du texte suivant sans changer le sens :\n\n'
  }
];

/**
 * Paramètres par défaut stockés dans chrome.storage.local.
 */
const DEFAULT_SETTINGS = {
  mode: 'account', // 'account' (Mode 1 : iframe) ou 'api' (Mode 2 : API directe)
  theme: 'dark',   // 'light' ou 'dark'
  apiKeys: {
    claude: '',
    chatgpt: '',
    gemini: ''
  },
  models: {
    claude: [...DEFAULT_MODELS.claude],
    chatgpt: [...DEFAULT_MODELS.chatgpt],
    gemini: [...DEFAULT_MODELS.gemini]
  },
  selectedModels: {
    claude: DEFAULT_MODELS.claude[0],
    chatgpt: DEFAULT_MODELS.chatgpt[0],
    gemini: DEFAULT_MODELS.gemini[0]
  },
  customAis: [],
  targetMode: 'single', // 'single' ou 'all'
  checkedAis: ['claude', 'chatgpt', 'gemini']
};

/**
 * Retourne l'icône SVG inline correspondant à une IA.
 * @param {string} aiId
 * @returns {string} Code SVG
 */
function getAiIconSvg(aiId) {
  switch (aiId) {
    case 'claude':
      return `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" aria-hidden="true">
        <circle cx="12" cy="12" r="10" fill="#d97757"/>
        <path d="M12 5.5v13M5.5 12h13M7.4 7.4l9.2 9.2M16.6 7.4l-9.2 9.2" stroke="#fff" stroke-width="1.8" stroke-linecap="round"/>
      </svg>`;
    case 'chatgpt':
      return `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" aria-hidden="true">
        <circle cx="12" cy="12" r="10" fill="#10a37f"/>
        <path d="M12 6.5a3.5 3.5 0 0 1 3.03 1.75A3.5 3.5 0 0 1 17 11.3a3.5 3.5 0 0 1-1.75 3.03A3.5 3.5 0 0 1 12 17.5a3.5 3.5 0 0 1-3.03-1.75A3.5 3.5 0 0 1 7 12.7a3.5 3.5 0 0 1 1.75-3.03A3.5 3.5 0 0 1 12 6.5Z" stroke="#fff" stroke-width="1.6"/>
        <circle cx="12" cy="12" r="2" fill="#fff"/>
      </svg>`;
    case 'gemini':
      return `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" aria-hidden="true">
        <circle cx="12" cy="12" r="10" fill="#4285f4"/>
        <path d="M12 5.2c.6 3.7 3.1 6.2 6.8 6.8-3.7.6-6.2 3.1-6.8 6.8-.6-3.7-3.1-6.2-6.8-6.8 3.7-.6 6.2-3.1 6.8-6.8Z" fill="#fff"/>
      </svg>`;
    default:
      return `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" aria-hidden="true">
        <circle cx="12" cy="12" r="10" fill="#6366f1"/>
        <path d="M8.5 14.5 12 7l3.5 7.5M9.7 12.2h4.6" stroke="#fff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
      </svg>`;
  }
}

/**
 * Fusionne les paramètres enregistrés avec les valeurs par défaut.
 * @param {object} stored
 * @returns {object}
 */
function mergeSettings(stored = {}) {
  return {
    mode: stored.mode || DEFAULT_SETTINGS.mode,
    theme: stored.theme || DEFAULT_SETTINGS.theme,
    apiKeys: {
      ...DEFAULT_SETTINGS.apiKeys,
      ...(stored.apiKeys || {})
    },
    models: {
      claude: (stored.models && stored.models.claude && stored.models.claude.length) ? stored.models.claude : [...DEFAULT_MODELS.claude],
      chatgpt: (stored.models && stored.models.chatgpt && stored.models.chatgpt.length) ? stored.models.chatgpt : [...DEFAULT_MODELS.chatgpt],
      gemini: (stored.models && stored.models.gemini && stored.models.gemini.length) ? stored.models.gemini : [...DEFAULT_MODELS.gemini]
    },
    selectedModels: {
      ...DEFAULT_SETTINGS.selectedModels,
      ...(stored.selectedModels || {})
    },
    customAis: Array.isArray(stored.customAis) ? stored.customAis : [],
    targetMode: stored.targetMode || DEFAULT_SETTINGS.targetMode,
    checkedAis: Array.isArray(stored.checkedAis) ? stored.checkedAis : [...DEFAULT_SETTINGS.checkedAis]
  };
}

/**
 * Retourne la liste complète des IA (intégrées + personnalisées).
 * @param {object} settings
 * @returns {Array<object>}
 */
function getAllAis(settings) {
  const custom = (settings.customAis || []).map((ai) => ({
    id: ai.id,
    name: ai.name,
    url: ai.url,
    baseUrl: (() => {
      try {
        return new URL(ai.url).origin;
      } catch {
        return ai.url;
      }
    })(),
    queryParam: ai.queryParam || null,
    color: ai.color || '#6366f1',
    supportsApi: false,
    builtin: false
  }));
  return [...BUILTIN_AIS, ...custom];
}
