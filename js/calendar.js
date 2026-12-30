/* Google Calendar, read only: the owner's events shown beside their missions.
   Nothing is ever written to the calendar. Each time the app reads, it asks Google for a
   short-lived pass that is kept in memory and never saved; the events it read are kept in
   this browser so the page has them on the next visit.
   It works only once config.js holds a Google client ID, and only from a web address:
   Google does not sign in a page that was opened as a file. */
(function (DL) {
  'use strict';

  const { dates } = DL;
  const KEY = 'daily-life:calendar';
  /* The narrowest permission that can list events: see them, change nothing. */
  const SCOPE = 'https://www.googleapis.com/auth/calendar.events.readonly';
  const API = 'https://www.googleapis.com/calendar/v3/calendars/primary/events';
  const MAX_PAGES = 6;
  const MAX_SPAN = 62; /* the most days one all-day event is spread over here */

  /* status: idle | working | failed.  problem: denied | blocked | load | read */
  const state = { status: 'idle', problem: '' };
  let pass = null; /* { value, until } */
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

  /* What is read: from the start of the month before `day` to the end of the month after next. */
  const span = (day) => ({
    from: new Date(day.getFullYear(), day.getMonth() - 1, 1),
    to: new Date(day.getFullYear(), day.getMonth() + 3, 1),
    last: new Date(day.getFullYear(), day.getMonth() + 2, 1),
  });

  async function read(value) {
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
      const res = await fetch(`${API}?${query}`, { headers: { Authorization: `Bearer ${value}` } });
      if (res.status === 401 || res.status === 403) {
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

  /* Connect, or read again: the same steps either way. */
  function sync() {
    if (state.status === 'working' || !clientId() || !onWeb()) return;
    state.status = 'working';
    state.problem = '';
    changed();
    loadGoogle().then(askPass).then(read).then((items) => {
      cache = { at: new Date().toISOString(), events: toEvents(items) };
      try { localStorage.setItem(KEY, JSON.stringify(cache)); } catch (err) { /* no storage */ }
      state.status = 'idle';
    }, (err) => {
      state.status = 'failed';
      state.problem = err && ['denied', 'blocked', 'load'].includes(err.message) ? err.message : 'read';
    }).then(changed);
  }

  /* Forget the events here, and hand the pass back to Google when there is one. */
  function disconnect() {
    if (pass && google()) {
      try { google().revoke(pass.value, () => {}); } catch (err) { /* nothing to hand back */ }
    }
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

  DL.calendar = {
    /* What went wrong, in the words both calendar sections show. */
    explain: (problem) => PROBLEMS[problem] || PROBLEMS.read,
    info: () => ({
      configured: Boolean(clientId()),
      onWeb: onWeb(),
      connected: Boolean(cache),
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
    on: (iso) => (cache ? cache.events.filter((e) => e.date === iso).sort(inOrder) : []),
    /* Everything from today on, day by day, as far ahead as was read. */
    upcoming() {
      if (!cache) return [];
      const today = dates.iso(dates.today());
      return cache.events.filter((e) => e.date >= today)
        .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : inOrder(a, b)));
    },
    count: (iso) => (cache ? cache.events.reduce((n, e) => n + (e.date === iso ? 1 : 0), 0) : 0),
  };
})(window.DL = window.DL || {});
