// Reads the Student Mess Selection data exactly as ERP serves it (getAllConfigs.htm / getStudentHistory.htm).
// Pure functions: no Chrome APIs, so they can be unit tested.

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "26-11-2026" -> local Date at 00:00 (null if unreadable). */
export function parseDmy(s) {
  const m = String(s || '').match(/^\s*(\d{1,2})-(\d{1,2})-(\d{4})/);
  if (!m) return null;
  const d = new Date(+m[3], +m[2] - 1, +m[1]);
  return d.getDate() === +m[1] ? d : null;
}

export function monthLabel(month, year) {
  const i = Number(month) - 1;
  return (MONTHS[i] || `Month ${month}`) + ' ' + year;
}

/** Short date for messages: "26 Dec". */
export function shortDmy(s) {
  const d = parseDmy(s);
  return d ? `${d.getDate()} ${MONTHS[d.getMonth()]}` : String(s || '');
}

export function isNoMess(v) {
  return !!v && (String(v.mess_id) === '0' || /^\s*no\s*mess\s*$/i.test(v.mess_name || ''));
}

function dayOf(now) {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate());
}

const monthIndex = (r) => Number(r.year) * 12 + Number(r.month);

/** The next window ERP has already announced (start date after today), if any. */
export function upcomingWindow(all, now = new Date()) {
  const today = dayOf(now);
  const next = (Array.isArray(all) ? all : [])
    .map((r) => ({ r, s: parseDmy(r.start_date) }))
    .filter((x) => x.s && x.s > today)
    .sort((a, b) => a.s - b.s)[0];
  return next ? { month: Number(next.r.month), year: Number(next.r.year), start: next.r.start_date, end: next.r.end_date } : null;
}

/** Day of month the recent windows opened on (e.g. [26, 26, 25]): a hint for when the next one opens. */
export function pastStartDays(all) {
  return (Array.isArray(all) ? all : [])
    .slice()
    .sort((a, b) => monthIndex(b) - monthIndex(a))
    .map((r) => parseDmy(r.start_date))
    .filter(Boolean)
    .slice(0, 4)
    .map((d) => d.getDate());
}

/**
 * Decide what the mess page means for us right now.
 * verdict: AVAILABLE | NOT_AVAILABLE | FULL | ALREADY | RESTRICTED | NO_OPTION
 */
export function messVerdict(data, now = new Date()) {
  const today = dayOf(now);
  const active = Array.isArray(data && data.active) ? data.active : [];
  const radar = upcomingWindow(data && data.all, now);
  if (!active.length) {
    const soon = radar ? ` The ${monthLabel(radar.month, radar.year)} window is announced: ${shortDmy(radar.start)} to ${shortDmy(radar.end)}.` : '';
    return { verdict: 'NOT_AVAILABLE', reason: 'ERP has no open mess selection window right now.' + soon, radar };
  }
  // Windows that include today; the nearest month first (that is the one being chosen now).
  const inWin = active.filter((r) => {
    const s = parseDmy(r.start_date);
    const e = parseDmy(r.end_date);
    return s && e && today >= s && today <= e;
  });
  const row = (inWin.length ? inWin : active).slice().sort((a, b) => monthIndex(a) - monthIndex(b))[0];
  const label = monthLabel(row.month, row.year);
  const nm = (row.vendors || []).find(isNoMess) || null;
  const cap = nm ? Number(nm.upper_cap) || 0 : 0;
  const used = nm ? Number(nm.registeredCount) || 0 : 0;
  const seats = nm && cap > 0 ? { used, cap, left: Math.max(0, cap - used) } : null;
  const sel = row.current_selection || null;
  const base = {
    radar,
    window: { month: Number(row.month), year: Number(row.year), label, start: row.start_date, end: row.end_date },
    seats,
    current: sel ? { id: Number(sel.mess_id), name: sel.mess_name } : null,
    noMessOffered: !!nm,
    otherWindows: active.length - 1,
  };
  if (!inWin.length) return { ...base, verdict: 'NOT_AVAILABLE', reason: `The ${label} window runs ${shortDmy(row.start_date)} to ${shortDmy(row.end_date)}; today is outside it.` };
  if (row.is_vacation_restricted) return { ...base, verdict: 'RESTRICTED', reason: `ERP does not allow a mess change for ${label} (vacation month for your roll number).` };
  if (sel && isNoMess(sel)) return { ...base, verdict: 'ALREADY', reason: `No Mess is already your choice for ${label}.` };
  if (!nm) return { ...base, verdict: 'NO_OPTION', reason: `The ${label} window is open (till ${shortDmy(row.end_date)}) but has no No Mess option.` };
  if (nm.isFull && cap > 0) return { ...base, verdict: 'FULL', reason: `No Mess for ${label} is full (${used} of ${cap} seats taken).` };
  return {
    ...base,
    verdict: 'AVAILABLE',
    reason: `No Mess for ${label} is open till ${shortDmy(row.end_date)}` + (seats ? `, ${seats.left} of ${seats.cap} seats left.` : '.'),
  };
}

/** After submitting: is No Mess now the saved choice for that month? */
export function confirmNoMess(data, month, year) {
  const rows = [...(Array.isArray(data && data.active) ? data.active : []), ...(Array.isArray(data && data.all) ? data.all : [])];
  const row = rows.find((r) => Number(r.month) === Number(month) && Number(r.year) === Number(year));
  return !!(row && row.current_selection && isNoMess(row.current_selection));
}

/** Compact mess history for display (no roll number / name stored). */
export function slimHistory(history) {
  return (Array.isArray(history) ? history : []).slice(0, 12).map((h) => ({
    month: Number(h.month),
    year: Number(h.year),
    mess: String(h.mess_name || ''),
    messId: Number(h.mess_id),
    date: String(h.selection_date || ''),
    remarks: String(h.remarks || ''),
  }));
}
