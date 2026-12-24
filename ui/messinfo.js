// Shared by the popup and Settings: what the last ERP read says about the mess window.
import { ym, nextCheck, inCheckWindow, RUSH_FROM_HOUR } from '../lib/util.js';
import { parseDmy, monthLabel, shortDmy } from '../lib/mess.js';

export const SHORT = {
  AVAILABLE: 'Portal OPEN',
  NOT_AVAILABLE: 'Not open',
  FULL: 'Seats full',
  ALREADY: 'Already set',
  RESTRICTED: 'Locked',
  NO_OPTION: 'No option',
  UNKNOWN: 'Unclear',
  ERROR: 'Failed',
  STOPPED: 'Stopped',
  LOGGED_IN: 'Logged in',
  OPENED: 'Shortcut',
};

/** Colour class for a history dot. */
export function dotClass(h) {
  if (h.verdict === 'STOPPED') return 'unk';
  if (!h.ok) return 'err';
  if (h.verdict === 'AVAILABLE' || h.verdict === 'ALREADY' || (h.selection && h.selection.status === 'DONE')) return 'open';
  if (['UNKNOWN', 'FULL', 'NO_OPTION', 'RESTRICTED'].includes(h.verdict)) return 'unk';
  return 'ok';
}

/** "Next check" text, aware of rush mode. */
export function nextCheckText(cfg, st, fmt, now = new Date()) {
  if (!cfg.schedule.enabled) return 'Off';
  if (st.credError) return 'Paused';
  const m = ym(now);
  if (st.noMessDone && st.noMessDone.month === m) return 'Done this month';
  const mess = st.mess && st.mess.month === m ? st.mess : null;
  const stuck = mess && (mess.verdict === 'FULL' || mess.verdict === 'NO_OPTION');
  const opens = st.mess && st.mess.radar ? parseDmy(st.mess.radar.start) : null;
  const rush = Number(cfg.schedule.rush) || 0;
  if (rush && !stuck && inCheckWindow(now, cfg.schedule.startDay) && !(opens && opens > now)) {
    return now.getHours() >= RUSH_FROM_HOUR ? `Rush · every ${rush} min` : `Rush from 0${RUSH_FROM_HOUR}:00`;
  }
  const n = nextCheck(now, cfg.schedule, st.lastSlotDone);
  return n.due ? 'Due now' : n.at ? fmt(n.at) : '-';
}

/** {title, sub, seats} describing the mess window for display, or null before the first read. */
export function messSummary(st) {
  const m = st.mess;
  if (!m) return null;
  const w = m.window;
  const r = m.radar;
  let title;
  if (m.verdict === 'AVAILABLE') title = `OPEN for ${w.label} till ${shortDmy(w.end)}`;
  else if (m.verdict === 'ALREADY') title = `No Mess set for ${w.label}`;
  else if (m.verdict === 'FULL') title = `${w.label}: No Mess full`;
  else if (m.verdict === 'RESTRICTED') title = `${w.label}: locked (vacation)`;
  else if (m.verdict === 'NO_OPTION') title = `${w.label}: no No Mess option`;
  else if (r) title = `${monthLabel(r.month, r.year)} window: ${shortDmy(r.start)} to ${shortDmy(r.end)}`;
  else title = 'No window open yet';
  const parts = [];
  if (m.verdict === 'NOT_AVAILABLE' && !r && m.startDays && m.startDays.length) {
    parts.push(`Recent windows opened on the ${[...new Set(m.startDays)].map(ord).join(', ')}`);
  }
  const cur = (m.history || []).find((h) => h.messId > 0);
  if (cur) parts.push(`Your mess: ${cur.mess} (${monthLabel(cur.month, cur.year)})`);
  return { title, sub: parts.join(' · '), seats: m.seats || null, at: m.at };
}

export function ord(n) {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}
