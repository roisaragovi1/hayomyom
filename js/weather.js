/* Rain, hour by hour, for the town the owner named. It feeds the week's calendar: workouts go
   to dry hours and work goes to wet ones.
   The forecast comes from Open-Meteo (open-meteo.com), which needs no key and no account. Two
   things leave the browser for it: the town's name, once, to find where it is, and from then on
   that town's coordinates. The town is the owner's to type; none is written here.
   The forecast is kept in this browser so the calendar has it on the next visit. */
(function (DL) {
  'use strict';

  const { dates, store } = DL;
  const KEY = 'daily-life:weather';
  const FIND = 'https://geocoding-api.open-meteo.com/v1/search';
  const FORECAST = 'https://api.open-meteo.com/v1/forecast';
  const SOURCE = 'https://open-meteo.com/';
  const DAYS = 14;
  /* A forecast older than this is read again when the calendar is opened. */
  const STALE = 3 * 60 * 60 * 1000;
  /* An hour counts as rain from this chance on, or from this much water (mm). */
  const CHANCE = 50;
  const WATER = 0.3;

  /* status: idle | working | failed.  problem: network | notfound | read */
  const state = { status: 'idle', problem: '' };
  let cache = null; /* { at, lat, lon, days: { 'YYYY-MM-DD': { p: [24], mm: [24] } } } */
  try { cache = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (err) { /* no storage */ }
  if (!cache || typeof cache.days !== 'object' || !cache.days) cache = null;

  const place = () => store.get().plan.place;
  const same = (a, b) => Math.abs(a - b) < 0.0005;
  /* The saved forecast counts only for the town it was read for. */
  const mine = () => {
    const at = place();
    return at && cache && same(cache.lat, at.lat) && same(cache.lon, at.lon) ? cache : null;
  };

  function changed() {
    if (document.body.dataset.page === 'profile' && DL.app) DL.app.render();
  }

  async function get(url, query) {
    let res;
    try { res = await fetch(`${url}?${new URLSearchParams(query)}`); } catch (err) { throw new Error('network'); }
    if (!res.ok) throw new Error('read');
    try { return await res.json(); } catch (err) { throw new Error('read'); }
  }

  /* Where a town is: the first place Open-Meteo knows by that name. */
  async function find(name) {
    const data = await get(FIND, { name, count: '5', language: 'he', format: 'json' });
    const hit = Array.isArray(data.results) ? data.results.find((r) => r && Number.isFinite(r.latitude) && Number.isFinite(r.longitude)) : null;
    if (!hit) throw new Error('notfound');
    return {
      name: String(hit.name || name).slice(0, 60),
      region: [hit.admin1, hit.country].filter((part) => part && part !== hit.name).join(', ').slice(0, 80),
      lat: Math.round(hit.latitude * 10000) / 10000,
      lon: Math.round(hit.longitude * 10000) / 10000,
    };
  }

  async function read(at) {
    const data = await get(FORECAST, {
      latitude: String(at.lat), longitude: String(at.lon),
      hourly: 'precipitation_probability,precipitation',
      timezone: 'auto', forecast_days: String(DAYS),
    });
    const h = data && data.hourly;
    if (!h || !Array.isArray(h.time) || !Array.isArray(h.precipitation)) throw new Error('read');
    const chance = Array.isArray(h.precipitation_probability) ? h.precipitation_probability : [];
    const days = {};
    h.time.forEach((stamp, i) => {
      const iso = String(stamp).slice(0, 10);
      const hour = Number(String(stamp).slice(11, 13));
      if (!/^\d{4}-\d{2}-\d{2}$/.test(iso) || !(hour >= 0 && hour < 24)) return;
      const day = days[iso] || (days[iso] = { p: new Array(24).fill(null), mm: new Array(24).fill(null) });
      day.p[hour] = Number.isFinite(chance[i]) ? Math.round(chance[i]) : null;
      day.mm[hour] = Number.isFinite(h.precipitation[i]) ? Math.round(h.precipitation[i] * 10) / 10 : null;
    });
    if (!Object.keys(days).length) throw new Error('read');
    return { at: new Date().toISOString(), lat: at.lat, lon: at.lon, days };
  }

  function keep(next) {
    cache = next;
    try { localStorage.setItem(KEY, JSON.stringify(cache)); } catch (err) { /* no storage */ }
  }

  /* Note what went wrong, for `info()`, and hand back its name. */
  function failed(err) {
    state.status = 'failed';
    state.problem = err && ['network', 'notfound', 'read'].includes(err.message) ? err.message : 'read';
    changed();
    return state.problem;
  }

  /* Read the forecast again. Resolves either way; `info()` says how it went. */
  function refresh() {
    const at = place();
    if (!at || state.status === 'working') return Promise.resolve();
    state.status = 'working';
    state.problem = '';
    changed();
    return read(at).then((next) => {
      keep(next);
      state.status = 'idle';
      changed();
    }, (err) => { failed(err); });
  }

  /* Name the town: look it up, keep it with the owner's data, and read its forecast.
     Rejects with 'notfound' | 'network' | 'read', and then nothing was changed. */
  function setPlace(name) {
    state.status = 'working';
    state.problem = '';
    changed();
    return find(name).then((at) => read(at).then((next) => {
      keep(next);
      state.status = 'idle';
      store.change((s) => { s.plan.place = at; });
      return at;
    })).catch((err) => {
      /* The one who asked shows the problem; the forecast that was there stays as it was. */
      state.status = 'idle';
      state.problem = '';
      changed();
      throw new Error(err && ['network', 'notfound', 'read'].includes(err.message) ? err.message : 'read');
    });
  }

  function clear() {
    cache = null;
    state.status = 'idle';
    state.problem = '';
    try { localStorage.removeItem(KEY); } catch (err) { /* no storage */ }
    store.change((s) => { s.plan.place = null; });
  }

  /* true: rain expected in that hour. false: dry. null: no forecast for it. */
  function wet(iso, hour) {
    const c = mine();
    const day = c && c.days[iso];
    if (!day) return null;
    const p = day.p[hour];
    const mm = day.mm[hour];
    if (p == null && mm == null) return null;
    return (p != null && p >= CHANCE) || (mm != null && mm >= WATER);
  }

  /* The stretches of rain between two hours of a day, as [{ from, to }] in whole hours, or null with no forecast. */
  function rain(iso, fromHour, toHour) {
    if (wet(iso, Math.min(23, Math.max(0, fromHour))) == null) return null;
    const out = [];
    for (let hour = fromHour; hour < toHour; hour++) {
      if (!wet(iso, hour)) continue;
      const last = out[out.length - 1];
      if (last && last.to === hour) last.to = hour + 1;
      else out.push({ from: hour, to: hour + 1 });
    }
    return out;
  }

  const PROBLEMS = {
    network: 'אין גישה לשירות מזג האוויר כרגע. כדאי לבדוק את החיבור לרשת ולנסות שוב.',
    notfound: 'לא נמצאה עיר בשם הזה. אפשר לנסות כתיב אחר, או שם באנגלית.',
    read: 'קריאת התחזית נכשלה. אפשר לנסות שוב.',
  };

  DL.weather = {
    SOURCE,
    explain: (problem) => PROBLEMS[problem] || PROBLEMS.read,
    info() {
      const c = mine();
      const known = c ? Object.keys(c.days).sort() : [];
      return {
        place: place(),
        has: Boolean(c),
        at: c ? new Date(c.at) : null,
        /* The last day the forecast reaches. */
        through: known.length ? dates.parse(known[known.length - 1]) : null,
        status: state.status,
        problem: state.problem,
      };
    },
    wet,
    rain,
    setPlace,
    clear,
    refresh,
    /* On opening the calendar: read again when there is a town and the forecast is missing or old. */
    ensure() {
      const c = mine();
      if (place() && state.status !== 'working' && (!c || Date.now() - new Date(c.at).getTime() > STALE)) refresh();
    },
  };
})(window.DL = window.DL || {});
