export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function lastDayOfMonth(d) {
  return new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
}

/** Local-date key, e.g. 2026-12-24 */
export function ymd(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** True if `d` is between startDay and the last day of its month (inclusive). */
export function inCheckWindow(d, startDay) {
  const last = lastDayOfMonth(d);
  const start = Math.min(Math.max(1, Number(startDay) || 24), last);
  return d.getDate() >= start && d.getDate() <= last;
}

/** Hours of the day at which checks run, e.g. start 9, 3 per day -> [9, 13, 17]. */
export function slotHours(startHour, timesPerDay) {
  const start = Math.min(23, Math.max(0, Number(startHour) || 0));
  const n = Math.min(4, Math.max(1, Number(timesPerDay) || 1));
  if (n === 1) return [start];
  const gap = Math.max(2, Math.floor((23 - start) / n) || 2);
  const out = [];
  for (let k = 0; k < n; k++) if (start + k * gap <= 23) out.push(start + k * gap);
  return out;
}

/** Index of the check slot `now` falls in (-1 before the first slot of the day). */
export function currentSlot(now, startHour, timesPerDay) {
  let idx = -1;
  slotHours(startHour, timesPerDay).forEach((h, i) => {
    if (now.getHours() >= h) idx = i;
  });
  return idx;
}

export function slotKey(now, idx) {
  return `${ymd(now)}#${idx}`;
}

/** {due: true} if a check is owed right now, else {at: Date} of the next one (or {at: null}). */
export function nextCheck(now, sched, lastSlotDone) {
  const hs = slotHours(sched.hour, sched.timesPerDay);
  if (inCheckWindow(now, sched.startDay)) {
    const idx = currentSlot(now, sched.hour, sched.timesPerDay);
    if (idx >= 0 && lastSlotDone !== slotKey(now, idx)) return { due: true };
    const h = hs.find((x) => x > now.getHours());
    if (h != null) return { at: new Date(now.getFullYear(), now.getMonth(), now.getDate(), h) };
  }
  for (let i = 1; i < 70; i++) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i, hs[0]);
    if (inCheckWindow(d, sched.startDay)) return { at: d };
  }
  return { at: null };
}

export function ym(d = new Date()) {
  return ymd(d).slice(0, 7);
}

/** Next date/time a scheduled check would run (for display). */
export function nextCheckDate(now, startDay, hour) {
  for (let i = 0; i < 70; i++) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i, hour, 0, 0);
    if (inCheckWindow(d, startDay) && (i > 0 || now.getHours() < hour)) return d;
  }
  return null;
}

/** Normalise a security question for comparison. */
export function normQ(s) {
  return String(s || '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/** Find the stored answer for the question shown by the ERP. Returns {index, answer} or null. */
export function matchQuestion(shown, questions) {
  const s = normQ(shown);
  if (!s) return null;
  const list = questions.map((q, i) => ({ i, n: normQ(q.q), a: q.a })).filter((x) => x.n && x.a);
  const exact = list.find((x) => x.n === s);
  if (exact) return { index: exact.i, answer: exact.a };
  // Token overlap (handles small punctuation / spacing / wording differences).
  const toks = (t) => new Set(t.split(' ').filter(Boolean));
  const st = toks(s);
  const scored = list
    .map((x) => {
      const xt = toks(x.n);
      let inter = 0;
      for (const t of xt) if (st.has(t)) inter++;
      return { ...x, score: inter / (st.size + xt.size - inter) };
    })
    .sort((a, b) => b.score - a.score);
  if (scored.length && scored[0].score >= 0.75 && (scored.length < 2 || scored[0].score - scored[1].score >= 0.15)) {
    return { index: scored[0].i, answer: scored[0].a };
  }
  return null;
}

/** Pull an OTP out of an email's subject+body text. */
export function extractOtp(text) {
  const t = String(text || '')
    .replace(/\S+@\S+/g, ' ') // email addresses
    .replace(/\b[a-z]{1,4}\d{2}[a-z]{1,4}\d{3,5}\b/gi, ' ') // roll numbers such as B24CS0000
    .replace(/\b\d{1,4}([-\/.])\d{1,2}\1\d{1,4}\b/g, ' ') // dates
    .replace(/\s+/g, ' ');
  const patterns = [
    /(?:otp|one[\s-]*time[\s-]*password|verification\s*code|pass\s*code|security\s*code)[^0-9]{0,60}?(?<!\d)(\d{4,8})(?!\d)/i,
    /(?<!\d)(\d{4,8})(?!\d)[^0-9]{0,30}?(?:is\s+(?:your|the)\s+)?(?:otp|one[\s-]*time)/i,
  ];
  for (const p of patterns) {
    const m = t.match(p);
    if (m && !/^(19|20)\d\d$/.test(m[1])) return m[1];
  }
  const six = t.match(/(?<!\d)\d{6}(?!\d)/g);
  if (six && new Set(six).size === 1) return six[0];
  return null;
}

export function decodeEntities(s) {
  return String(s || '')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCharCode(parseInt(n, 16)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;|&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&');
}

export function htmlToText(html) {
  return decodeEntities(
    String(html || '')
      .replace(/<(style|script)[\s\S]*?<\/\1>/gi, ' ')
      .replace(/<br\s*\/?>|<\/p>|<\/div>|<\/tr>/gi, '\n')
      .replace(/<[^>]+>/g, ' ')
  ).replace(/[ \t]+/g, ' ');
}

export const RUSH_FROM_HOUR = 6;

/** Rush slot key ('YYYY-MM-DD#r30-29') when a rush check is owed now, else null.
 *  Rush runs every `everyMin` minutes from 06:00 to midnight, not before `notBefore`. */
export function rushKey(now, everyMin, notBefore = null) {
  const every = Number(everyMin) || 0;
  if (every < 5) return null;
  if (notBefore && now < notBefore) return null;
  const mins = now.getHours() * 60 + now.getMinutes();
  if (mins < RUSH_FROM_HOUR * 60) return null;
  return `${ymd(now)}#r${every}-${Math.floor(mins / every)}`;
}
