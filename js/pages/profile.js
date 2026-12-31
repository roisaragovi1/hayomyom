/* Profile: everything that was finished (episodes heard to the end, workouts,
   missions), the podcast player that fills the first of those lists, and the week's
   calendar: what stands on each day, and where the standing goals fit around it. */
(function (DL) {
  'use strict';

  const { dates, esc, ui, plural, ltr, profile, podcast } = DL;
  const SHOWN = 5;

  /* claude: the last line said about the Claude key: { text } | { error } | { checking: true }. */
  /* pin: the calendar shows a "set it in Google Calendar" button on each proposed block.
     planForm: the calendar's settings are open. planBusy: a town is being looked up. */
  const state = {
    all: {}, claude: null, car: false, carNote: '',
    pin: false, planForm: false, planDraft: null, planError: '', planField: '', planNote: '', planBusy: false,
    /* Adding to Google Calendar: the line being added ('all' while every workout is), the last one that
       failed, and the events added in this visit. batch: how adding every workout at once is going,
       or went: { reading, done, total, wet, problem, over }. */
    adding: '', addError: null, added: [], batch: null,
  };
  /* Each press on "add every workout" is a run of its own; leaving the adding mode, or the page, ends the run
     before its next event. batchFlying: a read or an event of such a run is still on its way to Google, and
     until it lands a new run does not start, so that no workout is added twice. */
  let batchRun = 0;
  let batchFlying = 0;
  /* Installing to the home screen. offer: the browser's own offer to install, kept until it is asked for
     (only a browser that can install the app this way makes one). done: it was installed in this visit.
     said: the last line said about it. Kept apart from `state`: the offer outlives a visit to the page. */
  const home = { offer: null, asking: false, done: false, said: '' };
  const inWindow = window.matchMedia('(display-mode: standalone)');
  const installed = () => inWindow.matches || navigator.standalone === true;
  /* The app used to keep the time of the last backup file. There are no backup files any more. */
  try { localStorage.removeItem('daily-life:backup-at'); } catch (err) { /* no storage */ }

  const pad = (n) => String(n).padStart(2, '0');
  const minutes = (seconds) => `${Math.max(1, Math.round(seconds / 60))} דק׳`;

  const parts = (c) => {
    const list = [];
    if (c.missions) list.push(plural(c.missions, 'משימה אחת', 'משימות'));
    if (c.workouts) list.push(plural(c.workouts, 'אימון אחד', 'אימונים'));
    if (c.episodes) list.push(plural(c.episodes, 'פרק אחד', 'פרקים'));
    return list;
  };

  /* ---------- The card ---------- */

  function ticket(p) {
    const month = esc(dates.month(p.date));
    const all = p.totals.all;
    const sub = all ? `ב${month}: ${DL.join(parts(p.totals))}.` : `עוד לא הושלם דבר ב${month}.`;
    const cells = [];
    for (let i = 0; i < p.date.getDay(); i++) cells.push(ui.blank('li'));
    p.days.forEach((d) => {
      const states = [];
      if (d.total) states.push('hole');
      if (d.isToday) states.push('today');
      let status = 'לא הושלם דבר';
      if (d.total) status = `מה הושלם: ${DL.join(parts(d))}`;
      else if (d.isFuture) status = 'עוד לא הגיע';
      cells.push(ui.cell({
        n: d.day, states,
        label: `${dates.weekdayLong(d.date)}, ${dates.dayMonth(d.date)}${d.isToday ? ', היום' : ''}, ${status}`,
        data: { punch: `pf-${d.iso}` },
      }));
    });
    return `<section class="ticket" aria-labelledby="pf-lead">
      <p class="ticket__lead" id="pf-lead"><span class="ticket__num">${all}</span><span class="ticket__word">${all === 1 ? 'הושלם החודש' : 'הושלמו החודש'}</span></p>
      <p class="ticket__sub">${sub}</p>
      <div class="ticket__perf" aria-hidden="true"></div>
      ${ui.weekHead()}
      <ol class="strip" aria-label="${esc(dates.monthYear(p.date))}, יום אחר יום">${cells.join('')}</ol>
      ${ui.legend([{ state: 'hole', text: 'משהו הושלם' }, { state: 'today', text: 'היום' }])}
    </section>`;
  }

  /* ---------- The player ---------- */

  function playerBody(p) {
    if (p.status === 'loading') {
      return '<p class="player__status" role="status" tabindex="-1" data-key="act-pod">רשימת הפרקים נטענת…</p>';
    }
    if (p.status === 'failed' && p.problem === 'feed') {
      return `${ui.error('רשימת הפרקים לא נטענה. הניגון דורש חיבור לאינטרנט.')}
        <button type="button" class="btn btn--wide" data-action="pod-random" data-key="act-pod">ניסיון נוסף</button>`;
    }
    const finished = p.justFinished
      ? `<p class="notice" role="status"><span>"${esc(p.justFinished)}" נשמע עד הסוף ונוסף לרשימה.</span></p>`
      : '';
    if (!p.episode) {
      return `${finished}
        <p class="panel__hint">נבחר פרק אקראי שעוד לא נשמע, והוא נשאר כאן עד שהוא נשמע עד הסוף. רק אז מתחיל הפרק הבא.</p>
        <button type="button" class="btn btn--wide" data-action="pod-random" data-key="act-pod">ניגון פרק</button>`;
    }

    const t = podcast.progress();
    const e = p.episode;
    /* Episodes go back years, so the date carries its year. */
    const aired = e.date ? dates.parse(e.date) : null;
    const meta = [aired ? `${dates.dayMonth(aired)} ${aired.getFullYear()}` : '', t.length ? minutes(t.length) : ''].filter(Boolean).join(' · ');
    const now = `<div>
        <p class="row__title">${esc(e.title)}</p>
        ${meta ? `<p class="row__meta">${esc(meta)}</p>` : ''}
      </div>`;
    if (p.status === 'failed') {
      /* The one way to leave an episode before its end: its file does not play. */
      return `${now}
        ${ui.error('הפרק לא מתנגן. כדאי לבדוק את החיבור לאינטרנט ולנסות שוב.')}
        <div class="panel__actions">
          <button type="button" class="btn" data-action="pod-retry" data-key="act-pod">ניסיון נוסף</button>
          <button type="button" class="btn btn--quiet" data-action="pod-random" data-key="act-pod-other">פרק אחר</button>
        </div>
        <p class="panel__hint">החלפת פרק אפשרית רק כאן, כשהפרק עצמו לא מתנגן.</p>`;
    }
    const playing = p.status === 'playing';
    let main = 'ניגון';
    if (playing) main = 'השהיה';
    else if (t.position > 1) main = 'המשך ניגון';
    const progress = `<div data-live="pod-meter" data-pct="${t.pct}">${ui.meter(t.share, t.label)}</div>
      <p class="player__time" data-live="pod-time">${t.text}</p>`;
    return `${finished}
      ${now}
      ${progress}
      ${p.blocked ? `<p class="panel__hint" role="status">הדפדפן לא מתחיל ניגון בלי הקשה. הקשה על "${main}" מתחילה את הפרק.</p>` : ''}
      ${p.allHeard ? '<p class="panel__hint">כל הפרקים כבר נשמעו, ולכן נבחר פרק שכבר הושלם.</p>' : ''}
      <div class="panel__actions">
        <button type="button" class="btn" data-action="pod-toggle" data-key="act-pod">${main}</button>
        <button type="button" class="btn btn--quiet" data-action="pod-back" data-key="act-pod-back">${podcast.BACK} שניות אחורה</button>
      </div>
      <p class="panel__hint">הפרק נשאר כאן עד שהוא נשמע עד הסוף, בלי דילוג קדימה ובלי החלפה. כשהוא מסתיים הוא נכנס לרשימה, ומתחיל פרק חדש.</p>`;
  }

  const player = () => `<section class="panel player" aria-labelledby="pod-title">
      <h2 class="panel__title" id="pod-title">הפודקאסט <bdi lang="en">${esc(podcast.SHOW)}</bdi></h2>
      ${playerBody(podcast.state())}
    </section>`;

  /* ---------- The done lists ---------- */

  function list({ key, title, items, row, empty }) {
    const open = Boolean(state.all[key]);
    const shown = open ? items : items.slice(0, SHOWN);
    let body = items.length ? `<ul>${shown.map(row).join('')}</ul>` : `<p class="empty">${empty}</p>`;
    if (items.length > SHOWN) {
      body += `<p class="group-label"><button type="button" class="link-btn" data-action="toggle-all" data-list="${key}" data-key="act-all-${key}">${
        open ? 'הצגת פחות' : `הצגת כל ה-${items.length}`}</button></p>`;
    }
    return ui.section({ title, aside: items.length ? String(items.length) : '', body });
  }

  const when = (iso) => esc(dates.relative(dates.parse(iso)));

  const episodeRow = (e) => `<li class="row">
      <div class="row__main"><p class="row__title">${esc(e.title)}</p><p class="row__meta">${when(e.on)}</p></div>
      <p class="row__value">${e.seconds ? minutes(e.seconds) : ''}</p>
    </li>`;

  const workoutRow = (w) => `<li class="row">
      <div class="row__main"><p class="row__title">${esc(w.name)}</p><p class="row__meta">${when(w.on)}</p></div>
      <p class="row__value">כ-${w.minutes} דק׳</p>
    </li>`;

  const missionRow = (m) => `<li class="row">
      <div class="row__main"><p class="row__title">${esc(m.title)}</p><p class="row__meta">${when(m.on)}</p></div>
    </li>`;

  /* ---------- The calendar: the week ahead, hour by hour ---------- */

  const { planner, weather, time } = DL;
  const LATER_SHOWN = 8;
  const WEEKDAY_NAMES = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'];
  /* The ways to a workout the settings offer, in minutes each way. */
  const TRAVEL = [0, 15, 30, 45, 60];
  const ICONS = { strength: 'workouts', run: 'run', work: 'work' };
  const HOUR = /^([01]\d|2[0-3]):[0-5]\d$/;

  const hours = (e) => (e.allDay ? 'כל היום' : ltr(e.until ? `${e.time}–${e.until}` : e.time));
  const span = (item) => (item.allDay ? 'כל היום' : ltr(item.ends ? `${planner.toClock(item.from)}–${planner.toClock(item.to)}` : planner.toClock(item.from)));

  function dayLabel(iso) {
    const d = dates.parse(iso);
    const away = dates.diffDays(dates.today(), d);
    const name = `${dates.weekdayLong(d)}, ${dates.dayMonth(d)}`;
    if (away === 0) return `היום, ${name}`;
    return away === 1 ? `מחר, ${name}` : name;
  }

  const calendarError = (c) => (c.status === 'failed'
    ? `<p class="error" role="alert">${ui.icon('alert')}<span>${esc(DL.calendar.explain(c.problem))}</span></p>`
    : '');

  /* Opens Google Calendar with the block filled in; saving it there is the owner's own press.
     This is the way in when the calendar is not connected here, and the way around when adding
     from the app did not work. Once saved there, the block holds its hour here too. */
  function calendarLink(iso, item) {
    const point = (min) => `${iso.replace(/-/g, '')}T${planner.toClock(min).replace(':', '')}00`;
    /* Times with no zone: Google Calendar reads them in the calendar's own time zone. */
    const query = new URLSearchParams({ action: 'TEMPLATE', text: item.title, dates: `${point(item.from)}/${point(item.to)}` });
    return `https://calendar.google.com/calendar/render?${query}`;
  }

  /* What can go into Google Calendar from here: a block the plan proposes, and a mission with an
     hour that is still open and is not there already. */
  const addable = (item) => !item.allDay && (item.source === 'plan'
    || (item.source === 'mission' && !item.done && !item.inCalendar));

  /* The workouts the plan proposes in the 7 days, in order, each with whether rain is forecast at its hour. */
  function proposedWorkouts(v) {
    const list = [];
    v.days.forEach((d) => d.items.forEach((item) => {
      if (item.source === 'plan' && !item.allDay && (item.kind === 'strength' || item.kind === 'run')) {
        list.push({ iso: d.iso, title: item.title, from: item.from, to: item.to, wet: Boolean(item.wet) });
      }
    }));
    return list;
  }

  /* Every proposed workout into Google Calendar in one press: the button, and how the last press is going or went.
     A workout with rain forecast at its hour stays out of it, and keeps its own button. */
  function batchPart(v) {
    const b = state.batch;
    let line = '';
    if (b && !b.over) {
      /* A number never follows the word Google with only a full stop between them: the line would show them swapped. */
      let text = 'קורא את היומן לפני ההוספה. ייתכן ש-Google יפתח חלון לאישור.';
      if (!b.reading) text = `מוסיף את האימונים ליומן Google.${b.done ? ` נוספו עד עכשיו ${b.done} מתוך ${b.total}.` : ''}`;
      line = `<p class="notice" role="status" tabindex="-1" data-key="note-batch"><span>${esc(text)}</span></p>`;
    } else if (b && b.problem) {
      const why = DL.calendar.explainAdd(b.problem);
      const text = b.done
        ? `${plural(b.done, 'אימון אחד נוסף', 'אימונים נוספו')} מתוך ${b.total}, ואז ההוספה נעצרה. ${why}`
        : why.replace('האירוע לא נוסף', 'האימונים לא נוספו');
      line = `<p class="error" role="alert" tabindex="-1" data-key="note-batch">${ui.icon('alert')}<span>${esc(text)}</span></p>`;
    } else if (b && !b.total) {
      /* The calendar, read again, already holds them, or what is left can only go in rain. */
      const text = !b.wet ? 'היומן נקרא מחדש, ולא נשאר אימון להוסיף.' : b.wet === 1
        ? 'לא נוסף דבר: באימון שנשאר צפוי גשם, ואפשר להוסיף אותו בנפרד.'
        : 'לא נוסף דבר: באימונים שנשארו צפוי גשם, ואפשר להוסיף אותם בנפרד.';
      line = `<p class="notice" role="status" tabindex="-1" data-key="note-batch"><span>${text}</span></p>`;
    } else if (b) {
      const out = !b.wet ? '' : b.wet === 1
        ? ' אימון אחד נשאר בחוץ כי צפוי בו גשם, ואפשר להוסיף אותו בנפרד.'
        : ` נשארו בחוץ ${b.wet} אימונים שצפוי בהם גשם, ואפשר להוסיף אותם בנפרד.`;
      line = `<p class="notice" role="status" tabindex="-1" data-key="note-batch"><span>${esc(`${plural(b.total, 'אימון אחד נוסף', 'אימונים נוספו')} ליומן Google.${out}`)}</span></p>`;
    }
    const dry = proposedWorkouts(v).filter((w) => !w.wet).length;
    const button = dry && !(b && !b.over)
      ? `<p class="stack-top"><button type="button" class="btn btn--quiet btn--wide" data-action="cal-add-all" data-key="act-add-all"${state.adding || batchFlying ? ' disabled' : ''}>${ui.icon('plus')}${
        dry === 1 ? 'הוספת האימון המוצע' : `הוספת ${dry} האימונים המוצעים`}</button></p>`
      : '';
    return line + button;
  }

  /* One line of a day: something that stands there (a meeting, a mission with an hour), or a block the plan proposes. */
  function slotRow(iso, item, canAdd) {
    const planned = item.source === 'plan';
    const kind = item.kind || '';
    const key = `${iso}-${item.from}-${item.source}`;
    const meta = [];
    if (planned) meta.push('מוצע');
    else if (item.source === 'calendar') meta.push(state.added.includes(item.id) ? 'יומן Google · נוסף עכשיו' : 'יומן Google');
    else meta.push(item.inCalendar ? 'משימה · ביומן Google' : 'משימה');
    if (planned && item.wet) meta.push(kind === 'work' ? 'בשעות הגשם' : 'צפוי גשם');
    const where = `${esc(item.title)}, ${esc(dayLabel(iso))}, ${span(item)}`;
    let pin = '';
    if (state.pin && addable(item)) {
      if (canAdd) {
        const busy = state.adding === key;
        pin = `<button type="button" class="btn btn--quiet btn--small" data-action="cal-add" data-iso="${iso}" data-from="${item.from}" data-to="${item.to}" data-source="${item.source}" data-title="${esc(item.title)}"${
          item.source === 'mission' ? ` data-id="${esc(item.id)}"` : ''} data-key="pin-${key}" aria-label="הוספת ${where}, ליומן Google"${state.adding ? ' disabled' : ''}>${busy ? 'מוסיף…' : 'הוספה'}</button>`;
      } else if (planned) {
        pin = `<a class="btn btn--quiet btn--small" href="${esc(calendarLink(iso, item))}" target="_blank" rel="noopener" data-key="pin-${key}" aria-label="קביעת ${where}, ביומן Google">קביעה</a>`;
      }
    }
    /* Adding did not work: say why here, beside the line, with the way around it. */
    const failed = state.addError && state.addError.key === key
      ? `<p class="error row__wide" role="alert" tabindex="-1" data-key="add-err">${ui.icon('alert')}<span>${esc(DL.calendar.explainAdd(state.addError.problem))} <a class="link-btn" href="${esc(calendarLink(iso, item))}" target="_blank" rel="noopener">פתיחת יומן Google עם האירוע מוכן</a></span></p>`
      : '';
    return `<li class="row row--slot${pin ? ' has-action' : ''}${item.done ? ' is-done' : ''}" tabindex="-1" data-key="slot-${iso}-${item.from}">
      <span class="row__icon" aria-hidden="true">${ui.icon(ICONS[kind] || 'missions')}</span>
      <div class="row__main"><p class="row__title">${esc(item.title)}</p><p class="row__meta">${meta.join(' · ')}</p></div>
      <p class="row__value">${span(item)}</p>
      ${pin}
      ${failed}
    </li>`;
  }

  const clockRange = (list) => DL.join(list.map((r) => ltr(`${pad(r.from)}:00–${pad(r.to)}:00`)));

  function dayBlock(d, canAdd) {
    const rain = d.rain && d.rain.length
      ? `<p class="day-note">${ui.icon('rain')}<span>גשם צפוי: ${clockRange(d.rain)}</span></p>`
      : '';
    let body;
    if (d.items.length) body = `<ul>${d.items.map((item) => slotRow(d.iso, item, canAdd)).join('')}</ul>`;
    else body = `<p class="empty">${d.rest ? 'יום מנוחה: לא משובץ בו דבר.' : 'אין פגישות, ולא שובץ דבר.'}</p>`;
    return `<h3 class="group-label">${esc(dayLabel(d.iso))}</h3>${rain}${body}`;
  }

  /* "3 אימוני כוח, ריצה אחת ו-10 שעות של עבודה" */
  function amounts(n) {
    const list = [];
    if (n.strength) list.push(plural(n.strength, 'אימון כוח אחד', 'אימוני כוח'));
    if (n.run) list.push(n.run === 1 ? 'ריצה אחת' : `${n.run} ריצות`);
    if (n.work) list.push(`${time.words(n.work)} של עבודה`);
    return DL.join(list);
  }

  /* What the week still owes, and whether all of it found a place. */
  function weekLine(w) {
    const owed = amounts(w.owed);
    if (!owed) return 'יעדי השבוע הושגו, ואין מה לשבץ עד סוף השבוע.';
    const left = amounts(w.left);
    return `נשארו השבוע: ${owed}. ${left ? `לא נכנסו עד סוף השבוע: ${left}.` : 'הכול שובץ.'}`;
  }

  /* Next week's work, when none of it falls on the days in view. */
  const laterLine = (later) => (later && later.work > 0 && later.shown === 0
    ? ` שעות העבודה של השבוע הבא משובצות בהמשכו${later.wet ? ', בימים שבהם צפוי גשם' : ''}.`
    : '');

  function weatherLine() {
    const w = weather.info();
    if (w.status === 'working') return '<p class="section__intro" role="status">התחזית מתעדכנת…</p>';
    const problem = w.status === 'failed'
      ? `<p class="error" role="alert">${ui.icon('alert')}<span>${esc(weather.explain(w.problem))}</span></p>`
      : '';
    if (!w.place) {
      return `<p class="section__intro">עוד לא נבחרה עיר לתחזית, ולכן השיבוץ לא מתחשב בגשם. מוסיפים אותה בהגדרות היומן.</p>${problem}`;
    }
    const where = `${esc(w.place.name)}${w.place.region ? `, ${esc(w.place.region)}` : ''}`;
    const when = w.has ? ` התחזית עודכנה ${esc(dates.relative(w.at))}, ${esc(ltr(dates.time(w.at)))}.` : ' התחזית עוד לא נקראה.';
    return `<p class="section__intro">גשם לפי התחזית ל${where}.${when} מקור: <a class="link-btn" href="${weather.SOURCE}" target="_blank" rel="noopener"><bdi lang="en">Open-Meteo</bdi></a>.</p>${problem}`;
  }

  function planForm() {
    const cfg = planner.settings();
    const d = state.planDraft || {};
    const value = (key, fallback) => (key in d ? d[key] : fallback);
    const place = weather.info().place;
    const busy = state.planBusy;
    /* Seven chips, one a weekday: the days of `name` that are ticked. */
    const dayChips = (name, legend) => {
      const on = name in d ? d[name] : cfg[name];
      return `<fieldset class="choice">
        <legend class="field__label">${legend}</legend>
        <div class="choice__set choice__set--days">${dates.WEEKDAYS.map((short, i) => `<label class="choice__item">
          <input type="checkbox" name="${name}" value="${i}" data-key="f-${name}-${i}" aria-label="יום ${WEEKDAY_NAMES[i]}"${on.includes(i) ? ' checked' : ''}>
          <span aria-hidden="true">${short}</span>
        </label>`).join('')}</div>
      </fieldset>`;
    };
    return `<form class="panel stack-top" data-form="plan" novalidate>
      <p class="panel__title">הגדרות היומן</p>
      ${state.planError ? ui.error(state.planError) : ''}
      <div class="panel__grid">
        ${ui.field({ bad: state.planField, label: 'שעת השכמה', name: 'wake', type: 'time', value: value('wake', cfg.wake), attrs: 'required' })}
        ${ui.field({ bad: state.planField, label: 'סוף היום', name: 'end', type: 'time', value: value('end', cfg.end), attrs: 'required' })}
        ${ui.field({ bad: state.planField, label: 'הדרך לאימון, לכל כיוון', name: 'travel', value: String(value('travel', cfg.travel)), full: true, options: TRAVEL.map((n) => ({ value: String(n), label: n ? (n === 60 ? 'שעה' : `${n} דקות`) : 'אין' })), hint: 'הזמן הזה נשמר פנוי לפני כל אימון ואחריו, כך שאימון לא צמוד לפגישה.' })}
        ${ui.field({ bad: state.planField, label: 'עיר, לתחזית הגשם', name: 'city', value: value('city', place ? place.name : ''), full: true, attrs: 'maxlength="60" autocomplete="off" autocapitalize="off"', hint: 'שם העיר נשלח לשירות מזג האוויר Open-Meteo, כדי למצוא אותה. אפשר להשאיר ריק.' })}
      </div>
      ${dayChips('noTrain', 'ימים בלי אימונים')}
      ${dayChips('noWork', 'ימים בלי עבודה')}
      <p class="panel__hint">את היעדים עצמם (אימונים ושעות עבודה בשבוע) מעדכנים בעמוד המשימות.</p>
      ${busy ? '<p class="notice" role="status" tabindex="-1" data-key="note-plan"><span>מחפש את העיר וקורא את התחזית…</span></p>' : ''}
      <div class="panel__actions">
        <button type="submit" class="btn" data-key="act-plan-save"${busy ? ' disabled' : ''}>שמירה</button>
        <button type="button" class="btn btn--quiet" data-action="plan-close"${busy ? ' disabled' : ''}>ביטול</button>
      </div>
    </form>`;
  }

  function meetings() {
    const c = DL.calendar.info();
    const v = planner.view();
    const cfg = v.settings;
    const usable = c.configured && c.onWeb;
    const planned = v.days.some((d) => d.items.some((item) => item.source === 'plan'));
    /* With the calendar connected, the app adds the event itself; missions with an hour can go in too. */
    const canAdd = c.canAdd;
    const pinnable = planned || (canAdd && v.days.some((d) => d.items.some((item) => item.source === 'mission' && addable(item))));

    const rules = `אימונים ועבודה משובצים בין ${ltr(cfg.wake)} ל-${ltr(cfg.end)}, סביב הפגישות${weather.info().has ? ': אימונים בשעות יבשות, ועבודה קודם כול בשעות של גשם' : ''}.${
      cfg.travel ? ` לפני כל אימון ואחריו ${cfg.travel === 60 ? 'נשמרת שעה' : `נשמרות ${cfg.travel} דקות`} לדרך.` : ''}`;
    let calendarLine = '';
    if (c.status === 'working') {
      calendarLine = `<p class="section__intro" role="status" tabindex="-1" data-key="act-cal">${c.connected ? 'היומן מתרענן…' : 'מתחבר ליומן. Google פותח חלון משלו לאישור.'}</p>`;
    } else if (c.connected) {
      calendarLine = `<p class="section__intro">הפגישות מיומן Google. האפליקציה קוראת אותו, ומוסיפה אליו רק אירוע שנבחר כאן. עודכן ${esc(dates.relative(c.at))}, ${esc(ltr(dates.time(c.at)))}.</p>${calendarError(c)}`;
    } else if (usable) {
      calendarLine = `<p class="section__intro">יומן Google עוד לא מחובר, ולכן מופיעות כאן רק משימות שיש להן שעה.</p>${calendarError(c)}`;
    }

    /* Meetings past the seven days, as far ahead as the calendar was read. */
    const lastShown = v.days[v.days.length - 1].iso;
    const later = c.connected ? DL.calendar.upcoming().filter((e) => e.date > lastShown) : [];
    let laterBody = '';
    if (later.length) {
      const shown = state.all.meetings ? later : later.slice(0, LATER_SHOWN);
      let last = '';
      shown.forEach((e) => {
        if (e.date !== last) {
          laterBody += `${last ? '</ul>' : ''}<h4 class="group-label">${esc(dayLabel(e.date))}</h4><ul>`;
          last = e.date;
        }
        laterBody += `<li class="row"><div class="row__main"><p class="row__title">${esc(e.title)}</p></div><p class="row__value">${hours(e)}</p></li>`;
      });
      laterBody = `<h3 class="section__sub">בהמשך</h3>${laterBody}</ul>`;
      if (later.length > LATER_SHOWN) {
        laterBody += `<p class="group-label"><button type="button" class="link-btn" data-action="toggle-all" data-list="meetings" data-key="act-all-meetings">${
          state.all.meetings ? 'הצגת פחות' : `הצגת כל ה-${later.length}`}</button></p>`;
      }
    }

    let pinNote = '';
    if (state.pin && canAdd) {
      pinNote = '<p class="section__intro" tabindex="-1" data-key="note-pin">״הוספה״ שומרת את האירוע ביומן Google, וההתראה מגיעה מהיומן. בפעם הראשונה Google פותח חלון ומבקש אישור. האישור שלו כולל גם שינוי ומחיקה של אירועים ביומנים שלך; האפליקציה רק מוסיפה את מה שנבחר כאן.</p>';
    } else if (state.pin) {
      pinNote = '<p class="section__intro" tabindex="-1" data-key="note-pin">״קביעה״ פותחת את יומן Google עם האירוע מוכן, ושם שומרים אותו. אירוע שנשמר שם שומר על השעה שלו גם כאן, וההתראה מגיעה מהיומן.</p>';
    }
    const controls = state.planForm ? planForm() : `<div class="btn-row">
        <button type="button" class="btn btn--quiet" data-action="plan-refresh" data-key="act-cal">רענון</button>
        ${usable && !c.connected && c.status !== 'working' ? '<button type="button" class="btn btn--quiet" data-action="cal-connect" data-key="act-cal-on">חיבור יומן Google</button>' : ''}
        ${pinnable || state.pin ? `<button type="button" class="btn btn--quiet" data-action="plan-pin" data-key="act-pin" aria-pressed="${state.pin ? 'true' : 'false'}">${
          canAdd ? (state.pin ? 'סיום ההוספה' : 'הוספה ליומן Google') : (state.pin ? 'סיום הקביעה' : 'קביעה ביומן Google')}</button>` : ''}
        <button type="button" class="btn btn--quiet" data-action="plan-open" data-key="act-plan">הגדרות היומן</button>
      </div>`;

    return ui.section({
      title: 'היומן שלי',
      aside: '7 הימים הקרובים',
      id: 'meetings',
      body: `<p class="section__intro">${esc(weekLine(v.week))} ${rules}${esc(laterLine(v.later))}</p>
        ${state.planNote ? `<p class="notice" role="status" tabindex="-1" data-key="note-plan"><span>${esc(state.planNote)}</span></p>` : ''}
        ${v.days.map((d) => dayBlock(d, canAdd)).join('')}
        ${pinNote}
        ${state.pin && canAdd ? batchPart(v) : ''}
        ${calendarLine}
        ${state.planBusy ? '' : weatherLine()}
        ${controls}
        ${laterBody}`,
    });
  }

  /* ---------- On the home screen ---------- */

  function homeScreen() {
    const there = installed();
    const can = Boolean(home.offer) && !there;
    let meta = 'כדי להוסיף אותה למסך הבית: בתפריט של הדפדפן, או בכפתור השיתוף באייפון, בוחרים בהוספה למסך הבית.';
    if (there) meta = 'נפתחת מהסמל שבמסך הבית, בחלון משלה.';
    else if (home.done) meta = 'הסמל ״היומיום״ נמצא במסך הבית. האפליקציה נפתחת ממנו בחלון משלה, עם אותם נתונים שבדפדפן הזה.';
    else if (can) meta = 'אפשר להתקין אותה במסך הבית. היא נפתחת מסמל משלה ובחלון משלה, עם אותם נתונים שבדפדפן הזה.';
    const said = !there && home.done ? 'האפליקציה הותקנה.' : home.said;
    return ui.section({
      title: 'מסך הבית',
      id: 'home-screen',
      body: `<dl>
        <div class="row">
          <dt class="row__main"><p class="row__title">האפליקציה</p><p class="row__meta">${meta}</p></dt>
          <dd class="row__status">${there || home.done ? 'מותקנת' : 'בדפדפן'}</dd>
        </div>
      </dl>
      ${said ? `<p class="notice" role="status" tabindex="-1" data-key="note-home"><span>${esc(said)}</span></p>` : ''}
      ${can ? `<div class="btn-row">
        <button type="button" class="btn btn--quiet" data-action="install" data-key="act-install">התקנה במסך הבית</button>
      </div>` : ''}`,
    });
  }

  /* The browser's offer, and its answer, arrive on their own time. Only this section is redrawn then:
     a redraw of the whole page would empty a field that is being typed in. */
  function redrawHome() {
    const section = document.getElementById('home-screen');
    if (!section) return;
    const held = section.contains(document.activeElement);
    section.outerHTML = homeScreen();
    if (!held) return;
    const next = document.querySelector('#home-screen [data-key="act-install"], #home-screen [data-key="note-home"]');
    if (next) next.focus({ preventScroll: true });
  }

  window.addEventListener('beforeinstallprompt', (event) => {
    /* The browser's own banner stays away; the offer waits behind the button. */
    event.preventDefault();
    home.offer = event;
    redrawHome();
  });
  window.addEventListener('appinstalled', () => {
    home.offer = null;
    home.done = true;
    home.said = '';
    redrawHome();
  });
  /* A computer's browser moves the open page into the app's window once it is installed. */
  if (inWindow.addEventListener) inWindow.addEventListener('change', redrawHome);

  /* ---------- In the car ---------- */

  /* The car screen's full address, read from where the app is served and never written down here. */
  const carAddress = () => new URL(DL.lock.car, location.href).href;

  function car() {
    const steps = state.car
      ? `<p class="section__intro" tabindex="-1" data-key="car-steps">Galaxy לא מאפשר לאפליקציה ליצור שגרה בעצמה, ולכן יוצרים אותה פעם אחת ביד, בטלפון. שמות התפריטים יכולים להיות מעט שונים בין גרסאות.</p>
        <ol class="steps">
          <li><span>פותחים את מצב הרכב בטלפון ומתקינים אותו: בתפריט של הדפדפן (שלוש הנקודות) בוחרים בהוספה למסך הבית ומאשרים התקנה. במסך הבית נוספת אפליקציה בשם ״פודקאסט ברכב״.</span></li>
          <li><span>בהגדרות של הטלפון פותחים את ״מצבים ושגרות״, עוברים ל״שגרות״ ומוסיפים שגרה חדשה.</span></li>
          <li><span>בתנאי בוחרים <bdi lang="en">Android Auto</bdi>, מתוך המכשירים המחוברים.</span></li>
          <li><span>בפעולה בוחרים פתיחת אפליקציה, ואז את ״פודקאסט ברכב״. שומרים.</span></li>
        </ol>
        <p class="section__intro">מאז, בכל חיבור ל-Android Auto הטלפון פותח את מצב הרכב והפרק מתחיל. זה קורה רק כשהטלפון פתוח: טלפון נעול לא פותח אפליקציות.</p>
        <p class="section__intro">אם הפרק לא מתחיל בלי הקשה, יש דרך נוספת: התוסף <bdi lang="en">Routines+</bdi> של Samsung (מתוך <bdi lang="en">Good Lock</bdi>) מוסיף לשגרות פעולה שפותחת אתר. מדביקים בה את הכתובת של מצב הרכב:</p>
        <p class="address"><bdi dir="ltr">${esc(carAddress())}</bdi></p>
        ${state.carNote ? `<p class="notice" role="status" tabindex="-1" data-key="note-car"><span>${esc(state.carNote)}</span></p>` : ''}
        <div class="btn-row">
          <button type="button" class="btn btn--quiet" data-action="car-copy" data-key="act-car-copy">העתקת הכתובת</button>
        </div>`
      : '';
    return ui.section({
      title: 'ברכב',
      id: 'car',
      body: `<p class="section__intro">מצב רכב הוא מסך נפרד שמציג רק את הפודקאסט, בכפתורים גדולים, ומתחיל לנגן כשהוא נפתח. הוא נפתח גם כשהאפליקציה נעולה.</p>
        <div class="btn-row">
          <a class="btn btn--quiet" href="${DL.lock.car}" data-key="act-drive-open">פתיחת מצב רכב</a>
          <button type="button" class="btn btn--quiet" data-action="car-steps" data-key="act-car" aria-expanded="${state.car ? 'true' : 'false'}">${state.car ? 'הסתרת ההוראות' : 'שגרה ל-Android Auto'}</button>
        </div>
        ${steps}`,
    });
  }

  /* ---------- Who gets in ---------- */

  function account() {
    const who = DL.lock.info();
    const device = Boolean(who && who.device);
    const name = who && who.email ? `חשבון Google <bdi dir="ltr">${esc(who.email)}</bdi>. ` : '';
    const how = device
      ? 'במכשיר הזה האפליקציה נפתחת בטביעת אצבע או בנעילת המסך, וננעלת אחרי חמש דקות מחוץ למסך.'
      : 'במכשיר הזה אין טביעת אצבע שהדפדפן יכול לבקש, ולכן הכניסה היא עם Google, ושוב אחרי חמש דקות מחוץ למסך.';
    /* The profile in the Google account (sync.js). What has to be done about it is asked at the top of every page. */
    const copy = DL.sync.info();
    const plain = 'בלי הצפנה: הנעילה סוגרת את העמודים, לא את מה ששמור בדפדפן.';
    let kept;
    if (!copy.able) {
      kept = `נשמרים בדפדפן הזה בלבד, ${plain}`;
    } else if (!copy.linked) {
      kept = `נשמרים בינתיים רק בדפדפן הזה, ${plain} אחרי החיבור לחשבון Google, בראש העמוד, הם נשמרים גם שם, וכל מכשיר שנכנסים בו מקבל את אותו פרופיל.`;
    } else {
      const last = copy.waiting ? ' יש שינויים שעוד לא נשמרו בחשבון.'
        : copy.at ? ` סנכרון אחרון: ${esc(dates.relative(copy.at))}, ${ltr(dates.time(copy.at))}.` : '';
      kept = `פרופיל אחד, בחשבון Google שלך: נשמר ב-Google Drive, בתיקייה שרק האפליקציה הזאת רואה, וכל מכשיר שנכנסים בו עם החשבון מקבל אותו. עותק נשמר גם בדפדפן הזה, ${plain}${last}`;
    }
    return ui.section({
      title: 'חשבון',
      id: 'account',
      body: `<dl>
        <div class="row">
          <dt class="row__main"><p class="row__title">כניסה</p><p class="row__meta">${name}${how}</p></dt>
          <dd class="row__status">${device ? 'טביעת אצבע' : 'Google'}</dd>
        </div>
        <div class="row">
          <dt class="row__main"><p class="row__title">הנתונים</p><p class="row__meta">${kept}</p></dt>
          <dd class="row__status">${copy.linked ? 'בחשבון Google' : 'במכשיר הזה'}</dd>
        </div>
      </dl>
      <div class="btn-row">
        <button type="button" class="btn btn--quiet" data-action="lock-now" data-key="act-lock">נעילה עכשיו</button>
      </div>`,
    });
  }

  /* The profile was sent or fetched on its own time. Only this section is redrawn then, as with the home screen. */
  if (DL.sync) DL.sync.subscribe(() => {
    const section = document.getElementById('account');
    if (!section) return;
    const held = section.contains(document.activeElement);
    section.outerHTML = account();
    if (!held) return;
    const next = document.querySelector('#account [data-key="act-lock"]');
    if (next) next.focus({ preventScroll: true });
  });

  /* ---------- Claude: the key that runs the chat and the meal photos ---------- */

  /* Where the owner creates the key: the Claude Console's own page for API keys. */
  const CONSOLE_KEYS = 'https://platform.claude.com/keys/api-keys';

  function claudeSection() {
    const connected = DL.claude.hasKey();
    const said = state.claude;
    let line = '';
    if (said && said.checking) line = '<p class="notice" role="status" tabindex="-1" data-key="note-claude"><span>המפתח נבדק מול Claude…</span></p>';
    else if (said && said.error) line = `<p class="error" role="alert" tabindex="-1" data-key="note-claude">${ui.icon('alert')}<span>${esc(said.error)}</span></p>`;
    else if (said) line = `<p class="notice" role="status" tabindex="-1" data-key="note-claude"><span>${esc(said.text)}</span></p>`;
    const body = connected
      ? `<dl><div class="row">
          <dt class="row__main"><p class="row__title">מפתח API</p><p class="row__meta">שמור בדפדפן הזה בלבד. מסתיים ב-<bdi>${esc(DL.claude.keyTail())}</bdi></p></dt>
          <dd class="row__status">שמור</dd>
        </div></dl>
        ${line}
        <div class="btn-row">
          <button type="button" class="btn btn--quiet" data-action="claude-check" data-key="act-claude">בדיקת החיבור</button>
          <button type="button" class="btn btn--quiet" data-action="claude-forget" data-key="act-claude-off">ניתוק ומחיקת המפתח</button>
        </div>`
      /* Not connected yet: where a key comes from, step by step, then the place to paste it. */
      : `<ol class="steps">
          <li><span>פותחים את <bdi lang="en">Claude Console</bdi> ונכנסים לחשבון, או יוצרים אחד. זה חשבון נפרד מהמנוי של Claude, והשימוש בו מחויב לפי שימוש.</span></li>
          <li><span>בעמוד <bdi lang="en">API keys</bdi> לוחצים על <bdi lang="en">Create key</bdi>. אם מוצעות דרכי חיבור אחרות, בוחרים <bdi lang="en">Somewhere else</bdi>. נותנים למפתח שם ויוצרים אותו.</span></li>
          <li><span>מעתיקים את המפתח (הוא מוצג פעם אחת בלבד), מדביקים אותו בשדה שכאן ולוחצים ״חיבור״.</span></li>
        </ol>
        <div class="btn-row">
          <a class="btn btn--quiet" href="${CONSOLE_KEYS}" target="_blank" rel="noopener" data-key="act-claude-console">פתיחת <bdi lang="en">Claude Console</bdi></a>
        </div>
        ${line}
        <form class="inline-form inline-form--one" data-form="claude" novalidate>
          ${ui.field({ label: 'מפתח API של Claude', name: 'claudeKey', type: 'password', value: '', attrs: 'autocomplete="off" autocapitalize="off" spellcheck="false" dir="ltr" required' })}
          <button type="submit" class="btn btn--quiet" data-key="act-claude">חיבור</button>
        </form>`;
    const intro = connected
      ? 'Claude מפעיל את הצ׳אט שבכל עמוד ואת חישוב הקלוריות מתמונה.'
      : 'Claude מפעיל את הצ׳אט שבכל עמוד ואת חישוב הקלוריות מתמונה. כדי לחבר אותו צריך מפתח API. יוצרים אותו ב-Claude Console, בשלושה צעדים:';
    return ui.section({
      title: 'Claude',
      aside: connected ? 'מחובר' : 'לא מחובר',
      id: 'claude',
      body: `<p class="section__intro">${intro}</p>${body}
        <p class="section__intro">המפתח נשמר רק בדפדפן הזה, ולכן בכל מכשיר מדביקים אותו מחדש. הוא לא חלק מהפרופיל שבחשבון Google. מה שנכתב בצ׳אט, הנתונים שהצ׳אט קורא ותמונות הארוחות נשלחים ל-Anthropic, והשימוש מחויב בחשבון ה-API שלך.</p>`,
    });
  }

  const sayClaude = (line) => {
    state.claude = line;
    if (document.body.dataset.page !== 'profile') return;
    DL.app.focus('note-claude');
    DL.app.render();
  };

  function checkClaude(keepOnFailure) {
    sayClaude({ checking: true });
    DL.claude.check().then(() => {
      sayClaude({ text: 'החיבור ל-Claude עובד.' });
    }, (err) => {
      const problem = (err && err.problem) || 'other';
      /* A key Claude does not accept is not kept. One that could not be checked stays. */
      if (!keepOnFailure && (problem === 'key' || problem === 'cors')) DL.claude.forget();
      sayClaude({ error: problem === 'network'
        ? 'המפתח נשמר, אבל לא ניתן היה לבדוק אותו עכשיו: אין חיבור ל-Claude.'
        : DL.claude.explain(problem) });
    });
  }

  function render() {
    return `<div class="page">
      <div class="page__card">
        ${ticket(profile.month())}
        ${player()}
      </div>
      <div class="page__lists">
        ${meetings()}
        ${list({
          key: 'episodes', title: 'פרקים שהושלמו', items: profile.doneEpisodes(), row: episodeRow,
          empty: 'עוד אין פרקים ברשימה. פרק נכנס לכאן כשהוא נשמע עד הסוף.',
        })}
        ${list({
          key: 'workouts', title: 'אימונים שבוצעו', items: profile.doneWorkouts(), row: workoutRow,
          empty: 'עוד אין אימונים שבוצעו. הם מסומנים בעמוד אימונים.',
        })}
        ${list({
          key: 'missions', title: 'משימות שבוצעו', items: profile.doneMissions(), row: missionRow,
          empty: 'עוד אין משימות שבוצעו. הן מסומנות בעמוד משימות.',
        })}
        ${homeScreen()}
        ${car()}
        ${claudeSection()}
        ${account()}
        ${ui.dataNote()}
      </div>
    </div>`;
  }

  const actions = {
    'pod-random'() {
      DL.app.focus('act-pod');
      podcast.playRandom();
    },
    'claude-check'() { checkClaude(true); },
    'claude-forget'() {
      DL.claude.forget();
      if (DL.chat) DL.chat.reset();
      state.claude = { text: 'המפתח נמחק מהדפדפן הזה, ו-Claude נותק.' };
      DL.app.focus('note-claude');
      DL.app.render();
    },
    'pod-toggle'() { podcast.toggle(); },
    'pod-retry'() {
      DL.app.focus('act-pod');
      podcast.retry();
    },
    'pod-back'() { podcast.back(); },
    'toggle-all'({ data }) {
      state.all[data.list] = !state.all[data.list];
      DL.app.render();
    },
    'cal-connect'() {
      DL.app.focus('act-cal');
      DL.calendar.connect();
    },
    /* Read both outside sources again: the meetings and the rain. */
    'plan-refresh'() {
      state.planNote = '';
      DL.app.focus('act-cal');
      if (DL.calendar.info().connected) DL.calendar.refresh();
      weather.refresh();
      DL.app.render();
    },
    'plan-pin'() {
      state.pin = !state.pin;
      state.addError = null;
      /* Leaving the mode also frees the buttons, should Google's window never answer,
         and stops adding every workout before its next event. */
      state.adding = '';
      state.batch = null;
      batchRun += 1;
      if (state.pin) DL.calendar.prepare();
      DL.app.focus(state.pin ? 'note-pin' : 'act-pin');
      DL.app.render();
    },
    /* Add one line of the week to Google Calendar. Google's window opens from this press. */
    'cal-add'({ data }) {
      if (state.adding) return;
      const from = Number(data.from);
      const to = Number(data.to);
      const key = `${data.iso}-${from}-${data.source}`;
      const row = `slot-${data.iso}-${from}`;
      state.adding = key;
      state.addError = null;
      DL.app.focus(row);
      DL.app.render();
      DL.calendar.add({ title: data.title, date: data.iso, from: planner.toClock(from), to: planner.toClock(to) }).then((event) => {
        state.adding = '';
        state.added.push(event.id);
        DL.app.focus(row);
        if (data.id) DL.missions.linkEvent(data.id, event.id);
        else DL.app.render();
      }, (err) => {
        state.adding = '';
        state.addError = { key, problem: err && err.message };
        DL.app.focus('add-err');
        DL.app.render();
      });
    },
    /* Add every workout the week proposes in a dry hour, one after another. The calendar is read again first,
       with the same pass, so the list is the week as it stands in Google at this press: a workout that reached
       the calendar another way is not added a second time. Google's window opens from the press, once. */
    'cal-add-all'() {
      if (state.adding || batchFlying) return;
      if (!proposedWorkouts(planner.view()).some((w) => !w.wet)) return;
      batchRun += 1;
      const run = batchRun;
      const batch = { reading: true, done: 0, total: 0, wet: 0, problem: '', over: false };
      const onPage = () => document.body.dataset.page === 'profile';
      const going = () => run === batchRun && onPage();
      let list = [];
      state.adding = 'all';
      state.addError = null;
      state.batch = batch;
      DL.app.focus('note-batch');
      DL.app.render();
      /* Something of this run is on its way to Google: until it lands, no other run starts. */
      const flying = (promise) => {
        batchFlying += 1;
        return promise.then((value) => { batchFlying -= 1; return value; }, (err) => { batchFlying -= 1; throw err; });
      };
      const step = (i) => {
        if (i >= list.length || !going()) return Promise.resolve();
        const w = list[i];
        return flying(DL.calendar.add({ title: w.title, date: w.iso, from: planner.toClock(w.from), to: planner.toClock(w.to) })).then((event) => {
          batch.done = i + 1;
          if (going()) {
            state.added.push(event.id);
            DL.app.render();
          }
          return step(i + 1);
        });
      };
      flying(DL.calendar.readForAdding()).then(() => {
        if (!going()) return null;
        const all = proposedWorkouts(planner.view());
        list = all.filter((w) => !w.wet);
        batch.reading = false;
        batch.total = list.length;
        batch.wet = all.length - list.length;
        DL.app.render();
        return step(0);
      }).catch((err) => { batch.problem = (err && err.message) || 'write'; }).then(() => {
        if (!going()) {
          /* The run was left in the middle. The last event may have landed since: show the week as it stands,
             unless the settings form is open, where a redraw would empty a field being typed in. */
          if (onPage() && !state.planForm) DL.app.render();
          return;
        }
        state.adding = '';
        batch.over = true;
        DL.app.focus('note-batch');
        DL.app.render();
      });
    },
    'plan-open'() {
      state.planForm = true;
      state.planDraft = null;
      state.planError = '';
      state.planField = '';
      state.planNote = '';
      DL.app.focus('f-wake');
      DL.app.render();
    },
    'plan-close'() {
      state.planForm = false;
      state.planDraft = null;
      state.planError = '';
      state.planField = '';
      DL.app.focus('act-plan');
      DL.app.render();
    },
    'car-steps'() {
      state.car = !state.car;
      state.carNote = '';
      DL.app.focus(state.car ? 'car-steps' : 'act-car');
      DL.app.render();
    },
    'car-copy'() {
      const done = (text) => {
        state.carNote = text;
        if (document.body.dataset.page !== 'profile') return;
        DL.app.focus('note-car');
        DL.app.render();
      };
      const copy = navigator.clipboard && navigator.clipboard.writeText
        ? navigator.clipboard.writeText(carAddress())
        : Promise.reject(new Error('clipboard'));
      copy.then(() => done('הכתובת הועתקה.'), () => done('ההעתקה לא הצליחה. אפשר לסמן את הכתובת ולהעתיק אותה ביד.'));
    },
    'lock-now'() { DL.lock.shut(); },
    /* The browser asks in its own window; the answer decides what the section says next. */
    install() {
      const asked = home.offer;
      if (!asked || home.asking) return;
      home.asking = true;
      const answered = (choice) => {
        home.asking = false;
        home.offer = null;
        if (choice && choice.outcome === 'accepted') home.done = true;
        else home.said = 'ההתקנה לא אושרה. אפשר להוסיף את האפליקציה גם מהתפריט של הדפדפן.';
        redrawHome();
      };
      Promise.resolve().then(() => asked.prompt()).then((shown) => asked.userChoice || shown).then(answered, () => answered(null));
    },
  };

  const forms = {
    /* The hours, the way to a workout and the days are saved at once. A new town is looked up first:
       until it is found the form stays open, and a town that is not found changes nothing. */
    plan(fd) {
      const weekdays = (name) => fd.getAll(name).map(Number).filter((n) => Number.isInteger(n) && n >= 0 && n <= 6);
      const travel = Number(fd.get('travel'));
      const draft = {
        wake: String(fd.get('wake') || ''), end: String(fd.get('end') || ''),
        city: String(fd.get('city') || '').trim().slice(0, 60),
        travel: TRAVEL.includes(travel) ? travel : planner.settings().travel,
        noTrain: weekdays('noTrain'), noWork: weekdays('noWork'),
      };
      const problem = (text, field) => {
        state.planError = text;
        state.planField = field;
        state.planDraft = draft;
        DL.app.focus(field);
        DL.app.render();
      };
      if (!HOUR.test(draft.wake)) return problem('יש לבחור שעת השכמה.', 'f-wake');
      if (!HOUR.test(draft.end)) return problem('יש לבחור מתי היום נגמר.', 'f-end');
      if (planner.toMin(draft.end) - planner.toMin(draft.wake) < 120) return problem('סוף היום צריך להיות שעתיים לפחות אחרי ההשכמה.', 'f-end');
      if (draft.noTrain.length === 7) return problem('בלי אף יום לאימונים אין מתי לשבץ אותם. צריך להשאיר יום אחד לפחות.', 'f-noTrain-0');
      if (draft.noWork.length === 7) return problem('בלי אף יום לעבודה אין מתי לשבץ אותה. צריך להשאיר יום אחד לפחות.', 'f-noWork-0');
      const place = weather.info().place;
      const done = (note) => {
        state.planForm = false;
        state.planDraft = null;
        state.planError = '';
        state.planField = '';
        state.planBusy = false;
        state.planNote = note;
        DL.app.focus('note-plan');
      };
      const hours = { wake: draft.wake, end: draft.end, travel: draft.travel, noTrain: draft.noTrain, noWork: draft.noWork };
      if (draft.city === (place ? place.name : '')) {
        done('הגדרות היומן נשמרו.');
        planner.set(hours);
        return undefined;
      }
      if (!draft.city) {
        done('הגדרות היומן נשמרו. בלי עיר, השיבוץ לא מתחשב בגשם.');
        planner.set(hours);
        weather.clear();
        return undefined;
      }
      state.planBusy = true;
      state.planDraft = draft;
      state.planError = '';
      state.planField = '';
      DL.app.focus('note-plan');
      planner.set(hours);
      weather.setPlace(draft.city).then((found) => {
        done(`הגדרות היומן נשמרו. התחזית היא ל${found.name}${found.region ? `, ${found.region}` : ''}.`);
        if (document.body.dataset.page === 'profile') DL.app.render();
      }, (err) => {
        state.planBusy = false;
        if (document.body.dataset.page !== 'profile') return;
        problem(`${weather.explain(err && err.message)} שאר ההגדרות נשמרו.`, 'f-city');
      });
      return undefined;
    },
    /* The key is typed here by its owner. It goes to its own place in this browser, never into the app's data. */
    claude(fd) {
      const key = String(fd.get('claudeKey') || '').trim();
      if (!/^sk-ant-[\w-]{20,}$/.test(key)) {
        state.claude = { error: `זה לא נראה כמו מפתח API של Claude: מפתח כזה מתחיל ב-${ltr('sk-ant-')}.` };
        DL.app.focus('f-claudeKey');
        DL.app.render();
        return;
      }
      if (!DL.claude.setKey(key)) {
        state.claude = { error: 'הדפדפן לא מאפשר לשמור את המפתח (מצב פרטי?).' };
        DL.app.focus('f-claudeKey');
        DL.app.render();
        return;
      }
      if (DL.chat) DL.chat.reset();
      checkClaude(false);
    },
  };

  /* Once a second: move the time and the bar without redrawing the page. */
  function tick(root) {
    if (!podcast.state().episode) return;
    const t = podcast.progress();
    const time = root.querySelector('[data-live="pod-time"]');
    if (time && time.textContent !== t.text) time.textContent = t.text;
    const bar = root.querySelector('[data-live="pod-meter"]');
    if (bar && bar.dataset.pct !== String(t.pct)) {
      bar.dataset.pct = String(t.pct);
      bar.innerHTML = ui.meter(t.share, t.label);
    }
  }

  DL.pages = DL.pages || {};
  DL.pages.profile = {
    title: 'פרופיל',
    render,
    actions,
    forms,
    tick,
    enter() {
      state.all = {};
      state.claude = null;
      state.carNote = '';
      state.pin = false;
      state.adding = '';
      state.addError = null;
      state.added = [];
      state.batch = null;
      batchRun += 1;
      state.planForm = false;
      state.planDraft = null;
      state.planError = '';
      state.planField = '';
      state.planNote = '';
      state.planBusy = false;
      home.said = '';
      /* The rain forecast is read again when it is missing or a few hours old. */
      weather.ensure();
      /* Sent here by the gate's "to the instructions": the car section opens with its steps, in view. */
      state.car = DL.lock.takeCar();
      if (state.car) {
        setTimeout(() => {
          const section = document.getElementById('car');
          if (section) section.scrollIntoView();
        }, 0);
      }
      /* Google's script is fetched ahead of a tap on "connect", so its window is not refused as a pop-up. */
      if (!DL.calendar.info().connected) DL.calendar.prepare();
    },
  };
})(window.DL = window.DL || {});
