/**
 * ============================================================================
 * SÉLECTEURS DOM DES SITES D'IA (Mode 1 : Compte)
 * ============================================================================
 * Ce fichier est volontairement séparé et facile à modifier.
 * Si un site (Claude, ChatGPT, Gemini...) change son interface et que l'envoi
 * automatique ne fonctionne plus :
 *   1. Ouvrez le site dans Chrome, faites clic droit sur la zone de texte -> Inspecter.
 *   2. Ajoutez le nouveau sélecteur CSS en tête du tableau `inputSelectors`.
 *   3. Faites pareil pour le bouton d'envoi dans `sendButtonSelectors`.
 *   4. Rechargez l'extension dans chrome://extensions.
 *
 * Les sélecteurs sont testés dans l'ordre du tableau (du plus précis au plus générique).
 */

window.MULTI_IA_SELECTORS = {
  claude: {
    id: 'claude',
    name: 'Claude',
    hosts: ['claude.ai'],
    // Zone de saisie ProseMirror / contenteditable de Claude
    inputSelectors: [
      'div.ProseMirror[contenteditable="true"]',
      'div[contenteditable="true"][data-testid="chat-input"]',
      'fieldset div[contenteditable="true"]',
      'div[contenteditable="true"][role="textbox"]',
      'div[contenteditable="true"]'
    ],
    // Bouton d'envoi de Claude
    sendButtonSelectors: [
      'button[aria-label="Send Message"]',
      'button[aria-label="Envoyer le message"]',
      'button[aria-label*="Send" i]',
      'button[aria-label*="Envoyer" i]',
      'button[data-testid="send-button"]',
      'fieldset button[type="button"]:not([disabled])'
    ],
    submitWithEnter: true,
    queryParam: 'q'
  },

  chatgpt: {
    id: 'chatgpt',
    name: 'ChatGPT',
    hosts: ['chatgpt.com', 'chat.openai.com'],
    // Zone de saisie ProseMirror / textarea de ChatGPT
    inputSelectors: [
      '#prompt-textarea',
      'div#prompt-textarea[contenteditable="true"]',
      'textarea#prompt-textarea',
      'div.ProseMirror[contenteditable="true"]',
      'form div[contenteditable="true"]',
      'form textarea'
    ],
    // Bouton d'envoi de ChatGPT
    sendButtonSelectors: [
      'button[data-testid="send-button"]',
      'button#composer-submit-button',
      'button[aria-label="Send prompt"]',
      'button[aria-label="Envoyer le prompt"]',
      'button[aria-label*="Send" i]',
      'button[aria-label*="Envoyer" i]',
      'form button[type="submit"]'
    ],
    submitWithEnter: true,
    queryParam: 'q'
  },

  gemini: {
    id: 'gemini',
    name: 'Gemini',
    hosts: ['gemini.google.com'],
    // Zone de saisie Quill / rich-textarea de Gemini
    inputSelectors: [
      'rich-textarea .ql-editor[contenteditable="true"]',
      '.ql-editor[contenteditable="true"]',
      'div[contenteditable="true"][role="textbox"]',
      'rich-textarea div[contenteditable="true"]',
      'textarea'
    ],
    // Bouton d'envoi de Gemini
    sendButtonSelectors: [
      'button.send-button',
      'button[aria-label="Send message"]',
      'button[aria-label="Envoyer le message"]',
      'button[aria-label*="Send" i]',
      'button[aria-label*="Envoyer" i]',
      'button[mattooltip*="Send" i]',
      'button[mattooltip*="Envoyer" i]',
      '.send-button-container button'
    ],
    submitWithEnter: true,
    queryParam: null
  },

  // Sélecteurs génériques utilisés pour les IA personnalisées (Perplexity, Mistral, DeepSeek, etc.)
  generic: {
    id: 'generic',
    name: 'IA personnalisée',
    hosts: [],
    inputSelectors: [
      'textarea:not([disabled]):not([readonly])',
      'div.ProseMirror[contenteditable="true"]',
      'div[contenteditable="true"][role="textbox"]',
      'div[contenteditable="true"]',
      'input[type="text"]:not([disabled])'
    ],
    sendButtonSelectors: [
      'button[type="submit"]:not([disabled])',
      'button[data-testid*="send" i]:not([disabled])',
      'button[aria-label*="Send" i]:not([disabled])',
      'button[aria-label*="Envoyer" i]:not([disabled])',
      'button[aria-label*="Submit" i]:not([disabled])'
    ],
    submitWithEnter: true,
    queryParam: null
  }
};
