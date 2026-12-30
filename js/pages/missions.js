/* Missions: dated things to do, on a month you can punch, and the standing goals of the
   week and the day beside them. Once Google Calendar is connected its events are listed
   too: an event is never punched, changed or removed from here. A new mission can be added
   to the calendar as well, when its form says so. */
(function (DL) {
  'use strict';

  const { dates, esc, ui, missions, plural, ltr, time, workouts } = DL;
  const cal = () => DL.calendar;
  const events = (n) => plural(n, 'אירוע אחד', 'אירועים');

  const todayIso = () => dates.iso(dates.today());
  /* form: 'goals' while the goals are being edited. A notice with an area belongs to that section. */
  /* adding: what was typed into the new-mission form, kept while an error is shown. */
  /* toCal: how adding a mission to Google Calendar went: { id, status: 'working' | 'done' | 'failed', title, problem }. */
  const state = { day: todayIso(), view: null, error: '', errorField: '', errorForm: '', notice: null, form: null, draft: null, adding: null, toCal: null };
  const bad = (form) => (state.error && state.errorForm === (form || 'add') ? state.errorField : '');
  const num = (text) => Number(String(text == null ? '' : text).trim().replace(',', '.'));

  const count = (n) => plural(n, 'משימה אחת', 'משימות');
  const doneLine = (done, total) => {
    if (!done) return 'עוד לא בוצעה משימה';
    return done === 1 ? `משימה אחת מתוך ${total} בוצעה` : `${done} מתוך ${total} משימות בוצעו`;
  };
  const viewMonth = () => state.view || new Date(dates.today().getFullYear(), dates.today().getMonth(), 1);

  function lead() {
    const list = missions.on(todayIso());
    const open = list.filter((m) => !m.done).length;
    const done = list.length - open;
    const date = dates.full(dates.today());
    const inCal = cal().count(todayIso());
    const calLine = inCal ? ` ביומן היום: ${events(inCal)}.` : '';
    if (!list.length) {
      /* A day with something in the calendar is not a free day. */
      if (inCal) {
        return `<p class="ticket__lead" id="ms-lead"><span class="ticket__num">${inCal}</span><span class="ticket__word">ביומן היום</span></p>
          <p class="ticket__sub">אין משימות ל${esc(date)}.</p>`;
      }
      return `<p class="ticket__lead" id="ms-lead"><span class="ticket__num ticket__num--words">יום פנוי</span></p>
        <p class="ticket__sub">אין משימות ל${esc(date)}.</p>`;
    }
    if (!open) {
      return `<p class="ticket__lead" id="ms-lead"><span class="ticket__num ticket__num--words">הכול בוצע</span><span class="ticket__word">היום</span></p>
        <p class="ticket__sub">${done === 1 ? 'משימה אחת בוצעה' : `${done} משימות בוצעו`} ב${esc(date)}.${calLine}</p>`;
    }
    return `<p class="ticket__lead" id="ms-lead"><span class="ticket__num">${open}</span><span class="ticket__word">${open === 1 ? 'נשארה להיום' : 'נשארו להיום'}</span></p>
      <p class="ticket__sub">${doneLine(done, list.length)} ב${esc(date)}.${calLine}</p>`;
  }

  function strip() {
    const view = viewMonth();
    const y = view.getFullYear();
    const m = view.getMonth();
    const counts = missions.countsFor(y, m);
    const today = todayIso();
    const cells = [];
    dates.monthMatrix(y, m).forEach((week) => week.forEach((date) => {
      if (!date) {
        cells.push(ui.blank('span'));
        return;
      }
      const iso = dates.iso(date);
      const c = counts[iso] || { total: 0, done: 0 };
      const open = c.total - c.done;
      const states = [];
      let status = 'אין משימות';
      if (c.total && !open) {
        states.push('hole');
        status = `${count(c.total)}, הכול בוצע`;
      } else if (open && iso < today) {
        states.push('miss');
        status = open === 1 ? 'משימה אחת נשארה פתוחה' : `${open} משימות נשארו פתוחות`;
      } else if (open) {
        states.push('todo');
        status = `${count(open)} לביצוע`;
      }
      if (iso === today) states.push('today');
      const inCal = cal().count(iso);
      if (inCal) {
        states.push('event');
        status += `, ${events(inCal)} ביומן`;
      }
      cells.push(ui.cell({
        n: date.getDate(), states, action: 'day',
        label: `${dates.weekdayLong(date)}, ${dates.dayMonth(date)}${iso === today ? ', היום' : ''}, ${status}`,
        data: { day: iso, key: `day-${iso}`, punch: `day-${iso}` },
        pressed: state.day === iso,
      }));
    }));
    const isCurrent = y === dates.today().getFullYear() && m === dates.today().getMonth();
    return `<div class="ticket__bar">
        <p class="ticket__month" aria-live="polite">${esc(dates.monthYear(view))}</p>
        <div class="ticket__bar-actions">
          ${isCurrent ? '' : '<button type="button" class="btn btn--quiet btn--small" data-action="month-today" data-key="act-month-today">היום</button>'}
          <button type="button" class="icon-btn" data-action="month-prev" data-key="act-month-prev" aria-label="החודש הקודם">${ui.icon('prev')}</button>
          <button type="button" class="icon-btn" data-action="month-next" data-key="act-month-next" aria-label="החודש הבא">${ui.icon('next')}</button>
        </div>
      </div>
      ${ui.weekHead()}
      <div class="strip" role="group" aria-label="${esc(dates.monthYear(view))}">${cells.join('')}</div>`;
  }

  /* One mission as a row with its punch box. */
  function row(m, opts) {
    const o = opts || {};
    const meta = [];
    if (m.time) meta.push(missions.hours(m));
    if (o.showDate) meta.push(`מ${dates.relative(dates.parse(m.date))}`);
    if (cal().holds(m)) meta.push('ביומן Google');
    const move = o.move
      ? `<button type="button" class="btn btn--quiet btn--small" data-action="move" data-id="${m.id}" data-key="move-${m.id}">העברה להיום</button>`
      : '';
    return `<li class="row ${o.move ? 'row--actions' : ''}${m.done ? ' is-done' : ''}">
      <label class="check">
        <span class="check__box" data-punch="ms-${m.id}">
          <input type="checkbox" data-change="toggle" data-id="${m.id}" data-key="ms-${m.id}"${m.done ? ' checked' : ''}>
          <span class="punch" aria-hidden="true"></span>
        </span>
        <span class="row__main">
          <span class="row__title">${esc(m.title)}</span>
          ${meta.length ? `<span class="row__meta">${esc(meta.join(' · '))}</span>` : ''}
        </span>
      </label>
      ${move}
      <button type="button" class="icon-btn" data-action="remove" data-id="${m.id}" data-key="rm-${m.id}" aria-label="הסרת ${esc(m.title)}">${ui.icon('remove')}</button>
    </li>`;
  }

  /* One calendar event. No punch box: there is nothing to punch, and the app cannot change it. */
  const eventTime = (e) => (e.allDay ? 'כל היום' : ltr(e.until ? `${e.time}–${e.until}` : e.time));
  const eventRow = (e) => `<li class="row row--event">
      <span class="row__icon" aria-hidden="true">${ui.icon('missions')}</span>
      <div class="row__main"><p class="row__title">${esc(e.title)}</p><p class="row__meta">${esc(eventTime(e))}</p></div>
      <p class="row__status">יומן</p>
    </li>`;

  function addForm() {
    const name = dates.relative(dates.parse(state.day));
    const typed = state.adding || {};
    return `<form class="inline-form inline-form--hours inline-form--flush" data-form="add" novalidate>
      ${ui.field({ bad: bad(), label: `משימה חדשה ל${name}`, name: 'title', value: typed.title || '', full: true, attrs: 'maxlength="80" autocomplete="off" placeholder="לשלם חשבון חשמל" required' })}
      ${ui.field({ bad: bad(), label: 'משעה, אם יש', name: 'time', type: 'time', value: typed.time || '' })}
      ${ui.field({ bad: bad(), label: 'עד שעה', name: 'until', type: 'time', value: typed.until || '' })}
      ${cal().info().canAdd ? `<label class="check field--full">
        <span class="check__box"><input type="checkbox" name="google" data-key="f-google"${typed.google ? ' checked' : ''}><span class="punch" aria-hidden="true"></span></span>
        <span>להוסיף גם ליומן Google</span>
      </label>` : ''}
      ${state.error && state.errorForm === 'add' ? `<div class="field--full">${ui.error(state.error)}</div>` : ''}
      <button type="submit" class="btn">${ui.icon('plus')}הוספת משימה</button>
    </form>`;
  }

  /* How adding the new mission to Google Calendar went. The mission itself is saved either way. */
  function toCalNote() {
    const t = state.toCal;
    if (!t) return '';
    if (t.status === 'working') return '<p class="notice" role="status" tabindex="-1" data-key="note-cal"><span>מוסיף ליומן Google. ייתכן ש-Google יפתח חלון משלו לאישור.</span></p>';
    if (t.status === 'done') return `<p class="notice" role="status" tabindex="-1" data-key="note-cal"><span>המשימה "${esc(t.title)}" נוספה גם ליומן Google.</span></p>`;
    return `<p class="error" role="alert">${ui.icon('alert')}<span>המשימה "${esc(t.title)}" נשמרה כאן. ${esc(cal().explainAdd(t.problem))}</span></p>
      <button type="button" class="btn btn--quiet" data-action="cal-add" data-id="${esc(t.id)}" data-key="act-cal-add">ניסיון נוסף להוסיף ליומן</button>`;
  }

  /* Add a mission to Google Calendar. Google's window opens from the press that led here. */
  function toCalendar(m) {
    state.toCal = { id: m.id, title: m.title, status: 'working' };
    DL.app.focus('note-cal');
    DL.app.render();
    cal().add({ title: m.title, date: m.date, from: m.time, to: m.until }).then((event) => {
      state.toCal = { id: m.id, title: m.title, status: 'done' };
      DL.app.focus('note-cal');
      missions.linkEvent(m.id, event.id);
    }, (err) => {
      state.toCal = { id: m.id, title: m.title, status: 'failed', problem: err && err.message };
      DL.app.focus('act-cal-add');
      DL.app.render();
    });
  }

  function daySection() {
    const date = dates.parse(state.day);
    const list = missions.on(state.day);
    const name = dates.relative(date);
    const done = list.filter((m) => m.done).length;
    const inCal = cal().on(state.day);
    const body = `${list.length
      ? `<ul>${list.map((m) => row(m)).join('')}</ul>`
      : `<p class="empty">אין משימות ל${esc(name)}. אפשר להוסיף את הראשונה בטופס שמתחת ללוח.</p>`}${
      inCal.length ? `<h3 class="group-label">ביומן</h3><ul>${inCal.map(eventRow).join('')}</ul>` : ''}`;
    return ui.section({
      title: name,
      /* On an empty day the date is shown only when the heading does not already say it. */
      aside: list.length ? `בוצעו: ${done} מתוך ${list.length}`
        : (Math.abs(dates.diffDays(dates.today(), date)) <= 1 ? esc(dates.short(date)) : ''),
      body,
      id: 'ms-day',
    });
  }

  function overdue() {
    const list = missions.overdue().filter((m) => m.date !== state.day);
    if (!list.length) return '';
    return ui.section({
      title: 'עדיין פתוחות',
      aside: count(list.length),
      body: `<ul>${list.map((m) => row(m, { showDate: true, move: true })).join('')}</ul>`,
    });
  }

  function upcoming() {
    /* Each coming day once, with its missions first and its calendar events after them. */
    const byDay = {};
    missions.upcoming(14).forEach((g) => { byDay[g.date] = { items: g.items, inCal: [] }; });
    for (let i = 1; i <= 14; i++) {
      const iso = dates.iso(dates.addDays(dates.today(), i));
      const inCal = cal().on(iso);
      if (inCal.length) (byDay[iso] = byDay[iso] || { items: [], inCal: [] }).inCal = inCal;
    }
    const days = Object.keys(byDay).sort().filter((iso) => iso !== state.day);
    const body = days.length
      ? days.map((iso) => {
        const date = dates.parse(iso);
        return `<h3 class="group-label">${esc(dates.relative(date))}${dates.diffDays(dates.today(), date) === 1 ? `, ${esc(dates.dayMonth(date))}` : ''}</h3>
          <ul>${byDay[iso].items.map((m) => row(m)).join('')}${byDay[iso].inCal.map(eventRow).join('')}</ul>`;
      }).join('')
      : `<p class="empty">${cal().info().connected ? 'אין עוד משימות או אירועים בשבועיים הקרובים.' : 'אין עוד משימות בשבועיים הקרובים.'}</p>`;
    return ui.section({ title: 'בהמשך', aside: 'השבועיים הקרובים', body });
  }

  /* ---------- Standing goals: hours of work, time for oneself, workouts ---------- */

  function goalRow({ title, meta, value, share, label, kind }) {
    const add = kind
      ? `<div class="row__wide btn-row">
          <button type="button" class="btn btn--quiet btn--small" data-action="time-add" data-kind="${kind}" data-min="30" data-key="tm-${kind}-30">+ 30 דק׳</button>
          <button type="button" class="btn btn--quiet btn--small" data-action="time-add" data-kind="${kind}" data-min="60" data-key="tm-${kind}-60">+ שעה</button>
        </div>`
      : '';
    return `<li class="row">
      <div class="row__main"><p class="row__title">${esc(title)}</p><p class="row__meta">${esc(meta)}</p></div>
      <p class="row__value">${value}</p>
      <div class="row__wide">${ui.meter(share, label)}</div>
      ${add}
    </li>`;
  }

  const leftText = (part) => (part.left ? `נשארו ${time.words(part.left)} מתוך ${time.words(part.goal)}` : `היעד של ${time.words(part.goal)} הושג`);
  const pct = (share) => Math.round(share * 100);

  function goalsForm() {
    const g = time.goals();
    const w = workouts.summary().goals;
    const d = state.draft || {};
    const value = (key, fallback) => (key in d ? d[key] : String(fallback));
    return `<form class="panel stack-top" data-form="goals" novalidate>
      <p class="panel__title">עדכון היעדים</p>
      ${state.error && state.errorForm === 'goals' ? ui.error(state.error) : ''}
      <div class="panel__grid">
        ${ui.field({ bad: bad('goals'), label: 'שעות עבודה בשבוע', name: 'workHours', type: 'number', value: value('workHours', g.workWeek / 60), attrs: 'inputmode="decimal" min="0" max="100" step="0.5" required' })}
        ${ui.field({ bad: bad('goals'), label: 'שעות לעצמי ביום', name: 'meHours', type: 'number', value: value('meHours', g.meDay / 60), attrs: 'inputmode="decimal" min="0" max="24" step="0.5" required' })}
        ${ui.field({ bad: bad('goals'), label: 'אימוני כוח בשבוע', name: 'strength', type: 'number', value: value('strength', w.strength), attrs: 'inputmode="numeric" min="0" max="7" step="1" required' })}
        ${ui.field({ bad: bad('goals'), label: 'ריצות בשבוע', name: 'run', type: 'number', value: value('run', w.run), attrs: 'inputmode="numeric" min="0" max="7" step="1" required' })}
      </div>
      <div class="panel__actions">
        <button type="submit" class="btn">שמירה</button>
        <button type="button" class="btn btn--quiet" data-action="goals-close">ביטול</button>
      </div>
    </form>`;
  }

  function goalsSection() {
    const t = time.summary();
    const w = workouts.summary();
    const rows = [
      goalRow({
        title: 'עבודה השבוע', meta: leftText(t.work), value: time.clock(t.work.min), share: t.work.share,
        label: `${pct(t.work.share)}% מיעד העבודה השבועי`, kind: 'work',
      }),
      goalRow({
        title: 'זמן לעצמי היום', meta: leftText(t.me), value: time.clock(t.me.min), share: t.me.share,
        label: `${pct(t.me.share)}% מיעד הזמן לעצמי היום`, kind: 'me',
      }),
    ];
    if (w.goals.strength) {
      const share = Math.min(1, w.strength / w.goals.strength);
      rows.push(goalRow({
        title: 'אימוני כוח השבוע', meta: w.left.strength ? (w.left.strength === 1 ? 'נשאר אימון אחד' : `נשארו ${w.left.strength} אימונים`) : 'היעד הושג',
        value: `${w.strength} מתוך ${w.goals.strength}`, share, label: `${pct(share)}% מיעד אימוני הכוח השבועי`,
      }));
    }
    if (w.goals.run) {
      const share = Math.min(1, w.run / w.goals.run);
      rows.push(goalRow({
        title: 'ריצה השבוע', meta: w.left.run ? (w.left.run === 1 ? 'נשארה ריצה אחת' : `נשארו ${w.left.run} ריצות`) : 'היעד הושג',
        value: `${w.run} מתוך ${w.goals.run}`, share, label: `${pct(share)}% מיעד הריצה השבועי`,
      }));
    }
    return ui.section({
      title: 'היעדים שלי',
      aside: '<a class="link-btn" href="#/workouts">לעמוד האימונים</a>',
      id: 'ms-goals',
      body: `<ul>${rows.join('')}</ul>
        ${state.notice && state.notice.area === 'goals' ? ui.notice(state.notice) : ''}
        ${state.form === 'goals'
          ? goalsForm()
          : `<p class="stack-top"><button type="button" class="btn btn--quiet btn--wide" data-action="goals-open" data-key="act-goals">${ui.icon('edit')}עדכון היעדים</button></p>`}`,
    });
  }

  /* ---------- Google Calendar: status and its one control ---------- */

  function calendarSection() {
    const c = cal().info();
    const failed = c.status === 'failed'
      ? `<p class="error" role="alert">${ui.icon('alert')}<span>${esc(cal().explain(c.problem))}</span></p>`
      : '';
    let aside = 'לא מחובר';
    let body;
    if (!c.configured) {
      body = '<p class="section__intro">החיבור עוד לא הופעל: חסרה ההקמה בחשבון Google שלך. אחריה אירועי היומן יוצגו כאן לצד המשימות.</p>';
    } else if (!c.onWeb) {
      body = '<p class="section__intro">Google מאפשר חיבור רק מכתובת אינטרנט. כשהאפליקציה נפתחת כקובץ מהמחשב, היומן לא זמין.</p>';
    } else if (c.status === 'working') {
      aside = c.connected ? 'מחובר' : aside;
      body = `<p class="section__intro" role="status" tabindex="-1" data-key="act-cal">${c.connected ? 'היומן מתרענן…' : 'מתחבר ליומן. Google פותח חלון משלו לאישור.'}</p>`;
    } else if (c.connected) {
      aside = 'מחובר';
      const months = `בין ${dates.month(c.span.from)} ל${dates.month(c.span.last)}`;
      const found = c.total ? `יש ביומן ${events(c.total)}` : 'אין ביומן אירועים';
      body = `<p class="section__intro">אירועי היומן הראשי מוצגים לצד המשימות. האפליקציה לא משנה ולא מוחקת אירועים, ומוסיפה אירוע רק כשבוחרים בכך. ${esc(months)} ${esc(found)}. עודכן ${esc(dates.relative(c.at))}, ${esc(ltr(dates.time(c.at)))}.</p>
        ${failed}
        <div class="btn-row">
          <button type="button" class="btn btn--quiet" data-action="cal-refresh" data-key="act-cal">רענון היומן</button>
          <button type="button" class="btn btn--quiet" data-action="cal-disconnect" data-key="act-cal-off">ניתוק</button>
        </div>`;
    } else {
      body = `<p class="section__intro">אירועי יומן Google יוצגו כאן לצד המשימות. האפליקציה לא משנה ולא מוחקת אירועים, ומוסיפה אירוע רק כשבוחרים בכך.</p>
        ${failed}
        <div class="btn-row">
          <button type="button" class="btn btn--quiet" data-action="cal-connect" data-key="act-cal">חיבור יומן Google</button>
        </div>`;
    }
    return ui.section({ title: 'יומן Google', aside, body, id: 'ms-cal' });
  }

  function render() {
    return `<div class="page">
      <div class="page__card">
        <section class="ticket" aria-labelledby="ms-lead">
          ${lead()}
          <div class="ticket__perf" aria-hidden="true"></div>
          ${strip()}
          ${ui.legend([{ state: 'todo', text: 'לביצוע' }, { state: 'hole', text: 'הכול בוצע' }, { state: 'miss', text: 'נשארו פתוחות' }, { state: 'today', text: 'היום' }]
            .concat(cal().info().connected ? [{ state: 'event', text: 'ביומן' }] : []))}
        </section>
        ${addForm()}
        ${toCalNote()}
        ${state.notice && !state.notice.area ? ui.notice(state.notice) : ''}
      </div>
      <div class="page__lists">
        ${daySection()}
        ${goalsSection()}
        ${overdue()}
        ${upcoming()}
        ${calendarSection()}
        ${ui.dataNote()}
      </div>
    </div>`;
  }

  const actions = {
    day({ data }) {
      state.day = data.day;
      state.error = '';
      state.notice = null;
      DL.app.render();
    },
    'month-prev'() {
      state.view = dates.addMonths(viewMonth(), -1);
      DL.app.render();
    },
    'month-next'() {
      state.view = dates.addMonths(viewMonth(), 1);
      DL.app.render();
    },
    'month-today'() {
      state.view = null;
      state.day = todayIso();
      DL.app.focus(`day-${state.day}`);
      DL.app.render();
    },
    toggle({ data }) {
      const m = missions.get(data.id);
      if (!m) return;
      const wasAllDone = missions.allDone(m.date);
      const becomesDone = !m.done;
      state.notice = null;
      if (becomesDone) DL.app.punch(`ms-${m.id}`);
      DL.app.focus(`ms-${m.id}`);
      /* The day's own cell is punched when its last open mission is done. */
      const others = DL.store.get().missions.filter((x) => x.date === m.date && x.id !== m.id);
      if (becomesDone && !wasAllDone && others.every((x) => x.done)) DL.app.punch(`day-${m.date}`);
      missions.toggle(m.id);
    },
    move({ data }) {
      state.notice = null;
      state.day = todayIso();
      state.view = null;
      DL.app.focus(`ms-${data.id}`);
      missions.moveToToday(data.id);
    },
    remove({ data }) {
      const m = missions.get(data.id);
      if (!m) return;
      state.notice = { text: `המשימה "${m.title}" הוסרה.`, undo: 'undo-remove', undoLabel: 'שחזור', item: { ...m } };
      DL.app.focus('act-undo');
      missions.remove(m.id);
    },
    'cal-connect'() {
      DL.app.focus('act-cal');
      cal().connect();
    },
    /* Another try at adding a mission to Google Calendar, after the first one did not work. */
    'cal-add'({ data }) {
      const m = missions.get(data.id);
      if (!m) {
        state.toCal = null;
        DL.app.render();
        return;
      }
      toCalendar(m);
    },
    'cal-refresh'() {
      DL.app.focus('act-cal');
      cal().refresh();
    },
    'cal-disconnect'() {
      DL.app.focus('act-cal');
      cal().disconnect();
    },
    'time-add'({ data }) {
      const kind = data.kind === 'me' ? 'me' : 'work';
      const min = Number(data.min) === 60 ? 60 : 30;
      state.notice = { area: 'goals', text: `נוספו ${time.words(min)} ${kind === 'me' ? 'לזמן לעצמי היום' : 'לעבודה היום'}.`, undo: 'undo-time', id: null };
      const holder = state.notice;
      DL.app.focus(`tm-${kind}-${min}`);
      holder.id = time.add(kind, min);
      DL.app.render();
    },
    'undo-time'() {
      const idValue = state.notice && state.notice.id;
      state.notice = null;
      DL.app.focus('tm-work-30');
      if (idValue) time.remove(idValue);
      else DL.app.render();
    },
    'goals-open'() {
      state.form = 'goals';
      state.draft = null;
      state.error = '';
      state.notice = null;
      DL.app.focus('f-workHours');
      DL.app.render();
    },
    'goals-close'() {
      state.form = null;
      state.draft = null;
      state.error = '';
      DL.app.focus('act-goals');
      DL.app.render();
    },
    'undo-remove'() {
      const item = state.notice && state.notice.item;
      state.notice = null;
      if (!item) {
        DL.app.render();
        return;
      }
      DL.app.focus(`ms-${item.id}`);
      missions.add(item);
    },
  };

  const forms = {
    add(formData) {
      const title = String(formData.get('title') || '').trim();
      const time = String(formData.get('time') || '');
      const until = String(formData.get('until') || '');
      const google = formData.get('google') === 'on' && cal().info().canAdd;
      const problem = (text, field) => {
        state.error = text;
        state.errorForm = 'add';
        state.errorField = field;
        state.adding = { title, time, until, google };
        DL.app.focus(field);
        DL.app.render();
      };
      if (!title) return problem('יש לכתוב מה המשימה.', 'f-title');
      if (until && !time) return problem('שעת סיום צריכה גם שעת התחלה.', 'f-time');
      if (until && until <= time) return problem('שעת הסיום צריכה להיות אחרי שעת ההתחלה.', 'f-until');
      state.error = '';
      state.notice = null;
      state.adding = null;
      state.toCal = null;
      DL.app.focus('f-title');
      const idValue = missions.add({ date: state.day, title, time, until });
      if (google) toCalendar(missions.get(idValue));
      return undefined;
    },

    goals(formData) {
      const draft = {};
      ['workHours', 'meHours', 'strength', 'run'].forEach((key) => { draft[key] = String(formData.get(key) || '').trim(); });
      const problem = (text, field) => {
        state.error = text;
        state.errorForm = 'goals';
        state.errorField = field;
        state.draft = draft;
        DL.app.focus(field);
        DL.app.render();
      };
      const workHours = num(draft.workHours);
      const meHours = num(draft.meHours);
      const strength = num(draft.strength);
      const run = num(draft.run);
      if (draft.workHours === '' || !Number.isFinite(workHours) || workHours < 0 || workHours > 100) return problem('שעות העבודה בשבוע: מספר בין 0 ל-100.', 'f-workHours');
      if (draft.meHours === '' || !Number.isFinite(meHours) || meHours < 0 || meHours > 24) return problem('השעות לעצמי ביום: מספר בין 0 ל-24.', 'f-meHours');
      if (draft.strength === '' || !Number.isInteger(strength) || strength < 0 || strength > 7) return problem('אימוני הכוח בשבוע: מספר שלם בין 0 ל-7.', 'f-strength');
      if (draft.run === '' || !Number.isInteger(run) || run < 0 || run > 7) return problem('הריצות בשבוע: מספר שלם בין 0 ל-7.', 'f-run');
      state.form = null;
      state.draft = null;
      state.error = '';
      state.notice = { area: 'goals', text: 'היעדים נשמרו.' };
      DL.app.focus('act-goals');
      workouts.setGoals({ strength, run });
      time.setGoals({ workWeek: Math.round(workHours * 60), meDay: Math.round(meHours * 60) });
      return undefined;
    },
  };

  DL.pages = DL.pages || {};
  DL.pages.missions = {
    title: 'משימות',
    render,
    actions,
    forms,
    enter() {
      state.day = todayIso();
      state.view = null;
      state.error = '';
      state.notice = null;
      state.form = null;
      state.draft = null;
      state.adding = null;
      state.toCal = null;
      cal().prepare();
    },
  };
})(window.DL = window.DL || {});
