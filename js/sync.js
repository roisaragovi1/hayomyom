/* One profile, kept in the owner's own Google account.
   The app's data lives in this browser (store.js). This file keeps a copy of it in the owner's
   Google Drive, in the folder Google gives each app for its own data: only this app can read it,
   it does not show among the owner's files, and no other account reaches it. Every device the
   owner opens the app on reads and writes that one copy, so all of them show the same profile.

   The pass from Google is short-lived, kept in memory and never saved. Google opens its window
   only from a tap, so a visit that has no pass yet shows one line with one button; while a pass
   lasts, changes are sent and fetched without asking.
   Nothing is ever replaced silently when both sides hold something different: the owner is
   asked which one to keep.
   Keys for outside services (the Claude key) are not part of the copy, and no account name is
   written in this file: the account is the one this browser was tied to at the gate (lock.js). */
(function (DL) {
  'use strict';

  /* A file of the app that did not arrive: this one stays out too, and the app says it did not load (app.js). */
  if (!DL.store || !DL.dates || !DL.ui) return;

  const { esc } = DL;
  /* What this browser remembers about the copy: { file, sum, mark, at }.
     file: the copy's id in the account. sum: Google's checksum of the copy as this browser last saw it.
     mark: the same for the data here. at: when the two were last brought together. */
  const KEY = 'daily-life:profile';
  /* The narrowest permission that can do this: the app's own data folder, and nothing else in Drive. */
  const DRIVE = 'https://www.googleapis.com/auth/drive.appdata';
  const SCOPE = `openid email ${DRIVE}`;
  const FILES = 'https://www.googleapis.com/drive/v3/files';
  const UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files';
  const WHO = 'https://www.googleapis.com/oauth2/v3/userinfo';
  const NAME = 'profile.json';
  /* A change is sent this long after the last one, and the data is compared with what was sent this often. */
  const WAIT = 2500;
  const LOOK = 5000;

  const strip = document.getElementById('sync');
  const listeners = new Set();
  const onWeb = location.protocol === 'http:' || location.protocol === 'https:';
  const clientId = () => (DL.config && DL.config.googleClientId) || '';
  const able = () => onWeb && Boolean(clientId()) && Boolean(DL.lock);
  const open = () => Boolean(DL.lock && DL.lock.isOpen());

  /* status: idle | working | failed.  problem: see PROBLEMS.  ask: { kind: first | both, at, account, device }.
     loud: the owner pressed for this run, so its progress is shown.  said: the last line said. */
  const view = { status: 'idle', problem: '', ask: null, loud: false, said: '' };
  let pass = null; /* { value, until, checked } */
  let timer = null;
  let failedAt = 0;
  /* A try that failed for want of a connection is made again by itself this long after. */
  const AGAIN = 30000;

  const PROBLEMS = {
    denied: 'החיבור לחשבון Google לא הושלם. אפשר לנסות שוב.',
    blocked: 'הדפדפן חסם את החלון של Google. צריך לאפשר חלונות קופצים לכתובת הזאת, ואז לנסות שוב.',
    load: 'לא ניתן להגיע ל-Google כרגע. הנתונים שמורים במכשיר הזה, והסנכרון ינסה שוב כשיהיה חיבור.',
    other: 'זה לא חשבון Google שהמכשיר הזה רשום עליו. הסנכרון עובד רק עם אותו חשבון.',
    partial: 'בלי ההרשאה לשמור את נתוני האפליקציה ב-Google Drive אין סנכרון. אפשר לנסות שוב ולאשר אותה.',
    off: 'Google Drive עוד לא הופעל בפרויקט Google של האפליקציה, ולכן אין לה איפה לשמור את הפרופיל. מפעילים אותו פעם אחת ב-Google Cloud.',
    full: 'אין מקום פנוי בחשבון Google, ולכן הפרופיל לא נשמר שם. הנתונים שמורים במכשיר הזה.',
    broken: 'הפרופיל שבחשבון Google לא נקרא, ולכן שום דבר לא הוחלף. הנתונים שבמכשיר הזה נשארו כמו שהם.',
    read: 'הסנכרון מול חשבון Google לא הצליח. הנתונים שבמכשיר הזה נשארו כמו שהם. אפשר לנסות שוב.',
  };

  /* ---------- What this browser remembers ---------- */

  function recall() {
    try {
      const saved = JSON.parse(localStorage.getItem(KEY) || 'null');
      if (saved && typeof saved === 'object' && typeof saved.file === 'string' && saved.file) return saved;
    } catch (err) { /* nothing saved, or no storage */ }
    return null;
  }
  let meta = recall();

  function keep(next) {
    meta = next;
    try { localStorage.setItem(KEY, JSON.stringify(next)); } catch (err) { /* no storage: asked again next visit */ }
  }

  function forget() {
    meta = null;
    try { localStorage.removeItem(KEY); } catch (err) { /* nothing to remove */ }
  }

  /* A short fingerprint of the data, to tell whether it changed since it was last sent. */
  function mark(state) {
    const text = JSON.stringify(state);
    let a = 0xdeadbeef;
    let b = 0x41c6ce57;
    for (let i = 0; i < text.length; i++) {
      const c = text.charCodeAt(i);
      a = Math.imul(a ^ c, 2654435761);
      b = Math.imul(b ^ c, 1597334677);
    }
    a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
    b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
    return `${(4294967296 * (2097151 & b) + (a >>> 0)).toString(36)}-${text.length}`;
  }

  const linked = () => Boolean(meta);
  const hasPass = () => Boolean(pass && pass.until > Date.now() + 60000);
  const waiting = () => linked() && mark(DL.store.get()) !== meta.mark;

  const problem = (name) => Object.assign(new Error(name), { problem: name });

  /* ---------- Google: the pass ---------- */

  /* Google shows its own window: the first time to ask for approval, after that only briefly.
     Without a tap there is no window, and the run waits for one. */
  function askPass(tap) {
    if (hasPass()) return Promise.resolve(pass.value);
    if (!tap) return Promise.reject(problem('tap'));
    return DL.googleScript().then(() => new Promise((resolve, reject) => {
      const tied = (DL.lock.info() && DL.lock.info().email) || '';
      const client = window.google.accounts.oauth2.initTokenClient({
        client_id: clientId(),
        scope: SCOPE,
        prompt: '',
        /* The account this browser is tied to, so Google does not ask which one. */
        login_hint: tied || undefined,
        callback(answer) {
          if (!answer || answer.error || !answer.access_token) {
            reject(problem('denied'));
            return;
          }
          /* Google lets a person approve part of what was asked. Without the folder there is nothing to do. */
          const granted = String(answer.scope || '');
          if (granted && !granted.split(' ').includes(DRIVE)) {
            reject(problem('partial'));
            return;
          }
          pass = { value: answer.access_token, until: Date.now() + (Number(answer.expires_in) || 3600) * 1000, checked: false };
          resolve(pass.value);
        },
        error_callback(why) { reject(problem(why && why.type === 'popup_failed_to_open' ? 'blocked' : 'denied')); },
      });
      client.requestAccessToken();
    }), (err) => { throw err && err.problem ? err : problem('load'); });
  }

  /* The pass has to belong to the account this browser is tied to, and to no other. */
  async function sameAccount() {
    if (pass.checked) return;
    const tied = (DL.lock.info() && DL.lock.info().email) || '';
    if (tied) {
      let who = null;
      try {
        const response = await fetch(WHO, { headers: { Authorization: `Bearer ${pass.value}` } });
        if (response.ok) who = await response.json();
      } catch (err) {
        throw problem('load');
      }
      const email = who && typeof who.email === 'string' ? who.email : '';
      /* An answer without a name is not taken for a yes. */
      if (!email) {
        pass = null;
        throw problem('read');
      }
      if (email.toLowerCase() !== tied.toLowerCase()) {
        pass = null;
        throw problem('other');
      }
    }
    pass.checked = true;
  }

  /* ---------- Google Drive: the one copy ---------- */

  async function call(url, options) {
    const opts = options || {};
    let response;
    try {
      response = await fetch(url, { ...opts, headers: { ...(opts.headers || {}), Authorization: `Bearer ${pass.value}` } });
    } catch (err) {
      throw problem('load');
    }
    if (response.ok) return response;
    let why = '';
    try {
      const body = await response.json();
      const error = (body && body.error) || {};
      why = `${(error.errors && error.errors[0] && error.errors[0].reason) || ''} ${error.status || ''} ${error.message || ''}`;
    } catch (err) { /* no reason given */ }
    if (response.status === 401) {
      /* The pass ran out or was taken back: a new one needs a tap. */
      pass = null;
      throw problem('tap');
    }
    if (response.status === 404) throw problem('gone');
    if (response.status === 403 && /accessNotConfigured|SERVICE_DISABLED|has not been used|is disabled/i.test(why)) throw problem('off');
    if (response.status === 403 && /storageQuotaExceeded/i.test(why)) throw problem('full');
    if (response.status === 403 && /insufficient/i.test(why)) {
      pass = null;
      throw problem('partial');
    }
    throw problem('read');
  }

  /* The copy in the account, or null when there is none yet. */
  async function find() {
    const q = encodeURIComponent(`name='${NAME}'`);
    const response = await call(`${FILES}?spaces=appDataFolder&q=${q}&orderBy=modifiedTime%20desc&pageSize=5&fields=files(id,md5Checksum,modifiedTime)`);
    const list = (await response.json()).files || [];
    if (!list.length) return null;
    return { id: String(list[0].id), sum: String(list[0].md5Checksum || ''), at: list[0].modifiedTime || '' };
  }

  async function read(id) {
    const response = await call(`${FILES}/${encodeURIComponent(id)}?alt=media`);
    const got = DL.store.readBackup(await response.text());
    if (got.problem) throw problem('broken');
    return got.state;
  }

  /* Send what is here. `id` names the copy to write over; without it a new one is made. */
  async function write(id) {
    const content = JSON.stringify(DL.store.backup());
    /* Taken before the wait, so a change made while this is on its way still counts as not sent. */
    const sent = mark(DL.store.get());
    const fields = 'fields=id,md5Checksum,modifiedTime';
    let response;
    if (id) {
      response = await call(`${UPLOAD}/${encodeURIComponent(id)}?uploadType=media&${fields}`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: content,
      });
    } else {
      const edge = `daily-life-${Date.now().toString(36)}`;
      const about = JSON.stringify({ name: NAME, parents: ['appDataFolder'] });
      response = await call(`${UPLOAD}?uploadType=multipart&${fields}`, {
        method: 'POST',
        headers: { 'Content-Type': `multipart/related; boundary=${edge}` },
        body: `--${edge}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${about}\r\n--${edge}\r\nContent-Type: application/json\r\n\r\n${content}\r\n--${edge}--`,
      });
    }
    const file = await response.json();
    keep({ file: String(file.id), sum: String(file.md5Checksum || ''), mark: sent, at: new Date().toISOString() });
  }

  /* Put the account's copy in place of what is here. */
  function put(remote, state) {
    if (!DL.store.replace(state)) throw problem('broken');
    keep({ file: remote.id, sum: remote.sum, mark: mark(DL.store.get()), at: new Date().toISOString() });
  }

  /* "יתרת חשבון, 3 תנועות ו-6 תשלומים קבועים": what a copy holds, for choosing between two. */
  function holds(s) {
    const list = [];
    const add = (n, one, many) => { if (n) list.push(DL.plural(n, one, many)); };
    const count = (v) => (Array.isArray(v) ? v.length : 0);
    const f = (s && s.finance) || {};
    if (f.account && f.account.balance !== null && f.account.balance !== undefined) list.push('יתרת חשבון');
    add(count(f.transactions), 'תנועה אחת', 'תנועות');
    add(count(f.account && f.account.expected), 'סכום צפוי אחד', 'סכומים צפויים');
    add(count(f.bills), 'תשלום קבוע אחד', 'תשלומים קבועים');
    add(count(s && s.missions), 'משימה אחת', 'משימות');
    add(count(s && s.workouts && s.workouts.sessions), 'אימון אחד', 'אימונים');
    add(count(s && s.podcast && s.podcast.done), 'פרק אחד', 'פרקים');
    return list.length ? DL.join(list) : 'אין תנועות, משימות או אימונים';
  }

  /* ---------- Bringing the two together ---------- */

  /* choice: 'account' | 'device', the owner's answer to which one to keep. */
  async function work(tap, choice) {
    await askPass(tap);
    await sameAccount();
    /* Another window of the app may have synced since this one last looked. */
    meta = recall();
    const remote = await find();
    if (!remote) {
      /* Nothing in the account yet: what is here becomes the profile. */
      await write(null);
      return 'saved';
    }
    const first = !meta;
    const there = first || remote.id !== meta.file || remote.sum !== meta.sum;
    const here = first ? !DL.store.untouched() : mark(DL.store.get()) !== meta.mark;
    if (!there) {
      if (here) await write(remote.id);
      return here ? 'saved' : 'same';
    }
    if (here && choice === 'device') {
      await write(remote.id);
      return 'saved';
    }
    const theirs = await read(remote.id);
    /* The same on both sides (a browser that could not remember it was tied): nothing to choose. */
    if (here && mark(theirs) === mark(DL.store.get())) {
      keep({ file: remote.id, sum: remote.sum, mark: mark(DL.store.get()), at: new Date().toISOString() });
      return 'same';
    }
    if (here && choice !== 'account') {
      throw Object.assign(new Error('ask'), {
        ask: { kind: first ? 'first' : 'both', at: remote.at, account: holds(theirs), device: holds(DL.store.get()) },
      });
    }
    put(remote, theirs);
    return first ? 'joined' : 'taken';
  }

  let running = null;

  /* opts: { tap: the owner pressed, so Google may open its window; auto: tried by the app itself after
     the gate, so a refusal is not an error; keep: 'account' | 'device' }. */
  function run(opts) {
    const o = opts || {};
    if (running) return running;
    if (!able() || !open()) return Promise.resolve();
    const wasLinked = linked();
    view.status = 'working';
    view.problem = '';
    view.said = '';
    view.loud = Boolean(o.tap && !o.auto);
    if (o.keep) view.ask = null;
    const own = view.loud;
    draw(own);
    running = work(Boolean(o.tap), o.keep).then((result) => {
      view.status = 'idle';
      view.ask = null;
      if (result === 'joined') view.said = 'המכשיר הזה מחובר עכשיו לפרופיל שבחשבון Google, והנתונים שלו נטענו לכאן.';
      else if (result === 'taken') view.said = 'הפרופיל התעדכן מחשבון Google, עם מה שנשמר במכשיר אחר.';
      else if (result === 'saved' && !wasLinked) view.said = 'הפרופיל נשמר בחשבון Google. מעכשיו כל מכשיר שנכנסים בו מקבל אותו.';
      else if (view.loud) view.said = 'הפרופיל מסונכרן עם חשבון Google.';
    }, (err) => {
      view.status = 'idle';
      if (err && err.ask) {
        view.ask = err.ask;
        return;
      }
      const name = (err && err.problem) || 'read';
      /* The copy was removed from the account while this ran: the next try starts from what the account holds. */
      if (name === 'gone') forget();
      /* No pass and no tap, or the app's own try was refused: the line with the button waits. */
      if (name === 'tap' || (o.auto && (name === 'blocked' || name === 'denied'))) return;
      view.status = 'failed';
      view.problem = PROBLEMS[name] ? name : 'read';
      failedAt = Date.now();
    }).then(() => {
      running = null;
      draw(own);
    });
    return running;
  }

  /* A change was made here: send it once things are quiet, if a pass is at hand. */
  function later() {
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (open() && linked() && hasPass() && !view.ask && waiting()) run({});
      else draw();
    }, WAIT);
  }

  /* ---------- The line above the page ---------- */

  const when = (iso) => {
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? '' : `${DL.dates.dayMonth(d)}, ${DL.ltr(DL.dates.time(d))}`;
  };

  const small = (action, label) => `<button type="button" class="btn btn--quiet btn--small" data-sync="${action}">${label}</button>`;

  function line() {
    if (!able() || !open()) return '';
    const a = view.ask;
    if (a) {
      const at = when(a.at);
      const text = a.kind === 'first'
        ? `בחשבון Google כבר שמור פרופיל${at ? `, מ-${at}` : ''}, ובמכשיר הזה יש נתונים אחרים. איזה מהם לשמור?`
        : 'הפרופיל השתנה גם במכשיר אחר וגם כאן מאז הסנכרון האחרון. איזה מהם לשמור?';
      return `<div class="ask" role="group" aria-labelledby="ask-sync">
        <p class="ask__text" id="ask-sync" tabindex="-1" data-sync-focus>${text}</p>
        <p class="ask__more">בחשבון: ${esc(a.account)}. במכשיר הזה: ${esc(a.device)}.</p>
        <p class="ask__more">מה שלא נבחר נמחק, ואי אפשר לבטל את זה.</p>
        <p class="ask__actions">
          ${small('account', 'הפרופיל שבחשבון')}
          ${small('device', 'מה שבמכשיר הזה')}
        </p>
      </div>`;
    }
    if (view.status === 'working') {
      return view.loud ? '<p class="notice" role="status" tabindex="-1" data-sync-focus><span>מסנכרן מול חשבון Google…</span></p>' : '';
    }
    if (view.status === 'failed') {
      const broken = view.problem === 'broken';
      return `<div class="ask" role="group" aria-labelledby="ask-sync">
        <p class="error" id="ask-sync" role="alert" tabindex="-1" data-sync-focus>${DL.ui.icon('alert')}<span>${esc(PROBLEMS[view.problem])}</span></p>
        <p class="ask__actions">
          ${small('go', 'ניסיון נוסף')}
          ${broken ? small('device', 'שמירת מה שבמכשיר הזה בחשבון') : ''}
        </p>
      </div>`;
    }
    if (!linked()) {
      return `<div class="ask" role="group" aria-labelledby="ask-sync">
        <p class="ask__text" id="ask-sync">המכשיר הזה עוד לא מחובר לפרופיל שבחשבון Google.</p>
        <p class="ask__more">אחרי החיבור הנתונים נשמרים גם ב-Google Drive שלך, בתיקייה שרק האפליקציה הזאת רואה, וכל מכשיר שנכנסים בו מקבל את אותו פרופיל.</p>
        <p class="ask__actions">${small('go', 'חיבור לחשבון Google')}</p>
      </div>`;
    }
    if (!hasPass()) {
      return `<div class="ask" role="group" aria-labelledby="ask-sync">
        <p class="ask__text" id="ask-sync">${waiting() ? 'יש שינויים שעוד לא נשמרו בחשבון Google.' : 'הסנכרון עם חשבון Google מחכה ללחיצה.'}</p>
        <p class="ask__actions">${small('go', 'סנכרון עכשיו')}</p>
      </div>`;
    }
    if (view.said) return `<p class="notice" role="status" tabindex="-1" data-sync-focus><span>${esc(view.said)}</span></p>`;
    return '';
  }

  /* What the pages say about it. */
  const info = () => ({
    able: able(),
    linked: linked(),
    waiting: waiting(),
    at: meta && meta.at ? new Date(meta.at) : null,
    working: view.status === 'working' && view.loud,
    problem: view.status === 'failed' ? PROBLEMS[view.problem] : '',
    asking: Boolean(view.ask),
    pass: hasPass(),
  });

  let drawn = '';
  let told = '';
  /* `follow`: the owner started this from the line itself, so the keyboard goes to what took the button's place.
     Not every browser puts the keyboard on a button that was tapped. */
  function draw(follow) {
    /* The pages hear of it only when what they show would change. */
    const now = JSON.stringify(info());
    if (now !== told) {
      told = now;
      listeners.forEach((fn) => fn());
      /* The line under each page says where the data is kept. Only that line is redrawn:
         a redraw of the whole page would empty a field that is being typed in. */
      document.querySelectorAll('#main [data-kept]').forEach((el) => { el.outerHTML = DL.ui.dataNote(); });
    }
    if (!strip) return;
    const html = line();
    if (html === drawn) return;
    /* A fresh draw replaces what the keyboard was on: it is put back on the line that took its place. */
    const held = follow || strip.contains(document.activeElement);
    drawn = html;
    strip.innerHTML = html;
    strip.hidden = !html;
    if (!held) return;
    const next = strip.querySelector('[data-sync-focus], [data-sync]');
    if (next) next.focus({ preventScroll: true });
  }

  if (strip) {
    strip.addEventListener('click', (event) => {
      const el = event.target.closest('[data-sync]');
      if (!el || el.disabled) return;
      const action = el.dataset.sync;
      if (action === 'account' || action === 'device') run({ tap: true, keep: action });
      else run({ tap: true });
    });
  }

  /* ---------- When it runs by itself ---------- */

  /* The gate opened: fetch what another device may have saved. With a pass at hand that needs no one.
     Without one, Google's window may open only while the tap that opened the gate still counts. */
  function entered() {
    if (!able()) return;
    view.said = '';
    if (linked() && hasPass()) run({});
    else if (linked() && navigator.userActivation && navigator.userActivation.isActive) run({ tap: true, auto: true });
    else draw();
  }

  if (DL.lock) {
    DL.lock.subscribe((opened) => {
      if (opened) entered();
      else draw();
    });
  }
  DL.store.subscribe(later);
  setInterval(() => {
    if (!open() || running) return;
    const lost = view.status === 'failed' && view.problem === 'load' && Date.now() - failedAt > AGAIN;
    if (lost && hasPass()) run({});
    else if (linked() && hasPass() && !view.ask && view.status !== 'failed' && waiting()) later();
    else draw();
  }, LOOK);
  /* Another window of the app brought the two together: this one takes note. */
  window.addEventListener('storage', (event) => {
    if (event.key !== KEY) return;
    meta = recall();
    draw();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && open() && linked() && hasPass() && !view.ask) run({});
  });
  window.addEventListener('online', () => {
    if (view.status === 'failed' && view.problem === 'load' && open()) run({});
  });
  window.addEventListener('hashchange', () => {
    if (!view.said) return;
    view.said = '';
    draw();
  });
  /* Google's script is fetched ahead in a browser that is tied, so its window can open within the tap that opens the gate. */
  if (able() && linked()) DL.googleScript().catch(() => { /* fetched again when it is needed */ });
  if (open()) entered();

  DL.sync = {
    /* { able, linked, waiting, at, working, problem, asking, pass } */
    info,
    /* From the owner's own press: connect this device, or sync now. */
    now: () => run({ tap: true }),
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
})(window.DL = window.DL || {});
