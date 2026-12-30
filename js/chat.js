/* The chat panel: open from every page, it talks to the agent and shows what the agent did.
   On a phone it covers the page, which is set aside while it is open. On a computer it is a
   column beside the page, so a change the agent makes is seen as it happens.
   Everything Claude says is put on the page as plain text, never as markup. */
(function (DL) {
  'use strict';

  const panel = document.getElementById('chat');
  const opener = document.getElementById('chat-open');
  /* No chat without the app itself: when a file of the app did not arrive, nothing opens. */
  if (!panel || !opener || !DL.app) return;

  const body = document.getElementById('chat-body');
  const form = document.getElementById('chat-form');
  const input = document.getElementById('chat-input');
  const sendBtn = document.getElementById('chat-send');
  const fresh = document.getElementById('chat-new');
  const page = document.querySelector('.wrap');
  const wide = window.matchMedia('(min-width: 900px)');

  const EXAMPLES = [
    'להוסיף משימה למחר: לקבוע תור לרופא',
    'רצתי היום, לרשום ריצה',
    'אכלתי שניצל ואורז, בערך 650 קלוריות',
    'כמה נשאר לי לעבוד השבוע?',
  ];

  let log = null;
  let busy = false;
  let status = null;
  let pendingAsk = null;

  const el = (tag, cls, text) => {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text != null) node.textContent = text;
    return node;
  };
  const icon = (name) => {
    const holder = el('span');
    holder.innerHTML = DL.ui.icon(name);
    return holder.firstChild;
  };
  const isOpen = () => !panel.hidden;

  function toEnd() {
    body.scrollTop = body.scrollHeight;
  }

  function add(node) {
    log.appendChild(node);
    toEnd();
    return node;
  }

  /* ---------- What the panel shows before a conversation ---------- */

  function intro() {
    body.textContent = '';
    if (!DL.claude.hasKey()) {
      const box = el('div', 'chat__intro');
      box.appendChild(el('p', 'chat__lead', 'Claude עוד לא מחובר.'));
      box.appendChild(el('p', null, 'כדי לנהל את האפליקציה בצ׳אט צריך מפתח API של Claude. המפתח נשמר רק בדפדפן הזה.'));
      const link = el('a', 'btn btn--quiet', 'לחיבור בעמוד הפרופיל');
      link.href = '#/profile';
      link.id = 'chat-connect';
      box.appendChild(link);
      body.appendChild(box);
      form.hidden = true;
      fresh.hidden = true;
      log = null;
      return;
    }
    form.hidden = false;
    const box = el('div', 'chat__intro');
    box.id = 'chat-hello';
    box.appendChild(el('p', 'chat__lead', 'מה לעדכן?'));
    box.appendChild(el('p', null, 'כותבים כאן מה לשנות או מה לבדוק, ו-Claude מעדכן את הנתונים. למשל:'));
    const list = el('ul', 'chat__examples');
    EXAMPLES.forEach((text) => {
      const item = el('li');
      const button = el('button', 'btn btn--quiet btn--small', text);
      button.type = 'button';
      button.addEventListener('click', () => {
        input.value = text;
        grow();
        input.focus();
      });
      item.appendChild(button);
      list.appendChild(item);
    });
    box.appendChild(list);
    body.appendChild(box);
    log = el('ol', 'chat__log');
    log.setAttribute('aria-live', 'polite');
    log.setAttribute('aria-label', 'השיחה');
    body.appendChild(log);
    fresh.hidden = !DL.agent.started();
  }

  /* ---------- Lines in the conversation ---------- */

  function say(kind, text) {
    const item = el('li', `chat__${kind}`);
    if (kind === 'did') {
      const mark = el('span', 'cell cell--key is-hole');
      mark.setAttribute('aria-hidden', 'true');
      item.appendChild(mark);
      item.appendChild(el('span', null, text));
    } else if (kind === 'error') {
      item.className = 'chat__error error';
      item.setAttribute('role', 'alert');
      item.appendChild(icon('alert'));
      item.appendChild(el('span', null, text));
    } else {
      item.textContent = text;
    }
    return add(item);
  }

  function setBusy(on) {
    busy = on;
    sendBtn.disabled = on;
    if (on) {
      status = say('status', 'Claude עובד…');
    } else if (status) {
      status.remove();
      status = null;
    }
  }

  /* A removal waits for a yes: the question sits in the conversation, the keeping answer first. */
  function confirm(ask) {
    return new Promise((resolve) => {
      if (status) status.hidden = true;
      const item = el('li', 'chat__ask ask');
      item.setAttribute('role', 'group');
      const question = el('p', 'ask__text', ask.question);
      question.id = `chat-ask-${Date.now()}`;
      item.setAttribute('aria-labelledby', question.id);
      const actions = el('p', 'ask__actions');
      const no = el('button', 'btn btn--quiet btn--small', ask.no);
      const yes = el('button', 'btn btn--quiet btn--small', ask.yes);
      no.type = 'button';
      yes.type = 'button';
      const answer = (value) => {
        pendingAsk = null;
        item.remove();
        if (!value) say('did', `לא הוסר: ${ask.question.replace(/^להסיר את /, '').replace(/\?$/, '')}`);
        if (status) status.hidden = false;
        input.focus();
        resolve(value);
      };
      no.addEventListener('click', () => answer(false));
      yes.addEventListener('click', () => answer(true));
      actions.appendChild(no);
      actions.appendChild(yes);
      item.appendChild(question);
      item.appendChild(actions);
      add(item);
      pendingAsk = () => answer(false);
      no.focus();
    });
  }

  async function send(text) {
    const hello = document.getElementById('chat-hello');
    if (hello) hello.remove();
    say('me', text);
    setBusy(true);
    try {
      const reply = await DL.agent.send(text, { did: (line) => say('did', line), confirm });
      setBusy(false);
      if (reply.text) say('claude', reply.text);
      if (reply.cut) say('error', DL.claude.explain('cut'));
      else if (!reply.text) say('claude', 'בוצע.');
    } catch (err) {
      setBusy(false);
      const problem = (err && err.problem) || 'other';
      say('error', `${DL.claude.explain(problem, err && err.detail)} ההודעה חזרה לתיבת הכתיבה.`);
      /* The words are not lost: they wait in the box to be sent again. */
      if (!input.value) {
        input.value = text;
        grow();
      }
    }
    fresh.hidden = !DL.agent.started();
    if (isOpen()) input.focus();
  }

  /* ---------- The writing box ---------- */

  function grow() {
    input.style.height = 'auto';
    input.style.height = `${Math.min(input.scrollHeight + 3, 140)}px`;
  }

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const text = input.value.trim();
    if (!text || busy) return;
    input.value = '';
    grow();
    send(text);
  });

  input.addEventListener('input', grow);
  /* On a computer Enter sends and Shift+Enter breaks the line. On a phone Enter breaks the line. */
  input.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' || event.shiftKey || event.isComposing || !wide.matches) return;
    event.preventDefault();
    form.requestSubmit();
  });

  /* ---------- Opening and closing ---------- */

  function setAside() {
    if (page) page.inert = isOpen() && !wide.matches;
  }

  function open() {
    if (isOpen()) return;
    panel.hidden = false;
    document.body.classList.add('chat-open');
    opener.setAttribute('aria-expanded', 'true');
    setAside();
    if (!log || !DL.claude.hasKey() || (!DL.agent.started() && !busy)) intro();
    toEnd();
    const first = form.hidden ? document.getElementById('chat-connect') : input;
    if (first) first.focus();
  }

  function close(returnFocus) {
    if (!isOpen()) return;
    if (pendingAsk) pendingAsk();
    panel.hidden = true;
    document.body.classList.remove('chat-open');
    opener.setAttribute('aria-expanded', 'false');
    setAside();
    if (returnFocus) opener.focus();
  }

  opener.addEventListener('click', () => (isOpen() ? close(true) : open()));
  document.getElementById('chat-close').addEventListener('click', () => close(true));
  panel.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') close(true);
  });
  fresh.addEventListener('click', () => {
    if (busy) return;
    DL.agent.reset();
    intro();
    input.focus();
  });
  wide.addEventListener('change', setAside);
  /* On a phone, going to another page puts the chat away so the page can be seen. */
  window.addEventListener('hashchange', () => {
    if (!wide.matches) close(false);
  });

  /* On a phone the keyboard covers the bottom of the screen: lift the panel's foot above it. */
  if (window.visualViewport) {
    const fit = () => {
      const covered = window.innerHeight - window.visualViewport.height - window.visualViewport.offsetTop;
      panel.style.setProperty('--keyboard', covered > 80 ? `${Math.round(covered)}px` : '0px');
      if (isOpen()) toEnd();
    };
    window.visualViewport.addEventListener('resize', fit);
    window.visualViewport.addEventListener('scroll', fit);
  }

  DL.chat = {
    open,
    close,
    /* The key changed or was removed: start over. */
    reset() {
      if (busy) return;
      DL.agent.reset();
      log = null;
      if (isOpen()) intro();
    },
  };
})(window.DL = window.DL || {});
