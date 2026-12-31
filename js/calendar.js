/* Google Calendar: the owner's events shown beside their missions, and events the owner chose to add.
   Reading and adding use two separate passes from Google. Both are short-lived, kept in memory
   and never saved; the events that were read are kept in this browser so the page has them on
   the next visit. The app adds an event only from the owner's own press, one event at a time.
   Nothing here changes or deletes an event.
   It works only once config.js holds a Google client ID, and only from a web address:
   Google does not sign in a page that was opened as a file. */
(function (DL) {
  'use strict';

  const { dates } = DL;
  const KEY = 'daily-life:calendar';
  /* The narrowest permission that can list events: see them, change nothing. */
  const SCOPE = 'https://www.googleapis.com/auth/calendar.events.readonly';
  /* Adding needs more, so it is asked for on its own, and only when the owner presses "add".
     This is the narrowest permission Google has for it: events on calendars the owner owns.
     Google's wording covers creating, changing and deleting; this file only ever creates. */
  const ADD_SCOPE = 'https://www.googleapis.com/auth/calendar.events.owned';
  /* How long an added event runs when it has a start and no end. */
  const ADD_MIN = 30;
  const API = 'https://www.googleapis.com/calendar/v3/calendars/primary/events';
  const MAX_PAGES = 6;
  const MAX_SPAN = 62; /* the most days one all-day event is spread over here */

  /* status: idle | working | failed.  problem: denied | blocked | load | read */
  const state = { status: 'idle', problem: '' };
  let pass = null; /* { value, until } */
  let addPass = null; /* { value, until }: the pass that can add an event */
  let cache = null; /* { at, events } */
  try { cache = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (err) { /* no storage */ }
  if (!cache || !Array.isArray(cache.events)) cache = null;

  const clientId = () => (DL.config && DL.config.googleClientId) || '';
  const onWeb = () => location.protocol === 'http:' || location.protocol === 'https:';
  const google = () => window.google && window.google.accounts && window.google.accounts.oauth2;

  /* The two pages that show the calendar: Missions, and the profile's own list of meetings. */
  function changed() {
    if (['missions', 'profile'].includes(document.body.dataset.page) && DL.app) DL.app.render();
  }

  /* Google's own sign-in script, the one the gate uses (lock.js). */
  const loadGoogle = () => DL.googleScript();

  /* Google shows its own window: the first time to ask for approval, after that only briefly.
     Signing in at the gate already brought a pass that can read the calendar; while it lasts no window is needed. */
  function askPass() {
    const signedIn = DL.googlePass;
    if (!pass && signedIn && signedIn.until > Date.now() + 60000) pass = signedIn;
    if (pass && pass.until > Date.now() + 60000) return Promise.resolve(pass.value);
    return new Promise((resolve, reject) => {
      const client = google().initTokenClient({
        client_id: clientId(),
        scope: SCOPE,
        prompt: '',
        callback(answer) {
          if (!answer || answer.error || !answer.access_token) {
            reject(new Error('denied'));
            return;
          }
          pass = { value: answer.access_token, until: Date.now() + (Number(answer.expires_in) || 3600) * 1000 };
          resolve(pass.value);
        },
        /* Google says why its window did not finish: the browser refused to open it, or it was closed. */
        error_callback(why) { reject(new Error(why && why.type === 'popup_failed_to_open' ? 'blocked' : 'denied')); },
      });
      client.requestAccessToken();
    });
  }

  /* The pass for adding. Google shows its window for it: the first time to ask for approval,
     after that only briefly. It can open only from the owner's own press. */
  function askAddPass() {
    if (addPass && addPass.until > Date.now() + 60000) return Promise.resolve(addPass.value);
    return new Promise((resolve, reject) => {
      const client = google().initTokenClient({
        client_id: clientId(),
        scope: ADD_SCOPE,
        prompt: '',
        callback(answer) {
          if (!answer || answer.error || !answer.access_token) {
            reject(new Error('denied'));
            return;
          }
          /* Google lets each permission be left unticked. Without this one nothing can be added. */
          const granted = google().hasGrantedAllScopes
            ? google().hasGrantedAllScopes(answer, ADD_SCOPE)
            : String(answer.scope || '').split(/\s+/).includes(ADD_SCOPE);
          if (!granted) {
            reject(new Error('scope'));
            return;
          }
          addPass = { value: answer.access_token, until: Date.now() + (Number(answer.expires_in) || 3600) * 1000 };
          resolve(addPass.value);
        },
        error_callback(why) { reject(new Error(why && why.type === 'popup_failed_to_open' ? 'blocked' : 'denied')); },
      });
      client.requestAccessToken();
    });
  }

  /* What is read: from the start of the month before `day` to the end of the month after next. */
  const span = (day) => ({
    from: new Date(day.getFullYear(), day.getMonth() - 1, 1),
    to: new Date(day.getFullYear(), day.getMonth() + 3, 1),
    last: new Date(day.getFullYear(), day.getMonth() + 2, 1),
  });

  /* `adding`: the read is made with the pass for adding, right before events are added (readForAdding). */
  async function read(value, adding) {
    const { from, to } = span(dates.today());
    const items = [];
    let page = '';
    for (let i = 0; i < MAX_PAGES; i++) {
      const query = new URLSearchParams({
        timeMin: from.toISOString(),
        timeMax: to.toISOString(),
        singleEvents: 'true',
        orderBy: 'startTime',
        maxResults: '250',
        fields: 'items(id,summary,status,start,end),nextPageToken',
      });
      if (page) query.set('pageToken', page);
      let res;
      try {
        res = await fetch(`${API}?${query}`, { headers: { Authorization: `Bearer ${value}` } });
      } catch (err) {
        if (adding) throw new Error('load');
        throw err;
      }
      if (res.status === 401 || res.status === 403) {
        if (adding) {
          addPass = null;
          throw new Error('refused');
        }
        pass = null;
        DL.googlePass = null;
        throw new Error('denied');
      }
      if (!res.ok) throw new Error('read');
      const data = await res.json();
      items.push(...(Array.isArray(data.items) ? data.items : []));
      page = data.nextPageToken || '';
      if (!page) break;
    }
    return items;
  }

  const clock = (d) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;

  /* What the page needs of each event: a title, a day, and a time when there is one. */
  function toEvents(items) {
    const out = [];
    items.forEach((item) => {
      if (!item || item.status === 'cancelled' || !item.start) return;
      const title = String(item.summary || '').trim() || 'ללא כותרת';
      if (item.start.date) {
        /* An all-day event is listed on each of its days; its end date is the day after the last. */
        const first = dates.parse(item.start.date);
        const end = item.end && item.end.date ? dates.parse(item.end.date) : dates.addDays(first, 1);
        const span = Math.max(1, Math.min(MAX_SPAN, dates.diffDays(first, end)));
        for (let i = 0; i < span; i++) {
          out.push({ id: `${item.id}:${i}`, title, date: dates.iso(dates.addDays(first, i)), time: '', until: '', allDay: true });
        }
        return;
      }
      const start = new Date(item.start.dateTime || '');
      if (Number.isNaN(start.getTime())) return;
      const end = new Date((item.end && item.end.dateTime) || '');
      const sameDay = !Number.isNaN(end.getTime()) && dates.iso(end) === dates.iso(start);
      out.push({ id: String(item.id), title, date: dates.iso(start), time: clock(start), until: sameDay ? clock(end) : '', allDay: false });
    });
    return out;
  }

  /* What was just read becomes what the pages show. */
  function keep(items) {
    cache = { at: new Date().toISOString(), events: toEvents(items) };
    try { localStorage.setItem(KEY, JSON.stringify(cache)); } catch (err) { /* no storage */ }
  }

  /* Connect, or read again: the same steps either way. */
  function sync() {
    if (state.status === 'working' || !clientId() || !onWeb()) return;
    state.status = 'working';
    state.problem = '';
    changed();
    loadGoogle().then(askPass).then((value) => read(value)).then((items) => {
      keep(items);
      state.status = 'idle';
    }, (err) => {
      state.status = 'failed';
      state.problem = err && ['denied', 'blocked', 'load'].includes(err.message) ? err.message : 'read';
    }).then(changed);
  }

  /* Read the calendar again with the pass for adding, right before several events are added. Whatever
     reached the calendar another way since the last read is then known, and is not added a second time.
     One pass serves the read and the adding, so Google's window opens once, from the owner's press.
     Rejects with denied | scope | blocked | load | refused | read, and then nothing was read. */
  function readForAdding() {
    if (!clientId() || !onWeb()) return Promise.reject(new Error('load'));
    return loadGoogle().then(askAddPass).then(async (value) => {
      keep(await read(value, true));
    }, (err) => {
      throw new Error(err && ['denied', 'scope', 'blocked', 'load'].includes(err.message) ? err.message : 'load');
    });
  }

  /* Add one event to the owner's main calendar: { title, date, from, to } with hours as HH:MM.
     With no `from` it is an event for the whole day; with no `to` it runs for half an hour.
     Resolves to the event as the pages hold it, under Google's own id for it.
     Rejects with denied | scope | blocked | load | refused | write. */
  function add({ title, date, from, to }) {
    if (!clientId() || !onWeb()) return Promise.reject(new Error('load'));
    const body = { summary: String(title || '').trim().slice(0, 200) };
    if (from) {
      const at = (hour) => {
        const [h, m] = hour.split(':').map(Number);
        const d = dates.parse(date);
        d.setHours(h, m, 0, 0);
        return d;
      };
      const start = at(from);
      const end = to ? at(to) : new Date(start.getTime() + ADD_MIN * 60000);
      /* An exact moment, so the calendar's own time zone does not move it. */
      body.start = { dateTime: start.toISOString() };
      body.end = { dateTime: end.toISOString() };
    } else {
      body.start = { date };
      body.end = { date: dates.iso(dates.addDays(dates.parse(date), 1)) };
    }
    return loadGoogle().then(askAddPass).then(async (value) => {
      let res;
      try {
        res = await fetch(`${API}?fields=${encodeURIComponent('id,summary,status,start,end')}`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${value}`, 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        });
      } catch (err) {
        throw new Error('load');
      }
      if (res.status === 401 || res.status === 403) {
        addPass = null;
        throw new Error('refused');
      }
      if (!res.ok) throw new Error('write');
      const made = toEvents([await res.json()]);
      if (!made.length) throw new Error('write');
      /* The new event joins the ones that were read, so it shows at once and holds its hour. */
      if (cache) {
        const ids = new Set(made.map((e) => e.id));
        cache.events = cache.events.filter((e) => !ids.has(e.id)).concat(made);
        try { localStorage.setItem(KEY, JSON.stringify(cache)); } catch (err) { /* no storage */ }
      }
      changed();
      return { ...made[0], id: eventId(made[0]) };
    }, (err) => {
      throw new Error(err && ['denied', 'scope', 'blocked', 'load'].includes(err.message) ? err.message : 'load');
    });
  }

  /* An event the app added for a mission is that mission: while both stand at the same day and
     hour it is listed once, as the mission. */
  const eventId = (e) => String(e.id).split(':')[0];
  const sameSlot = (m, e) => eventId(e) === m.eventId && e.date === m.date && (e.time || '') === (m.time || '');
  const holds = (m) => Boolean(cache && m && m.eventId && cache.events.some((e) => sameSlot(m, e)));
  function shown() {
    if (!cache) return [];
    const linked = DL.store.get().missions.filter((m) => m.eventId);
    if (!linked.length) return cache.events;
    return cache.events.filter((e) => !linked.some((m) => sameSlot(m, e)));
  }

  /* Forget the events here, and hand the passes back to Google when there are any. */
  function disconnect() {
    [pass, addPass].forEach((p) => {
      if (p && google()) {
        try { google().revoke(p.value, () => {}); } catch (err) { /* nothing to hand back */ }
      }
    });
    addPass = null;
    pass = null;
    DL.googlePass = null;
    cache = null;
    state.status = 'idle';
    state.problem = '';
    try { localStorage.removeItem(KEY); } catch (err) { /* no storage */ }
    changed();
  }

  /* All-day first, then by time. */
  const inOrder = (a, b) => {
    if (a.allDay !== b.allDay) return a.allDay ? -1 : 1;
    return a.time < b.time ? -1 : a.time > b.time ? 1 : 0;
  };

  const PROBLEMS = {
    denied: 'החיבור לא הושלם: החלון של Google נסגר, או שהגישה ליומן לא אושרה.',
    blocked: 'הדפדפן חסם את החלון של Google. צריך לאפשר חלונות קופצים לכתובת הזאת, ואז לנסות שוב.',
    load: 'אין גישה ל-Google כרגע. כדאי לבדוק את החיבור לרשת ולנסות שוב.',
    read: 'קריאת היומן נכשלה. אפשר לנסות שוב.',
  };
  const ADD_PROBLEMS = {
    denied: 'האירוע לא נוסף: החלון של Google נסגר, או שההוספה ליומן לא אושרה.',
    scope: 'האירוע לא נוסף: בחלון של Google לא סומן האישור להוסיף אירועים ליומן. אפשר לנסות שוב ולסמן אותו.',
    blocked: PROBLEMS.blocked,
    load: PROBLEMS.load,
    refused: 'Google לא קיבל את ההוספה. אפשר לנסות שוב; אם זה חוזר, כדאי לנתק את היומן ולחבר אותו מחדש בעמוד המשימות.',
    write: 'ההוספה ליומן נכשלה. אפשר לנסות שוב.',
    read: 'קריאת היומן נכשלה, ולכן לא נוסף דבר. אפשר לנסות שוב.',
  };

  DL.calendar = {
    /* What went wrong, in the words both calendar sections show. */
    explain: (problem) => PROBLEMS[problem] || PROBLEMS.read,
    explainAdd: (problem) => ADD_PROBLEMS[problem] || ADD_PROBLEMS.write,
    info: () => ({
      configured: Boolean(clientId()),
      onWeb: onWeb(),
      connected: Boolean(cache),
      /* Adding is offered where the calendar is already being read. */
      canAdd: Boolean(cache) && Boolean(clientId()) && onWeb(),
      at: cache ? new Date(cache.at) : null,
      /* How many events were read (one that runs over several days counts once), and over which months. */
      total: cache ? new Set(cache.events.map((e) => String(e.id).split(':')[0])).size : 0,
      span: cache ? span(new Date(cache.at)) : null,
      status: state.status,
      problem: state.problem,
    }),
    /* Fetch Google's script ahead of the tap, so its window is not blocked as a pop-up. */
    prepare() {
      if (clientId() && onWeb()) loadGoogle().catch(() => {});
    },
    connect: sync,
    refresh: sync,
    disconnect,
    add,
    readForAdding,
    /* True while the event the app added for this mission still stands at the mission's day and hour. */
    holds,
    on: (iso) => shown().filter((e) => e.date === iso).sort(inOrder),
    /* Everything from today on, day by day, as far ahead as was read. */
    upcoming() {
      const today = dates.iso(dates.today());
      return shown().filter((e) => e.date >= today)
        .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : inOrder(a, b)));
    },
    count: (iso) => shown().reduce((n, e) => n + (e.date === iso ? 1 : 0), 0),
  };
})(window.DL = window.DL || {});
