# Multi-IA Side Panel (Extension Chrome MV3)

Extension Chrome (HTML / CSS / JavaScript vanilla, sans build) permettant d'interroger rapidement **Claude**, **ChatGPT**, **Gemini** (et vos propres IA) depuis le panneau latéral de n'importe quelle page web.

## Arborescence

```text
multi-ia-sidepanel/
├── manifest.json       # Configuration Manifest V3 (Side Panel, DNR, raccourci, menus)
├── background.js       # Service Worker (DNR, menu clic droit, contenu de page, popups)
├── defaults.js         # IA intégrées, modèles par défaut, prompts rapides
├── rules.json          # Règles declarativeNetRequest (suppression X-Frame-Options / CSP)
├── selectors.js        # Sélecteurs DOM de chaque site (fichier dédié facile à modifier)
├── content.js          # Script injecté dans les sites d'IA pour remplir et envoyer
├── sidepanel.html      # Interface du Side Panel
├── sidepanel.css       # Styles modernes (thèmes sombre & clair)
├── sidepanel.js        # Logique du Side Panel (Mode Compte & Mode API)
├── api.js              # Clients API streaming (Anthropic, OpenAI, Google Gemini)
├── markdown.js         # Rendu Markdown + coloration syntaxique + bouton Copier
├── options.html        # Page des paramètres (clés API, modèles, IA personnalisées)
├── options.css         # Styles de la page Options
├── options.js          # Logique de la page Options
├── icons/              # Icônes PNG (16, 32, 48, 128)
└── README.md
```

## 1. Charger l'extension dans Chrome

1. Ouvrez `chrome://extensions` dans Google Chrome.
2. Activez le **Mode développeur** (interrupteur en haut à droite).
3. Cliquez sur **Charger l'extension non empaquetée**.
4. Sélectionnez le dossier `multi-ia-sidepanel`.
5. Épinglez l'icône ou utilisez le raccourci **Ctrl+Shift+Y** (`Cmd+Shift+Y` sur Mac) pour ouvrir le panneau latéral.

## 2. Se connecter aux comptes (Mode 1 — par défaut)

- Au premier lancement, chaque onglet affiche le site officiel (`claude.ai`, `chatgpt.com`, `gemini.google.com`) dans une iframe.
- Connectez-vous normalement à votre compte : les cookies de session sont conservés par Chrome.
- **Si une page de connexion ou un site bloque l'iframe** (par exemple OAuth Google ou vérification anti-bot) :
  1. Cliquez sur le bouton **`↗ Popup`** en haut du panneau.
  2. Connectez-vous dans la fenêtre popup (ou continuez à l'utiliser directement — l'envoi automatique depuis le panneau fonctionne aussi vers cette popup).
  3. Revenez dans le panneau et cliquez sur **`↻`** pour recharger l'iframe avec votre session active.

## 3. Activer le Mode 2 (API directe)

1. Cliquez sur l'icône **⚙** (Paramètres) dans le panneau latéral.
2. Renseignez vos clés API (Anthropic, OpenAI et/ou Google AI Studio). Elles sont enregistrées uniquement en local dans `chrome.storage.local`.
3. Basculez sur le mode **API** via le bouton `Compte / API` en haut du panneau.

## 4. Réparer les sélecteurs si un site change

Les sites d'IA mettent souvent à jour leur HTML. Tous les sélecteurs sont isolés dans **`selectors.js`** :

1. Ouvrez le site concerné dans Chrome.
2. Faites clic droit sur la zone de texte → **Inspecter**, et notez son attribut unique (`id`, `data-testid`, `class`, `contenteditable="true"`...).
3. Ouvrez `selectors.js` et ajoutez ce sélecteur en haut de `inputSelectors` pour l'IA concernée.
4. Faites la même chose pour le bouton d'envoi dans `sendButtonSelectors`.
5. Allez dans `chrome://extensions` et cliquez sur le bouton **Recharger (↻)** de l'extension.
