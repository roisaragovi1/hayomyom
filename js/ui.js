/* Small building blocks shared by the pages. Everything returns HTML text. */
(function (DL) {
  'use strict';

  const { esc, dates } = DL;

  const DIRECTIONAL = ['prev', 'next'];
  const icon = (name) => `<svg class="icon${DIRECTIONAL.includes(name) ? ' icon--dir' : ''}" aria-hidden="true" focusable="false"><use href="#i-${name}"/></svg>`;

  const dataAttrs = (data) => Object.entries(data || {})
    .map(([key, value]) => ` data-${key}="${esc(value)}"`).join('');

  /* One numbered cell of a strip. With `action` it is a button, otherwise a list item.
     states: hole | todo | miss | today | event | blank */
  function cell({ n, states, label, action, data, pressed, disabled }) {
    const cls = ['cell'].concat((states || []).map((s) => `is-${s}`)).join(' ');
    const number = `<span class="cell__n" aria-hidden="true">${n}</span>`;
    if (action) {
      return `<button type="button" class="${cls}" data-action="${action}"${dataAttrs(data)}`
        + ` aria-pressed="${pressed ? 'true' : 'false'}" aria-label="${esc(label)}"${disabled ? ' disabled' : ''}>${number}</button>`;
    }
    return `<li class="${cls}"${dataAttrs(data)}>${number}<span class="sr-only">${esc(label)}</span></li>`;
  }

  const blank = (tag) => `<${tag} class="cell is-blank" aria-hidden="true"></${tag}>`;

  const weekHead = () => `<div class="strip strip--head" aria-hidden="true">${
    dates.WEEKDAYS.map((d) => `<span>${d}</span>`).join('')}</div>`;

  /* [{ state: 'hole', text: 'On pace' }] */
  const legend = (items) => `<ul class="legend">${items.map((item) =>
    `<li><span class="cell cell--key is-${item.state}" aria-hidden="true"></span>${esc(item.text)}</li>`).join('')}</ul>`;

  /* Ten cells; `share` is 0 to 1. */
  function meter(share, label) {
    const part = Math.max(0, Math.min(1, share));
    /* Round down, so a full bar only ever means used up. */
    let on = part >= 1 ? 10 : Math.floor(part * 10 + 1e-9);
    if (share > 0 && on === 0) on = 1;
    const cells = Array.from({ length: 10 }, (_, i) => `<i${i < on ? ' class="on"' : ''}></i>`).join('');
    return `<div class="meter" role="img" aria-label="${esc(label)}">${cells}</div>`;
  }

  function section({ title, aside, body, id }) {
    return `<section class="section"${id ? ` id="${id}"` : ''}>
      <div class="section__head">
        <h2 class="h2">${esc(title)}</h2>
        ${aside ? `<p class="section__aside">${aside}</p>` : ''}
      </div>
      ${body}
    </section>`;
  }

  /* `bad` is the key of the field the form's error is about; that field is marked for
     assistive technology and gets a heavier border. */
  function field({ label, name, type, value, attrs, hint, full, options, bad, hideLabel }) {
    const id = `f-${name}`;
    const invalid = bad === id ? ' aria-invalid="true" aria-describedby="form-error"' : '';
    const common = `class="input" id="${id}" name="${name}" data-key="${id}"${invalid}`;
    const control = options
      ? `<select ${common}>${options.map((o) =>
        `<option value="${esc(o.value)}"${o.value === value ? ' selected' : ''}>${esc(o.label)}</option>`).join('')}</select>`
      : `<input ${common} type="${type || 'text'}" value="${esc(value == null ? '' : value)}" ${attrs || ''}>`;
    return `<div class="field${full ? ' field--full' : ''}">
      <label class="${hideLabel ? 'sr-only' : 'field__label'}" for="${id}">${esc(label)}</label>
      ${control}
      ${hint ? `<p class="field__hint">${esc(hint)}</p>` : ''}
    </div>`;
  }

  /* Two choices side by side; the one that is on is printed solid.
     `change` names the page action to run when the choice changes. */
  function choice({ legend, name, value, options, change }) {
    return `<fieldset class="choice">
      <legend class="sr-only">${esc(legend)}</legend>
      <div class="choice__set">${options.map((o) => `<label class="choice__item">
        <input type="radio" name="${name}" value="${esc(o.value)}" data-key="f-${name}-${esc(o.value)}"${
          change ? ` data-change="${change}"` : ''}${o.value === value ? ' checked' : ''}>
        <span>${esc(o.label)}</span>
      </label>`).join('')}</div>
    </fieldset>`;
  }

  const error = (text) => (text
    ? `<p class="error" id="form-error" role="alert">${icon('alert')}<span>${esc(text)}</span></p>`
    : '');

  /* A one-line confirmation with a way back. The way back says what it undoes
     ("ביטול ההוספה", or "שחזור" after a removal), so it is not mistaken for a form's "ביטול". */
  const notice = (n) => (n
    ? `<p class="notice" role="status"><span>${esc(n.text)}</span>${
      n.undo ? `<button type="button" class="link-btn" data-action="${n.undo}" data-key="act-undo">${esc(n.undoLabel || 'ביטול ההוספה')}</button>` : ''}</p>`
    : '');

  /* The line under the lists: whose data this is, where it is kept, and what is connected from outside. */
  function dataNote() {
    const outside = [];
    if (DL.calendar && DL.calendar.info().connected) outside.push('יומן Google מחובר: האפליקציה קוראת אותו, ומוסיפה אליו רק אירוע שנבחר.');
    if (DL.claude && DL.claude.hasKey()) outside.push('Claude מחובר: מה שנכתב בצ׳אט ותמונות של ארוחות נשלחים ל-Anthropic.');
    /* The one profile in the owner's Google account (sync.js), once this browser is tied to it. */
    const kept = DL.sync && DL.sync.info().linked
      ? 'הנתונים שלך, שמורים בדפדפן הזה ובחשבון Google שלך.'
      : 'הנתונים שלך, שמורים רק בדפדפן הזה.';
    return `<p class="note" data-kept>${kept} ${outside.length ? outside.join(' ') : 'שום שירות חיצוני אחר לא מחובר.'}</p>`;
  }

  function inDays(n) {
    if (n === 0) return 'היום';
    if (n === 1) return 'מחר';
    if (n === 2) return 'בעוד יומיים';
    return `בעוד ${n} ימים`;
  }

  DL.ui = { icon, cell, blank, weekHead, legend, meter, section, field, choice, error, notice, dataNote, inDays };
})(window.DL = window.DL || {});
