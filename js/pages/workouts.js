/* Workouts: the week's count, the workout itself with its effort ladder,
   and what goes with it: the day's menu, calories, steps and weight. */
(function (DL) {
  'use strict';

  const { dates, esc, ui, workouts, training, body, food, steps, energy, plural, ltr } = DL;
  const WEEKS = 4;
  const RECENT = 5;

  /* form: food | profile | log | ramp, the gradual plan (one open at a time).
     photo: where a meal photo stands: nokey | working | ready | failed. */
  const state = {
    form: null, error: '', errorField: '', errorForm: '', draft: null,
    notice: null, photo: null, askCancel: false,
  };
  const bad = (form) => (state.error && state.errorForm === form ? state.errorField : '');
  const errorFor = (form) => (state.errorForm === form ? ui.error(state.error) : '');
  const noticeFor = (area) => (state.notice && state.notice.area === area ? ui.notice(state.notice) : '');
  const num = (text) => Number(String(text == null ? '' : text).trim().replace(',', '.'));
  const todayIso = () => dates.iso(dates.today());
  const count = (value) => ltr(Math.round(value).toLocaleString('en-US'));
  const about = (value) => `כ-${count(value)}`;
  const kilos = (value) => `${ltr(String(Math.round(value * 10) / 10))} ק״ג`;
  const onScreen = () => document.body.dataset.page === 'workouts';

  function clearError() {
    state.error = '';
    state.errorField = '';
    state.errorForm = '';
  }

  function open(form, focusKey) {
    state.form = form;
    state.draft = null;
    state.notice = null;
    clearError();
    DL.app.focus(focusKey);
    DL.app.render();
  }

  function close(focusKey) {
    state.form = null;
    state.draft = null;
    clearError();
    if (focusKey) DL.app.focus(focusKey);
  }

  /* Show the problem, keep what was typed, and put the keyboard on the field at fault. */
  function fail(form, problem, field, draft) {
    state.error = problem;
    state.errorField = field;
    state.errorForm = form;
    state.draft = draft || null;
    DL.app.focus(field);
    DL.app.render();
  }

  /* ---------- The card ---------- */

  const strengthWord = (n) => plural(n, 'אימון כוח אחד', 'אימוני כוח');
  const runWord = (n) => (n === 1 ? 'ריצה אחת' : `${n} ריצות`);
  const both = (strength, run) => DL.join([strength ? strengthWord(strength) : '', run ? runWord(run) : ''].filter(Boolean));

  function lead(sum) {
    return `<p class="ticket__lead" id="wk-lead"><span class="ticket__num">${sum.counted} מתוך ${sum.goal}</span><span class="ticket__word">השבוע</span></p>
      <p class="ticket__sub">כוח: ${sum.strength} מתוך ${sum.goals.strength}. ריצה: ${sum.run} מתוך ${sum.goals.run}.</p>`;
  }

  function dayStatus(d) {
    const strength = d.sessions.some((s) => s.kind === 'strength');
    const run = d.sessions.some((s) => s.kind === 'run');
    if (strength && run) return 'אימון כוח וריצה בוצעו';
    if (strength) return 'אימון כוח בוצע';
    if (run) return 'ריצה בוצעה';
    return d.isFuture ? 'עוד לא הגיע' : 'בלי אימון';
  }

  function strip() {
    const cells = [];
    for (let back = WEEKS - 1; back >= 0; back--) {
      workouts.week(dates.addDays(dates.today(), -7 * back)).forEach((d) => {
        const states = [];
        if (d.done) states.push('hole');
        if (d.isToday) states.push('today');
        cells.push(ui.cell({
          n: d.day.getDate(), states,
          label: `${dates.weekdayLong(d.day)}, ${dates.dayMonth(d.day)}${d.isToday ? ', היום' : ''}, ${dayStatus(d)}`,
          data: { punch: `wk-${d.iso}` },
        }));
      });
    }
    return `${ui.weekHead()}<ol class="strip" aria-label="${WEEKS} השבועות האחרונים, יום אחר יום">${cells.join('')}</ol>`;
  }

  function foot(sum) {
    const goal = `היעד בשבוע: ${both(sum.goals.strength, sum.goals.run)}.`;
    if (sum.streak > 1) return `${goal} הושג ${sum.streak} שבועות ברצף.`;
    if (sum.met) return `${goal} הושג השבוע.`;
    /* Before the first workout of the week what is left is the goal itself: say it once. */
    if (!sum.counted) return goal;
    return `${goal} נשארו השבוע: ${both(sum.left.strength, sum.left.run)}.`;
  }

  const START = { strength: 'התחלת אימון כוח', run: 'התחלת ריצה' };

  /* Under the card: start whichever kind the week still needs more. */
  function action(sum) {
    if (sum.active) return '';
    const first = sum.left.strength || !sum.left.run ? 'strength' : 'run';
    const second = first === 'strength' ? 'run' : 'strength';
    return `${noticeFor('workout')}
      <button type="button" class="btn btn--wide" data-action="start" data-kind="${first}" data-key="act-start">${START[first]}</button>
      <button type="button" class="btn btn--quiet btn--wide" data-action="start" data-kind="${second}" data-key="act-start-${second}">${START[second]}</button>`;
  }

  /* ---------- The workout in progress ---------- */

  const runHow = () => `${training.WARM_UP} דקות הליכה מהירה לפני, ו-${training.WARM_UP} דקות הליכה רגועה אחרי. קצב הריצה: כזה שאפשר לדבר בו.`;

  function drill(item, index) {
    const isRun = item.family === 'run';
    const e = isRun ? null : training.exerciseOf(item);
    const name = isRun ? training.runAt(item.level).text : e.name;
    const next = training.outcome(item);
    return `<li class="drill">
      <p class="drill__family">${esc(training.familyName(item.family))} · רמה ${item.level}</p>
      <p class="drill__name">${esc(name)}</p>
      ${isRun ? '' : `<p class="drill__ladder"><span class="drill__steps">${ltr(e.steps.join(' · '))}</span> ${esc(training.UNITS[e.unit])}</p>`}
      <p class="row__meta">${esc(isRun ? runHow() : e.how)}</p>
      ${ui.choice({ legend: `איך זה הרגיש: ${name}`, name: `effort-${index}`, value: item.effort || '', options: training.EFFORTS, change: 'rate' })}
      <p class="drill__next">${next ? `${esc(next.text)}.` : (isRun ? 'מסמנים בסוף הריצה.' : 'מסמנים אחרי הסבב השלישי.')}</p>
    </li>`;
  }

  function nowSection(a) {
    const rated = a.items.filter((it) => it.effort).length;
    const total = a.items.length;
    const intro = a.kind === 'run'
      ? 'ריצה והליכה לסירוגין. בסוף מסמנים איך זה הרגיש, והסימון קובע את הרמה בפעם הבאה.'
      : `${training.WARM_UP} דקות חימום: הליכה מהירה, סיבובי כתפיים וכמה סקוואטים. בכל תרגיל שלושה סבבים עולים, עם דקה מנוחה ביניהם. אחרי הסבב השלישי מסמנים איך זה הרגיש, והסימון קובע את הרמה בפעם הבאה.`;
    let hint = '';
    if (!rated) hint = 'האימון נרשם אחרי שסומן לפחות תרגיל אחד.';
    else if (rated < total) hint = `סומנו ${rated} מתוך ${total}. תרגיל בלי סימון לא נרשם, והרמה שלו לא משתנה.`;
    const end = state.askCancel
      ? `<div class="ask" role="group" aria-labelledby="ask-cancel">
          <p class="ask__text" id="ask-cancel">לבטל את האימון? הסימונים שנעשו לא יישמרו.</p>
          <p class="ask__actions">
            <button type="button" class="btn btn--quiet btn--small" data-action="cancel-no" data-key="act-cancel-no">להמשיך באימון</button>
            <button type="button" class="btn btn--quiet btn--small" data-action="cancel-yes" data-key="act-cancel-yes">לבטל את האימון</button>
          </p>
        </div>`
      : `<div class="btn-row">
          <button type="button" class="btn" data-action="finish" data-key="act-finish"${rated ? '' : ' disabled'}>סיום ורישום</button>
          <button type="button" class="btn btn--quiet" data-action="cancel" data-key="act-cancel">ביטול האימון</button>
        </div>`;
    return ui.section({
      title: workouts.kindName(a.kind),
      aside: `כ-${training.minutes(a.kind, a.items)} דק׳`,
      id: 'wk-now',
      body: `<p class="section__intro" tabindex="-1" data-key="wk-now">${esc(intro)}</p>
        <ol>${a.items.map(drill).join('')}</ol>
        ${end}
        ${hint ? `<p class="panel__hint stack-top">${esc(hint)}</p>` : ''}`,
    });
  }

  /* ---------- What the next workout holds ---------- */

  function nextSection() {
    const strength = training.preview('strength');
    const run = training.preview('run')[0];
    const rows = strength.map((item) => {
      const e = training.exerciseOf(item);
      return `<li class="row">
        <div class="row__main"><p class="row__title">${esc(e.name)}</p><p class="row__meta">${esc(training.familyName(item.family))} · רמה ${item.level} · ${esc(training.UNITS[e.unit])}</p></div>
        <p class="row__value">${ltr(e.steps.join(' · '))}</p>
      </li>`;
    }).join('');
    return ui.section({
      title: 'האימון הבא',
      body: `<h3 class="group-label">אימון כוח · כ-${training.minutes('strength')} דק׳</h3>
        <ul>${rows}</ul>
        <h3 class="group-label">ריצה · כ-${training.minutes('run', [run])} דק׳ עם חימום ושחרור</h3>
        <ul><li class="row"><div class="row__main"><p class="row__title">${esc(training.runAt(run.level).text)}</p><p class="row__meta">רמה ${run.level}</p></div></li></ul>
        <p class="section__intro">סולם המאמצים: בכל תרגיל שלושה סבבים עולים, ואחריהם מסמנים קל מדי, מתאים או קשה מדי. לפי הסימון הרמה עולה, נשארת או יורדת, והתרגילים מתחלפים מאימון לאימון.</p>`,
    });
  }

  /* ---------- A gradual plan: the level climbs one step at a time, until a date ---------- */

  const weeksWords = (n) => (n === 2 ? 'שבועיים' : plural(n, 'שבוע אחד', 'שבועות'));
  const levelsWords = (n) => plural(n, 'רמה אחת', 'רמות');
  const risesWords = (n) => plural(n, 'עלייה אחת', 'עליות');
  /* "5 במרץ", with the year once the day is most of a year away. */
  function dayWords(iso) {
    const d = dates.parse(iso);
    return Math.abs(dates.diffDays(dates.today(), d)) > 300 ? `${dates.dayMonth(d)} ${d.getFullYear()}` : dates.dayMonth(d);
  }
  /* Where the levels stand today. Strength has five families, each with a level of its own. */
  function levelsNow() {
    const strength = training.FAMILIES.map(training.level);
    return { low: Math.min(...strength), high: Math.max(...strength), run: training.level('run') };
  }
  /* "הכוח עלה 2 רמות והריצה עלתה רמה אחת" */
  const addedWords = (t) => DL.join([
    t.strength ? `הכוח עלה ${levelsWords(t.strength)}` : '',
    t.run ? `הריצה עלתה ${levelsWords(t.run)}` : '',
  ].filter(Boolean));

  function rampForm(r) {
    const d = state.draft || {};
    const now = levelsNow();
    const going = r && !r.over && r.rises.length > 0;
    /* A new plan is offered the way to the end of each ladder; a plan being changed, what it has left. */
    const most = (n) => Math.max(0, Math.min(training.RAMP_MOST, n));
    const offer = going ? r.left : { strength: most(training.TOP.strength - now.low), run: most(training.TOP.run - now.run) };
    const value = (key, fallback) => (key in d ? d[key] : fallback == null ? '' : String(fallback));
    const levels = `inputmode="numeric" min="0" max="${training.RAMP_MOST}" step="1" required`;
    const tomorrow = dates.iso(dates.addDays(dates.today(), 1));
    const furthest = dates.iso(dates.addDays(dates.startOfWeek(dates.today()), 7 * training.RAMP_WEEKS - 1));
    const strengthNow = now.low === now.high ? `היום: רמה ${now.low}.` : `היום: רמות ${now.low} עד ${now.high}.`;
    const strengthTop = now.low < training.TOP.strength ? ` רמה ${training.TOP.strength} היא האחרונה שיש בה תרגילים חדשים.` : '';
    /* Words between the two numbers: side by side, a right-to-left line would swap them. */
    const runTop = now.run < training.TOP.run ? ` רמה ${training.TOP.run} היא ${training.runAt(training.TOP.run).text}.` : '';
    return `<form class="panel stack-top" data-form="ramp" novalidate>
      <p class="panel__title">תוכנית הדרגתית</p>
      <p class="panel__hint">הרמה עולה לבד: רמה אחת בכל פעם, ברווחים שווים, עד התאריך. מספר האימונים בשבוע לא משתנה.</p>
      ${errorFor('ramp')}
      <div class="panel__grid">
        ${ui.field({ bad: bad('ramp'), label: 'כוח: כמה רמות להוסיף', name: 'addStrength', type: 'number', value: value('addStrength', offer.strength), attrs: levels, hint: strengthNow + strengthTop, full: true })}
        ${ui.field({ bad: bad('ramp'), label: 'ריצה: כמה רמות להוסיף', name: 'addRun', type: 'number', value: value('addRun', offer.run), attrs: levels, hint: `היום: רמה ${now.run}.${runTop}`, full: true })}
        ${ui.field({ bad: bad('ramp'), label: 'עד תאריך', name: 'until', type: 'date', value: value('until', going && r.until), attrs: `min="${tomorrow}" max="${furthest}" required`, full: true })}
      </div>
      <div class="panel__actions">
        <button type="submit" class="btn">שמירה</button>
        <button type="button" class="btn btn--quiet" data-action="ramp-close">ביטול</button>
      </div>
      ${r ? '<p class="panel__links"><button type="button" class="link-btn" data-action="ramp-remove" data-key="act-ramp-remove">ביטול התוכנית</button></p>' : ''}
    </form>`;
  }

  const AWAY = (n) => (n === 1 ? 'בשבוע הבא' : `בעוד ${weeksWords(n)}`);
  /* How many of the coming rises the page lists. */
  const RISES_SHOWN = 3;

  function rampSection() {
    const r = training.ramp();
    const opener = (label, icon) => (state.form === 'ramp'
      ? rampForm(r)
      : `<p class="stack-top"><button type="button" class="btn btn--quiet btn--wide" data-action="ramp-open" data-key="act-ramp">${ui.icon(icon)}${label}</button></p>`);
    if (!r) {
      return ui.section({
        title: 'תוכנית הדרגתית',
        id: 'wk-ramp',
        body: `<p class="empty">עוד אין תוכנית. הרמה משתנה רק לפי הסימון שאחרי כל תרגיל.</p>
          ${noticeFor('ramp')}
          ${opener('בניית תוכנית הדרגתית', 'plus')}`,
      });
    }
    const until = dayWords(r.until);
    if (r.over || !r.rises.length) {
      const done = addedWords(r.added);
      const text = r.over
        ? `התוכנית הסתיימה ב-${until}${done ? `: ${done}` : ''}. מאז הרמה משתנה רק לפי הסימון שאחרי כל תרגיל.`
        : `כל העליות של התוכנית כבר נעשו: ${done}. היא מסתיימת ב-${until}, ואחריו הרמה משתנה רק לפי הסימון שאחרי כל תרגיל.`;
      return ui.section({
        title: 'תוכנית הדרגתית',
        aside: `עד ${esc(until)}`,
        id: 'wk-ramp',
        body: `<p class="section__intro">${esc(text)}</p>
          ${noticeFor('ramp')}
          ${opener('תוכנית חדשה', 'plus')}`,
      });
    }
    /* Each row says the level the rise leads to, as long as no answer moves it before then. */
    const now = levelsNow();
    const at = { strength: now.low === now.high ? now.low : null, run: now.run };
    const rows = r.rises.slice(0, RISES_SHOWN).map((rise) => {
      const kind = rise.strength ? 'strength' : 'run';
      if (at[kind] != null) at[kind] += rise[kind];
      const name = kind === 'strength' ? 'הכוח עולה' : 'הריצה עולה';
      return `<li class="row">
        <div class="row__main"><p class="row__title">${name} ${at[kind] != null ? `לרמה ${at[kind]}` : 'רמה'}</p><p class="row__meta">מ-${esc(dayWords(rise.from))} · ${esc(AWAY(rise.weeksAway))}</p></div>
      </li>`;
    }).join('');
    const left = DL.join([
      r.left.strength ? `${risesWords(r.left.strength)} בכוח` : '',
      r.left.run ? `${risesWords(r.left.run)} בריצה` : '',
    ].filter(Boolean));
    const one = r.rises.length === 1;
    const lead = `${one ? 'נשארה' : 'נשארו'} ${left}, ${one ? '' : 'ברווחים שווים '}עד ${until}.${r.rises.length > RISES_SHOWN ? ' אלה שלוש הקרובות:' : ''}`;
    return ui.section({
      title: 'תוכנית הדרגתית',
      aside: `עד ${esc(until)}`,
      id: 'wk-ramp',
      body: `<p class="section__intro">${esc(lead)}</p>
        <ol>${rows}</ol>
        <p class="section__intro">כל עלייה מוסיפה רמה אחת, ומספר האימונים בשבוע לא משתנה. הסימון אחרי תרגיל ממשיך לעבוד: קל מדי מקדים ברמה אחת, קשה מדי מחזיר רמה אחת.</p>
        ${noticeFor('ramp')}
        ${opener('שינוי התוכנית', 'edit')}`,
    });
  }

  /* ---------- The day's calories: food, steps, and what was used ---------- */

  function foodForm() {
    const d = state.draft || {};
    const guess = state.photo && state.photo.status === 'ready' ? state.photo.guess : null;
    const parts = guess && guess.items.length > 1
      ? `בתמונה: ${guess.items.map((it) => `${it.name} (${about(it.kcal)})`).join(', ')}. `
      : '';
    return `<form class="panel stack-top" data-form="food" novalidate>
      <p class="panel__title">${guess ? 'הערכה מהתמונה' : 'הוספת אוכל'}</p>
      ${guess ? `<p class="panel__hint">${esc(parts)}זו הערכה, ואפשר לתקן אותה לפני ההוספה.</p>` : ''}
      ${errorFor('food')}
      <div class="panel__grid">
        ${ui.field({ bad: bad('food'), label: 'מה נאכל?', name: 'foodName', value: d.name || '', full: true, attrs: 'maxlength="60" autocomplete="off" placeholder="חזה עוף עם אורז" required' })}
        ${ui.field({ bad: bad('food'), label: 'קלוריות', name: 'foodKcal', type: 'number', value: d.kcal || '', full: true, attrs: 'inputmode="numeric" min="0" step="1" placeholder="0" required' })}
      </div>
      <div class="panel__actions">
        <button type="submit" class="btn">הוספה</button>
        <button type="button" class="btn btn--quiet" data-action="food-close">ביטול</button>
      </div>
    </form>`;
  }

  /* The line a meal photo leaves while it is on its way, or when it did not work out. */
  function photoLine() {
    const p = state.photo;
    if (!p || p.status === 'ready') return '';
    if (p.status === 'working') {
      return '<p class="notice" role="status" tabindex="-1" data-key="note-photo"><span>התמונה נשלחה ל-Claude. ההערכה מגיעה תוך כמה שניות…</span></p>';
    }
    if (p.status === 'nokey') {
      return `<p class="notice" role="status" tabindex="-1" data-key="note-photo"><span>כדי לחשב קלוריות מתמונה צריך לחבר את Claude.</span><a class="link-btn" href="#/profile">לחיבור בעמוד הפרופיל</a></p>`;
    }
    return `<p class="error" role="alert" tabindex="-1" data-key="note-photo">${ui.icon('alert')}<span>${esc(DL.claude.explain(p.problem))} אפשר לצלם שוב או להוסיף ידנית.</span></p>`;
  }

  /* ---------- The day's menu: four meals sized to the owner's weight, height and target ---------- */

  const AIMS = {
    lose: (t) => `בירידה מתונה אל ${kilos(t.targetKg != null ? t.targetKg : t.kg)}`,
    keep: (t) => (t.held ? `לשמירה על המשקל (מתחת ל-${ltr(`BMI ${DL.menu.BMI_LOW}`)} התפריט לא מכוון לירידה)` : 'לשמירה על המשקל'),
    gain: (t) => (t.targetKg != null ? `בעלייה מתונה אל ${kilos(t.targetKg)}` : 'בעלייה מתונה'),
  };

  function menuSection() {
    const d = DL.menu.day(todayIso());
    if (d.missing.length) {
      const lack = d.missing.length === 2 ? 'חסרים משקל וגובה: מוסיפים אותם' : `חסר ${d.missing[0] === 'weight' ? 'משקל' : 'גובה'}: מוסיפים אותו`;
      return ui.section({
        title: 'תפריט היום',
        id: 'wk-menu',
        body: `<p class="empty">התפריט נבנה לפי משקל, גובה ומשקל יעד. ${lack} בסעיף הגוף, בהמשך העמוד.</p>`,
      });
    }
    const t = d.target;
    const rows = d.meals.map((m) => `<li class="row row--actions">
        <div class="row__main">
          <p class="row__title">${esc(m.title)}</p>
          <p class="row__meta"><strong>${m.slotName}</strong>${m.parts.length ? ` · ${m.parts.map(esc).join(', ')}` : ''}</p>
        </div>
        <p class="row__value">${about(m.kcal)}</p>
        ${m.logged
          ? '<p class="row__status">נרשם</p>'
          : `<button type="button" class="btn btn--quiet btn--small" data-action="menu-eat" data-slot="${m.slot}" data-key="menu-eat-${m.slot}" aria-label="${esc(m.title)}: נאכל, להוסיף לקלוריות היום">נאכל</button>`}
      </li>`).join('');
    return ui.section({
      title: 'תפריט היום',
      aside: `${about(d.kcal)} קלוריות`,
      id: 'wk-menu',
      body: `<p class="section__intro">לפי משקל ${kilos(t.kg)}, גובה ${count(t.heightCm)} ס״מ (${ltr(`BMI ${t.bmi}`)}) ${t.sessions === 0 ? 'בלי אימונים קבועים' : t.sessions === 1 ? 'ואימון אחד בשבוע' : `ו-${ltr(String(t.sessions))} אימונים בשבוע`}. היעד היומי, ${AIMS[t.aim](t)}: ${about(t.kcal)} קלוריות ו${about(t.protein)} גרם חלבון.</p>
        <ul>${rows}</ul>
        ${noticeFor('menu')}
        <div class="btn-row">
          <button type="button" class="btn btn--quiet" data-action="menu-another" data-key="act-menu"${d.open ? '' : ' disabled'}>תפריט אחר להיום</button>
        </div>
        <p class="section__intro">הצעה כללית לפי נוסחאות מקובלות, לא ייעוץ תזונה אישי. הכמויות והקלוריות הן הערכה${t.exact ? '' : ', וגיל ונוסחת חישוב בסעיף הגוף ידייקו אותה'}. לחיצה על ״נאכל״ מוסיפה את הארוחה לקלוריות היום.</p>`,
    });
  }

  const FOOD_SOURCES = { photo: 'הערכה מתמונה', menu: 'מהתפריט, הערכה' };

  function caloriesSection() {
    const iso = todayIso();
    const day = energy.day(iso);
    const list = food.on(iso);
    const rows = list.map((e) => `<li class="row row--actions">
        <div class="row__main"><p class="row__title">${esc(e.name)}</p>${FOOD_SOURCES[e.source] ? `<p class="row__meta">${FOOD_SOURCES[e.source]}</p>` : ''}</div>
        <p class="row__value">${count(e.kcal)}</p>
        <button type="button" class="icon-btn" data-action="food-remove" data-id="${esc(e.id)}" data-key="food-rm-${esc(e.id)}" aria-label="הסרת ${esc(e.name)}">${ui.icon('remove')}</button>
      </li>`).join('');

    const used = [`<li class="row">
        <div class="row__main"><p class="row__title">צעדים</p><p class="row__meta">${day.steps ? `${count(day.steps)} צעדים` : 'עוד לא הוזנו היום'}</p></div>
        <p class="row__value">${day.steps && !day.missing.length ? about(day.walked) : ''}</p>
      </li>`];
    /* Why there is no estimate yet, and where the missing numbers go. */
    const lack = day.missing.map((m) => (m === 'weight' ? 'משקל' : 'גובה'));
    let need = '';
    if (lack.length === 2) need = ' כדי להעריך אותן חסרים משקל וגובה: מוסיפים אותם בסעיף הגוף.';
    else if (lack.length === 1) need = ` כדי להעריך אותן חסר ${lack[0]}: מוסיפים אותו בסעיף הגוף.`;
    else if (day.rest == null) need = ' כדי לחשב גם את השריפה במנוחה ואת המאזן היומי חסרים גיל ונוסחת חישוב: מוסיפים אותם בסעיף הגוף.';
    if (day.trained) {
      used.push(`<li class="row"><div class="row__main"><p class="row__title">אימון</p></div><p class="row__value">${about(day.trained)}</p></li>`);
    }
    if (day.rest != null) {
      const gap = Math.abs(day.balance);
      used.push(`<li class="row">
          <div class="row__main"><p class="row__title">מנוחה</p><p class="row__meta">מה שהגוף שורף ביום בלי תנועה</p></div>
          <p class="row__value">${about(day.rest)}</p>
        </li>
        <li class="row">
          <div class="row__main"><p class="row__title">מאזן היום</p><p class="row__meta">${day.balance <= 0 ? 'נאכלו פחות ממה שנשרף' : 'נאכלו יותר ממה שנשרף'}</p></div>
          <p class="row__value">${about(gap)}</p>
        </li>`);
    }

    return ui.section({
      title: 'קלוריות היום',
      aside: `נאכלו: ${count(day.eaten)}`,
      id: 'wk-food',
      body: `${list.length ? `<ul>${rows}</ul>` : '<p class="empty">עוד לא נרשם אוכל היום.</p>'}
        ${noticeFor('food')}
        ${photoLine()}
        ${state.form === 'food' ? foodForm() : `<div class="btn-row">
          <button type="button" class="btn btn--quiet" data-action="photo-open" data-key="act-photo"${state.photo && state.photo.status === 'working' ? ' disabled' : ''}>${ui.icon('camera')}צילום ארוחה</button>
          <button type="button" class="btn btn--quiet" data-action="food-open" data-key="act-food">הוספה ידנית</button>
        </div>
        <input type="file" id="f-photo" accept="image/*" capture="environment" data-change="photo-pick" hidden>`}
        <h3 class="group-label">נשרפו היום</h3>
        <ul>${used.join('')}</ul>
        <form class="inline-form inline-form--one" data-form="steps" novalidate>
          ${ui.field({ bad: bad('steps'), label: 'צעדים היום', name: 'steps', type: 'number', value: day.steps || '', attrs: 'inputmode="numeric" min="0" step="1" placeholder="0"' })}
          <button type="submit" class="btn btn--quiet">שמירה</button>
          ${state.errorForm === 'steps' ? `<div class="field--full">${ui.error(state.error)}</div>` : ''}
        </form>
        <p class="section__intro">אין חיבור ישיר ל-Samsung Health, ולכן את מספר הצעדים מעתיקים משם. הקלוריות שנשרפו הן הערכה לפי משקל וגובה, לא מדידה.${need}</p>`,
    });
  }

  /* ---------- Body: weight on the way to the target ---------- */

  function profileForm(b) {
    const d = state.draft || {};
    const value = (key, fallback) => (key in d ? d[key] : fallback == null ? '' : String(fallback));
    return `<form class="panel stack-top" data-form="profile" novalidate>
      <p class="panel__title">גובה, יעד וגיל</p>
      ${errorFor('profile')}
      <div class="panel__grid">
        ${ui.field({ bad: bad('profile'), label: 'גובה (ס״מ)', name: 'height', type: 'number', value: value('height', b.heightCm), attrs: 'inputmode="numeric" min="100" max="250" step="1" required' })}
        ${ui.field({ bad: bad('profile'), label: 'משקל יעד (ק״ג)', name: 'target', type: 'number', value: value('target', b.targetKg), attrs: 'inputmode="decimal" min="30" max="300" step="0.1" required' })}
        ${ui.field({ bad: bad('profile'), label: 'גיל', name: 'age', type: 'number', value: value('age', b.age), attrs: 'inputmode="numeric" min="10" max="110" step="1"' })}
      </div>
      <div class="field">
        <p class="field__label" id="basis-label">חישוב הקלוריות במנוחה לפי</p>
        ${ui.choice({ legend: 'חישוב הקלוריות במנוחה לפי', name: 'basis', value: value('basis', b.basis), options: [{ value: 'm', label: 'גבר' }, { value: 'f', label: 'אישה' }] })}
      </div>
      <p class="panel__hint">הגיל ונוסחת החישוב משמשים רק להערכת הקלוריות שהגוף שורף במנוחה. אפשר להשאיר אותם ריקים.</p>
      <div class="panel__actions">
        <button type="submit" class="btn">שמירה</button>
        <button type="button" class="btn btn--quiet" data-action="profile-close">ביטול</button>
      </div>
    </form>`;
  }

  function bodySection() {
    const b = body.summary();
    /* Height and target are the owner's to enter: until then there is no way to the target to draw. */
    const hasTarget = b.targetKg != null;
    const down = !b.first || !hasTarget || b.first.kg >= b.targetKg;
    const reached = hasTarget && b.kg != null && (down ? b.kg <= b.targetKg : b.kg >= b.targetKg);
    const pct = Math.round(b.share * 100);
    let toTarget = 'עוד לא נקבע משקל יעד';
    if (reached) toTarget = 'היעד הושג';
    else if (hasTarget && b.kg != null) toTarget = `נשארו ${kilos(Math.abs(b.toGo))} ליעד`;
    const top = b.kg == null
      ? '<p class="empty">עוד לא נרשמה שקילה.</p>'
      : `<ul><li class="row">
          <div class="row__main">
            <p class="row__title">משקל</p>
            <p class="row__meta">${toTarget} · שקילה אחרונה: ${esc(dates.relative(dates.parse(b.last.date)))}</p>
          </div>
          <p class="row__value row__value--big">${ltr(String(Math.round(b.kg * 10) / 10))}</p>
          ${hasTarget ? `<div class="row__wide">${ui.meter(reached ? 1 : b.share, `${reached ? 100 : pct}% מהדרך מ-${b.first.kg} ק״ג ל-${b.targetKg} ק״ג`)}</div>` : ''}
        </li></ul>`;
    const facts = [
      hasTarget ? `יעד: ${kilos(b.targetKg)}` : '',
      b.heightCm ? `גובה: ${ltr((b.heightCm / 100).toFixed(2))} מ׳` : '',
    ].filter(Boolean).join(' · ');
    const gaps = [b.heightCm ? '' : 'גובה', hasTarget ? '' : 'משקל יעד'].filter(Boolean);
    const ask = gaps.length
      ? `<p class="section__intro">${gaps.length === 2 ? 'עוד לא הוזנו גובה ומשקל יעד' : `עוד לא הוזן ${gaps[0]}`}. הגובה משמש להערכת הקלוריות, והיעד מראה כמה מהדרך כבר מאחור.</p>`
      : '';
    const recent = b.list.slice().reverse().slice(0, RECENT);
    const history = b.list.length > 1
      ? `<h3 class="group-label">שקילות אחרונות</h3>
        <ul>${recent.map((x) => `<li class="row"><div class="row__main"><p class="row__title">${esc(dates.relative(dates.parse(x.date)))}</p></div><p class="row__value">${kilos(x.kg)}</p></li>`).join('')}</ul>`
      : '';
    return ui.section({
      title: 'הגוף',
      aside: facts,
      id: 'wk-body',
      body: `${top}
        ${noticeFor('weight')}
        <form class="inline-form inline-form--one" data-form="weight" novalidate>
          ${ui.field({ bad: bad('weight'), label: 'שקילה חדשה (ק״ג)', name: 'weight', type: 'number', value: '', attrs: 'inputmode="decimal" min="20" max="400" step="0.1" placeholder="0"' })}
          <button type="submit" class="btn btn--quiet">שמירה</button>
          ${state.errorForm === 'weight' ? `<div class="field--full">${ui.error(state.error)}</div>` : ''}
        </form>
        ${history}
        ${state.form === 'profile' ? '' : ask}
        ${state.form === 'profile'
          ? profileForm(b)
          : `<p class="stack-top"><button type="button" class="btn btn--quiet btn--wide" data-action="profile-open" data-key="act-profile">${ui.icon('edit')}${gaps.length ? 'הוספת גובה, יעד וגיל' : 'עדכון גובה, יעד וגיל'}</button></p>`}`,
    });
  }

  /* ---------- Workouts that were done ---------- */

  function logForm() {
    const d = state.draft || {};
    return `<form class="panel stack-top" data-form="log" novalidate>
      <p class="panel__title">רישום אימון שכבר נעשה</p>
      <p class="panel__hint">לאימון שנעשה בלי לעבור כאן על התרגילים. הרמות לא משתנות.</p>
      ${errorFor('log')}
      ${ui.choice({ legend: 'סוג האימון', name: 'kind', value: d.kind || 'strength', options: [{ value: 'strength', label: 'אימון כוח' }, { value: 'run', label: 'ריצה' }] })}
      ${ui.field({ bad: bad('log'), label: 'תאריך', name: 'date', type: 'date', value: d.date || todayIso(), attrs: `max="${todayIso()}" required` })}
      <div class="panel__actions">
        <button type="submit" class="btn">רישום</button>
        <button type="button" class="btn btn--quiet" data-action="log-close">ביטול</button>
      </div>
    </form>`;
  }

  function historySection(sum) {
    const list = workouts.history(RECENT);
    const rows = list.map((s) => {
      const drills = s.items.length;
      const detail = !drills ? 'נרשם בלי פירוט' : s.kind === 'run' ? `רמה ${s.items[0].level}` : plural(drills, 'תרגיל אחד', 'תרגילים');
      return `<li class="row row--actions">
        <div class="row__main"><p class="row__title">${esc(workouts.kindName(s.kind))}</p><p class="row__meta">${esc(dates.relative(dates.parse(s.date)))} · ${esc(detail)}</p></div>
        <p class="row__value">כ-${training.minutes(s.kind, s.items)} דק׳</p>
        <button type="button" class="icon-btn" data-action="session-remove" data-id="${esc(s.id)}" data-key="ws-rm-${esc(s.id)}" aria-label="הסרת ${esc(workouts.kindName(s.kind))} מ${esc(dates.relative(dates.parse(s.date)))}">${ui.icon('remove')}</button>
      </li>`;
    }).join('');
    return ui.section({
      title: 'אימונים אחרונים',
      aside: sum.total ? `סה״כ: ${sum.total}` : '',
      id: 'wk-history',
      body: `${list.length ? `<ul>${rows}</ul>` : '<p class="empty">עוד לא נרשמו אימונים. הראשון מתחיל בכפתור שמתחת לכרטיס.</p>'}
        ${noticeFor('history')}
        ${state.form === 'log'
          ? logForm()
          : '<p class="stack-top"><button type="button" class="btn btn--quiet btn--wide" data-action="log-open" data-key="act-log">רישום אימון שכבר נעשה</button></p>'}`,
    });
  }

  function render() {
    const sum = workouts.summary();
    return `<div class="page">
      <div class="page__card">
        <section class="ticket" aria-labelledby="wk-lead">
          ${lead(sum)}
          <div class="ticket__perf" aria-hidden="true"></div>
          ${strip()}
          <p class="ticket__foot">${esc(foot(sum))}</p>
          ${ui.legend([{ state: 'hole', text: 'אימון בוצע' }, { state: 'today', text: 'היום' }])}
        </section>
        ${action(sum)}
      </div>
      <div class="page__lists">
        ${sum.active ? nowSection(sum.active) : nextSection()}
        ${rampSection()}
        ${menuSection()}
        ${caloriesSection()}
        ${bodySection()}
        ${historySection(sum)}
        ${ui.dataNote()}
      </div>
    </div>`;
  }

  /* ---------- Actions ---------- */

  const wasTrained = (iso) => DL.store.get().workouts.sessions.some((s) => s.date === iso);

  /* "אימון כוח נרשם. בפעם הבאה: משיכה ברמה 2 ורגליים ברמה 2." */
  function doneText(result) {
    const kind = result.session.kind;
    const said = kind === 'run' ? 'הריצה נרשמה.' : 'אימון הכוח נרשם.';
    if (!result.moves.length) return said;
    const moves = result.moves.map((m) => `${training.familyName(m.family)} ברמה ${m.to}`);
    return `${said} בפעם הבאה: ${DL.join(moves)}.`;
  }

  const actions = {
    start({ data }) {
      close();
      state.notice = null;
      state.askCancel = false;
      DL.app.focus('wk-now');
      training.start(data.kind === 'run' ? 'run' : 'strength');
    },
    rate({ el }) {
      state.askCancel = false;
      training.rate(Number(el.name.split('-')[1]), el.value);
    },
    finish() {
      const a = DL.store.get().workouts.active;
      if (!a) return;
      if (!wasTrained(a.date)) DL.app.punch(`wk-${a.date}`);
      state.askCancel = false;
      state.notice = null;
      const result = training.finish();
      state.notice = result ? { area: 'workout', text: doneText(result) } : null;
      DL.app.focus('act-start');
      DL.app.render();
      /* The card with its new hole is at the top; the list that was open is gone. */
      window.scrollTo(0, 0);
    },
    cancel() {
      const a = DL.store.get().workouts.active;
      if (a && a.items.some((it) => it.effort)) {
        state.askCancel = true;
        DL.app.focus('act-cancel-no');
        DL.app.render();
        return;
      }
      actions['cancel-yes']();
    },
    'cancel-no'() {
      state.askCancel = false;
      DL.app.focus('act-cancel');
      DL.app.render();
    },
    'cancel-yes'() {
      state.askCancel = false;
      DL.app.focus('act-start');
      training.cancel();
    },

    'food-open'() {
      state.photo = null;
      open('food', 'f-foodName');
    },
    'food-close'() {
      state.photo = null;
      close('act-food');
      DL.app.render();
    },
    'food-remove'({ data }) {
      const entry = food.get(data.id);
      if (!entry) return;
      state.notice = { area: 'food', text: `"${entry.name}" הוסר.`, undo: 'undo-food-remove', undoLabel: 'שחזור', item: { ...entry } };
      DL.app.focus('act-undo');
      food.remove(entry.id);
    },
    'undo-food-remove'() {
      const item = state.notice && state.notice.item;
      state.notice = null;
      if (!item) return DL.app.render();
      DL.app.focus(`food-rm-${item.id}`);
      return food.add(item);
    },
    /* A meal of the menu was eaten: it joins the day's food at the menu's estimate. */
    'menu-eat'({ data }) {
      const today = DL.menu.day(todayIso());
      const meal = today.meals && today.meals.find((m) => m.slot === data.slot);
      if (!meal || meal.logged) return;
      const idValue = DL.store.id('fd');
      state.notice = { area: 'menu', text: `נרשם: ${meal.title}, כ-${Math.round(meal.kcal).toLocaleString('en-US')} קלוריות.`, undo: 'undo-menu-eat', id: idValue, slot: data.slot };
      DL.app.focus('act-undo');
      DL.menu.log(todayIso(), data.slot, idValue);
    },
    'undo-menu-eat'() {
      const n = state.notice;
      state.notice = null;
      if (!n || !n.id) return DL.app.render();
      DL.app.focus(`menu-eat-${n.slot}`);
      return food.remove(n.id);
    },
    'menu-another'() {
      state.notice = null;
      DL.app.focus('act-menu');
      DL.menu.another(todayIso());
    },
    'undo-food-add'() {
      const idValue = state.notice && state.notice.id;
      state.notice = null;
      DL.app.focus('act-food');
      if (idValue) food.remove(idValue);
      else DL.app.render();
    },

    /* The camera opens only when there is somewhere to send the photo. */
    'photo-open'({ el }) {
      state.notice = null;
      if (!DL.claude.hasKey()) {
        state.photo = { status: 'nokey' };
        DL.app.focus('note-photo');
        DL.app.render();
        return;
      }
      state.photo = null;
      el.closest('.section').querySelector('#f-photo').click();
    },
    'photo-pick'({ el }) {
      const file = el.files && el.files[0];
      if (!file) return;
      const ticket = { status: 'working' };
      state.photo = ticket;
      state.form = null;
      clearError();
      DL.app.focus('note-photo');
      DL.app.render();
      /* An answer that arrives after the page was left, or after another photo, is dropped. */
      DL.claude.meal(file).then((guess) => {
        if (state.photo !== ticket) return;
        state.photo = { status: 'ready', guess };
        state.form = 'food';
        state.draft = { name: guess.name, kcal: String(guess.kcal) };
        if (onScreen()) {
          DL.app.focus('f-foodName');
          DL.app.render();
        }
      }, (err) => {
        if (state.photo !== ticket) return;
        state.photo = { status: 'failed', problem: (err && err.problem) || 'other' };
        if (onScreen()) {
          DL.app.focus('note-photo');
          DL.app.render();
        }
      });
    },

    'profile-open'() { open('profile', 'f-height'); },
    'profile-close'() {
      close('act-profile');
      DL.app.render();
    },
    'undo-weight'() {
      const n = state.notice;
      state.notice = null;
      DL.app.focus('f-weight');
      if (n && n.date) body.undoWeight(n.date, n.before);
      else DL.app.render();
    },

    'ramp-open'() { open('ramp', 'f-addStrength'); },
    'ramp-close'() {
      close('act-ramp');
      DL.app.render();
    },
    /* The plan goes and every level stays where it stands: the notice says so, and can put the plan back. */
    'ramp-remove'() {
      close();
      const before = training.clearRamp();
      if (!before) return DL.app.render();
      state.notice = { area: 'ramp', text: 'התוכנית בוטלה. הרמות נשארות כמו שהן היום.', undo: 'undo-ramp-remove', undoLabel: 'שחזור', before };
      DL.app.focus('act-undo');
      return DL.app.render();
    },
    'undo-ramp-remove'() {
      const before = state.notice && state.notice.before;
      state.notice = null;
      DL.app.focus('act-ramp');
      if (before) training.restoreRamp(before);
      else DL.app.render();
    },

    'log-open'() { open('log', 'f-kind-strength'); },
    'log-close'() {
      close('act-log');
      DL.app.render();
    },
    'session-remove'({ data }) {
      const session = DL.store.get().workouts.sessions.find((s) => s.id === data.id);
      if (!session) return;
      state.notice = { area: 'history', text: `${session.kind === 'run' ? 'הריצה' : 'אימון הכוח'} מ${dates.relative(dates.parse(session.date))} ${session.kind === 'run' ? 'הוסרה' : 'הוסר'}.`, undo: 'undo-session', undoLabel: 'שחזור', item: { ...session } };
      DL.app.focus('act-undo');
      training.remove(session.id);
    },
    'undo-session'() {
      const item = state.notice && state.notice.item;
      state.notice = null;
      if (!item) return DL.app.render();
      DL.app.focus(`ws-rm-${item.id}`);
      return training.restore(item);
    },
  };

  const forms = {
    food(fd) {
      const draft = { name: String(fd.get('foodName') || '').trim(), kcal: String(fd.get('foodKcal') || '').trim() };
      const kcal = num(draft.kcal);
      if (!draft.name) return fail('food', 'יש לכתוב מה נאכל.', 'f-foodName', draft);
      if (!draft.kcal || !Number.isFinite(kcal) || kcal <= 0 || kcal > 10000) return fail('food', 'יש להזין מספר קלוריות בין 1 ל-10,000.', 'f-foodKcal', draft);
      const fromPhoto = Boolean(state.photo && state.photo.status === 'ready');
      state.photo = null;
      close('act-food');
      state.notice = { area: 'food', text: `נוסף: ${draft.name}, ${Math.round(kcal).toLocaleString('en-US')} קלוריות.`, undo: 'undo-food-add', id: null };
      const holder = state.notice;
      holder.id = DL.store.id('fd');
      food.add({ id: holder.id, date: todayIso(), name: draft.name, kcal, source: fromPhoto ? 'photo' : 'manual' });
      return undefined;
    },

    steps(fd) {
      const text = String(fd.get('steps') || '').trim();
      const value = text === '' ? 0 : num(text);
      if (!Number.isFinite(value) || value < 0 || value > 200000 || !Number.isInteger(value)) {
        return fail('steps', 'יש להזין מספר צעדים שלם, עד 200,000.', 'f-steps');
      }
      clearError();
      state.notice = null;
      DL.app.focus('f-steps');
      steps.set(todayIso(), value);
      return undefined;
    },

    weight(fd) {
      const text = String(fd.get('weight') || '').trim();
      const value = num(text);
      if (!text || !Number.isFinite(value) || value < 20 || value > 400) {
        return fail('weight', 'יש להזין משקל בק״ג, בין 20 ל-400.', 'f-weight');
      }
      clearError();
      const date = todayIso();
      const kg = Math.round(value * 10) / 10;
      state.notice = { area: 'weight', text: `נשמרה שקילה להיום: ${kg} ק״ג.`, undo: 'undo-weight', undoLabel: 'ביטול השקילה', date, before: null };
      const holder = state.notice;
      DL.app.focus('act-undo');
      holder.before = DL.store.get().body.weights.find((x) => x.date === date) || null;
      body.addWeight(kg, date);
      return undefined;
    },

    profile(fd) {
      const draft = {
        height: String(fd.get('height') || '').trim(), target: String(fd.get('target') || '').trim(),
        age: String(fd.get('age') || '').trim(), basis: String(fd.get('basis') || ''),
      };
      const height = num(draft.height);
      const target = num(draft.target);
      const age = draft.age === '' ? null : num(draft.age);
      if (!draft.height || !Number.isFinite(height) || height < 100 || height > 250) return fail('profile', 'יש להזין גובה בס״מ, בין 100 ל-250.', 'f-height', draft);
      if (!draft.target || !Number.isFinite(target) || target < 30 || target > 300) return fail('profile', 'יש להזין משקל יעד בק״ג, בין 30 ל-300.', 'f-target', draft);
      if (age != null && (!Number.isInteger(age) || age < 10 || age > 110)) return fail('profile', 'הגיל צריך להיות מספר שלם בין 10 ל-110, או ריק.', 'f-age', draft);
      close('act-profile');
      state.notice = null;
      body.update({ heightCm: Math.round(height), targetKg: Math.round(target * 10) / 10, age, basis: draft.basis === 'm' || draft.basis === 'f' ? draft.basis : null });
      return undefined;
    },

    ramp(fd) {
      const draft = {};
      ['addStrength', 'addRun', 'until'].forEach((key) => { draft[key] = String(fd.get(key) || '').trim(); });
      const NAMES = { addStrength: 'כוח, רמות להוסיף', addRun: 'ריצה, רמות להוסיף' };
      const n = {};
      for (const key of Object.keys(NAMES)) {
        n[key] = num(draft[key]);
        if (draft[key] === '' || !Number.isInteger(n[key]) || n[key] < 0 || n[key] > training.RAMP_MOST) {
          return fail('ramp', `${NAMES[key]}: מספר שלם בין 0 ל-${training.RAMP_MOST}.`, `f-${key}`, draft);
        }
      }
      const plan = training.rampFor({ strength: n.addStrength, run: n.addRun, until: draft.until });
      if (plan.problem === 'date') return fail('ramp', 'יש לבחור את התאריך שהתוכנית מגיעה אליו.', 'f-until', draft);
      if (plan.problem === 'past') return fail('ramp', 'התאריך צריך להיות אחרי היום.', 'f-until', draft);
      if (plan.problem === 'far') return fail('ramp', 'התאריך רחוק מדי: תוכנית נמשכת עד שנתיים.', 'f-until', draft);
      if (plan.problem === 'same') return fail('ramp', 'אין מה להוסיף: שני המספרים הם 0.', 'f-addStrength', draft);
      if (plan.problem === 'short') {
        const adding = plan.total === 1 ? 'כדי להעלות רמה אחת' : `כדי להעלות ${plan.total} רמות, אחת בכל פעם,`;
        return fail('ramp', `עד ${dayWords(draft.until)} יש ${weeksWords(plan.weeks)}. ${adding} צריך לפחות ${weeksWords(plan.total + 1)}.`, 'f-until', draft);
      }
      close('act-ramp');
      state.notice = { area: 'ramp', text: `התוכנית נשמרה. העלייה הראשונה ב-${dayWords(plan.steps[1].from)}.` };
      training.setRamp(plan);
      return undefined;
    },

    log(fd) {
      const draft = { kind: fd.get('kind') === 'run' ? 'run' : 'strength', date: String(fd.get('date') || '') };
      if (!/^\d{4}-\d{2}-\d{2}$/.test(draft.date) || draft.date > todayIso()) return fail('log', 'יש לבחור את היום או תאריך מוקדם יותר.', 'f-date', draft);
      close('act-log');
      if (!wasTrained(draft.date)) DL.app.punch(`wk-${draft.date}`);
      state.notice = { area: 'history', text: `${draft.kind === 'run' ? 'הריצה נרשמה' : 'אימון הכוח נרשם'} ל${dates.relative(dates.parse(draft.date))}.` };
      training.log(draft.kind, draft.date);
      return undefined;
    },
  };

  DL.pages = DL.pages || {};
  DL.pages.workouts = {
    title: 'אימונים',
    render,
    actions,
    forms,
    enter() {
      state.form = null;
      state.draft = null;
      state.notice = null;
      state.photo = null;
      state.askCancel = false;
      clearError();
    },
  };
})(window.DL = window.DL || {});
