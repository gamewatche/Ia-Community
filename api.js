/**
 * Clients API en streaming (Mode 2 : API directe) pour :
 * - Anthropic (Claude)
 * - OpenAI (ChatGPT)
 * - Google Gemini
 *
 * Toutes les clés API sont lues depuis chrome.storage.local et ne transitent
 * que directement vers les serveurs officiels de chaque fournisseur.
 */

(function attachApiClients() {
  /**
   * Analyse un flux Server-Sent Events (SSE) ligne par ligne.
   * @param {ReadableStream} body
   * @param {(dataStr: string) => void} onData
   */
  async function readSseStream(body, onData) {
    const reader = body.getReader();
    const decoder = new TextDecoder('utf-8');
    let buffer = '';

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() || '';

      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line || !line.startsWith('data:')) continue;
        const dataStr = line.slice(5).trim();
        if (!dataStr || dataStr === '[DONE]') continue;
        onData(dataStr);
      }
    }

    // Traite un éventuel reliquat en fin de flux
    const tail = buffer.trim();
    if (tail.startsWith('data:')) {
      const dataStr = tail.slice(5).trim();
      if (dataStr && dataStr !== '[DONE]') {
        onData(dataStr);
      }
    }
  }

  /**
   * Formate un message d'erreur HTTP lisible en français.
   * @param {Response} response
   * @param {string} providerName
   * @returns {Promise<Error>}
   */
  async function buildHttpError(response, providerName) {
    let detail = '';
    try {
      const json = await response.json();
      detail = json?.error?.message || json?.message || JSON.stringify(json);
    } catch {
      try {
        detail = await response.text();
      } catch {
        detail = '';
      }
    }

    if (response.status === 401 || response.status === 403) {
      return new Error(`${providerName} : clé API invalide ou non autorisée (${response.status}). Vérifiez vos paramètres.`);
    }
    if (response.status === 429) {
      return new Error(`${providerName} : limite de requêtes ou quota dépassé (429).`);
    }
    return new Error(`${providerName} : erreur HTTP ${response.status}${detail ? ' — ' + detail.slice(0, 220) : ''}`);
  }

  /**
   * Appel streaming vers l'API Anthropic (Claude).
   */
  async function streamClaude({ apiKey, model, messages, onChunk, signal }) {
    const formattedMessages = messages.map((m) => ({
      role: m.role === 'assistant' ? 'assistant' : 'user',
      content: m.content
    }));

    const response = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true'
      },
      body: JSON.stringify({
        model,
        max_tokens: 4096,
        stream: true,
        messages: formattedMessages
      }),
      signal
    });

    if (!response.ok) {
      throw await buildHttpError(response, 'Claude (Anthropic)');
    }

    let fullText = '';
    await readSseStream(response.body, (dataStr) => {
      try {
        const evt = JSON.parse(dataStr);
        if (evt.type === 'content_block_delta' && evt.delta?.type === 'text_delta' && evt.delta.text) {
          fullText += evt.delta.text;
          onChunk(evt.delta.text, fullText);
        }
      } catch {
        // Ignore les événements SSE non JSON
      }
    });

    return fullText;
  }

  /**
   * Appel streaming vers l'API OpenAI (ChatGPT).
   */
  async function streamOpenAI({ apiKey, model, messages, onChunk, signal }) {
    const formattedMessages = messages.map((m) => ({
      role: m.role === 'assistant' ? 'assistant' : 'user',
      content: m.content
    }));

    const response = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${apiKey}`
      },
      body: JSON.stringify({
        model,
        stream: true,
        messages: formattedMessages
      }),
      signal
    });

    if (!response.ok) {
      throw await buildHttpError(response, 'ChatGPT (OpenAI)');
    }

    let fullText = '';
    await readSseStream(response.body, (dataStr) => {
      try {
        const evt = JSON.parse(dataStr);
        const delta = evt.choices?.[0]?.delta?.content;
        if (delta) {
          fullText += delta;
          onChunk(delta, fullText);
        }
      } catch {
        // Ignore
      }
    });

    return fullText;
  }

  /**
   * Appel streaming vers l'API Google Gemini.
   */
  async function streamGemini({ apiKey, model, messages, onChunk, signal }) {
    const contents = messages.map((m) => ({
      role: m.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: m.content }]
    }));

    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse&key=${encodeURIComponent(apiKey)}`;

    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ contents }),
      signal
    });

    if (!response.ok) {
      throw await buildHttpError(response, 'Google Gemini');
    }

    let fullText = '';
    await readSseStream(response.body, (dataStr) => {
      try {
        const evt = JSON.parse(dataStr);
        const parts = evt.candidates?.[0]?.content?.parts || [];
        for (const part of parts) {
          if (part.text) {
            fullText += part.text;
            onChunk(part.text, fullText);
          }
        }
      } catch {
        // Ignore
      }
    });

    return fullText;
  }

  /**
   * Point d'entrée unifié pour envoyer une conversation en streaming vers une IA.
   * @param {object} params
   * @param {string} params.aiId - 'claude' | 'chatgpt' | 'gemini'
   * @param {string} params.apiKey
   * @param {string} params.model
   * @param {Array<{role: string, content: string}>} params.messages
   * @param {(chunk: string, fullText: string) => void} params.onChunk
   * @param {AbortSignal} [params.signal]
   * @returns {Promise<string>}
   */
  async function streamChat({ aiId, apiKey, model, messages, onChunk, signal }) {
    if (!apiKey || !apiKey.trim()) {
      throw new Error(`Clé API manquante pour ${aiId}. Ajoutez-la dans les Options de l'extension.`);
    }

    switch (aiId) {
      case 'claude':
        return streamClaude({ apiKey: apiKey.trim(), model, messages, onChunk, signal });
      case 'chatgpt':
        return streamOpenAI({ apiKey: apiKey.trim(), model, messages, onChunk, signal });
      case 'gemini':
        return streamGemini({ apiKey: apiKey.trim(), model, messages, onChunk, signal });
      default:
        throw new Error(`Le Mode API n'est pas configuré pour cette IA personnalisée. Utilisez le Mode Compte.`);
    }
  }

  window.MultiIaApi = {
    streamChat
  };
})();
