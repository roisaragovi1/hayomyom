/* Date and money helpers, in Hebrew. Weeks start on Sunday. */
(function (DL) {
  'use strict';

  const LOCALE = 'he-IL';
  const pad = (n) => String(n).padStart(2, '0');
  const f = (opts) => new Intl.DateTimeFormat(LOCALE, opts);

  const fmtWeekday = f({ weekday: 'short' });
  const fmtWeekdayLong = f({ weekday: 'long' });
  const fmtDayMonth = f({ day: 'numeric', month: 'long' });
  const fmtMonth = f({ month: 'long' });
  const fmtMonthYear = f({ month: 'long', year: 'numeric' });
  const fmtFull = f({ weekday: 'long', day: 'numeric', month: 'long' });
  const fmtTime = f({ hour: '2-digit', minute: '2-digit', hour12: false });

  const dates = {
    WEEKDAYS: ['א׳', 'ב׳', 'ג׳', 'ד׳', 'ה׳', 'ו׳', 'ש׳'],

    now: () => new Date(),

    today() {
      const t = new Date();
      t.setHours(0, 0, 0, 0);
      return t;
    },

    iso(date) {
      return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
    },

    parse(iso) {
      const [y, m, d] = String(iso).slice(0, 10).split('-').map(Number);
      return new Date(y, m - 1, d);
    },

    addDays(date, n) {
      const r = new Date(date.getFullYear(), date.getMonth(), date.getDate());
      r.setDate(r.getDate() + n);
      return r;
    },

    addMonths(date, n) {
      return new Date(date.getFullYear(), date.getMonth() + n, 1);
    },

    daysInMonth(year, month) {
      return new Date(year, month + 1, 0).getDate();
    },

    /* Whole calendar days from a to b (b later gives a positive number). */
    diffDays(a, b) {
      const ua = Date.UTC(a.getFullYear(), a.getMonth(), a.getDate());
      const ub = Date.UTC(b.getFullYear(), b.getMonth(), b.getDate());
      return Math.round((ub - ua) / 86400000);
    },

    sameDay(a, b) {
      return dates.iso(a) === dates.iso(b);
    },

    startOfWeek(date) {
      return dates.addDays(date, -date.getDay());
    },

    weekOf(date) {
      const start = dates.startOfWeek(date);
      return Array.from({ length: 7 }, (_, i) => dates.addDays(start, i));
    },

    /* Weeks of a month as rows of 7 cells; cells outside the month are null. */
    monthMatrix(year, month) {
      const first = new Date(year, month, 1);
      const total = dates.daysInMonth(year, month);
      const cells = [];
      for (let i = 0; i < first.getDay(); i++) cells.push(null);
      for (let d = 1; d <= total; d++) cells.push(new Date(year, month, d));
      while (cells.length % 7) cells.push(null);
      const weeks = [];
      for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
      return weeks;
    },

    weekday: (d) => fmtWeekday.format(d),
    weekdayLong: (d) => fmtWeekdayLong.format(d),
    dayMonth: (d) => fmtDayMonth.format(d),
    month: (d) => fmtMonth.format(d),
    monthYear: (d) => fmtMonthYear.format(d),
    full: (d) => fmtFull.format(d),
    /* "יום ג׳, 29 בדצמבר" */
    short: (d) => `${fmtWeekday.format(d)}, ${fmtDayMonth.format(d)}`,
    time: (d) => fmtTime.format(d),

    /* "היום", "מחר", "אתמול", otherwise "יום ג׳, 29 בדצמבר". */
    relative(date) {
      const diff = dates.diffDays(dates.today(), date);
      if (diff === 0) return 'היום';
      if (diff === 1) return 'מחר';
      if (diff === -1) return 'אתמול';
      return dates.short(date);
    },
  };

  /* Keeps a left-to-right piece (an amount, "4 × 8") in its own order inside Hebrew text. */
  const ltr = (text) => `\u2066${text}\u2069`;

  /* ₪1,840 · minus sign for negatives. */
  function money(amount, opts) {
    const n = Math.round(Math.abs(amount));
    const sign = amount < 0 ? '\u2212' : opts && opts.plus && amount > 0 ? '+' : '';
    return ltr(`${sign}\u20AA${n.toLocaleString('en-US')}`);
  }

  /* plural(1, 'משימה אחת', 'משימות') gives "משימה אחת"; with 3 it gives "3 משימות". */
  function plural(n, one, many) {
    return n === 1 ? one : `${n} ${many}`;
  }

  function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, (c) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    })[c]);
  }

  DL.dates = dates;
  DL.money = money;
  /* "2 משימות, אימון אחד ו-3 פרקים": commas, and "ו" before the last part
     (with a hyphen when that part starts with a digit). */
  function join(parts) {
    if (parts.length < 2) return parts.join('');
    const last = parts[parts.length - 1];
    const glue = /^\d/.test(last) ? 'ו-' : 'ו';
    return `${parts.slice(0, -1).join(', ')} ${glue}${last}`;
  }

  DL.plural = plural;
  DL.join = join;
  DL.ltr = ltr;
  DL.esc = escapeHtml;
})(window.DL = window.DL || {});
