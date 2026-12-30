/* Finance: what is left this month, whether each day stayed on pace,
   and the numbers behind it: budget, savings goal and regular bills. */
(function (DL) {
  'use strict';

  const { dates, money, esc, ui, finance } = DL;
  const SHOWN = 6;
  const MAX_CATEGORIES = 12;

  /* One form is open at a time: add | budget | aside | goal | bill | balance | expected. */
  const state = {
    day: null, form: null, billId: null, expId: null, showAll: false,
    error: '', errorField: '', notice: null, draft: null,
  };
  const bad = () => (state.error ? state.errorField : '');
  const num = (text) => Number(String(text).trim().replace(',', '.'));
  const todayIso = () => dates.iso(dates.today());

  const noticeFor = (area) => (state.notice && state.notice.area === area ? ui.notice(state.notice) : '');

  function open(form, focusKey, billId, expId) {
    state.form = form;
    state.billId = billId || null;
    state.expId = expId || null;
    state.error = '';
    state.draft = null;
    state.notice = null;
    DL.app.focus(focusKey);
    DL.app.render();
  }

  function close(focusKey) {
    state.form = null;
    state.billId = null;
    state.expId = null;
    state.error = '';
    state.draft = null;
    if (focusKey) DL.app.focus(focusKey);
  }

  /* Show the problem, keep what was typed, and put the keyboard on the field at fault. */
  function fail(problem, field, draft) {
    state.error = problem;
    state.errorField = field;
    state.draft = draft;
    DL.app.focus(field);
    DL.app.render();
  }

  /* ---------- The card ---------- */

  function lead(m) {
    /* No budget yet: the card says what went out, and what a budget would add. */
    if (!m.hasBudget) {
      return `<p class="ticket__lead" id="fin-lead"><span class="ticket__num">${money(m.spent)}</span><span class="ticket__word">יצאו החודש</span></p>
        <p class="ticket__sub">עוד לא נקבע תקציב חודשי. עם תקציב, הכרטיס מראה כמה נשאר ממנו ואם כל יום עמד בקצב.</p>`;
    }
    if (m.over) {
      return `<p class="ticket__lead" id="fin-lead"><span class="ticket__num">${money(-m.left)}</span><span class="ticket__word">בחריגה</span></p>
        <p class="ticket__sub">התקציב של ${esc(dates.month(m.date))}, ${money(m.budget)}, נוצל במלואו.</p>`;
    }
    /* The card says what the number is left from: the budget, not income minus spending. */
    const from = `מתוך תקציב של ${money(m.budget)} ל${esc(dates.month(m.date))}.`;
    let sub;
    if (m.daysLeft === 1) sub = `${from} היום הוא היום האחרון של החודש.`;
    else if (m.daysLeft === 2) sub = `${from} נותרו יומיים, כלומר <strong>${money(m.perDay)} ליום</strong>.`;
    else sub = `${from} נותרו ${m.daysLeft} ימים, כלומר <strong>${money(m.perDay)} ליום</strong>.`;
    return `<p class="ticket__lead" id="fin-lead"><span class="ticket__num">${money(m.left)}</span><span class="ticket__word">נשארו</span></p>
      <p class="ticket__sub">${sub}</p>`;
  }

  const spentText = (amount) => (amount ? `הוצאו ${money(amount)}` : 'לא הוצא דבר');
  /* A day from before anything was entered has no verdict. */
  const BEFORE_FIRST = 'לפני התנועה הראשונה';

  function dayLabel(p) {
    const name = `${dates.weekdayLong(p.date)}, ${dates.dayMonth(p.date)}`;
    if (p.isFuture) return `${name}, עוד לא הגיע`;
    if (p.isToday) return `${name}, היום, ${spentText(p.spent)} עד כה`;
    if (p.unjudged) return `${name}, ${p.spent ? spentText(p.spent) : BEFORE_FIRST}`;
    return `${name}, ${spentText(p.spent)}, ${p.onPace ? 'בקצב' : 'חריגה מהקצב'}`;
  }

  function strip(m) {
    const cells = [];
    for (let i = 0; i < m.date.getDay(); i++) cells.push(ui.blank('span'));
    m.pace.forEach((p) => {
      const states = [];
      if (p.isToday) states.push('today');
      else if (p.isPast) states.push(p.onPace ? 'hole' : 'miss');
      cells.push(ui.cell({
        n: p.day, states, label: dayLabel(p), action: 'day',
        data: { day: p.iso, key: `day-${p.iso}` },
        pressed: state.day === p.iso, disabled: p.isFuture,
      }));
    });
    return `${ui.weekHead()}<div class="strip" role="group" aria-label="${esc(dates.monthYear(m.date))}, יום אחר יום">${cells.join('')}</div>`;
  }

  function foot(m) {
    const picked = state.day && m.pace.find((p) => p.iso === state.day);
    if (picked) {
      if (picked.unjudged && !picked.isToday) return `${dates.short(picked.date)}: ${picked.spent ? spentText(picked.spent) : BEFORE_FIRST}.`;
      const verdict = picked.isToday ? 'עד כה' : picked.onPace ? 'בקצב' : 'חריגה מהקצב';
      return `${dates.short(picked.date)}: ${spentText(picked.spent)}, ${verdict}.`;
    }
    if (!m.hasBudget) return 'ימים מקבלים חור או סימון חריגה אחרי שנקבע תקציב.';
    if (!m.daysClosed) return 'יום מקבל חור כשהוא מסתיים בקצב.';
    return `${m.daysOnPace} מתוך ${m.daysClosed} ימים בקצב עד כה.`;
  }

  /* ---------- Add spending or income ---------- */

  function readAdd(fd) {
    return {
      kind: fd.get('kind') === 'in' ? 'in' : 'out',
      amount: String(fd.get('amount') || '').trim(),
      date: String(fd.get('date') || ''),
      label: String(fd.get('label') || '').trim(),
      category: String(fd.get('category') || ''),
    };
  }

  /* A new expense starts in the everyday category used last, or the first everyday one.
     Never in a planned one such as rent, where a quick entry would be filed wrongly. */
  function defaultCategory() {
    const f = DL.store.get().finance;
    const everyday = f.categories.filter((c) => !c.fixed).map((c) => c.id);
    for (let i = f.transactions.length - 1; i >= 0; i--) {
      const t = f.transactions[i];
      if (t.amount > 0 && everyday.includes(t.category)) return t.category;
    }
    return everyday[0] || f.categories[0].id;
  }

  function addForm() {
    const d = state.draft || {};
    const isIn = d.kind === 'in';
    const categories = DL.store.get().finance.categories.map((c) => ({ value: c.id, label: c.name }));
    return `<form class="panel" data-form="add" novalidate>
      ${ui.error(state.error)}
      ${ui.choice({
        legend: 'הוצאה או הכנסה', name: 'kind', value: isIn ? 'in' : 'out', change: 'kind',
        options: [{ value: 'out', label: 'הוצאה' }, { value: 'in', label: 'הכנסה' }],
      })}
      <div class="panel__grid">
        ${ui.field({ bad: bad(), label: 'סכום (₪)', name: 'amount', type: 'number', value: d.amount || '', attrs: 'inputmode="decimal" min="0" step="any" placeholder="0" required' })}
        ${ui.field({ bad: bad(), label: 'תאריך', name: 'date', type: 'date', value: d.date || state.day || todayIso(), attrs: `max="${todayIso()}" required` })}
        ${ui.field({
          bad: bad(), label: isIn ? 'מאיפה הכסף הגיע?' : 'על מה?', name: 'label', value: d.label || '', full: true,
          attrs: `maxlength="60" autocomplete="off" placeholder="${isIn ? 'משכורת' : 'סופר'}" required`,
        })}
        ${isIn ? '' : ui.field({ bad: bad(), label: 'קטגוריה', name: 'category', value: d.category || defaultCategory(), options: categories, full: true })}
      </div>
      <div class="panel__actions">
        <button type="submit" class="btn">${isIn ? 'שמירת הכנסה' : 'שמירת הוצאה'}</button>
        <button type="button" class="btn btn--quiet" data-action="add-close">ביטול</button>
      </div>
    </form>`;
  }

  /* ---------- Money in and out ---------- */

  function inAndOut(m) {
    const all = state.day ? m.recent.filter((t) => t.date === state.day) : m.recent;
    const list = state.showAll || state.day ? all : all.slice(0, SHOWN);
    const picked = state.day ? dates.parse(state.day) : null;
    const title = picked ? dates.short(picked) : 'תנועות';
    const aside = picked
      ? '<button type="button" class="link-btn" data-action="day-clear" data-key="act-day-clear">הצגת כל הימים</button>'
      : `נכנסו ${money(m.income)} · יצאו ${money(m.spent)}`;

    let body;
    if (!list.length) {
      body = `<p class="empty">${picked ? 'אין תנועות ביום הזה.' : 'עוד אין תנועות החודש. אפשר להוסיף את הראשונה מתחת לכרטיס.'}</p>`;
    } else {
      body = `<ul>${list.map((t) => `<li class="row">
        <div class="row__main">
          <p class="row__title">${esc(t.label)}</p>
          <p class="row__meta">${esc(dates.relative(dates.parse(t.date)))} · ${esc(finance.categoryName(t.category))}</p>
        </div>
        <p class="row__value">${t.amount < 0 ? money(-t.amount, { plus: true }) : money(t.amount)}</p>
      </li>`).join('')}</ul>`;
      if (!picked && all.length > SHOWN) {
        body += `<p class="group-label"><button type="button" class="link-btn" data-action="toggle-all" data-key="act-toggle-all">${
          state.showAll ? 'הצגת פחות' : `הצגת כל ${all.length} התנועות`}</button></p>`;
      }
    }
    return ui.section({ title, aside, body, id: 'fin-list' });
  }

  /* ---------- The bank account, as the owner typed it ---------- */

  const signedMoney = (e) => (e.kind === 'in' ? money(e.amount, { plus: true }) : money(-e.amount));
  /* Keeps a row with no button in line with the rows that have one. */
  const NO_BUTTON = '<span class="icon-btn icon-btn--none" aria-hidden="true"></span>';

  /* A phone's number keyboard has no minus key, so the sign is a choice of its own. */
  function balanceForm(a) {
    const d = state.draft || (a.has ? { sign: a.balance < 0 ? 'minus' : 'plus', balance: String(Math.abs(a.balance)) } : { sign: 'plus' });
    return `<form class="panel" data-form="balance" novalidate>
      ${ui.error(state.error)}
      ${ui.choice({
        legend: 'החשבון בפלוס או במינוס', name: 'sign', value: d.sign === 'minus' ? 'minus' : 'plus',
        options: [{ value: 'plus', label: 'בפלוס' }, { value: 'minus', label: 'במינוס' }],
      })}
      ${ui.field({ bad: bad(), label: 'היתרה בחשבון עכשיו (₪)', name: 'balance', type: 'number', value: d.balance || '', hint: 'הסכום כפי שהוא מופיע בבנק, בלי סימן מינוס.', attrs: 'inputmode="decimal" min="0" step="any" placeholder="0" required' })}
      <div class="panel__actions">
        <button type="submit" class="btn">שמירת היתרה</button>
        <button type="button" class="btn btn--quiet" data-action="balance-close">ביטול</button>
      </div>
    </form>`;
  }

  function expectedForm(e) {
    const d = state.draft || (e
      ? { flow: e.kind, expName: e.name, expAmount: String(e.amount), expDate: e.date, sure: e.maybe ? 'maybe' : 'sure' }
      : { flow: 'in', sure: 'sure' });
    const more = [];
    if (e && finance.account().has) {
      more.push(`<button type="button" class="link-btn" data-action="expected-settle" data-key="act-exp-settle">${e.kind === 'in' ? 'הכסף נכנס: לעדכן את היתרה' : 'הכסף ירד: לעדכן את היתרה'}</button>`);
    }
    if (e) more.push('<button type="button" class="link-btn" data-action="expected-remove" data-key="act-exp-remove">הסרה מהרשימה</button>');
    return `<form class="panel" data-form="expected" novalidate>
      ${ui.error(state.error)}
      ${ui.choice({
        legend: 'כסף שייכנס או כסף שיירד', name: 'flow', value: d.flow === 'out' ? 'out' : 'in',
        options: [{ value: 'in', label: 'ייכנס' }, { value: 'out', label: 'יירד' }],
      })}
      <div class="panel__grid">
        ${ui.field({ bad: bad(), label: 'מה זה?', name: 'expName', value: d.expName || '', full: true, attrs: 'maxlength="60" autocomplete="off" placeholder="משכורת" required' })}
        ${ui.field({ bad: bad(), label: 'סכום (₪)', name: 'expAmount', type: 'number', value: d.expAmount || '', attrs: 'inputmode="decimal" min="0" step="any" placeholder="0" required' })}
        ${ui.field({ bad: bad(), label: 'תאריך, אם ידוע', name: 'expDate', type: 'date', value: d.expDate || '' })}
      </div>
      ${ui.choice({
        legend: 'בטוח או לא בטוח', name: 'sure', value: d.sure === 'maybe' ? 'maybe' : 'sure',
        options: [{ value: 'sure', label: 'בטוח' }, { value: 'maybe', label: 'לא בטוח' }],
      })}
      <p class="panel__hint">מה שלא בטוח מופיע ברשימה, ולא נספר בחישוב.</p>
      <div class="panel__actions">
        <button type="submit" class="btn">שמירה</button>
        <button type="button" class="btn btn--quiet" data-action="expected-close">ביטול</button>
      </div>
      ${more.length ? `<p class="panel__links">${more.join('')}</p>` : ''}
    </form>`;
  }

  function expectedMeta(e) {
    const parts = [e.kind === 'in' ? 'ייכנס' : 'יירד', e.date ? dates.short(dates.parse(e.date)) : 'בלי תאריך'];
    if (e.late) parts.push('<strong>התאריך עבר</strong>');
    if (e.maybe) parts.push('לא בטוח, לא נספר');
    return parts.join(' · ');
  }

  function accountSection() {
    const a = finance.account();
    const adding = state.form === 'expected' && !state.expId;
    const balanceOpen = state.form === 'balance';
    if (!a.has && !a.expected.length && !adding && !balanceOpen) {
      return ui.section({
        title: 'מצב החשבון',
        id: 'fin-account',
        body: `<p class="empty">עוד לא הוזנה יתרה. עם היתרה, ועם מה שצפוי להיכנס ולרדת, רואים כאן אם החשבון בדרך לפלוס וכמה חסר.</p>
          <div class="stack-top">${noticeFor('account')}</div>
          <div class="btn-row stack-top">
            <button type="button" class="btn btn--quiet" data-action="balance-open" data-key="act-balance">הזנת היתרה</button>
            <button type="button" class="btn btn--quiet" data-action="expected-open" data-key="act-exp-add">${ui.icon('plus')}הוספת צפוי</button>
          </div>`,
      });
    }

    const counted = a.expected.some((e) => !e.maybe) || a.regular > 0;
    const top = [];
    if (balanceOpen) top.push(`<li class="row-form">${balanceForm(a)}</li>`);
    else if (a.has) {
      top.push(`<li class="row row--actions">
        <div class="row__main">
          <p class="row__title">היתרה בחשבון</p>
          <p class="row__meta">הוזנה ${esc(dates.relative(dates.parse(a.at)))}</p>
        </div>
        <p class="row__value row__value--big">${money(a.balance)}</p>
        <button type="button" class="icon-btn" data-action="balance-open" data-key="act-balance" aria-label="עדכון היתרה">${ui.icon('edit')}</button>
      </li>`);
    }
    if (a.has && counted) {
      let verdict = 'החשבון יהיה בפלוס.';
      if (a.after < 0) verdict = `חסרים ${money(a.short)} כדי להיות בפלוס.`;
      else if (a.after === 0) verdict = 'החשבון יהיה בדיוק על האפס.';
      top.push(`<li class="row row--actions">
        <div class="row__main">
          <p class="row__title">אחרי כל הצפוי</p>
          <p class="row__meta"><strong>${verdict}</strong></p>
        </div>
        <p class="row__value row__value--big">${money(a.after)}</p>
        ${NO_BUTTON}
      </li>`);
    }

    const items = a.expected.map((e) => {
      if (state.form === 'expected' && state.expId === e.id) return `<li class="row-form">${expectedForm(e)}</li>`;
      return `<li class="row row--actions">
        <div class="row__main">
          <p class="row__title">${esc(e.name)}</p>
          <p class="row__meta">${expectedMeta(e)}</p>
        </div>
        <p class="row__value">${signedMoney(e)}</p>
        <button type="button" class="icon-btn" data-action="expected-open" data-id="${e.id}" data-key="exp-edit-${e.id}" aria-label="עריכת ${esc(e.name)}">${ui.icon('edit')}</button>
      </li>`;
    });
    if (a.regular > 0) {
      items.push(`<li class="row row--actions">
        <div class="row__main">
          <p class="row__title">תשלומים קבועים מהחשבון</p>
          <p class="row__meta">חודש אחד · ${DL.plural(a.regularCount, 'תשלום אחד', 'תשלומים')} מהרשימה שלמטה</p>
        </div>
        <p class="row__value">${money(-a.regular)}</p>
        ${NO_BUTTON}
      </li>`);
    }

    const maybeLine = a.has && a.maybeCount
      ? `<p class="section__intro">אם גם מה שלא בטוח יקרה (${money(a.maybe, { plus: true })}), החשבון יעמוד על ${money(a.afterMaybe)}.</p>`
      : '';
    let aside = '';
    /* Below zero now and above it once the expected money moves is not "in plus" yet. */
    if (a.has) aside = a.after < 0 ? `חסרים ${money(a.short)} לפלוס` : (a.balance < 0 ? 'בדרך לפלוס' : 'בפלוס');
    const buttons = adding ? `<div class="stack-top">${expectedForm(null)}</div>` : `<div class="btn-row stack-top">
        ${a.has || balanceOpen ? '' : '<button type="button" class="btn btn--quiet" data-action="balance-open" data-key="act-balance">הזנת היתרה</button>'}
        <button type="button" class="btn btn--quiet" data-action="expected-open" data-key="act-exp-add">${ui.icon('plus')}הוספת צפוי</button>
      </div>`;
    return ui.section({
      title: 'מצב החשבון',
      aside,
      id: 'fin-account',
      body: `${top.length ? `<ul>${top.join('')}</ul>` : ''}
        ${items.length ? `<h3 class="group-label">מה צפוי</h3><ul>${items.join('')}</ul>` : ''}
        ${maybeLine}
        <div class="stack-top">${noticeFor('account')}</div>
        ${buttons}
        <p class="section__intro">החישוב הוא לפי מה שהוזן כאן, לא מהבנק.${a.has ? ' תשלום קבוע שיורד בכרטיס אשראי לא נספר כאן: הוא כבר בתוך חיוב הכרטיס.' : ''}</p>`,
    });
  }

  /* ---------- Budget and categories ---------- */

  const capsTotal = (rows) => rows.reduce((total, r) => {
    const n = num(r.cap);
    return total + (r.cap !== '' && Number.isFinite(n) && n > 0 ? n : 0);
  }, 0);

  /* How the category amounts compare with the monthly budget, as one sentence. */
  function sumText(budget, total) {
    const base = `הקטגוריות מסתכמות ב-${money(total)}`;
    if (!Number.isFinite(budget) || budget <= 0) return `${base}.`;
    const diff = Math.round(budget - total);
    if (diff === 0) return `${base}, בדיוק כמו התקציב.`;
    if (diff > 0) return `${base}. ${money(diff)} מהתקציב עדיין בלי קטגוריה.`;
    return `${base}, ${money(-diff)} יותר מהתקציב.`;
  }

  function whereItWent(m) {
    if (state.form === 'budget') return budgetForm();
    const rows = m.categories.map((c) => {
      let status = `מתוך ${money(c.cap)} שהוקצו`;
      if (c.over) status = `<strong>חריגה של ${money(c.used - c.cap)}</strong> מעל ${money(c.cap)} שהוקצו`;
      else if (!c.cap) status = 'עוד לא הוקצה סכום';
      const pct = Math.round(c.share * 100);
      return `<li class="row">
        <div class="row__main">
          <p class="row__title">${esc(c.name)}</p>
          <p class="row__meta">${status}</p>
        </div>
        <p class="row__value">${money(c.used)}</p>
        <div class="row__wide">${ui.meter(c.share, `${pct}% מההקצאה ל${c.name} נוצלו`)}</div>
      </li>`;
    }).join('');
    /* With no monthly budget there is nothing for the categories to add up to. */
    const diff = m.hasBudget ? Math.round(m.budget - m.capsTotal) : 0;
    let gap = '';
    if (diff > 0) gap = `<p class="section__intro">${money(diff)} מהתקציב עדיין בלי קטגוריה.</p>`;
    else if (diff < 0) gap = `<p class="section__intro">הקטגוריות גבוהות ב-${money(-diff)} מהתקציב החודשי.</p>`;
    return ui.section({
      title: 'לאן הכסף הלך',
      aside: m.hasBudget ? `${money(m.spent)} מתוך ${money(m.budget)}` : `יצאו ${money(m.spent)}`,
      body: `<ul>${rows}</ul>
        ${gap}
        <div class="stack-top">${noticeFor('budget')}</div>
        <p class="stack-top"><button type="button" class="btn btn--quiet btn--wide" data-action="budget-open" data-key="act-budget">${ui.icon('edit')}קטגוריות ותקציב</button></p>`,
    });
  }

  function budgetDraft() {
    if (state.draft) return state.draft;
    const f = DL.store.get().finance;
    /* An amount that was never set shows as an empty field, not as a zero to delete. */
    const rows = f.categories.map((c) => ({ id: c.id, name: c.name, cap: c.cap > 0 ? String(c.cap) : '', fixed: Boolean(c.fixed) }));
    if (!rows.some((r) => r.id === 'other')) rows.push({ id: 'other', name: 'אחר', cap: '', fixed: false });
    return { budget: f.budget > 0 ? String(f.budget) : '', rows };
  }

  function readBudget(fd) {
    const rows = [];
    const count = Number(fd.get('count')) || 0;
    for (let i = 0; i < count; i++) {
      rows.push({
        id: String(fd.get(`id-${i}`) || ''),
        name: String(fd.get(`name-${i}`) || '').trim(),
        cap: String(fd.get(`cap-${i}`) || '').trim(),
        fixed: fd.get(`fixed-${i}`) === 'on',
      });
    }
    return { budget: String(fd.get('budget') || '').trim(), rows };
  }

  function categoryRow(r, i) {
    const isOther = r.id === 'other';
    const label = r.name || `קטגוריה ${i + 1}`;
    const name = isOther
      ? `<p class="cat__name">${esc(r.name)}</p><input type="hidden" name="name-${i}" value="${esc(r.name)}">`
      : ui.field({ bad: bad(), hideLabel: true, label: `שם קטגוריה ${i + 1}`, name: `name-${i}`, value: r.name, attrs: 'maxlength="24" autocomplete="off"' });
    const remove = isOther
      ? '<span></span>'
      : `<button type="button" class="icon-btn" data-action="cat-remove" data-index="${i}" data-key="cat-rm-${i}" aria-label="הסרת ${esc(label)}">${ui.icon('remove')}</button>`;
    const under = isOther
      ? '<p class="panel__hint">כל מה שאין לו קטגוריה נכנס לכאן. אי אפשר להסיר.</p>'
      : `<label class="check">
          <span class="check__box"><input type="checkbox" name="fixed-${i}" data-key="f-fixed-${i}"${r.fixed ? ' checked' : ''}><span class="punch" aria-hidden="true"></span></span>
          <span>לא נספרת בקצב היומי</span>
        </label>`;
    return `<li class="cat">
      <input type="hidden" name="id-${i}" value="${esc(r.id)}">
      <div class="cat__fields">
        ${name}
        ${ui.field({ bad: bad(), hideLabel: true, label: `סכום חודשי ל${label}, בשקלים`, name: `cap-${i}`, type: 'number', value: r.cap, attrs: 'inputmode="decimal" min="0" step="any" placeholder="0" data-input="cap-sum"' })}
        ${remove}
      </div>
      ${under}
      ${bad() === `f-name-${i}` || bad() === `f-cap-${i}` ? ui.error(state.error) : ''}
    </li>`;
  }

  function budgetForm() {
    const d = budgetDraft();
    const room = d.rows.length < MAX_CATEGORIES;
    return ui.section({
      title: 'קטגוריות ותקציב',
      /* A long form: the error sits right under the line it is about, not at the top. */
      body: `<form class="panel stack-top" data-form="budget" novalidate>
        <input type="hidden" name="count" value="${d.rows.length}">
        ${ui.field({ bad: bad(), label: 'תקציב חודשי (₪), אם יש', name: 'budget', type: 'number', value: d.budget, attrs: 'inputmode="decimal" min="0" step="any" placeholder="0" data-input="cap-sum"' })}
        ${bad() === 'f-budget' ? ui.error(state.error) : ''}
        <p class="panel__hint" data-live="cap-sum">${sumText(num(d.budget), capsTotal(d.rows))}</p>
        <div class="cat-head" aria-hidden="true"><span>קטגוריה</span><span>₪ לחודש</span><span></span></div>
        <ul class="cats">${d.rows.map(categoryRow).join('')}</ul>
        ${room
          ? `<p><button type="button" class="btn btn--quiet btn--small" data-action="cat-add" data-key="act-cat-add">${ui.icon('plus')}הוספת קטגוריה</button></p>`
          : `<p class="panel__hint">אפשר עד ${MAX_CATEGORIES} קטגוריות.</p>`}
        <p class="panel__hint">הסימון "לא נספרת בקצב היומי" מתאים להוצאה מתוכננת, כמו מנוי או הלוואה. הוצאות של קטגוריה שהוסרה עוברות ל"אחר".</p>
        <div class="panel__actions">
          <button type="submit" class="btn">שמירה</button>
          <button type="button" class="btn btn--quiet" data-action="budget-close">ביטול</button>
        </div>
      </form>`,
    });
  }

  /* ---------- Savings goal ---------- */

  function goalSection() {
    const g = DL.store.get().finance.goal;
    if (state.form === 'goal') return ui.section({ title: 'יעד חיסכון', body: goalForm(g) });
    if (!g) {
      return ui.section({
        title: 'יעד חיסכון',
        body: `<p class="empty">עוד אין יעד חיסכון.</p>
          <div class="stack-top">${noticeFor('goal')}</div>
          <p class="stack-top"><button type="button" class="btn btn--quiet btn--wide" data-action="goal-open" data-key="act-goal">${ui.icon('plus')}קביעת יעד חיסכון</button></p>`,
      });
    }
    const left = g.target - g.saved;
    const share = g.target ? g.saved / g.target : 0;
    let status = `עוד ${money(left)} עד היעד`;
    if (left === 0) status = 'היעד הושג.';
    else if (left < 0) status = `היעד הושג, ועוד ${money(-left)}.`;
    const tools = state.form === 'aside'
      ? asideForm()
      : `<div class="btn-row stack-top">
          <button type="button" class="btn btn--quiet" data-action="aside-open" data-key="act-aside">${ui.icon('plus')}הוספה לחיסכון</button>
          <button type="button" class="btn btn--quiet" data-action="goal-open" data-key="act-goal">${ui.icon('edit')}עריכת היעד</button>
        </div>`;
    return ui.section({
      title: 'יעד חיסכון',
      aside: `היעד: ${money(g.target)}`,
      body: `<div class="row">
          <div class="row__main">
            <p class="row__title">${esc(g.name)}</p>
            <p class="row__meta">${status}</p>
          </div>
          <p class="row__value row__value--big">${money(g.saved)}</p>
          <div class="row__wide">${ui.meter(share, `${Math.floor(Math.min(1, share) * 100)}% מהדרך ליעד`)}</div>
        </div>
        <div class="stack-top">${noticeFor('goal')}</div>
        ${tools}`,
    });
  }

  function asideForm() {
    const d = state.draft || {};
    return `<form class="panel stack-top" data-form="aside" novalidate>
      ${ui.error(state.error)}
      ${ui.field({ bad: bad(), label: 'סכום להוספה לחיסכון (₪)', name: 'aside', type: 'number', value: d.aside || '', hint: 'החיסכון נספר בנפרד מהתקציב החודשי.', attrs: 'inputmode="decimal" min="0" step="any" placeholder="0" required' })}
      <div class="panel__actions">
        <button type="submit" class="btn">הוספה לחיסכון</button>
        <button type="button" class="btn btn--quiet" data-action="aside-close">ביטול</button>
      </div>
    </form>`;
  }

  function goalForm(g) {
    const d = state.draft || (g ? { goalName: g.name, goalTarget: String(g.target), goalSaved: String(g.saved) } : {});
    return `<form class="panel stack-top" data-form="goal" novalidate>
      ${ui.error(state.error)}
      <div class="panel__grid">
        ${ui.field({ bad: bad(), label: 'על מה החיסכון?', name: 'goalName', value: d.goalName || '', full: true, attrs: 'maxlength="40" autocomplete="off" placeholder="קרן חירום" required' })}
        ${ui.field({ bad: bad(), label: 'סכום היעד (₪)', name: 'goalTarget', type: 'number', value: d.goalTarget || '', attrs: 'inputmode="decimal" min="0" step="any" placeholder="0" required' })}
        ${ui.field({ bad: bad(), label: 'נחסך עד כה (₪)', name: 'goalSaved', type: 'number', value: d.goalSaved || '', attrs: 'inputmode="decimal" min="0" step="any" placeholder="0"' })}
      </div>
      <div class="panel__actions">
        <button type="submit" class="btn">שמירת היעד</button>
        <button type="button" class="btn btn--quiet" data-action="goal-close">ביטול</button>
      </div>
      ${g ? '<p class="panel__links"><button type="button" class="link-btn" data-action="goal-remove" data-key="act-goal-remove">הסרת היעד</button></p>' : ''}
    </form>`;
  }

  /* ---------- Regular payments ("bills" in the code) ---------- */

  function billForm(b) {
    const d = state.draft || (b ? { billName: b.name, billAmount: String(b.amount), billDay: b.day ? String(b.day) : '', billFrom: b.card ? 'card' : 'account' } : {});
    return `<form class="panel" data-form="bill" novalidate>
      ${ui.error(state.error)}
      <div class="panel__grid">
        ${ui.field({ bad: bad(), label: 'שם התשלום', name: 'billName', value: d.billName || '', full: true, attrs: 'maxlength="40" autocomplete="off" placeholder="אינטרנט" required' })}
        ${ui.field({ bad: bad(), label: 'סכום (₪)', name: 'billAmount', type: 'number', value: d.billAmount || '', attrs: 'inputmode="decimal" min="0" step="any" placeholder="0" required' })}
        ${ui.field({ bad: bad(), label: 'יום בחודש, אם קבוע', name: 'billDay', type: 'number', value: d.billDay || '', attrs: 'inputmode="numeric" min="1" max="31" step="1" placeholder="1"' })}
      </div>
      ${ui.choice({
        legend: 'מאיפה התשלום יורד', name: 'billFrom', value: d.billFrom === 'card' ? 'card' : 'account',
        options: [{ value: 'account', label: 'יורד מהחשבון' }, { value: 'card', label: 'בכרטיס אשראי' }],
      })}
      <p class="panel__hint">תשלום בכרטיס אשראי כבר כלול בחיוב הכרטיס, ולכן לא נספר שוב במצב החשבון. בחודש קצר יותר, תשלום של סוף החודש נופל על היום האחרון.</p>
      <div class="panel__actions">
        <button type="submit" class="btn">שמירת התשלום</button>
        <button type="button" class="btn btn--quiet" data-action="bill-close">ביטול</button>
      </div>
      ${b ? '<p class="panel__links"><button type="button" class="link-btn" data-action="bill-remove" data-key="act-bill-remove">הסרת התשלום</button></p>' : ''}
    </form>`;
  }

  function billsSection() {
    const list = finance.upcomingBills(31);
    const adding = state.form === 'bill' && !state.billId;
    const total = list.reduce((sum, b) => sum + b.amount, 0);
    const rows = list.map((b) => {
      if (state.form === 'bill' && state.billId === b.id) return `<li class="row-form">${billForm(b)}</li>`;
      return `<li class="row row--actions">
        <div class="row__main">
          <p class="row__title">${esc(b.name)}</p>
          <p class="row__meta">${b.due ? `${esc(dates.short(b.due))} · ${ui.inDays(b.inDays)}` : 'כל חודש'}${b.card ? ' · בכרטיס אשראי' : ''}</p>
        </div>
        <p class="row__value">${money(b.amount)}</p>
        <button type="button" class="icon-btn" data-action="bill-open" data-id="${b.id}" data-key="bill-edit-${b.id}" aria-label="עריכת ${esc(b.name)}">${ui.icon('edit')}</button>
      </li>`;
    }).join('');
    const body = `${list.length ? `<ul>${rows}</ul>` : '<p class="empty">עוד אין תשלומים קבועים. אפשר להוסיף את אלה שחוזרים בכל חודש.</p>'}
      <div class="stack-top">${noticeFor('bills')}</div>
      ${adding
        ? `<div class="stack-top">${billForm(null)}</div>`
        : `<p class="stack-top"><button type="button" class="btn btn--quiet btn--wide" data-action="bill-open" data-key="act-bill-add">${ui.icon('plus')}הוספת תשלום קבוע</button></p>`}`;
    return ui.section({ title: 'תשלומים קבועים', aside: list.length ? `${money(total)} בחודש` : '', body, id: 'fin-bills' });
  }

  /* ---------- Page ---------- */

  function render() {
    const m = finance.month();
    return `<div class="page">
      <div class="page__card">
        <section class="ticket" aria-labelledby="fin-lead">
          ${lead(m)}
          <div class="ticket__perf" aria-hidden="true"></div>
          ${strip(m)}
          <p class="ticket__foot" aria-live="polite">${esc(foot(m))}</p>
          ${ui.legend([{ state: 'hole', text: 'בקצב' }, { state: 'miss', text: 'חריגה מהקצב' }, { state: 'today', text: 'היום' }])}
        </section>
        ${noticeFor('add')}
        ${state.form === 'add' ? addForm() : `<button type="button" class="btn btn--wide" data-action="add-open" data-key="act-add">${ui.icon('plus')}הוספת הוצאה או הכנסה</button>`}
      </div>
      <div class="page__lists">
        ${accountSection()}
        ${inAndOut(m)}
        ${whereItWent(m)}
        ${goalSection()}
        ${billsSection()}
        ${ui.dataNote()}
      </div>
    </div>`;
  }

  const billById = (idValue) => DL.store.get().finance.bills.find((b) => b.id === idValue) || null;
  /* A copy of the account as it is, for taking a change back. */
  const accountNow = () => {
    const a = DL.store.get().finance.account;
    return { balance: a.balance, at: a.at, expected: a.expected.map((e) => ({ ...e })) };
  };

  const actions = {
    day({ data }) {
      state.day = state.day === data.day ? null : data.day;
      DL.app.render();
    },
    'day-clear'() {
      const was = state.day;
      state.day = null;
      DL.app.focus(`day-${was}`);
      DL.app.render();
    },
    'toggle-all'() {
      state.showAll = !state.showAll;
      DL.app.render();
    },

    'add-open'() { open('add', 'f-amount'); },
    'add-close'() {
      close('act-add');
      DL.app.render();
    },
    /* Spending or income: redraw the form for that kind, keeping what was typed. */
    kind({ el }) {
      const next = readAdd(new FormData(el.form));
      if (!next.category) next.category = (state.draft && state.draft.category) || '';
      state.draft = next;
      state.error = '';
      DL.app.render();
    },
    'undo-add'() {
      const idValue = state.notice && state.notice.id;
      state.notice = null;
      DL.app.focus('act-add');
      if (idValue) finance.remove(idValue);
      else DL.app.render();
    },

    'budget-open'() { open('budget', 'f-budget'); },
    'budget-close'() {
      close('act-budget');
      DL.app.render();
    },
    'cat-add'({ el }) {
      const d = readBudget(new FormData(el.form));
      const other = d.rows.findIndex((r) => r.id === 'other');
      const at = other < 0 ? d.rows.length : other;
      d.rows.splice(at, 0, { id: '', name: '', cap: '', fixed: false });
      state.draft = d;
      state.error = '';
      DL.app.focus(`f-name-${at}`);
      DL.app.render();
    },
    'cat-remove'({ el, data }) {
      const d = readBudget(new FormData(el.form));
      const at = Number(data.index);
      d.rows.splice(at, 1);
      state.draft = d;
      state.error = '';
      DL.app.focus(d.rows[at] && d.rows[at].id !== 'other' ? `cat-rm-${at}` : 'act-cat-add');
      DL.app.render();
    },
    /* Keep the total line true while amounts are typed, without redrawing the form. */
    'cap-sum'({ el }) {
      const d = readBudget(new FormData(el.form));
      const line = el.form.querySelector('[data-live="cap-sum"]');
      if (line) line.textContent = sumText(num(d.budget), capsTotal(d.rows));
    },

    'aside-open'() { open('aside', 'f-aside'); },
    'aside-close'() {
      close('act-aside');
      DL.app.render();
    },
    'undo-aside'() {
      const amount = state.notice && state.notice.amount;
      state.notice = null;
      DL.app.focus('act-aside');
      if (amount) finance.addToGoal(-amount);
      else DL.app.render();
    },
    'goal-open'() { open('goal', 'f-goalName'); },
    'goal-close'() {
      close('act-goal');
      DL.app.render();
    },
    'goal-remove'() {
      const g = DL.store.get().finance.goal;
      if (!g) return;
      close();
      state.notice = { area: 'goal', text: `היעד "${g.name}" הוסר.`, undo: 'undo-goal-remove', undoLabel: 'שחזור', goal: { ...g } };
      DL.app.focus('act-undo');
      finance.setGoal(null);
    },
    'undo-goal-remove'() {
      const goal = state.notice && state.notice.goal;
      state.notice = null;
      DL.app.focus('act-goal');
      if (goal) finance.setGoal(goal);
      else DL.app.render();
    },

    'balance-open'() { open('balance', 'f-balance'); },
    'balance-close'() {
      close('act-balance');
      DL.app.render();
    },
    'expected-open'({ data }) { open('expected', 'f-expName', null, data.id); },
    'expected-close'() {
      close(state.expId ? `exp-edit-${state.expId}` : 'act-exp-add');
      DL.app.render();
    },
    'expected-remove'() {
      const e = finance.expectedById(state.expId);
      if (!e) return;
      const before = accountNow();
      close();
      state.notice = { area: 'account', text: `"${e.name}" הוסר מהצפוי.`, undo: 'undo-account', undoLabel: 'שחזור', before, back: `exp-edit-${e.id}` };
      DL.app.focus('act-undo');
      finance.removeExpected(e.id);
    },
    /* It happened: the balance moves by the amount, and the line leaves the list. */
    'expected-settle'() {
      const e = finance.expectedById(state.expId);
      if (!e) return;
      const before = accountNow();
      close();
      if (before.balance === null) {
        DL.app.render();
        return;
      }
      state.notice = {
        area: 'account', undo: 'undo-account', undoLabel: 'שחזור', before, back: `exp-edit-${e.id}`,
        text: `${e.kind === 'in' ? 'נכנס' : 'ירד'}: ${e.name}. היתרה עכשיו ${money(before.balance + (e.kind === 'in' ? e.amount : -e.amount))}.`,
      };
      DL.app.focus('act-undo');
      finance.settleExpected(e.id);
    },
    /* Takes back the last change to the account: a new balance, a removal, or a line that was marked as happened. */
    'undo-account'() {
      const n = state.notice;
      state.notice = null;
      if (!n || !n.before) {
        DL.app.render();
        return;
      }
      DL.app.focus(n.back || 'act-balance');
      finance.restoreAccount(n.before);
    },
    'undo-expected-add'() {
      const idValue = state.notice && state.notice.id;
      state.notice = null;
      DL.app.focus('act-exp-add');
      if (idValue) finance.removeExpected(idValue);
      else DL.app.render();
    },

    'bill-open'({ data }) { open('bill', 'f-billName', data.id); },
    'bill-close'() {
      close(state.billId ? `bill-edit-${state.billId}` : 'act-bill-add');
      DL.app.render();
    },
    'bill-remove'() {
      const b = billById(state.billId);
      if (!b) return;
      close();
      state.notice = { area: 'bills', text: `התשלום "${b.name}" הוסר.`, undo: 'undo-bill-remove', undoLabel: 'שחזור', bill: { ...b } };
      DL.app.focus('act-undo');
      finance.removeBill(b.id);
    },
    'undo-bill-remove'() {
      const bill = state.notice && state.notice.bill;
      state.notice = null;
      if (!bill) {
        DL.app.render();
        return;
      }
      DL.app.focus(`bill-edit-${bill.id}`);
      finance.saveBill(bill);
    },
  };

  const forms = {
    add(fd) {
      const draft = readAdd(fd);
      const amount = num(draft.amount);
      const isIn = draft.kind === 'in';
      if (!draft.amount || !Number.isFinite(amount) || amount <= 0) return fail('יש להזין סכום גדול מ-0.', 'f-amount', draft);
      if (!draft.date || draft.date > todayIso()) return fail('יש לבחור את היום או תאריך מוקדם יותר.', 'f-date', draft);
      if (!draft.label) return fail(isIn ? 'יש לכתוב מאיפה הכסף הגיע.' : 'יש לכתוב על מה הכסף הוצא.', 'f-label', draft);
      close('act-add');
      const newId = finance.add({
        date: draft.date, label: draft.label,
        category: isIn ? 'income' : draft.category || 'other',
        amount: isIn ? -amount : amount,
      });
      state.notice = {
        area: 'add', undo: 'undo-add', id: newId,
        text: `${isIn ? 'נוספה הכנסה' : 'נוספה הוצאה'}: ${draft.label}, ${money(amount)}.`,
      };
      DL.app.render();
      return undefined;
    },

    budget(fd) {
      const draft = readBudget(fd);
      /* The budget is optional: the categories can be arranged without one. */
      const budget = draft.budget === '' ? 0 : num(draft.budget);
      if (!Number.isFinite(budget) || budget < 0) return fail('התקציב החודשי צריך להיות 0 ומעלה, או ריק.', 'f-budget', draft);
      for (let i = 0; i < draft.rows.length; i++) {
        const r = draft.rows[i];
        /* An empty amount means none was set aside. */
        const cap = r.cap === '' ? 0 : num(r.cap);
        if (!r.name) return fail('יש לתת שם לכל קטגוריה, או להסיר את השורה הריקה.', `f-name-${i}`, draft);
        if (!Number.isFinite(cap) || cap < 0) return fail(`הסכום של ${r.name} צריך להיות 0 ומעלה, או ריק.`, `f-cap-${i}`, draft);
      }
      const categories = draft.rows.map((r) => ({
        id: r.id || DL.store.id('cat'), name: r.name, cap: r.cap === '' ? 0 : num(r.cap), fixed: r.id === 'other' ? false : r.fixed,
      }));
      close('act-budget');
      state.notice = { area: 'budget', text: budget > 0 ? 'התקציב והקטגוריות נשמרו.' : 'הקטגוריות נשמרו.' };
      finance.saveBudget({ budget, categories });
      return undefined;
    },

    aside(fd) {
      const draft = { aside: String(fd.get('aside') || '').trim() };
      const amount = num(draft.aside);
      const g = DL.store.get().finance.goal;
      if (!draft.aside || !Number.isFinite(amount) || amount <= 0) return fail('יש להזין סכום גדול מ-0.', 'f-aside', draft);
      close('act-aside');
      state.notice = { area: 'goal', text: `נוספו ${money(amount)} ליעד "${g ? g.name : ''}".`, undo: 'undo-aside', amount };
      finance.addToGoal(amount);
      return undefined;
    },

    goal(fd) {
      const draft = {
        goalName: String(fd.get('goalName') || '').trim(),
        goalTarget: String(fd.get('goalTarget') || '').trim(),
        goalSaved: String(fd.get('goalSaved') || '').trim(),
      };
      const target = num(draft.goalTarget);
      const saved = draft.goalSaved === '' ? 0 : num(draft.goalSaved);
      if (!draft.goalName) return fail('יש לכתוב על מה החיסכון.', 'f-goalName', draft);
      if (!draft.goalTarget || !Number.isFinite(target) || target <= 0) return fail('יש להזין סכום יעד גדול מ-0.', 'f-goalTarget', draft);
      if (!Number.isFinite(saved) || saved < 0) return fail('הסכום שנחסך צריך להיות 0 ומעלה.', 'f-goalSaved', draft);
      close('act-goal');
      finance.setGoal({ name: draft.goalName, target, saved });
      return undefined;
    },

    bill(fd) {
      const draft = {
        billName: String(fd.get('billName') || '').trim(),
        billAmount: String(fd.get('billAmount') || '').trim(),
        billDay: String(fd.get('billDay') || '').trim(),
        billFrom: fd.get('billFrom') === 'card' ? 'card' : 'account',
      };
      const amount = num(draft.billAmount);
      /* The day can be left empty: a payment with no fixed day. */
      const day = draft.billDay === '' ? 0 : Number(draft.billDay);
      if (!draft.billName) return fail('יש לתת שם לתשלום.', 'f-billName', draft);
      if (!draft.billAmount || !Number.isFinite(amount) || amount <= 0) return fail('יש להזין סכום גדול מ-0.', 'f-billAmount', draft);
      if (draft.billDay !== '' && (!Number.isInteger(day) || day < 1 || day > 31)) return fail('יש לבחור יום בין 1 ל-31, או להשאיר ריק.', 'f-billDay', draft);
      const existing = state.billId;
      const idValue = existing || DL.store.id('bill');
      close(`bill-edit-${idValue}`);
      finance.saveBill({ id: idValue, name: draft.billName, amount, day, card: draft.billFrom === 'card' });
      return undefined;
    },

    balance(fd) {
      const draft = { sign: fd.get('sign') === 'minus' ? 'minus' : 'plus', balance: String(fd.get('balance') || '').trim() };
      const amount = num(draft.balance);
      if (!draft.balance || !Number.isFinite(amount) || amount < 0) return fail('יש להזין את היתרה כמספר, בלי סימן מינוס.', 'f-balance', draft);
      const before = accountNow();
      const next = draft.sign === 'minus' && amount > 0 ? -amount : amount;
      close('act-balance');
      state.notice = {
        area: 'account', text: `היתרה עודכנה: ${money(next)}.`,
        ...(before.balance === null ? {} : { undo: 'undo-account', undoLabel: 'שחזור', before, back: 'act-balance' }),
      };
      finance.setBalance(next);
      return undefined;
    },

    expected(fd) {
      const draft = {
        flow: fd.get('flow') === 'out' ? 'out' : 'in',
        expName: String(fd.get('expName') || '').trim(),
        expAmount: String(fd.get('expAmount') || '').trim(),
        expDate: String(fd.get('expDate') || ''),
        sure: fd.get('sure') === 'maybe' ? 'maybe' : 'sure',
      };
      const amount = num(draft.expAmount);
      if (!draft.expName) return fail('יש לכתוב מה זה.', 'f-expName', draft);
      if (!draft.expAmount || !Number.isFinite(amount) || amount <= 0) return fail('יש להזין סכום גדול מ-0.', 'f-expAmount', draft);
      if (draft.expDate && !/^\d{4}-\d{2}-\d{2}$/.test(draft.expDate)) return fail('התאריך לא נקרא. אפשר לבחור אותו שוב, או להשאיר ריק.', 'f-expDate', draft);
      const existing = state.expId;
      const idValue = existing || DL.store.id('exp');
      close(`exp-edit-${idValue}`);
      if (!existing) {
        state.notice = {
          area: 'account', undo: 'undo-expected-add', id: idValue,
          text: `נוסף לצפוי: ${draft.expName}, ${draft.flow === 'in' ? money(amount, { plus: true }) : money(-amount)}.`,
        };
      }
      finance.saveExpected({ id: idValue, name: draft.expName, amount, kind: draft.flow, date: draft.expDate, maybe: draft.sure === 'maybe' });
      return undefined;
    },
  };

  DL.pages = DL.pages || {};
  DL.pages.finance = {
    title: 'כספים',
    render,
    actions,
    forms,
    enter() {
      state.form = null;
      state.billId = null;
      state.expId = null;
      state.error = '';
      state.draft = null;
      state.notice = null;
      state.day = null;
    },
  };
})(window.DL = window.DL || {});
