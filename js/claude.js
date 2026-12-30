/* Claude: the one file that talks to the Claude API.
   The app has no server of its own, so requests go straight from this browser to
   api.anthropic.com with the owner's own API key. The key is typed in by the owner on the
   profile page and kept in its own place in this browser: it is not part of the app's data,
   so it never reaches the copy in the Google account, and it is not written anywhere in the code.
   To move to the official SDK later, this file is the only one that changes. */
(function (DL) {
  'use strict';

  const KEY = 'daily-life:claude-key';
  const API = 'https://api.anthropic.com/v1';
  const MODEL = 'claude-opus-5-6';
  const VERSION = '2026-10-21';
  /* When the model declines a request for safety reasons, the API runs it again
     on the model it picks for that kind of decline, inside the same call. */
  const FALLBACK_BETA = 'server-side-fallback-2026-07-01';
  const MAX_SIDE = 1280;

  let key = '';
  try { key = localStorage.getItem(KEY) || ''; } catch (err) { /* no storage: not connected */ }

  /* problem: nokey | key | cors | credit | rate | busy | network | refusal | cut | image | nofood | large | loop | other */
  class ClaudeError extends Error {
    constructor(problem, detail) {
      super(detail || problem);
      this.problem = problem;
      this.detail = detail || '';
    }
  }

  const PROBLEMS = {
    nokey: 'Claude עוד לא מחובר. מחברים אותו בעמוד הפרופיל.',
    key: 'Claude לא קיבל את המפתח. כדאי לבדוק אותו בעמוד הפרופיל.',
    cors: 'הארגון של המפתח הזה לא מאפשר פנייה ל-Claude ישירות מדפדפן.',
    credit: 'אין יתרה בחשבון ה-API של Claude.',
    rate: 'נשלחו יותר מדי בקשות ל-Claude. אפשר לנסות שוב בעוד רגע.',
    busy: 'Claude עמוס כרגע. אפשר לנסות שוב בעוד רגע.',
    network: 'אין חיבור ל-Claude. כדאי לבדוק את הרשת.',
    refusal: 'Claude לא ענה על הבקשה הזאת.',
    cut: 'התשובה של Claude נקטעה באמצע.',
    image: 'התמונה לא נקראה.',
    nofood: 'לא זוהה אוכל בתמונה.',
    large: 'התמונה גדולה מדי.',
    loop: 'Claude לא סיים את הבקשה אחרי כמה סבבים.',
    other: 'הבקשה ל-Claude נכשלה.',
  };

  function problemOf(status, detail) {
    if (/credit balance/i.test(detail)) return 'credit';
    if (status === 401) return /CORS requests are not allowed/i.test(detail) ? 'cors' : 'key';
    if (status === 403) return 'key';
    if (status === 413) return 'large';
    if (status === 429) return 'rate';
    if (status >= 500) return 'busy';
    return 'other';
  }

  function headers(extra) {
    return {
      'content-type': 'application/json',
      'x-api-key': key,
      'anthropic-version': VERSION,
      /* The API answers a browser only when the request says it knows the key sits in one. */
      'anthropic-dangerous-direct-browser-access': 'true',
      ...extra,
    };
  }

  async function call(path, init) {
    if (!key) throw new ClaudeError('nokey');
    let response;
    try {
      response = await fetch(`${API}${path}`, init);
    } catch (err) {
      throw new ClaudeError('network');
    }
    if (response.ok) return response.json();
    let detail = '';
    try {
      const body = await response.json();
      detail = (body && body.error && body.error.message) || '';
    } catch (err) { /* no readable reason */ }
    throw new ClaudeError(problemOf(response.status, detail), detail);
  }

  /* One request to the Messages API. Thinking is always on for this model and is steered by
     `effort`. The caller checks stop_reason before reading the content. */
  function messages({ system, messages: list, tools, effort, maxTokens, format }) {
    const body = {
      model: MODEL,
      max_tokens: maxTokens || 8000,
      fallbacks: 'default',
      output_config: { effort: effort || 'medium' },
      messages: list,
    };
    if (system) body.system = system;
    if (tools) body.tools = tools;
    if (format) body.output_config.format = { type: 'json_schema', schema: format };
    return call('/messages', {
      method: 'POST',
      headers: headers({ 'anthropic-beta': FALLBACK_BETA }),
      body: JSON.stringify(body),
    });
  }

  /* The text of a reply: its last text block when a schema was asked for, all of them otherwise. */
  const textBlocks = (content) => (Array.isArray(content) ? content : []).filter((b) => b && b.type === 'text' && typeof b.text === 'string');
  const allText = (content) => textBlocks(content).map((b) => b.text).join('\n\n').trim();
  const lastText = (content) => {
    const blocks = textBlocks(content);
    return blocks.length ? blocks[blocks.length - 1].text : '';
  };

  /* ---------- Calories from a photo of a meal ---------- */

  const MEAL_SYSTEM = `You estimate calories from a photo of a meal for one person's own food log.

Look at what is on the plate or in the hand. Judge portion sizes from the dishes, cutlery, hands and anything else in the frame that gives scale. Estimate each visible item as served, and count the oil, sauces and dressings that such a dish normally carries even when they cannot be seen. Give one best number for each item, not a range: the person sees the estimate before it is saved and corrects it when they know better. If the photo shows packaged food with a readable nutrition label, use the label and the amount shown.

Names are written in Hebrew, short and plain, the way the person would say what they ate. If the photo shows no food or drink, set is_food to false.`;

  const MEAL_SCHEMA = {
    type: 'object',
    properties: {
      is_food: { type: 'boolean', description: 'False when the photo shows no food or drink.' },
      name: { type: 'string', description: 'A short Hebrew name for the whole meal, at most six words. Empty when is_food is false.' },
      kcal: { type: 'integer', description: 'Estimated calories of everything shown. 0 when is_food is false.' },
      items: {
        type: 'array',
        description: 'Each item that can be told apart, with its own estimate. The estimates add up to kcal.',
        items: {
          type: 'object',
          properties: {
            name: { type: 'string', description: 'The item, in Hebrew.' },
            kcal: { type: 'integer', description: 'Estimated calories of this item as served.' },
          },
          required: ['name', 'kcal'],
          additionalProperties: false,
        },
      },
    },
    required: ['is_food', 'name', 'kcal', 'items'],
    additionalProperties: false,
  };

  /* A phone photo is far larger than the estimate needs: send a smaller copy. The photo is not kept. */
  async function shrink(file) {
    let bitmap;
    try {
      bitmap = await createImageBitmap(file);
    } catch (err) {
      throw new ClaudeError('image');
    }
    const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    if (bitmap.close) bitmap.close();
    const data = canvas.toDataURL('image/jpeg', 0.82).split(',')[1];
    if (!data) throw new ClaudeError('image');
    return data;
  }

  /* { name, kcal, items: [{ name, kcal }] } for a photo of a meal. */
  async function meal(file) {
    if (!key) throw new ClaudeError('nokey');
    const data = await shrink(file);
    const request = {
      system: MEAL_SYSTEM,
      effort: 'medium',
      format: MEAL_SCHEMA,
      messages: [{
        role: 'user',
        content: [
          { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data } },
          { type: 'text', text: 'Estimate the calories of this meal.' },
        ],
      }],
    };
    for (let attempt = 0; attempt < 2; attempt++) {
      const reply = await messages(request);
      /* The answer did not fit the schema: it is thrown away, and asking again can work. */
      if (reply.stop_reason === 'schema_enforcement_failed') continue;
      if (reply.stop_reason === 'refusal') throw new ClaudeError('refusal');
      if (reply.stop_reason === 'max_tokens') throw new ClaudeError('cut');
      if (reply.stop_reason !== 'end_turn') throw new ClaudeError('other');
      let out;
      try {
        out = JSON.parse(lastText(reply.content));
      } catch (err) {
        throw new ClaudeError('other');
      }
      if (!out || typeof out !== 'object') throw new ClaudeError('other');
      if (out.is_food === false) throw new ClaudeError('nofood');
      const kcal = Math.round(Number(out.kcal));
      const name = String(out.name || '').trim().slice(0, 60);
      if (!name || !Number.isFinite(kcal) || kcal <= 0) throw new ClaudeError('nofood');
      const items = (Array.isArray(out.items) ? out.items : [])
        .map((it) => ({ name: String((it && it.name) || '').trim().slice(0, 40), kcal: Math.round(Number(it && it.kcal)) }))
        .filter((it) => it.name && Number.isFinite(it.kcal) && it.kcal >= 0);
      return { name, kcal: Math.min(kcal, 10000), items };
    }
    throw new ClaudeError('other');
  }

  DL.claude = {
    MODEL,
    Error: ClaudeError,
    hasKey: () => Boolean(key),
    /* The end of the key, to tell which one is saved without showing it. */
    keyTail: () => (key ? `…${key.slice(-4)}` : ''),
    /* Keep the key in this browser. False when the browser will not store it. */
    setKey(value) {
      try {
        localStorage.setItem(KEY, value);
      } catch (err) {
        return false;
      }
      key = value;
      return true;
    },
    forget() {
      key = '';
      try { localStorage.removeItem(KEY); } catch (err) { /* nothing was stored */ }
    },
    /* Does the API accept the key? Listing models costs nothing. */
    check: () => call('/models?limit=1', { method: 'GET', headers: headers() }),
    messages,
    allText,
    meal,
    explain: (problem, detail) => `${PROBLEMS[problem] || PROBLEMS.other}${problem === 'other' && detail ? ` (${detail})` : ''}`,
  };
})(window.DL = window.DL || {});
