/**
 * Content Script injecté dans les sites d'IA (dans les iframes du Side Panel
 * et dans les fenêtres popup de secours).
 * Reçoit les prompts depuis l'extension, remplit la zone de saisie et déclenche l'envoi.
 */

(function initMultiIaContentScript() {
  // Évite une double initialisation si le script est réinjecté dynamiquement
  if (window.__MULTI_IA_CONTENT_LOADED__) return;
  window.__MULTI_IA_CONTENT_LOADED__ = true;

  const SELECTORS = window.MULTI_IA_SELECTORS || {};

  /**
   * Identifie la configuration de sélecteurs correspondant au domaine courant.
   * @returns {object}
   */
  function detectSiteConfig() {
    const hostname = window.location.hostname.toLowerCase();
    for (const key of Object.keys(SELECTORS)) {
      if (key === 'generic') continue;
      const cfg = SELECTORS[key];
      if (cfg.hosts && cfg.hosts.some((h) => hostname === h || hostname.endsWith('.' + h))) {
        return cfg;
      }
    }
    return SELECTORS.generic || {
      id: 'generic',
      inputSelectors: ['textarea', 'div[contenteditable="true"]'],
      sendButtonSelectors: ['button[type="submit"]'],
      submitWithEnter: true
    };
  }

  /**
   * Vérifie si un élément est visible et interactif dans le DOM.
   * @param {Element|null} el
   * @returns {boolean}
   */
  function isElementVisible(el) {
    if (!el) return false;
    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
      return false;
    }
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  }

  /**
   * Recherche le premier élément visible correspondant à une liste de sélecteurs.
   * @param {string[]} selectorList
   * @returns {HTMLElement|null}
   */
  function findFirstVisible(selectorList) {
    for (const selector of selectorList) {
      try {
        const matches = document.querySelectorAll(selector);
        for (const el of matches) {
          if (isElementVisible(el)) {
            return el;
          }
        }
      } catch {
        // Ignore un sélecteur CSS invalide
      }
    }
    return null;
  }

  /**
   * Attend qu'un élément apparaisse dans le DOM (utile pendant le chargement SPA).
   * @param {string[]} selectorList
   * @param {number} timeoutMs
   * @returns {Promise<HTMLElement|null>}
   */
  function waitForElement(selectorList, timeoutMs = 4500) {
    return new Promise((resolve) => {
      const immediate = findFirstVisible(selectorList);
      if (immediate) return resolve(immediate);

      const start = Date.now();
      const timer = setInterval(() => {
        const found = findFirstVisible(selectorList);
        if (found) {
          clearInterval(timer);
          resolve(found);
        } else if (Date.now() - start >= timeoutMs) {
          clearInterval(timer);
          resolve(null);
        }
      }, 180);
    });
  }

  /**
   * Remplit proprement un champ <textarea>, <input> ou contenteditable (ProseMirror, Quill, React).
   * @param {HTMLElement} el
   * @param {string} text
   */
  function fillInputElement(el, text) {
    el.focus();

    const tag = el.tagName.toLowerCase();
    if (tag === 'textarea' || tag === 'input') {
      // Utilise le setter natif pour déclencher la détection d'état React / Vue
      const proto = tag === 'textarea'
        ? window.HTMLTextAreaElement.prototype
        : window.HTMLInputElement.prototype;
      const nativeSetter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
      if (nativeSetter) {
        nativeSetter.call(el, text);
      } else {
        el.value = text;
      }
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      return;
    }

    // Champ contenteditable (Claude, ChatGPT, Gemini...)
    try {
      const selection = window.getSelection();
      const range = document.createRange();
      range.selectNodeContents(el);
      selection.removeAllRanges();
      selection.addRange(range);

      // execCommand('insertText') reste la méthode la plus fiable avec ProseMirror et Quill
      const inserted = document.execCommand('insertText', false, text);
      if (!inserted) {
        throw new Error('execCommand insertText non supporté');
      }
    } catch {
      // Repli DOM direct si execCommand échoue
      el.textContent = '';
      const lines = text.split('\n');
      lines.forEach((line) => {
        const p = document.createElement('p');
        p.textContent = line || '\u200B';
        el.appendChild(p);
      });
    }

    el.dispatchEvent(new InputEvent('input', {
      bubbles: true,
      cancelable: true,
      inputType: 'insertText',
      data: text
    }));
  }

  /**
   * Vérifie si un bouton d'envoi est cliquable (non désactivé).
   * @param {HTMLElement|null} btn
   * @returns {boolean}
   */
  function isButtonEnabled(btn) {
    if (!btn) return false;
    if (btn.disabled) return false;
    if (btn.getAttribute('aria-disabled') === 'true') return false;
    return true;
  }

  /**
   * Déclenche l'envoi du prompt (clic sur le bouton ou touche Entrée en repli).
   * @param {HTMLElement} inputEl
   * @param {object} siteConfig
   * @returns {Promise<boolean>}
   */
  async function triggerSubmit(inputEl, siteConfig) {
    // Attend un court instant que l'interface active le bouton d'envoi après la saisie
    const maxAttempts = 10;
    for (let i = 0; i < maxAttempts; i++) {
      const btn = findFirstVisible(siteConfig.sendButtonSelectors || []);
      if (btn && isButtonEnabled(btn)) {
        btn.click();
        return true;
      }
      await new Promise((r) => setTimeout(r, 120));
    }

    // Repli : simulation de la touche Entrée si autorisée
    if (siteConfig.submitWithEnter !== false) {
      inputEl.focus();
      const keyEventInit = {
        key: 'Enter',
        code: 'Enter',
        keyCode: 13,
        which: 13,
        bubbles: true,
        cancelable: true
      };
      inputEl.dispatchEvent(new KeyboardEvent('keydown', keyEventInit));
      inputEl.dispatchEvent(new KeyboardEvent('keypress', keyEventInit));
      inputEl.dispatchEvent(new KeyboardEvent('keyup', keyEventInit));
      return true;
    }

    return false;
  }

  /**
   * Vérifie si ce frame correspond à la cible demandée par le Side Panel.
   * @param {object} msg
   * @param {object} siteConfig
   * @returns {boolean}
   */
  function matchesTarget(msg, siteConfig) {
    const currentHost = window.location.hostname.toLowerCase();
    if (msg.targetAiId && siteConfig.id !== 'generic' && msg.targetAiId === siteConfig.id) {
      return true;
    }
    if (msg.targetHost) {
      const expected = msg.targetHost.toLowerCase();
      return currentHost === expected || currentHost.endsWith('.' + expected);
    }
    return false;
  }

  /**
   * Exécute l'injection et l'envoi d'un prompt sur la page courante.
   * @param {string} prompt
   * @param {object} siteConfig
   * @returns {Promise<{ok: boolean, aiId?: string, error?: string}>}
   */
  async function handleInjectAndSend(prompt, siteConfig) {
    try {
      const inputEl = await waitForElement(siteConfig.inputSelectors || [], 4500);
      if (!inputEl) {
        return {
          ok: false,
          error: `Zone de saisie introuvable sur ${window.location.hostname}. Vérifiez que vous êtes connecté ou mettez à jour selectors.js.`
        };
      }

      fillInputElement(inputEl, prompt);
      const sent = await triggerSubmit(inputEl, siteConfig);

      if (!sent) {
        return {
          ok: false,
          error: `Texte saisi, mais bouton d'envoi introuvable sur ${window.location.hostname}.`
        };
      }

      return { ok: true, aiId: siteConfig.id };
    } catch (err) {
      return {
        ok: false,
        error: err?.message || 'Erreur inconnue lors de l\'injection du prompt.'
      };
    }
  }

  // ---------------------------------------------------------------------------
  // Canal 1 : window.postMessage (pour les iframes intégrées dans le Side Panel)
  // ---------------------------------------------------------------------------
  const EXTENSION_ORIGIN = `chrome-extension://${chrome.runtime.id}`;

  window.addEventListener('message', (event) => {
    // Sécurité : n'accepte que les messages provenant de notre propre extension
    if (event.origin !== EXTENSION_ORIGIN) return;
    const msg = event.data;
    if (!msg || msg.source !== 'multi-ia-sidepanel') return;

    const siteConfig = detectSiteConfig();

    if (msg.type === 'PING_AI_FRAME') {
      event.source?.postMessage({
        source: 'multi-ia-content',
        type: 'PONG_AI_FRAME',
        requestId: msg.requestId,
        ok: true,
        aiId: siteConfig.id,
        host: window.location.hostname
      }, EXTENSION_ORIGIN);
      return;
    }

    if (msg.type === 'INJECT_AND_SEND_PROMPT') {
      handleInjectAndSend(msg.prompt, siteConfig).then((result) => {
        event.source?.postMessage({
          source: 'multi-ia-content',
          type: 'PROMPT_RESULT',
          requestId: msg.requestId,
          ...result
        }, EXTENSION_ORIGIN);
      });
    }
  });

  // Signale immédiatement au Side Panel parent que l'iframe a bien chargé le script
  if (window.self !== window.top) {
    try {
      const siteConfig = detectSiteConfig();
      window.parent.postMessage({
        source: 'multi-ia-content',
        type: 'FRAME_READY',
        aiId: siteConfig.id,
        host: window.location.hostname
      }, EXTENSION_ORIGIN);
    } catch {
      // Ignore si le parent n'est pas l'extension
    }
  }

  // ---------------------------------------------------------------------------
  // Canal 2 : chrome.runtime.onMessage (pour les fenêtres popup de secours)
  // ---------------------------------------------------------------------------
  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (!msg || typeof msg !== 'object') return;

    const siteConfig = detectSiteConfig();

    if (msg.type === 'PING_AI_FRAME') {
      if (matchesTarget(msg, siteConfig)) {
        sendResponse({
          ok: true,
          aiId: siteConfig.id,
          host: window.location.hostname
        });
      }
      return;
    }

    if (msg.type === 'INJECT_AND_SEND_PROMPT') {
      if (!matchesTarget(msg, siteConfig)) {
        return;
      }

      handleInjectAndSend(msg.prompt, siteConfig).then(sendResponse);
      return true; // Réponse asynchrone
    }
  });
})();
