/* Who may open the app on this device.
   The first entry on a device is with Google. The app's registration with Google is in
   testing mode with one listed account, and Google holds an app in testing to that list
   whenever it asks for more than a name: so the sign-in asks for the calendar reading
   permission too (the one the Missions page uses), and Google itself refuses every other
   account. The list lives with Google, and no account name is written in this file.
   Asking for a name alone would let any Google account through.
   That account is then tied to this browser, and from then on the app opens with the device's
   own check (fingerprint, face or screen lock) through the browser's passkey support.
   A device that has no such check signs in with Google each time.
   Whoever gets through Google on a device that has such a check still has to pass it
   before the app opens, so the Google window alone never opens it there.

   This is a door, not a safe. The data in this browser is not encrypted and the code is
   public: the door keeps the pages shut to someone who picks up the device, it does not
   stop someone who can run developer tools in this browser.

   The podcast's car screen is a page of its own (drive/) and this door does not stand in
   front of it, the way a phone's lock screen still shows its player. It shows the episode
   and nothing else. */
(function (DL) {
  'use strict';

  const CAR = 'drive/';
  /* Opened with ?play=1 (an older shortcut): that is the car screen now. The door stays shut while this page is left. */
  const leaving = new URLSearchParams(location.search).get('play') === '1';
  if (leaving) location.replace(CAR);

  const { esc } = DL;
  const KEY = 'daily-life:lock';
  const OPEN_KEY = 'daily-life:open';
  /* How long the app may be off screen before it shuts again. */
  const AWAY_MAX = 5 * 60 * 1000;
  const GOOGLE = 'https://accounts.google.com/gsi/client';
  const WHO = 'https://www.googleapis.com/oauth2/v3/userinfo';
  /* Who is signing in, plus the calendar reading permission that makes Google keep to its list. */
  const CALENDAR = 'https://www.googleapis.com/auth/calendar.events.readonly';
  const SCOPE = `openid email ${CALENDAR}`;
  const NAME = 'היומיום';

  const gate = document.getElementById('gate');
  const listeners = new Set();
  const onWeb = location.protocol === 'http:' || location.protocol === 'https:';
  const clientId = () => (DL.config && DL.config.googleClientId) || '';

  /* ---------- Google's sign-in script, shared with the calendar ---------- */

  let loading = null;
  const hasGoogle = () => Boolean(window.google && window.google.accounts && window.google.accounts.oauth2);

  DL.googleScript = function googleScript() {
    if (hasGoogle()) return Promise.resolve();
    if (!loading) {
      loading = new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = GOOGLE;
        script.async = true;
        script.onload = () => (hasGoogle() ? resolve() : reject(new Error('load')));
        script.onerror = () => {
          loading = null;
          reject(new Error('load'));
        };
        document.head.appendChild(script);
      });
    }
    return loading;
  };

  /* ---------- What this browser remembers ---------- */

  /* { v, owner, email, cred: null | { id, key, alg, transports }, car } */
  let record = null;
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (saved && typeof saved === 'object' && typeof saved.owner === 'string' && saved.owner) record = saved;
  } catch (err) { /* nothing saved, or no storage */ }

  function keep() {
    try { localStorage.setItem(KEY, JSON.stringify(record)); } catch (err) { /* no storage: asked again next visit */ }
  }

  /* Open for this visit: a stamp that goes stale once the app has been away too long. */
  const stamp = () => { try { sessionStorage.setItem(OPEN_KEY, String(Date.now())); } catch (err) { /* this visit only */ } };
  const unstamp = () => { try { sessionStorage.removeItem(OPEN_KEY); } catch (err) { /* nothing to remove */ } };
  function fresh() {
    try {
      const at = Number(sessionStorage.getItem(OPEN_KEY));
      return at > 0 && Date.now() - at < AWAY_MAX;
    } catch (err) {
      return false;
    }
  }

  let open = Boolean(record) && fresh();

  /* ---------- Bytes ---------- */

  const bytes = (buffer) => new Uint8Array(buffer);
  const toText = (buffer) => btoa(String.fromCharCode(...bytes(buffer))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const fromText = (text) => Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
  const random = (n) => crypto.getRandomValues(new Uint8Array(n));
  const sha256 = async (data) => bytes(await crypto.subtle.digest('SHA-256', data));
  const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);

  /* ---------- The device's own check (a passkey that stays on this device) ---------- */

  const passkeys = () => Boolean(onWeb && window.isSecureContext && window.PublicKeyCredential && navigator.credentials);

  let deviceCheck = null; /* true | false once known */
  const canCheck = passkeys()
    ? window.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable().then((yes) => Boolean(yes), () => false)
    : Promise.resolve(false);
  canCheck.then((yes) => {
    deviceCheck = yes;
    if (gate && !gate.hidden) draw();
  });

  /* The check has to have verified a person, not only that someone was there. */
  const VERIFIED = 0x04;
  const PRESENT = 0x01;

  let pending = null;
  function cancelPending() {
    if (pending) pending.abort();
    pending = null;
  }

  async function enroll() {
    cancelPending();
    pending = new AbortController();
    const made = await navigator.credentials.create({
      signal: pending.signal,
      publicKey: {
        rp: { name: NAME },
        user: { id: random(16), name: NAME, displayName: NAME },
        challenge: random(32),
        pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
        authenticatorSelection: { authenticatorAttachment: 'platform', residentKey: 'discouraged', userVerification: 'required' },
        attestation: 'none',
        timeout: 120000,
      },
    });
    pending = null;
    const answer = made.response;
    const key = answer.getPublicKey && answer.getPublicKey();
    const alg = answer.getPublicKeyAlgorithm && answer.getPublicKeyAlgorithm();
    const flags = bytes(answer.getAuthenticatorData())[32];
    if (!key || ![-7, -257].includes(alg) || !(flags & VERIFIED)) throw new Error('unverified');
    return {
      id: toText(made.rawId),
      key: toText(key),
      alg,
      transports: answer.getTransports ? answer.getTransports() : [],
    };
  }

  /* An ES256 signature arrives wrapped (ASN.1); the browser's verifier wants the two numbers side by side. */
  function unwrap(signature) {
    const b = bytes(signature);
    let at = b[1] & 0x80 ? 2 + (b[1] & 0x7f) : 2;
    const number = () => {
      if (b[at] !== 2) throw new Error('signature');
      const length = b[at + 1];
      let value = b.slice(at + 2, at + 2 + length);
      at += 2 + length;
      while (value.length > 32 && value[0] === 0) value = value.slice(1);
      if (value.length > 32) throw new Error('signature');
      const fitted = new Uint8Array(32);
      fitted.set(value, 32 - value.length);
      return fitted;
    };
    const out = new Uint8Array(64);
    out.set(number(), 0);
    out.set(number(), 32);
    return out;
  }

  /* Ask the device to check its owner, and check its answer against the key saved at set-up. */
  async function prove(saved) {
    cancelPending();
    pending = new AbortController();
    const challenge = random(32);
    const allow = { type: 'public-key', id: fromText(saved.id) };
    if (Array.isArray(saved.transports) && saved.transports.length) allow.transports = saved.transports;
    const got = await navigator.credentials.get({
      signal: pending.signal,
      publicKey: { challenge, allowCredentials: [allow], userVerification: 'required', timeout: 120000 },
    });
    pending = null;
    const answer = got.response;
    const client = JSON.parse(new TextDecoder().decode(answer.clientDataJSON));
    if (client.type !== 'webauthn.get' || client.challenge !== toText(challenge) || client.origin !== location.origin) return false;
    const data = bytes(answer.authenticatorData);
    const site = await sha256(new TextEncoder().encode(location.hostname));
    if (!same(data.slice(0, 32), site) || (data[32] & (PRESENT | VERIFIED)) !== (PRESENT | VERIFIED)) return false;
    const signed = new Uint8Array(data.length + 32);
    signed.set(data, 0);
    signed.set(await sha256(answer.clientDataJSON), data.length);
    if (saved.alg === -7) {
      const key = await crypto.subtle.importKey('spki', fromText(saved.key), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
      return crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, unwrap(answer.signature), signed);
    }
    const key = await crypto.subtle.importKey('spki', fromText(saved.key), { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
    return crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, answer.signature, signed);
  }

  /* ---------- Google: which account is this ---------- */

  /* Google shows its own window. It opens only from a person's tap, so the script is fetched ahead of it. */
  function askGoogle() {
    return new Promise((resolve, reject) => {
      const client = window.google.accounts.oauth2.initTokenClient({
        client_id: clientId(),
        scope: SCOPE,
        prompt: '',
        callback(answer) {
          if (!answer || answer.error || !answer.access_token) {
            reject(new Error('denied'));
            return;
          }
          /* The same pass can read the calendar, so connecting it in this visit needs no second window. */
          if (String(answer.scope || '').split(' ').includes(CALENDAR)) {
            DL.googlePass = { value: answer.access_token, until: Date.now() + (Number(answer.expires_in) || 3600) * 1000 };
          }
          resolve(answer.access_token);
        },
        error_callback(why) { reject(new Error(why && why.type === 'popup_failed_to_open' ? 'blocked' : 'denied')); },
      });
      client.requestAccessToken();
    });
  }

  /* The pass Google hands over is used once, to read who signed in, and is not kept. */
  async function whoIs(pass) {
    let response;
    try {
      response = await fetch(WHO, { headers: { Authorization: `Bearer ${pass}` } });
    } catch (err) {
      throw new Error('load');
    }
    if (!response.ok) throw new Error('denied');
    const who = await response.json();
    if (!who || typeof who.sub !== 'string' || !who.sub) throw new Error('denied');
    return {
      owner: toText(await sha256(new TextEncoder().encode(who.sub))),
      email: typeof who.email === 'string' && who.email_verified !== false ? who.email : '',
    };
  }

  /* ---------- The gate ---------- */

  /* step: signin | setup | check | again | car
     busy: '' | google | device.  problem: see PROBLEMS. */
  const view = { step: 'signin', busy: '', problem: '', tried: false };

  const PROBLEMS = {
    denied: 'הכניסה לא הושלמה. Google מאשרת כאן רק חשבון אחד: זה שהאפליקציה רשומה עליו.',
    blocked: 'הדפדפן חסם את החלון של Google. צריך לאפשר חלונות קופצים לכתובת הזאת, ואז לנסות שוב.',
    load: 'לא ניתן להגיע ל-Google. הכניסה הזאת דורשת חיבור לאינטרנט.',
    other: 'זה לא החשבון שהמכשיר הזה רשום עליו.',
    check: 'הפתיחה לא הושלמה. אפשר לנסות שוב.',
    setup: 'ההפעלה לא הושלמה, ובלעדיה האפליקציה לא נפתחת במכשיר הזה. אפשר לנסות שוב.',
  };

  const covered = () => !open;
  /* Set by the gate's "to the instructions": the profile opens its car section with the steps showing. */
  let carWanted = false;
  const firstStep = () => (record && record.cred ? 'check' : 'signin');

  const button = (action, label, disabled) => `<button type="button" class="btn btn--wide gate__btn" data-gate="${action}"${disabled ? ' disabled' : ''}>${label}</button>`;

  function body() {
    const busy = view.busy;
    if (!onWeb || !clientId()) {
      return { lead: NAME, sub: 'הכניסה עובדת רק כשהאפליקציה נפתחת מכתובת האינטרנט שלה, לא מקובץ במחשב.', action: '' };
    }
    if (view.step === 'check') {
      return {
        lead: 'נעול',
        sub: 'פותחים בטביעת אצבע, או בנעילת המסך של המכשיר.',
        action: button('check', 'פתיחה', busy),
        status: busy ? 'המכשיר מבקש טביעת אצבע…' : '',
        more: '<button type="button" class="link-btn" data-gate="again">הפתיחה לא עובדת?</button>',
      };
    }
    if (view.step === 'setup') {
      return {
        lead: 'טביעת אצבע',
        sub: 'החשבון אושר. עכשיו מפעילים את הפתיחה בטביעת אצבע: המכשיר מבקש אותה פעם אחת עכשיו, ומכאן והלאה בכל כניסה.',
        action: button('setup', 'הפעלת טביעת אצבע', busy),
        status: busy ? 'המכשיר מבקש טביעת אצבע…' : '',
      };
    }
    if (view.step === 'car') {
      return {
        lead: 'שגרה לרכב',
        sub: 'כדי שפרק יתחיל להתנגן כשהטלפון מתחבר ל-Android Auto יוצרים שגרה בטלפון. Galaxy לא מאפשר לאפליקציה ליצור שגרה בעצמה: יוצרים אותה פעם אחת ביד, בכמה דקות. ההוראות מחכות בעמוד הפרופיל, בסעיף ״ברכב״.',
        action: button('car', 'להוראות'),
        more: '<button type="button" class="link-btn" data-gate="enter">אחר כך</button>',
      };
    }
    const google = button('google', 'כניסה עם Google', busy);
    const status = busy ? 'החלון של Google נפתח…' : '';
    if (view.step === 'again') {
      return {
        lead: 'הגדרה מחדש',
        sub: 'נכנסים שוב עם חשבון Google, ומיד אחר כך מאשרים טביעת אצבע. בלי האישור הזה האפליקציה לא נפתחת.',
        action: google,
        status,
        more: '<button type="button" class="link-btn" data-gate="back">חזרה</button>',
      };
    }
    let sub = 'האפליקציה נפתחת רק לחשבון Google אחד. נכנסים איתו פעם אחת במכשיר הזה, ומאז פותחים בטביעת אצבע.';
    if (deviceCheck === false) {
      sub = record
        ? 'במכשיר הזה אין טביעת אצבע או נעילת מסך שהדפדפן יכול לבקש, ולכן הכניסה כאן היא עם Google בכל פעם.'
        : 'האפליקציה נפתחת רק לחשבון Google אחד. במכשיר הזה אין טביעת אצבע או נעילת מסך שהדפדפן יכול לבקש, ולכן הכניסה כאן היא עם Google בכל פעם.';
    }
    return { lead: NAME, sub, action: google, status, note: 'בחלון של Google מופיעה גם הרשאת קריאה ליומן. בזכותה Google חוסמת כל חשבון שאינו רשום. היומן עצמו נקרא רק אחרי שמחברים אותו בתוך האפליקציה.' };
  }

  function draw() {
    if (!gate) return;
    const b = body();
    /* A fresh draw replaces what the keyboard was on: it is put back on the same kind of thing. */
    const held = gate.contains(document.activeElement) ? document.activeElement : null;
    const heldButton = Boolean(held && held.classList.contains('gate__btn'));
    const problem = view.problem ? `<p class="error gate__error" role="alert">${DL.ui.icon('alert')}<span>${esc(PROBLEMS[view.problem] || PROBLEMS.check)}</span></p>` : '';
    gate.innerHTML = `<div class="gate__card">
        ${b.lead === NAME ? '' : `<p class="gate__brand">${NAME}</p>`}
        <h1 class="gate__lead" id="gate-lead" tabindex="-1">${esc(b.lead)}</h1>
        <p class="gate__sub">${esc(b.sub)}</p>
        ${b.action ? '<div class="ticket__perf gate__perf" aria-hidden="true"></div>' : ''}
        ${problem}
        ${b.action || ''}
        ${b.status ? `<p class="gate__status" role="status">${esc(b.status)}</p>` : ''}
        ${b.note && !b.status ? `<p class="gate__note">${esc(b.note)}</p>` : ''}
      </div>
      <div class="gate__more">
        ${b.more || ''}
        ${view.step === 'car' ? '' : `<a class="link-btn" href="${CAR}">מצב רכב: פודקאסט בלבד</a>`}
      </div>`;
    if (held) {
      const button = gate.querySelector('.gate__btn:not(:disabled)');
      (heldButton && button ? button : gate.querySelector('#gate-lead')).focus({ preventScroll: true });
    }
    if (view.step === 'signin' || view.step === 'again') DL.googleScript().catch(() => {});
  }

  function go(step, problem) {
    view.step = step;
    view.busy = '';
    view.problem = problem || '';
    draw();
    const target = problem ? gate.querySelector('.gate__btn') : gate.querySelector('#gate-lead');
    if (target && !gate.hidden) target.focus({ preventScroll: true });
  }

  function fail(problem) {
    view.busy = '';
    view.problem = problem;
    draw();
    const again = gate.querySelector('.gate__btn');
    if (again && !gate.hidden) again.focus({ preventScroll: true });
  }

  /* ---------- Opening and shutting ---------- */

  function sync() {
    const shut = covered();
    document.body.classList.toggle('is-shut', shut);
    if (!gate) return;
    if (shut && gate.hidden) {
      gate.hidden = false;
      draw();
      /* A shut door asks straight away where it can, so opening the app is one touch. */
      if (view.step === 'check' && !view.tried && !leaving && document.visibilityState === 'visible') check(true);
    } else if (!shut && !gate.hidden) {
      gate.hidden = true;
      gate.innerHTML = '';
      cancelPending();
      view.busy = '';
    }
  }

  function enter() {
    open = true;
    stamp();
    view.problem = '';
    view.tried = false;
    sync();
    listeners.forEach((fn) => fn(true));
  }

  /* After the very first entry on an Android phone, the car routine is offered once. */
  function finish() {
    const phone = /Android/i.test(navigator.userAgent);
    if (phone && record && !record.car) {
      record.car = true;
      keep();
      go('car');
      return;
    }
    enter();
  }

  function shut() {
    if (!open) return;
    open = false;
    unstamp();
    view.step = firstStep();
    view.busy = '';
    view.problem = '';
    view.tried = false;
    listeners.forEach((fn) => fn(false));
    sync();
    /* The page the keyboard was on is gone: it moves to the gate's heading. */
    const lead = gate && gate.querySelector('#gate-lead');
    if (lead) lead.focus({ preventScroll: true });
  }

  async function google() {
    if (view.busy) return;
    view.busy = 'google';
    view.problem = '';
    draw();
    try {
      /* Loaded ahead of the tap where possible; when it was not, the first tap fetches it. */
      await DL.googleScript();
      const who = await whoIs(await askGoogle());
      if (record && record.owner !== who.owner) {
        fail('other');
        return;
      }
      record = { v: 1, cred: null, ...record, owner: who.owner, email: who.email };
      keep();
      if (await canCheck) {
        go('setup');
        return;
      }
      /* No check on this device (or it was removed): Google is the whole door here. */
      if (record.cred) {
        record.cred = null;
        keep();
      }
      finish();
    } catch (err) {
      fail(err && ['blocked', 'load'].includes(err.message) ? err.message : 'denied');
    }
  }

  async function setup() {
    if (view.busy || !record) return;
    view.busy = 'device';
    view.problem = '';
    draw();
    try {
      record.cred = await enroll();
      keep();
      finish();
    } catch (err) {
      fail('setup');
    }
  }

  /* `quiet` is the door asking by itself: when that does not go through, the button is simply left to press. */
  async function check(quiet) {
    if (view.busy || !record || !record.cred) return;
    view.tried = true;
    view.busy = 'device';
    view.problem = '';
    draw();
    let ok = false;
    try {
      ok = await prove(record.cred);
    } catch (err) {
      ok = false;
    }
    if (ok) {
      enter();
      return;
    }
    if (covered()) fail(quiet ? '' : 'check');
    else view.busy = '';
  }

  if (gate) {
    gate.addEventListener('click', (event) => {
      const el = event.target.closest('[data-gate]');
      if (!el || el.disabled) return;
      const action = el.dataset.gate;
      if (action === 'google') google();
      else if (action === 'setup') setup();
      else if (action === 'check') check(false);
      else if (action === 'again') { cancelPending(); go('again'); }
      else if (action === 'back') go('check');
      else if (action === 'enter') enter();
      else if (action === 'car') {
        /* Straight to the instructions: the profile opens with the car section's steps showing. */
        carWanted = true;
        if (location.hash !== '#/profile') location.hash = '#/profile';
        enter();
      }
    });
  }

  /* Away for too long: shut. The stamp is renewed while the app is in use. */
  function seen() {
    if (!open) return;
    if (document.visibilityState === 'visible' && !fresh()) shut();
    else stamp();
  }
  document.addEventListener('visibilitychange', seen);
  window.addEventListener('pageshow', seen);
  window.addEventListener('pagehide', () => { if (open) stamp(); });
  setInterval(() => { if (open && document.visibilityState === 'visible') stamp(); }, 60000);

  view.step = firstStep();
  if (open) stamp();
  sync();

  DL.lock = {
    /* True while the pages are shut. */
    covered,
    /* The car screen's address, and whether the gate asked for its instructions (asked once, then forgotten). */
    car: CAR,
    takeCar() {
      const wanted = carWanted;
      carWanted = false;
      return wanted;
    },
    /* True once this visit got through the door. */
    isOpen: () => open,
    /* What this browser is tied to: { email, device } or null before the first entry. */
    info: () => (record ? { email: record.email || '', device: Boolean(record.cred) } : null),
    shut,
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
})(window.DL = window.DL || {});
