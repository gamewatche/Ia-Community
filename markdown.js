/**
 * Moteur de rendu Markdown léger sans dépendance externe (Mode 2 : API).
 * Gère : titres, gras, italique, barré, listes, citations, liens, tableaux,
 * code inline, blocs de code avec coloration syntaxique basique et bouton Copier.
 */

(function attachMarkdownRenderer() {
  /**
   * Échappe les caractères HTML pour éviter toute injection XSS.
   * @param {string} str
   * @returns {string}
   */
  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  /**
   * Coloration syntaxique légère pour les blocs de code.
   * @param {string} code
   * @returns {string} HTML coloré
   */
  function highlightCode(code) {
    let html = escapeHtml(code);

    // Sauvegarde des chaînes de caractères et commentaires via des jetons temporaires
    const tokens = [];
    const stash = (cls, match) => {
      const idx = tokens.length;
      tokens.push(`<span class="tok-${cls}">${match}</span>`);
      return `\u0000TOK${idx}\u0000`;
    };

    // Commentaires multi-lignes /* ... */
    html = html.replace(/\/\*[\s\S]*?\*\//g, (m) => stash('comment', m));
    // Commentaires simple ligne // ... ou # ... (hors HTML entities)
    html = html.replace(/(^|[^\w&])(\/\/.*$|#.*$)/gm, (_, pre, c) => pre + stash('comment', c));
    // Chaînes entre guillemets ou backticks
    html = html.replace(/(&quot;(?:\\.|[^&]|&(?!quot;))*?&quot;|&#39;(?:\\.|[^&]|&(?!#39;))*?&#39;|`(?:\\.|[^`])*?`)/g, (m) => stash('string', m));

    // Mots-clés courants (JS, TS, Python, SQL, C, Java, Rust, Go...)
    const keywords = /\b(const|let|var|function|return|if|else|for|while|do|switch|case|break|continue|class|extends|new|try|catch|finally|throw|async|await|import|from|export|default|def|elif|pass|with|as|lambda|yield|True|False|None|true|false|null|undefined|public|private|static|void|int|float|string|boolean|struct|enum|fn|pub|mut|match|SELECT|FROM|WHERE|INSERT|UPDATE|DELETE|JOIN)\b/g;
    html = html.replace(keywords, '<span class="tok-keyword">$1</span>');

    // Nombres
    html = html.replace(/\b(\d+(?:\.\d+)?)\b/g, '<span class="tok-number">$1</span>');

    // Restaure les chaînes et commentaires
    html = html.replace(/\u0000TOK(\d+)\u0000/g, (_, idx) => tokens[Number(idx)] || '');

    return html;
  }

  /**
   * Formate le Markdown inline (gras, italique, code inline, liens, barré).
   * @param {string} text
   * @returns {string}
   */
  function renderInline(text) {
    const inlineCodes = [];
    let out = escapeHtml(text);

    // Protège le code inline `...`
    out = out.replace(/`([^`\n]+)`/g, (_, code) => {
      const idx = inlineCodes.length;
      inlineCodes.push(`<code class="md-inline-code">${code}</code>`);
      return `\u0000IC${idx}\u0000`;
    });

    // Liens [texte](url) - uniquement http(s)
    out = out.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g,
      '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');

    // Gras + Italique ***texte***
    out = out.replace(/\*\*\*([^*]+)\*\*\*/g, '<strong><em>$1</em></strong>');
    // Gras **texte**
    out = out.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    // Italique *texte*
    out = out.replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, '$1<em>$2</em>');
    // Barré ~~texte~~
    out = out.replace(/~~([^~]+)~~/g, '<del>$1</del>');

    // Restaure le code inline
    out = out.replace(/\u0000IC(\d+)\u0000/g, (_, idx) => inlineCodes[Number(idx)] || '');
    return out;
  }

  /**
   * Convertit un texte Markdown complet en HTML sécurisé.
   * @param {string} markdown
   * @returns {string}
   */
  function renderMarkdown(markdown) {
    if (!markdown) return '';

    // 1. Extrait les blocs de code ```lang ... ```
    const codeBlocks = [];
    const textWithPlaceholders = String(markdown).replace(
      /```([a-zA-Z0-9_+-]*)\n?([\s\S]*?)```/g,
      (_, lang, code) => {
        const idx = codeBlocks.length;
        const cleanLang = escapeHtml(lang || 'code');
        const trimmedCode = code.replace(/\n$/, '');
        const encodedRaw = encodeURIComponent(trimmedCode);
        codeBlocks.push(
          `<div class="md-code-block">` +
            `<div class="md-code-header">` +
              `<span class="md-code-lang">${cleanLang}</span>` +
              `<button type="button" class="md-copy-code-btn" data-code="${encodedRaw}" title="Copier le code">Copier</button>` +
            `</div>` +
            `<pre><code>${highlightCode(trimmedCode)}</code></pre>` +
          `</div>`
        );
        return `\n\u0000CB${idx}\u0000\n`;
      }
    );

    const lines = textWithPlaceholders.split('\n');
    const htmlParts = [];
    let inUl = false;
    let inOl = false;

    const closeLists = () => {
      if (inUl) {
        htmlParts.push('</ul>');
        inUl = false;
      }
      if (inOl) {
        htmlParts.push('</ol>');
        inOl = false;
      }
    };

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const trimmed = line.trim();

      // Bloc de code pré-rendu
      const cbMatch = trimmed.match(/^\u0000CB(\d+)\u0000$/);
      if (cbMatch) {
        closeLists();
        htmlParts.push(codeBlocks[Number(cbMatch[1])]);
        continue;
      }

      if (!trimmed) {
        closeLists();
        continue;
      }

      // Ligne horizontale
      if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
        closeLists();
        htmlParts.push('<hr>');
        continue;
      }

      // Titres # à ####
      const headingMatch = trimmed.match(/^(#{1,4})\s+(.+)$/);
      if (headingMatch) {
        closeLists();
        const level = headingMatch[1].length;
        htmlParts.push(`<h${level}>${renderInline(headingMatch[2])}</h${level}>`);
        continue;
      }

      // Citation >
      if (trimmed.startsWith('>')) {
        closeLists();
        htmlParts.push(`<blockquote>${renderInline(trimmed.replace(/^>\s?/, ''))}</blockquote>`);
        continue;
      }

      // Liste à puces
      const ulMatch = trimmed.match(/^[-*+]\s+(.+)$/);
      if (ulMatch) {
        if (inOl) {
          htmlParts.push('</ol>');
          inOl = false;
        }
        if (!inUl) {
          htmlParts.push('<ul>');
          inUl = true;
        }
        htmlParts.push(`<li>${renderInline(ulMatch[1])}</li>`);
        continue;
      }

      // Liste numérotée
      const olMatch = trimmed.match(/^\d+\.\s+(.+)$/);
      if (olMatch) {
        if (inUl) {
          htmlParts.push('</ul>');
          inUl = false;
        }
        if (!inOl) {
          htmlParts.push('<ol>');
          inOl = true;
        }
        htmlParts.push(`<li>${renderInline(olMatch[1])}</li>`);
        continue;
      }

      // Paragraphe standard
      closeLists();
      htmlParts.push(`<p>${renderInline(line)}</p>`);
    }

    closeLists();
    return htmlParts.join('\n');
  }

  window.MultiIaMarkdown = {
    render: renderMarkdown,
    escapeHtml
  };
})();
