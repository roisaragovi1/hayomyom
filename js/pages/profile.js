/* Profile: everything that was finished (episodes heard to the end, workouts,
   missions), and the podcast player that fills the first of those lists. */
(function (DL) {
  'use strict';

  const { dates, esc, ui, plural, ltr, profile, podcast } = DL;
  const SHOWN = 5;

  /* restore: a backup file that was read and waits for a yes; backup: the last line said about backups.
     claude: the last line said about the Claude key: { text } | { error } | { checking: true }. */
  const state = { all: {}, restore: null, backup: null, claude: null };
  const BACKUP_KEY = 'daily-life:backup-at';
  const MAX_FILE = 5 * 1024 * 1024;

  const pad = (n) => String(n).padStart(2, '0');
  /* "12:40", or "1:02:40" */
  const clock = (seconds) => {
    const s = Math.max(0, Math.floor(seconds));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    return ltr(h ? `${h}:${pad(m)}:${pad(s % 60)}` : `${m}:${pad(s % 60)}`);
  };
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

  const share = (t) => (t.length ? Math.min(1, t.position / t.length) : 0);
  const timeText = (t) => (t.length ? `${clock(t.position)} מתוך ${clock(t.length)}` : clock(t.position));
  const meter = (t) => ui.meter(share(t), `${Math.floor(share(t) * 100)}% מהפרק נשמעו`);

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

    const t = podcast.time();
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
    const progress = `<div data-live="pod-meter" data-pct="${Math.floor(share(t) * 100)}">${meter(t)}</div>
      <p class="player__time" data-live="pod-time">${timeText(t)}</p>`;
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

  const account = () => ui.section({
    title: 'חשבון',
    body: `<dl>
        <div class="row">
          <dt class="row__main"><p class="row__title">כניסה לחשבון</p><p class="row__meta">כדי שרק חשבון אחד יוכל להיכנס, האפליקציה צריכה לעלות לרשת עם שירות הזדהות.</p></dt>
          <dd class="row__status">עוד לא פעילה</dd>
        </div>
        <div class="row">
          <dt class="row__main"><p class="row__title">הנתונים</p><p class="row__meta">נשמרים בדפדפן הזה בלבד. בין מכשירים הם עוברים רק דרך קובץ גיבוי.</p></dt>
          <dd class="row__status">במכשיר הזה</dd>
        </div>
      </dl>`,
  });

  /* ---------- Claude: the key that runs the chat and the meal photos ---------- */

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
      : `${line}
        <form class="inline-form inline-form--one" data-form="claude" novalidate>
          ${ui.field({ label: 'מפתח API של Claude', name: 'claudeKey', type: 'password', value: '', attrs: 'autocomplete="off" autocapitalize="off" spellcheck="false" dir="ltr" required' })}
          <button type="submit" class="btn btn--quiet" data-key="act-claude">חיבור</button>
        </form>`;
    return ui.section({
      title: 'Claude',
      aside: connected ? 'מחובר' : 'לא מחובר',
      id: 'claude',
      body: `<p class="section__intro">Claude מפעיל את הצ׳אט שבכל עמוד ואת חישוב הקלוריות מתמונה. החיבור נעשה עם מפתח API מהחשבון שלך ב-Claude Console. המפתח נשמר רק בדפדפן הזה ולא נכנס לקובץ הגיבוי. מה שנכתב בצ׳אט, הנתונים שהצ׳אט קורא ותמונות הארוחות נשלחים ל-Anthropic, והשימוש מחויב בחשבון ה-API שלך.</p>${body}`,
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

  /* ---------- Backup to a file ---------- */

  const stamp = (d) => `${dates.dayMonth(d)} ${d.getFullYear()}, ${ltr(dates.time(d))}`;

  function lastBackup() {
    let at = null;
    try { at = localStorage.getItem(BACKUP_KEY); } catch (err) { /* no storage */ }
    const d = at ? new Date(at) : null;
    return d && !Number.isNaN(d.getTime()) ? d : null;
  }

  /* "12 תנועות, 5 משימות ו-3 אימונים" */
  function holds(s) {
    const list = [];
    const add = (n, one, many) => { if (n) list.push(plural(n, one, many)); };
    add(s.finance.transactions.length, 'תנועה אחת', 'תנועות');
    add(s.missions.length, 'משימה אחת', 'משימות');
    add(s.workouts.sessions.length, 'אימון אחד', 'אימונים');
    add(s.podcast ? s.podcast.done.length : 0, 'פרק אחד', 'פרקים');
    return list.length ? `בגיבוי: ${DL.join(list)}.` : 'בגיבוי אין תנועות, משימות, אימונים או פרקים.';
  }

  function backup() {
    const last = lastBackup();
    const r = state.restore;
    const said = state.backup;
    let body;
    if (r) {
      body = `<div class="ask" role="group" aria-labelledby="ask-restore">
        <p class="ask__text" id="ask-restore">להחליף את כל הנתונים בגיבוי${r.savedAt ? ` מ-${esc(stamp(r.savedAt))}` : ''}?</p>
        <p class="ask__more">${esc(holds(r.state))} כל מה שיש עכשיו באפליקציה נמחק, ואי אפשר לבטל את זה.</p>
        <p class="ask__actions">
          <button type="button" class="btn btn--quiet btn--small" data-action="restore-cancel" data-key="act-restore-cancel">להשאיר את מה שיש</button>
          <button type="button" class="btn btn--quiet btn--small" data-action="restore-confirm" data-key="act-restore-confirm">לשחזר מהגיבוי</button>
        </p>
      </div>`;
    } else {
      const line = said && said.error
        ? `<p class="error" role="alert" tabindex="-1" data-key="note-backup">${ui.icon('alert')}<span>${esc(said.error)}</span></p>`
        : said ? `<p class="notice" role="status" tabindex="-1" data-key="note-backup"><span>${esc(said.text)}</span></p>` : '';
      body = `${line}
        <div class="btn-row">
          <button type="button" class="btn btn--quiet" data-action="backup-save" data-key="act-backup">הורדת גיבוי</button>
          <button type="button" class="btn btn--quiet" data-action="restore-open" data-key="act-restore">שחזור מקובץ</button>
        </div>
        <input type="file" id="f-restore" accept="application/json,.json" data-change="restore-pick" hidden>`;
    }
    return ui.section({
      title: 'גיבוי',
      aside: last ? `הורדה אחרונה: ${esc(dates.relative(last))}` : 'עוד לא הורד גיבוי',
      body: `<p class="section__intro">הנתונים שמורים רק בדפדפן הזה. קובץ גיבוי מחזיר אותם לכאן, או מעביר אותם לדפדפן אחר.</p>${body}`,
      id: 'backup',
    });
  }

  function saveFile(name, text) {
    const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  const say = (line) => {
    state.backup = line;
    DL.app.focus('note-backup');
    DL.app.render();
  };

  function render() {
    return `<div class="page">
      <div class="page__card">
        ${ticket(profile.month())}
        ${player()}
      </div>
      <div class="page__lists">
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
        ${claudeSection()}
        ${backup()}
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
    'backup-save'() {
      const file = DL.store.backup();
      const name = `daily-life-backup-${dates.iso(dates.today())}.json`;
      saveFile(name, JSON.stringify(file, null, 2));
      try { localStorage.setItem(BACKUP_KEY, file.savedAt); } catch (err) { /* no storage */ }
      say({ text: `קובץ הגיבוי ${name} נשלח להורדה בדפדפן.` });
    },
    'restore-open'({ el }) {
      state.backup = null;
      el.closest('.section').querySelector('#f-restore').click();
    },
    /* A file was chosen: read and check it, then ask before anything is replaced. */
    'restore-pick'({ el }) {
      const file = el.files && el.files[0];
      if (!file) return;
      if (file.size > MAX_FILE) {
        say({ error: 'הקובץ הזה גדול מדי כדי להיות גיבוי של היומיום.' });
        return;
      }
      file.text().then((text) => {
        const read = DL.store.readBackup(text);
        if (read.problem) {
          say({ error: read.problem === 'broken'
            ? 'קובץ הגיבוי הזה פגום, ואי אפשר לשחזר ממנו. שום דבר לא השתנה.'
            : 'הקובץ הזה אינו גיבוי של היומיום. צריך לבחור קובץ שהורד מכאן.' });
          return;
        }
        state.backup = null;
        state.restore = read;
        DL.app.focus('act-restore-cancel');
        DL.app.render();
      }, () => say({ error: 'קריאת הקובץ נכשלה. אפשר לנסות שוב.' }));
    },
    'restore-cancel'() {
      state.restore = null;
      DL.app.focus('act-restore');
      DL.app.render();
    },
    'restore-confirm'() {
      const r = state.restore;
      state.restore = null;
      state.all = {};
      state.backup = { text: `הנתונים שוחזרו מהגיבוי${r.savedAt ? ` מ-${stamp(r.savedAt)}` : ''}.` };
      DL.app.focus('note-backup');
      if (!DL.store.replace(r.state)) say({ error: 'קובץ הגיבוי הזה פגום, ואי אפשר לשחזר ממנו. שום דבר לא השתנה.' });
    },
  };

  const forms = {
    /* The key is typed here by its owner. It goes to its own place in this browser, never into the app's data. */
    claude(fd) {
      const key = String(fd.get('claudeKey') || '').trim();
      if (!/^sk-ant-[\w-]{20,}$/.test(key)) {
        state.claude = { error: 'זה לא נראה כמו מפתח API של Claude: מפתח כזה מתחיל ב-sk-ant-.' };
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
    const t = podcast.time();
    const time = root.querySelector('[data-live="pod-time"]');
    if (time && time.textContent !== timeText(t)) time.textContent = timeText(t);
    const bar = root.querySelector('[data-live="pod-meter"]');
    const pct = String(Math.floor(share(t) * 100));
    if (bar && bar.dataset.pct !== pct) {
      bar.dataset.pct = pct;
      bar.innerHTML = meter(t);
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
      state.restore = null;
      state.backup = null;
      state.claude = null;
    },
  };
})(window.DL = window.DL || {});
