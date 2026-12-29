/* Smoke-free: the day count, what it has saved, and what is changing. */
(function (DL) {
  'use strict';

  const { dates, money, esc, ui, smoke, plural } = DL;
  const CARD = 28;

  const state = { editing: false, error: '', errorField: '', draft: null, seen: '' };
  const bad = () => (state.error ? state.errorField : '');

  /* "יום אחד, 14 שעות ו-5 דקות" */
  function clock(s) {
    const parts = [];
    if (s.wholeDays) parts.push(smoke.days(s.wholeDays));
    if (s.wholeDays || s.hours) parts.push(smoke.hours(s.hours));
    parts.push(smoke.minutes(s.minutes));
    return smoke.join(parts);
  }

  /* The newest finished day is punched in front of you, once: the first time
     the page shows it. Which day was last shown is kept apart from the data. */
  const SEEN_KEY = 'daily-life:smoke-punched';
  let seenHere = '';
  function punchNewDay(s) {
    if (!s.started || s.dayNumber < 2) return;
    const mark = `${DL.store.get().smoke.quitAt}|${s.dayNumber - 1}`;
    let seen = seenHere;
    try { seen = localStorage.getItem(SEEN_KEY) || seen; } catch (err) { /* no storage: remember for this visit */ }
    if (seen === mark) return;
    seenHere = mark;
    try { localStorage.setItem(SEEN_KEY, mark); } catch (err) { /* no storage */ }
    DL.app.punch(`sf-${s.dayNumber - 1}`);
  }

  /* What must change on screen without a full redraw being enough. */
  const signature = (s) => `${s.dayNumber}|${s.milestones.filter((m) => m.reached).length}|${s.cigarettes}|${Math.floor(s.saved)}`;

  function ticket(s) {
    if (!s.set) {
      return `<section class="ticket" aria-labelledby="smoke-lead">
        <p class="ticket__lead" id="smoke-lead"><span class="ticket__num ticket__num--words">הכרטיס מחכה</span></p>
        <p class="ticket__sub">הספירה מתחילה אחרי שמזינים מתי הפסקתי לעשן, בסעיף ״המספרים שלי״.</p>
      </section>`;
    }
    if (!s.started) {
      return `<section class="ticket" aria-labelledby="smoke-lead">
        <p class="ticket__lead" id="smoke-lead"><span class="ticket__num ticket__num--words">עוד לא התחיל</span></p>
        <p class="ticket__sub">ההתחלה נקבעה ל${esc(dates.full(s.quit))}. התא הראשון מחכה.</p>
      </section>`;
    }
    const cardIndex = Math.floor((s.dayNumber - 1) / CARD);
    const first = cardIndex * CARD + 1;
    const cells = [];
    for (let n = first; n < first + CARD; n++) {
      const date = dates.addDays(s.quit, n - 1);
      const name = `יום ${n}, ${dates.short(date)}`;
      if (n < s.dayNumber) cells.push(ui.cell({ n, states: ['hole'], label: `${name}, בלי עישון`, data: { punch: `sf-${n}` } }));
      else if (n === s.dayNumber) cells.push(ui.cell({ n, states: ['today'], label: `${name}, היום` }));
      else cells.push(ui.cell({ n, states: [], label: `${name}, עוד לפנינו` }));
    }
    const punched = s.dayNumber - first;
    let punchedLine = `${punched} ימים מתוך ${CARD} נוקבו בכרטיס הזה.`;
    if (punched === 0) punchedLine = 'עוד לא נוקב יום בכרטיס הזה.';
    else if (punched === 1) punchedLine = `יום אחד מתוך ${CARD} נוקב בכרטיס הזה.`;
    const cardsDone = cardIndex ? ` ${plural(cardIndex, 'כרטיס מלא אחד', 'כרטיסים מלאים')} כבר מאחור.` : '';
    return `<section class="ticket" aria-labelledby="smoke-lead">
      <p class="ticket__lead" id="smoke-lead"><span class="ticket__num">יום ${s.dayNumber}</span><span class="ticket__word">בלי עישון</span></p>
      <p class="ticket__sub">מאז ${esc(dates.full(s.quit))}.<br><span class="ticket__clock" data-live="clock">${esc(clock(s))}</span> עד עכשיו.</p>
      <div class="ticket__perf" aria-hidden="true"></div>
      <ol class="strip" aria-label="הימים בלי עישון, כרטיס ${cardIndex + 1}">${cells.join('')}</ol>
      <p class="ticket__foot">${punchedLine} כל שורה היא שבוע.${cardsDone}</p>
      ${ui.legend([{ state: 'hole', text: 'יום שהושלם' }, { state: 'today', text: 'היום' }])}
    </section>`;
  }

  function soFar(s) {
    const body = `<dl>
      <div class="row">
        <dt class="row__main"><p class="row__title">סיגריות שלא עושנו</p><p class="row__meta">לפי ${s.perDay} ביום</p></dt>
        <dd class="row__value row__value--big" data-live="cigarettes">${s.cigarettes.toLocaleString('en-US')}</dd>
      </div>
      <div class="row">
        <dt class="row__main"><p class="row__title">כסף שנחסך</p><p class="row__meta">${money(s.dailySaving)} בכל יום</p></dt>
        <dd class="row__value row__value--big" data-live="saved">${money(Math.floor(s.saved))}</dd>
      </div>
    </dl>`;
    return ui.section({ title: 'עד עכשיו', body });
  }

  function body(s) {
    const rows = s.milestones.map((m) => {
      const isNext = s.next && m.after === s.next.after;
      let extra = '';
      if (isNext) {
        extra = `<p class="row__meta"><strong>הבא בתור: בעוד ${esc(smoke.duration(s.nextIn))}.</strong></p>
          ${ui.meter(m.progress, `${Math.round(m.progress * 100)}% מהדרך אל ${m.when}`)}`;
      }
      return `<li class="row row--mark">
        <span class="cell cell--mark${m.reached ? ' is-hole' : ''}" aria-hidden="true"></span>
        <div class="row__main">
          <p class="row__title">${esc(m.title)}<span class="sr-only">${m.reached ? ', הושג' : ', עוד לא'}</span></p>
          <p class="row__meta">${esc(m.text)}</p>
          ${extra}
        </div>
        <p class="row__status">${esc(m.when)}</p>
      </li>`;
    }).join('');
    return ui.section({
      title: 'מה משתנה בגוף',
      body: `<ol>${rows}</ol>
        <p class="section__intro">ציר הזמן לפי הנחיות ה-NHS לגמילה מעישון. מידע כללי, לא ייעוץ רפואי.</p>`,
    });
  }

  function numbers(s) {
    const raw = DL.store.get().smoke;
    /* With no date yet there is nothing to show, so the form is the section and has nothing to cancel back to. */
    if (state.editing || !s.set) {
      const d = state.draft || raw;
      return ui.section({
        title: 'המספרים שלי',
        body: `<form class="panel stack-top" data-form="numbers" novalidate>
          ${s.set ? '' : `<p class="panel__hint">${raw.perDay} סיגריות ביום ו-${money(raw.packPrice)} לחפיסה הם ערכי פתיחה. כדאי לתקן אותם למספרים האמיתיים.</p>`}
          ${ui.error(state.error)}
          <div class="panel__grid">
            ${ui.field({ bad: bad(), label: 'מתי הפסקתי', name: 'quitAt', type: 'datetime-local', value: d.quitAt, attrs: 'required', full: true })}
            ${ui.field({ bad: bad(), label: 'סיגריות ביום', name: 'perDay', type: 'number', value: d.perDay, attrs: 'inputmode="numeric" min="1" max="100" step="1" required' })}
            ${ui.field({ bad: bad(), label: 'מחיר חפיסה (₪)', name: 'packPrice', type: 'number', value: d.packPrice, attrs: 'inputmode="decimal" min="0" step="any" required' })}
            ${ui.field({ bad: bad(), label: 'סיגריות בחפיסה', name: 'packSize', type: 'number', value: d.packSize, attrs: 'inputmode="numeric" min="1" max="50" step="1" required', full: true })}
          </div>
          <div class="panel__actions">
            <button type="submit" class="btn">${s.set ? 'שמירת המספרים' : 'התחלת הספירה'}</button>
            ${s.set ? '<button type="button" class="btn btn--quiet" data-action="edit-close">ביטול</button>' : ''}
          </div>
        </form>`,
      });
    }
    const assumed = raw.assumed
      ? `<p class="section__intro">שעת ההתחלה 00:00, 20 סיגריות ביום ו-${money(40)} לחפיסה הם ערכים זמניים. כדאי לעדכן אותם כדי שהמספרים למעלה יהיו נכונים.</p>`
      : '';
    return ui.section({
      title: 'המספרים שלי',
      body: `<dl>
          <div class="row"><dt class="row__main"><p class="row__title">הפסקתי</p></dt><dd class="row__value">${esc(`${dates.short(s.quit)} ${s.quit.getFullYear()}, ${dates.time(s.quit)}`)}</dd></div>
          <div class="row"><dt class="row__main"><p class="row__title">עישנתי</p></dt><dd class="row__value">${s.perDay} ביום</dd></div>
          <div class="row"><dt class="row__main"><p class="row__title">חפיסה</p></dt><dd class="row__value">${money(s.packPrice)} ל-${s.packSize} סיגריות</dd></div>
        </dl>
        ${assumed}
        <p class="stack-top"><button type="button" class="btn btn--quiet btn--wide" data-action="edit-open" data-key="act-edit">${ui.icon('edit')}עריכת המספרים</button></p>`,
    });
  }

  function render() {
    const s = smoke.stats();
    state.seen = signature(s);
    return `<div class="page">
      <div class="page__card">${ticket(s)}</div>
      <div class="page__lists">
        ${s.started ? soFar(s) : ''}
        ${s.started ? body(s) : ''}
        ${numbers(s)}
      </div>
    </div>`;
  }

  const actions = {
    'edit-open'() {
      state.editing = true;
      state.error = '';
      state.draft = null;
      DL.app.focus('f-quitAt');
      DL.app.render();
    },
    'edit-close'() {
      state.editing = false;
      state.error = '';
      state.draft = null;
      DL.app.focus('act-edit');
      DL.app.render();
    },
  };

  const forms = {
    numbers(formData) {
      const draft = {
        quitAt: String(formData.get('quitAt') || ''),
        perDay: String(formData.get('perDay') || ''),
        packPrice: String(formData.get('packPrice') || ''),
        packSize: String(formData.get('packSize') || ''),
      };
      const quit = new Date(draft.quitAt);
      const perDay = Number(draft.perDay);
      const packPrice = Number(draft.packPrice.replace(',', '.'));
      const packSize = Number(draft.packSize);
      let problem = '';
      let focus = '';
      if (!draft.quitAt || Number.isNaN(quit.getTime())) {
        problem = 'יש לבחור את היום והשעה של ההפסקה.';
        focus = 'f-quitAt';
      } else if (quit > dates.now()) {
        problem = 'הרגע הזה עוד לא הגיע. יש לבחור זמן שכבר עבר.';
        focus = 'f-quitAt';
      } else if (!Number.isFinite(perDay) || perDay < 1 || perDay > 100) {
        problem = 'מספר הסיגריות ביום צריך להיות בין 1 ל-100.';
        focus = 'f-perDay';
      } else if (!draft.packPrice || !Number.isFinite(packPrice) || packPrice < 0) {
        problem = 'יש להזין מחיר חפיסה, 0 ומעלה.';
        focus = 'f-packPrice';
      } else if (!Number.isFinite(packSize) || packSize < 1 || packSize > 50) {
        problem = 'בחפיסה צריכות להיות בין 1 ל-50 סיגריות.';
        focus = 'f-packSize';
      }
      if (problem) {
        state.error = problem;
        state.errorField = focus;
        state.draft = draft;
        DL.app.focus(focus);
        DL.app.render();
        return;
      }
      state.editing = false;
      state.error = '';
      state.draft = null;
      DL.app.focus('act-edit');
      smoke.update({ quitAt: draft.quitAt, perDay: Math.round(perDay), packPrice, packSize: Math.round(packSize), assumed: false });
    },
  };

  /* Once a second: move the clock, and redraw only when a number or a hole changes. */
  function tick(root) {
    const s = smoke.stats();
    if (!state.editing && signature(s) !== state.seen) {
      punchNewDay(s);
      DL.app.render();
      return;
    }
    const el = root.querySelector('[data-live="clock"]');
    const text = clock(s);
    if (el && el.textContent !== text) el.textContent = text;
  }

  DL.pages = DL.pages || {};
  DL.pages['smoke-free'] = {
    title: 'בלי עישון',
    render,
    actions,
    forms,
    tick,
    enter() {
      state.editing = false;
      state.error = '';
      state.draft = null;
      punchNewDay(smoke.stats());
    },
  };
})(window.DL = window.DL || {});
