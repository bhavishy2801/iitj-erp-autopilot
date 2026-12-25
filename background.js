import { getConfig, getState, patchState, setupProblems, log } from './lib/storage.js';
import { sleep, ymd, ym, inCheckWindow, matchQuestion, currentSlot, slotKey, rushKey } from './lib/util.js';
import { parseDmy, messVerdict, confirmNoMess, slimHistory, pastStartDays } from './lib/mess.js';
import { waitForOtp, snapshotOtpMail } from './lib/gmail.js';
import { pushPhone } from './lib/push.js';

const ERP_URL = 'https://erp.iitj.ac.in/IIT_ERP3/';
const ALARM = 'erp-tick';
const MAX_ATTEMPTS_PER_DAY = 3;
const RETRY_GAP_MS = 50 * 60 * 1000;
const ICON = 'icons/icon128.png';
const HMC_MENU = 'https://erp.iitj.ac.in/IIT_ERP3/menulist.htm?module_id=20';
const MESS_LINK = '/Academic/foodMessRegistration.htm';
const SKIP_MSG = 'you turned auto-select off for this month';
const TICK_MIN = 10;

let busy = false;
let current = null; // TabCtx of the run in progress, while it can still be stopped

// Saved credentials are for the extension's own pages only: content scripts (which run inside web pages) get no access.
chrome.storage.local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' }).catch((e) => console.error(e));

// ---------------- scheduling ----------------

async function ensureAlarm(delayInMinutes = 1) {
  const a = await chrome.alarms.get(ALARM);
  if (!a || a.periodInMinutes !== TICK_MIN) await chrome.alarms.create(ALARM, { delayInMinutes, periodInMinutes: TICK_MIN });
}
ensureAlarm();

chrome.runtime.onInstalled.addListener(async ({ reason }) => {
  await ensureAlarm();
  if (reason === 'install') chrome.runtime.openOptionsPage();
});

chrome.runtime.onStartup.addListener(async () => {
  // Re-arm shortly after the browser starts so a missed day-check still happens.
  await chrome.alarms.create(ALARM, { delayInMinutes: 2, periodInMinutes: TICK_MIN });
});

chrome.alarms.onAlarm.addListener((a) => {
  if (a.name === ALARM) maybeRunScheduled().catch((e) => log('Scheduler: ' + e.message, 'error'));
});

/** The mess window ERP has announced, as dates (from the last successful read of the mess page). */
function knownWindow(st) {
  const r = st.mess && st.mess.radar;
  const w = st.mess && st.mess.window;
  const pick = r || w;
  if (!pick) return null;
  const start = parseDmy(pick.start);
  const end = parseDmy(pick.end);
  return start && end ? { start, end: new Date(end.getFullYear(), end.getMonth(), end.getDate(), 23, 59, 59) } : null;
}

async function maybeRunScheduled() {
  const cfg = await getConfig();
  if (!cfg.schedule.enabled || setupProblems(cfg).length) return;
  const st = await getState();
  if (st.credError) return; // paused until the user fixes and re-saves settings (avoids account lockout)
  const now = new Date();
  if (st.noMessDone && st.noMessDone.month === ym(now)) {
    await dropKeptTab();
    return; // already selected (or not allowed) this month
  }
  const known = knownWindow(st);
  const inKnown = known && now >= known.start && now <= known.end;
  // If ERP's past windows opened earlier than your start day, start a day before the earliest one.
  const days = (st.mess && st.mess.startDays) || [];
  const learned = days.length ? Math.max(20, Math.min(...days) - 1) : 31;
  const startDay = Math.min(Number(cfg.schedule.startDay) || 24, learned);
  if (!inCheckWindow(now, startDay) && !inKnown) {
    await dropKeptTab();
    return;
  }
  // Rush: check every few minutes, since No Mess seats run out. It waits for the announced
  // opening day when ERP already lists one, and stops if No Mess is full or not offered this month.
  const mess = st.mess && st.mess.month === ym(now) ? st.mess : null;
  const stuck = mess && (mess.verdict === 'FULL' || mess.verdict === 'NO_OPTION');
  const notBefore = known && known.start > now ? known.start : null;
  const rk = stuck ? null : rushKey(now, cfg.schedule.rush, notBefore);
  let key;
  let maxTries;
  if (rk) {
    key = rk;
    maxTries = 1; // the next rush slot is minutes away anyway
  } else {
    const slot = currentSlot(now, cfg.schedule.hour, cfg.schedule.timesPerDay);
    if (slot < 0) return; // before the first check time today
    key = slotKey(now, slot);
    // With several checks a day, each slot gets 2 tries; with one a day, 3 tries.
    maxTries = Number(cfg.schedule.timesPerDay) > 1 ? 2 : MAX_ATTEMPTS_PER_DAY;
  }
  if (st.lastSlotDone === key) return;
  const att = st.attempts && st.attempts.date === key ? st.attempts : { date: key, count: 0, lastAt: 0 };
  if (att.count >= maxTries) return;
  if (Date.now() - att.lastAt < RETRY_GAP_MS) return;
  if (busy || (st.running && Date.now() - st.running.at < 10 * 60 * 1000)) return;
  await patchState({ attempts: { date: key, count: att.count + 1, lastAt: Date.now(), max: maxTries } });
  await runFlow('check', 'schedule', { slot: key, rush: !!rk });
}

/** The ERP tab kept open between rush checks (so the session stays alive and no new OTP is needed). */
async function keptTab() {
  const { keptTab: id } = await chrome.storage.session.get('keptTab');
  if (id == null) return null;
  const t = await chrome.tabs.get(id).catch(() => null);
  return t ? t.id : null;
}

async function dropKeptTab() {
  const id = await keptTab();
  await chrome.storage.session.remove('keptTab');
  if (id != null) await chrome.tabs.remove(id).catch(() => {});
}

// ---------------- messages from popup / options ----------------

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  (async () => {
    if (msg.type === 'run' || msg.type === 'loginHere') {
      if (busy) return { error: 'A run is already in progress.' };
      const cfg = await getConfig();
      const probs = setupProblems(cfg);
      if (probs.length) return { error: 'Finish setup first: ' + probs.join(', ') };
      if (msg.type === 'loginHere') {
        if (!sender.tab) return { error: 'no tab' };
        runFlow('login', 'login page', { tabId: sender.tab.id });
      } else if (msg.mode === 'goto') {
        const path = (msg.path || []).map(String).filter(Boolean);
        if (!path.length) return { error: 'Empty shortcut' };
        runFlow('goto', 'shortcut', { path, name: String(msg.name || path[path.length - 1]) });
      } else runFlow(msg.mode === 'login' ? 'login' : 'check', 'manual');
      return { started: true };
    }
    if (msg.type === 'loginPageOpened') {
      // Your own visit to the ERP login page (never a tab the extension is driving).
      const cfg = await getConfig();
      const st = await getState();
      if (setupProblems(cfg).length || busy) return { showButton: false };
      const { autoVisits = {} } = await chrome.storage.session.get('autoVisits');
      const tabId = sender.tab && sender.tab.id;
      const recent = tabId != null && autoVisits[tabId] && Date.now() - autoVisits[tabId] < 10 * 60 * 1000;
      if (cfg.helper.autoOnVisit && !st.credError && !recent && tabId != null) {
        // Once per tab per 10 min, so a failed sign-in page never loops into repeated attempts.
        autoVisits[tabId] = Date.now();
        await chrome.storage.session.set({ autoVisits });
        runFlow('login', 'login page', { tabId });
        return { showButton: false, autoStarted: true };
      }
      return { showButton: !!cfg.helper.loginButton };
    }
    if (msg.type === 'skipMonth') {
      const m = ym();
      const st = await getState();
      const skipMonth = st.skipMonth === m ? null : m;
      await patchState({ skipMonth });
      await log(skipMonth ? 'Auto-select is OFF for this month (you want mess). Still checking and notifying.' : 'Auto-select is back ON for this month.');
      return { skipMonth };
    }
    if (msg.type === 'testPhone') {
      const cfg = await getConfig();
      const ok = await pushPhone(cfg, 'ERP Autopilot test', 'Phone alerts work! You will get a ping here when the No Mess portal opens.', { tags: ['rice_ball', 'sparkles'] });
      return ok ? { ok: true } : { error: 'Could not send. Check the topic name and your internet.' };
    }
    if (msg.type === 'configSaved') {
      await patchState({ credError: null });
      await ensureAlarm();
      return { ok: true };
    }
    if (msg.type === 'stop') {
      if (!busy) return { error: 'Nothing is running.' };
      if (!current) return { ok: true }; // already wrapping up
      if (current.committing) return { error: 'No Mess is being submitted right now. This takes a few seconds and cannot be stopped halfway.' };
      current.abort('You stopped this run.');
      return { ok: true };
    }
    if (msg.type === 'isBusy') return { busy };
    return { error: 'unknown message' };
  })().then(sendResponse, (e) => sendResponse({ error: String(e.message || e) }));
  return true;
});

// ---------------- notifications ----------------

async function notify(kind, title, message, { tabId = null, sticky = false, silent = false, openOptions = false } = {}) {
  const id = `${kind}-${Date.now()}`;
  const { notifTargets = {} } = await chrome.storage.session.get('notifTargets');
  notifTargets[id] = { tabId, openOptions };
  await chrome.storage.session.set({ notifTargets });
  await chrome.notifications.create(id, {
    type: 'basic',
    iconUrl: ICON,
    title,
    message: String(message).slice(0, 300),
    priority: sticky ? 2 : 0,
    requireInteraction: sticky,
    silent,
  });
}

chrome.notifications.onClicked.addListener(async (id) => {
  const { notifTargets = {} } = await chrome.storage.session.get('notifTargets');
  const t = notifTargets[id] || {};
  chrome.notifications.clear(id);
  if (t.openOptions) return chrome.runtime.openOptionsPage();
  if (t.tabId != null) {
    try {
      const tab = await chrome.tabs.update(t.tabId, { active: true });
      await showWindow(tab.windowId);
      return;
    } catch (e) {
      /* tab gone */
    }
  }
  chrome.tabs.create({ url: ERP_URL, active: true });
});

// ---------------- tab helpers ----------------

/** Bring a window to the front without changing its size: asking Chrome for state "normal"
 *  would shrink a maximized window, so that is only used if it is still minimized. */
async function showWindow(windowId) {
  await chrome.windows.update(windowId, { focused: true });
  const w = await chrome.windows.get(windowId);
  if (w.state === 'minimized') await chrome.windows.update(windowId, { state: 'normal' });
}

class TabCtx {
  constructor() {
    this.tabId = null;
    this.tabs = new Set();
    this.clickAt = 0;
    this.stopped = null; // Error once the run was stopped or its tab closed
    this.committing = false; // true while No Mess is being submitted
    this.aborted = new Promise((_, reject) => (this.reject = reject));
    this.aborted.catch(() => {});
    this.onRemoved = (id) => {
      if (id === this.tabId) this.abort('The ERP tab was closed.');
    };
    chrome.tabs.onRemoved.addListener(this.onRemoved);
    this.onCreated = (t) => {
      if (this.tabId == null || this.tabs.has(t.id)) return;
      if (t.openerTabId === this.tabId) {
        this.follow(t.id);
      } else if (Date.now() - this.clickAt < 10000) {
        // Opened with "noopener": follow it once it turns out to be an IITJ page.
        this.pending = t.id;
      }
    };
  }
  /** End the run now. Work still in flight ends at its next check(). */
  abort(reason) {
    if (this.stopped) return;
    this.stopped = Object.assign(new Error(reason), { stopped: true, midSubmit: this.committing });
    this.reject(this.stopped);
  }
  /** Call before touching a page, so a stopped run can never click or submit anything. */
  check() {
    if (this.stopped) throw this.stopped;
  }
  follow(id) {
    this.tabId = id;
    this.tabs.add(id);
    log('ERP opened a new tab; following it.');
  }
  /** Call after clicking a link: switches to a no-opener IITJ tab opened by that click. */
  async checkPending() {
    this.check();
    if (this.pending == null) return;
    const t = await chrome.tabs.get(this.pending).catch(() => null);
    if (!t) return (this.pending = null);
    const url = t.url || t.pendingUrl || '';
    if (IITJ_URL.test(url)) {
      this.pending = null;
      this.follow(t.id);
    } else if (url && !/^(about:|chrome:)/.test(url)) this.pending = null;
  }
  /** Drive a tab you already have open (e.g. the ERP login page you are looking at). */
  adopt(tabId) {
    this.tabId = tabId;
    this.tabs.add(tabId);
    chrome.tabs.onCreated.addListener(this.onCreated);
  }
  async open(active) {
    this.check();
    let id;
    try {
      id = (await chrome.tabs.create({ url: ERP_URL, active })).id;
    } catch (e) {
      // No normal browser window open (Chrome running in background): use a minimised window.
      const w = await chrome.windows.create({ url: ERP_URL, focused: active, state: active ? 'normal' : 'minimized' });
      id = w.tabs[0].id;
    }
    if (this.stopped) {
      await chrome.tabs.remove(id).catch(() => {});
      throw this.stopped;
    }
    this.tabId = id;
    this.tabs.add(id);
    chrome.tabs.onCreated.addListener(this.onCreated);
  }
  dispose() {
    chrome.tabs.onCreated.removeListener(this.onCreated);
    chrome.tabs.onRemoved.removeListener(this.onRemoved);
  }
  async closeAll() {
    for (const id of this.tabs) await chrome.tabs.remove(id).catch(() => {});
  }
  async focus() {
    const tab = await chrome.tabs.update(this.tabId, { active: true });
    await showWindow(tab.windowId).catch(() => {});
  }
}

async function waitLoad(ctx, timeout = 45000) {
  const end = Date.now() + timeout;
  let okCount = 0;
  while (Date.now() < end) {
    ctx.check();
    let tab;
    try {
      tab = await chrome.tabs.get(ctx.tabId);
    } catch (e) {
      throw new Error('The ERP tab was closed.');
    }
    okCount = tab.status === 'complete' ? okCount + 1 : 0;
    if (okCount >= 2) return;
    await sleep(500);
  }
  throw new Error('ERP page took too long to load.');
}

function withTimeout(p, ms) {
  return Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))]);
}

const IITJ_URL = /^https:\/\/([a-z0-9-]+\.)*iitj\.ac\.in(\/|$)/i;
const seenExecErrors = new Set();

/** IITJ frames of the tab. Frames on other sites (ads, videos, about:blank) are skipped: one
 *  inaccessible frame would otherwise make an all-frames injection fail as a whole. */
async function iitjFrames(ctx) {
  const frames = (await chrome.webNavigation.getAllFrames({ tabId: ctx.tabId }).catch(() => null)) || [];
  const ids = frames.filter((f) => IITJ_URL.test(f.url)).map((f) => f.frameId);
  return ids.length ? ids : [0];
}

async function execFrame(ctx, frameId, cmd, args) {
  const target = { tabId: ctx.tabId, frameIds: [frameId] };
  ctx.check();
  try {
    await withTimeout(chrome.scripting.executeScript({ target, files: ['content/erp-agent.js'] }), 15000);
    ctx.check();
    const [r] = await withTimeout(
      chrome.scripting.executeScript({
        target,
        func: (c, a) => (globalThis.__erpAgent ? globalThis.__erpAgent.run(c, a) : { error: 'agent not loaded' }),
        args: [cmd, args],
      }),
      20000
    );
    return r ? { frameId, ...(r.result || {}) } : null;
  } catch (e) {
    if (e && e.stopped) throw e;
    const msg = String((e && e.message) || e);
    if (/no tab with id/i.test(msg)) throw new Error('The ERP tab was closed.');
    // Usually just the page navigating; log each distinct reason once so real problems show up.
    const key = cmd + ':' + msg.replace(/\d+/g, '#');
    if (!/removed|navigat|timeout|showing error page|back\/forward cache/i.test(msg) && !seenExecErrors.has(key)) {
      seenExecErrors.add(key);
      log(`Could not run "${cmd}" in a page frame: ${msg}`, 'warn');
    }
    return null;
  }
}

async function exec(ctx, cmd, args = {}, { allFrames = false, frameIds = null } = {}) {
  const ids = frameIds || (allFrames ? await iitjFrames(ctx) : [0]);
  const res = await Promise.all(ids.map((id) => execFrame(ctx, id, cmd, args)));
  return res.filter(Boolean);
}

async function main(ctx, cmd, args) {
  return (await exec(ctx, cmd, args, { frameIds: [0] }))[0] || {};
}

function credErr(msg) {
  const e = new Error(msg);
  e.credError = true;
  return e;
}

/** For steps that must really happen: repeats until the page confirms, as a busy page can miss a command. */
async function mainSure(ctx, cmd, args) {
  for (let i = 0; i < 6; i++) {
    const r = await main(ctx, cmd, args);
    if (r.ok || r.error) return r;
    await sleep(1000);
  }
  return { error: `The ERP page did not respond (${cmd}).` };
}

// ---------------- login ----------------

async function ensureLoggedIn(ctx, cfg) {
  await waitLoad(ctx);
  let st = {};
  for (let i = 0; i < 20 && !st.url; i++) {
    st = await main(ctx, 'status');
    if (!st.url) await sleep(1000);
  }
  if (!st.url || !/erp\.iitj\.ac\.in/.test(st.url)) throw new Error('Could not open the ERP (network problem?).');
  await main(ctx, 'setAutomation', { on: true });
  if (!st.isLogin) {
    await log('Already signed in to ERP.');
    return;
  }
  try {
    await doLogin(ctx, cfg);
  } catch (e) {
    ctx.check();
    if (!e.otpRejected) throw e;
    // Only one retry, so ERP never sees a string of wrong codes.
    await log(`${e.message}. Asking for a new OTP and trying once more.`, 'warn');
    await sleep(2000);
    ctx.check();
    await chrome.tabs.update(ctx.tabId, { url: ERP_URL });
    await sleep(1000);
    await waitLoad(ctx);
    await main(ctx, 'setAutomation', { on: true });
    await doLogin(ctx, cfg);
  }
}

async function doLogin(ctx, cfg) {
  await log('Signing in to ERP...');
  const r1 = await mainSure(ctx, 'loginStart', { userId: cfg.erp.loginId.trim() });
  if (r1.error) throw new Error(r1.error);

  // 1. Security question (loaded by the page via AJAX).
  let q = null;
  const tq = Date.now();
  while (Date.now() - tq < 30000) {
    await sleep(700);
    const r = await main(ctx, 'question');
    if (r.msg && /not valid/i.test(r.msg)) throw credErr('ERP says the login ID is not valid.');
    if (r.shown && r.question) {
      await sleep(800);
      const r2 = await main(ctx, 'question');
      if (r2.question === r.question) {
        q = r.question;
        break;
      }
    }
  }
  if (!q) throw new Error('The security question did not appear on the login page.');
  const m = matchQuestion(q, cfg.questions);
  if (!m) {
    const e = new Error(`ERP asked a security question that isn't saved in the extension: "${q}". Add it in settings.`);
    e.credError = true; // don't keep retrying with a missing answer
    throw e;
  }
  await log(`Security question matched (your question #${m.index + 1}).`);

  const f = await mainSure(ctx, 'fill', { answer: m.answer, password: cfg.erp.password });
  if (f.error) throw new Error(f.error);
  await sleep(600);
  const r3 = await main(ctx, 'question');
  if (r3.question !== q) throw new Error('The security question changed unexpectedly; will retry later.');

  // 2. Send OTP.
  const before = await snapshotOtpMail(cfg);
  const t0 = Date.now();
  const s = await main(ctx, 'sendOtp');
  if (s.error) throw new Error(s.error);
  await log('Clicked "Send OTP", waiting for ERP...');
  let sent = false;
  let alerts = '';
  let readyAt = 0;
  const ts = Date.now();
  while (Date.now() - ts < 45000) {
    await sleep(1000);
    const o = await main(ctx, 'otpState');
    const al = (o.alerts || []).map((a) => a.msg).join(' | ');
    if (al) alerts = al;
    if (/invalid user id\/password|please provide password|please provide user id/i.test(al)) {
      throw credErr('ERP rejected the login ID / password: ' + al);
    }
    if (/error:/i.test(al)) throw new Error('ERP error while sending OTP: ' + al);
    if (o.submitEnabled && o.otpVisible && !readyAt) readyAt = Date.now();
    // A loading animation that never goes away must not hide that the form is ready.
    if (o.submitEnabled && o.otpVisible && (!o.loading || Date.now() - readyAt > 8000)) {
      sent = true;
      break;
    }
  }
  if (!sent) throw new Error('ERP did not confirm that the OTP was sent' + (alerts ? ` (${alerts})` : '') + '.');
  await log('ERP: ' + (alerts || 'OTP sent.'));

  // 3. Read OTP from Gmail.
  let otp;
  try {
    otp = await waitForOtp(cfg, t0, before, { timeoutMs: 100000, stopped: () => !!ctx.stopped });
  } catch (e) {
    ctx.check();
    await log(e.message, 'error');
    return manualOtpFallback(ctx, e, (stopped) => waitForOtp(cfg, t0, before, { timeoutMs: 5 * 60 * 1000, stopped }));
  }

  // 4. Submit.
  const typed = await mainSure(ctx, 'fillOtp', { otp });
  if (typed.error) throw new Error(typed.error);
  const sub = await main(ctx, 'submit');
  if (sub.error) throw new Error(sub.error);
  await log('OTP entered, signing in...');
  await waitForSignedIn(ctx, 60000);
}

async function waitForSignedIn(ctx, timeout) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    await sleep(1500);
    let tab;
    try {
      tab = await chrome.tabs.get(ctx.tabId);
    } catch (e) {
      throw new Error('The ERP tab was closed.');
    }
    if (tab.status !== 'complete') continue;
    const st = await main(ctx, 'status');
    if (st.url && !st.isLogin) {
      await log('Signed in to ERP.');
      return;
    }
    const bad = (st.alerts || []).map((a) => a.msg).find((m) => /otp/i.test(m) && /mismatch|match|invalid|incorrect|wrong|expired/i.test(m));
    if (st.isLogin && (bad || (st.msg && /otp/i.test(st.msg)))) {
      throw Object.assign(new Error('ERP rejected the OTP: ' + (bad || st.msg)), { otpRejected: true });
    }
    if (st.isLogin && st.msg) {
      if (/password|answer|security|invalid|locked|block/i.test(st.msg)) throw credErr('ERP rejected the sign-in: ' + st.msg);
      throw new Error('ERP sign-in failed: ' + st.msg);
    }
  }
  throw new Error('Sign-in did not complete in time.');
}

/** Hands the OTP box to you, but keeps looking for a late email and fills it in if you have not. */
async function manualOtpFallback(ctx, err, keepLooking) {
  await main(ctx, 'setAutomation', { on: false }); // let the page behave normally while you type
  await ctx.focus().catch(() => {});
  await notify('otp', 'ERP: please type the OTP yourself', 'The OTP email has not shown up yet. The ERP tab is open: type the OTP and sign in, or wait, as I keep looking for it.', {
    tabId: ctx.tabId,
    sticky: true,
  });
  let over = false;
  keepLooking(() => over || !!ctx.stopped)
    .then(async (otp) => {
      if (over) return;
      const r = await mainSure(ctx, 'fillOtp', { otp, onlyIfEmpty: true });
      if (r.error || r.taken || over) return;
      await main(ctx, 'submit');
      await log('The OTP email came late; entered it, signing in...');
    })
    .catch(() => {});
  try {
    await waitForSignedIn(ctx, 5 * 60 * 1000);
  } catch (e) {
    throw new Error(err.message + ' / manual sign-in: ' + e.message);
  } finally {
    over = true;
  }
  await main(ctx, 'setAutomation', { on: true });
}

// ---------------- navigation + analysis ----------------

async function navigateToMess(ctx, cfg) {
  return navigatePath(ctx, cfg.advanced.navSteps);
}

/** Click through a menu path, e.g. ['HMC', 'HMC Information', 'Student Mess Selection']. */
async function navigatePath(ctx, path) {
  const steps = path.map((s) => String(s).trim()).filter(Boolean);
  const norm = (s) => String(s || '').replace(/\s+/g, ' ').trim().toLowerCase();
  for (let i = 0; i < steps.length; i++) {
    const step = steps[i];
    const later = steps.slice(i + 1).map(norm);
    const t = Date.now();
    let done = false;
    while (Date.now() - t < 45000) {
      await ctx.checkPending();
      await waitLoad(ctx, 30000).catch(() => {});
      await main(ctx, 'setAutomation', { on: true });
      // ERP menu pages list items as showMenu(...) links inside collapsed groups: open those by name.
      const om = await main(ctx, 'openMenu', { name: step });
      if (om.clicked) {
        ctx.clickAt = Date.now();
        await log(`Opened ERP menu "${om.name}".`);
        done = true;
        break;
      }
      if (om.inactive) throw new Error(`ERP shows "${om.name}" as not active right now.`);
      const finds = (await exec(ctx, 'findText', { text: step }, { allFrames: true })).filter((r) => r.found).sort((a, b) => b.score - a.score);
      if (finds.length) {
        // e.g. no plain "HMC" link but "HMC Information" is already showing: skip ahead
        // instead of clicking the next step's link under this step's name.
        if (!finds[0].exact && later.includes(norm(finds[0].text))) {
          await log(`"${step}" not shown separately; "${finds[0].text}" is already visible, moving on.`);
          done = true;
          break;
        }
        ctx.clickAt = Date.now();
        const c = (await exec(ctx, 'clickText', { text: step }, { frameIds: [finds[0].frameId] }))[0];
        if (c && c.clicked) {
          await log(`Clicked "${c.text}" (${c.tag}${c.href ? ' → ' + c.href : ''}).`);
          done = true;
          break;
        }
      }
      await sleep(1500);
    }
    if (!done) {
      await logPageLinks(ctx, step);
      throw new Error(`Could not find "${step}" on the ERP page. The links that were visible are in the activity log; if the name differs, change it under Settings → Advanced.`);
    }
    await sleep(2500);
    await ctx.checkPending();
  }
}

/** On a failed step, write what the page actually offered to the activity log (for fixing names). */
async function logPageLinks(ctx, step) {
  const tab = await chrome.tabs.get(ctx.tabId).catch(() => null);
  const frames = (await chrome.webNavigation.getAllFrames({ tabId: ctx.tabId }).catch(() => null)) || [];
  await log(`Page when "${step}" was not found: ${tab ? tab.url : '?'} | frames: ${frames.map((f) => f.url).join(' , ') || '?'}`, 'warn');
  const res = await exec(ctx, 'links', {}, { allFrames: true });
  for (const r of res) {
    await log(`Clickable texts in ${r.url}: ${(r.links || []).join(' | ') || '(none)'}`, 'warn');
  }
}

async function analyze(ctx, cfg) {
  await sleep(3000);
  let best = null;
  const t = Date.now();
  while (Date.now() - t < 30000) {
    await waitLoad(ctx, 20000).catch(() => {});
    const rs = (
      await exec(ctx, 'analyzeMess', { positiveRegex: cfg.advanced.positiveRegex, negativeRegex: cfg.advanced.negativeRegex }, { allFrames: true })
    ).filter((r) => r.verdict && /mess/i.test(r.textSample || ''));
    if (rs.length) {
      const decided = rs.find((r) => r.verdict === 'AVAILABLE') || rs.find((r) => r.verdict === 'NOT_AVAILABLE');
      best = { ...(decided || rs.sort((a, b) => b.textLen - a.textLen)[0]), frames: rs };
      if (decided) break;
    }
    await sleep(3000);
  }
  if (!best) best = { verdict: 'UNKNOWN', reason: 'the mess selection page had no readable content', evidence: [], messLines: [], textSample: '', frames: [] };
  await patchState({
    snapshot: {
      at: Date.now(),
      url: best.url || '',
      verdict: best.verdict,
      reason: best.reason || '',
      evidence: best.evidence || [],
      messLines: best.messLines || [],
      text: best.frames
        .map((f) => `--- frame ${f.url} ---\n${f.textSample}`)
        .join('\n\n')
        .slice(0, 30000),
    },
  });
  return best;
}

// ---------------- mess page (ERP data) ----------------

/** Open HMC > Student Mess Selection directly by its menu link. Returns the mess frame id or null. */
async function openMessDirect(ctx) {
  ctx.check();
  await chrome.tabs.update(ctx.tabId, { url: HMC_MENU });
  await sleep(1200);
  await waitLoad(ctx, 30000);
  const t = Date.now();
  let opened = false;
  while (Date.now() - t < 20000) {
    await main(ctx, 'setAutomation', { on: true });
    const r = await main(ctx, 'openMenu', { name: 'Student Mess Selection', link: MESS_LINK });
    if (r.clicked) {
      await log('Opened HMC > HMC Information > Student Mess Selection.');
      opened = true;
      break;
    }
    if (r.inactive) {
      await log('ERP lists Student Mess Selection as inactive right now.', 'warn');
      return null;
    }
    await sleep(1500);
  }
  if (!opened) return null;
  await sleep(1500);
  await waitLoad(ctx, 30000).catch(() => {});
  return messFrame(ctx, 25000);
}

/** Frame showing /Academic/foodMessRegistration.htm (ERP loads it inside "myframe"). */
async function messFrame(ctx, timeout) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    await ctx.checkPending();
    const frames = (await chrome.webNavigation.getAllFrames({ tabId: ctx.tabId }).catch(() => null)) || [];
    const f = frames.find((x) => /\/Academic\/foodMessRegistration\.htm/i.test(x.url));
    if (f) return f.frameId;
    await sleep(1000);
  }
  return null;
}

async function readMess(ctx, frameId, tries = 4) {
  let last = '';
  for (let i = 0; i < tries; i++) {
    const r = (await exec(ctx, 'messApi', {}, { frameIds: [frameId] }))[0];
    if (r && r.ok && Array.isArray(r.active)) return r;
    last = (r && r.error) || 'no answer';
    await sleep(2000);
  }
  await log(`Could not read the mess data from ERP: ${last}.`, 'warn');
  return null;
}

/** Remember window, seats, current mess, history and the mess QR for the popup and Settings. */
async function saveMessInfo(ctx, frameId, data, v) {
  const hist = slimHistory(data.history);
  const st = await getState();
  const patch = {
    mess: {
      at: Date.now(),
      month: ym(),
      verdict: v.verdict,
      reason: v.reason,
      window: v.window || null,
      seats: v.seats || null,
      current: v.current || null,
      radar: v.radar || null,
      startDays: pastStartDays(data.all),
      history: hist,
    },
  };
  const cur = hist.find((h) => h.messId > 0);
  if (cur) {
    const old = st.messQr;
    if (!old || old.messId !== cur.messId || old.month !== cur.month || Date.now() - old.at > 7 * 86400000) {
      const q = (await exec(ctx, 'messQr', { messId: cur.messId }, { frameIds: [frameId] }))[0];
      if (q && q.dataUrl) {
        patch.messQr = { messId: cur.messId, mess: cur.mess, month: cur.month, year: cur.year, dataUrl: q.dataUrl, at: Date.now() };
        await log(`Saved your mess QR (${cur.mess}).`);
      }
    }
  }
  await patchState(patch);
}

/** Pick No Mess in ERP's own Select / Change dialog, then confirm it from ERP's data. */
async function submitNoMessErp(ctx, frameId, win) {
  await main(ctx, 'setAutomation', { on: true });
  const ui = (await exec(ctx, 'messSubmitUI', { month: win.month, year: win.year }, { frameIds: [frameId] }))[0] || { error: 'the page did not respond' };
  let note = '';
  if (ui.pressed) {
    note = ui.toast || '';
    await log(`Ticked "${ui.label}" in the Select / Change dialog and pressed Submit. ERP said: ${note || '(no message)'}.`);
    if (ui.toastOk === false) return { status: 'FAILED', message: note || 'ERP showed an error' };
  } else if (ui.noButton) {
    // Same request ERP's Submit button sends (month, year, mess_id 0); verdict already checked the window and seats.
    await log('No "Select / Change" button was drawn; sending the request that button sends.', 'warn');
    const p = (await exec(ctx, 'messPost', { month: win.month, year: win.year }, { frameIds: [frameId] }))[0] || {};
    note = p.msg || '';
    await log(`ERP answered: ${p.status === true ? 'OK' : p.status === false ? 'refused' : 'HTTP ' + p.http}${note ? ', ' + note : ''}.`);
    if (p.status === false || (p.http && p.http >= 400)) return { status: 'FAILED', message: note || 'ERP refused the request' };
  } else {
    await log(`Auto-select skipped: ${ui.error}.`, 'warn');
    return { status: 'FAILED', message: ui.error };
  }
  for (let i = 0; i < 4; i++) {
    await sleep(2000);
    const d = await readMess(ctx, frameId, 1);
    if (d && confirmNoMess(d, win.month, win.year)) {
      await saveMessInfo(ctx, frameId, d, messVerdict(d));
      return { status: 'DONE', message: note || `ERP now lists No Mess for ${win.label}` };
    }
  }
  return { status: 'UNCONFIRMED', message: note || 'ERP did not list No Mess as saved yet' };
}

/** Submitting is all or nothing: Stop is refused for these few seconds, so you never end up unsure whether it went through. */
async function commit(ctx, submit) {
  ctx.check();
  ctx.committing = true;
  try {
    return await submit();
  } finally {
    ctx.committing = false;
  }
}

/** Full check: ERP's own data first; page-text reading only as a fallback. */
async function messCheck(ctx, cfg) {
  let frameId = await openMessDirect(ctx).catch(async (e) => {
    ctx.check();
    await log(`Direct menu route failed: ${e.message}`, 'warn');
    return null;
  });
  if (frameId == null) {
    await log('Trying the menu path by link names instead.', 'warn');
    await navigateToMess(ctx, cfg);
    frameId = await messFrame(ctx, 15000);
  }
  const skipping = (await getState()).skipMonth === ym();
  if (frameId != null) {
    const data = await readMess(ctx, frameId);
    if (data) {
      const v = messVerdict(data);
      await saveMessInfo(ctx, frameId, data, v);
      await log(`Mess data: ${v.verdict}. ${v.reason}`);
      await patchState({ snapshot: { at: Date.now(), url: data.url, verdict: v.verdict, reason: v.reason, evidence: [], messLines: [], text: JSON.stringify(data.active, null, 1).slice(0, 30000) } });
      const result = { ok: true, verdict: v.verdict, detail: v.reason, frameId };
      if (v.verdict === 'AVAILABLE' && cfg.schedule.autoSelect) {
        result.selection = skipping ? { status: 'FAILED', message: SKIP_MSG } : await commit(ctx, () => submitNoMessErp(ctx, frameId, v.window));
      }
      return result;
    }
    await log('Falling back to reading the page text.', 'warn');
  }
  const a = await analyze(ctx, cfg);
  const result = { ok: true, verdict: a.verdict, detail: a.reason || '' };
  if (a.verdict === 'AVAILABLE' && cfg.schedule.autoSelect) {
    result.selection = skipping ? { status: 'FAILED', message: SKIP_MSG } : await commit(ctx, () => autoSelectNoMess(ctx, a.frameId));
  }
  return result;
}

// ---------------- main flow ----------------

/** Picks "No Mess" and presses the form's Submit/Save. Returns {status: DONE|UNCONFIRMED|FAILED, message}. */
async function autoSelectNoMess(ctx, frameId) {
  const frameIds = frameId != null ? [frameId] : [0];
  await main(ctx, 'setAutomation', { on: true }); // confirm() dialogs are answered "OK", alerts recorded
  const s = (await exec(ctx, 'selectNoMess', {}, { frameIds }))[0] || { error: 'page did not respond' };
  if (s.error) {
    await log(`Auto-select skipped: ${s.error}.`, 'warn');
    return { status: 'FAILED', message: s.error };
  }
  await log(`Selected "${s.label}".`);
  await sleep(2000); // let the page react to the change (some forms reveal fields or buttons)
  const b = (await exec(ctx, 'submitNoMess', {}, { frameIds }))[0] || { error: 'page did not respond' };
  if (b.error) {
    await log(`Not submitted: ${b.error}.`, 'warn');
    return { status: 'FAILED', message: b.error };
  }
  await log(`Pressed "${b.button}".`);
  await sleep(4000);
  await waitLoad(ctx, 30000).catch(() => {});
  // The page may have reloaded into a new frame; ask every IITJ frame and take the clearest answer.
  const outs = await exec(ctx, 'submitOutcome', {}, { allFrames: true });
  const o = outs.find((x) => x.outcome === 'FAILED') || outs.find((x) => x.outcome === 'DONE') || outs[0] || { outcome: 'UNCONFIRMED', message: '' };
  await log(`Submission result: ${o.outcome}${o.message ? ' (' + o.message + ')' : ''}.`, o.outcome === 'FAILED' ? 'error' : 'info');
  return { status: o.outcome, message: o.message || '' };
}

/** Desktop notification plus (if set up) a phone alert. */
async function alertBoth(cfg, kind, title, message, opts = {}, phone = null) {
  await notify(kind, title, message, opts);
  if (phone) await pushPhone(cfg, title, phone.text || message, phone);
}

async function runFlow(mode, trigger, opts = {}) {
  if (busy) return;
  busy = true;
  const ctx = new TabCtx();
  current = ctx;
  let result;
  const cfg = await getConfig();
  const label = mode === 'login' ? 'ERP login' : mode === 'goto' ? `Shortcut "${opts.name}"` : 'No-mess check';
  const work = async () => {
    await patchState({ running: { at: Date.now(), mode, trigger, label } });
    await log(`=== ${label} started (${trigger}) ===`);
    const reuse = opts.rush ? await keptTab() : null;
    ctx.check();
    if (opts.tabId != null) ctx.adopt(opts.tabId);
    else if (reuse != null) {
      ctx.adopt(reuse);
      await chrome.tabs.update(reuse, { url: ERP_URL });
      await sleep(1000);
    } else await ctx.open(mode !== 'check');
    await ensureLoggedIn(ctx, cfg);
    if (mode === 'login') {
      return { ok: true, verdict: 'LOGGED_IN', detail: 'Signed in to ERP.' };
    }
    if (mode === 'goto') {
      await navigatePath(ctx, opts.path);
      return { ok: true, verdict: 'OPENED', detail: `Opened ${opts.path.join(' > ')}.` };
    }
    return messCheck(ctx, cfg);
  };
  try {
    // Whichever comes first: the work finishing, or Stop / the tab being closed.
    result = await Promise.race([work(), ctx.aborted]);
  } catch (e) {
    if (ctx.stopped && ctx.stopped.midSubmit) result = { ok: false, verdict: 'ERROR', detail: 'The ERP tab was closed while No Mess was being submitted, so it may or may not have gone through. Please check ERP.' };
    else if (ctx.stopped) result = { ok: false, verdict: 'STOPPED', detail: ctx.stopped.message };
    else result = { ok: false, verdict: 'ERROR', detail: String((e && e.message) || e), credError: !!(e && e.credError) };
  }
  current = null; // from here on there is nothing left to stop

  try {
    const now = new Date();
    const today = ymd(now);
    const st = await getState();
    const sel = result.selection;
    const entry = { at: Date.now(), trigger, mode, ok: result.ok, verdict: result.verdict, detail: result.detail };
    if (sel) entry.selection = sel;
    const patch = { running: null, lastRun: entry, history: [...(st.history || []), entry].slice(-80) };
    if (result.ok && mode === 'check') {
      patch.lastSuccessDate = today;
      const slot = currentSlot(now, cfg.schedule.hour, cfg.schedule.timesPerDay);
      if (opts.slot) patch.lastSlotDone = opts.slot;
      else if (slot >= 0) patch.lastSlotDone = slotKey(now, slot);
    }
    if (sel && sel.status !== 'FAILED') {
      // Submitted this month: stop checks until next month's window (no double submissions).
      patch.noMessDone = { month: ym(now), at: Date.now(), status: sel.status, message: sel.message };
    } else if (mode === 'check' && result.verdict === 'ALREADY') {
      patch.noMessDone = { month: ym(now), at: Date.now(), status: 'DONE', message: result.detail };
    } else if (mode === 'check' && result.verdict === 'RESTRICTED') {
      patch.noMessDone = { month: ym(now), at: Date.now(), status: 'RESTRICTED', message: result.detail };
    }
    // Some results are worth one notification per month, not one per rush check.
    const onceKey = `${ym(now)}:${result.verdict}`;
    const firstOfMonth = st.notedOnce !== onceKey;
    if (['FULL', 'NO_OPTION', 'ALREADY', 'RESTRICTED'].includes(result.verdict)) patch.notedOnce = onceKey;
    const quietNa = opts.rush && st.naNotifiedDay === today;
    if (result.verdict === 'NOT_AVAILABLE' && !quietNa) patch.naNotifiedDay = today;
    if (result.credError) patch.credError = result.detail;
    await patchState(patch);
    await log(`Result: ${result.verdict}${result.detail ? ': ' + result.detail : ''}`, result.ok ? 'info' : result.verdict === 'STOPPED' ? 'warn' : 'error');

    if (result.verdict === 'STOPPED') {
      // You ended it, so no alerts. Tidy up the background tab, but leave one you are looking at.
      if (opts.rush) await chrome.storage.session.remove('keptTab');
      const tab = ctx.tabId == null ? null : await chrome.tabs.get(ctx.tabId).catch(() => null);
      if (tab && mode === 'check' && !tab.active) await ctx.closeAll();
      else if (tab) await main({ tabId: tab.id, check() {} }, 'setAutomation', { on: false }).catch(() => {});
      return;
    }

    const keepOpen =
      mode !== 'check' || result.verdict === 'AVAILABLE' || result.verdict === 'UNKNOWN' || (!result.ok && trigger === 'manual');
    // Rush: keep the signed-in tab (pinned) for the next check, so ERP does not need a new OTP each time.
    const keepForRush = opts.rush && result.ok && result.verdict === 'NOT_AVAILABLE';
    const closeTab = !keepForRush && !keepOpen && (cfg.schedule.closeTabAfter || !result.ok);
    if (keepForRush) {
      await chrome.tabs.update(ctx.tabId, { pinned: true }).catch(() => {});
      await chrome.storage.session.set({ keptTab: ctx.tabId });
    } else if (opts.rush) await chrome.storage.session.remove('keptTab');
    if (!closeTab) {
      // Hand the tab back to you: ERP alerts behave normally again.
      await main(ctx, 'setAutomation', { on: false }).catch(() => {});
    }
    const urgent = { priority: 'urgent', tags: ['rice_ball', 'rotating_light'] };

    if (mode !== 'check') {
      if (result.ok) await ctx.focus().catch(() => {});
      else await notify('err', mode === 'login' ? 'ERP login failed' : `Could not open "${opts.name}"`, result.detail, { tabId: ctx.tabId, sticky: true, openOptions: result.credError });
    } else if (result.verdict === 'AVAILABLE' && sel && sel.status === 'DONE') {
      await alertBoth(cfg, 'done', 'No Mess selected for you!', `ERP confirmed it${sel.message ? ': ' + sel.message : '.'} Click to see the page.`, { tabId: ctx.tabId, sticky: true }, { priority: 'high', tags: ['rice_ball', 'tada'] });
    } else if (result.verdict === 'AVAILABLE' && sel && sel.status === 'UNCONFIRMED') {
      await alertBoth(cfg, 'done', 'No Mess submitted, please double-check', 'I selected No Mess and pressed submit, but ERP showed no clear confirmation. Please check the page.', { tabId: ctx.tabId, sticky: true }, urgent);
    } else if (result.verdict === 'AVAILABLE') {
      const why = sel ? ` Not submitted automatically: ${sel.message}.` : '';
      await alertBoth(cfg, 'avail', 'No Mess portal is OPEN on ERP!', `${result.detail}.${why} Open ERP and opt for No Mess.`, { tabId: ctx.tabId, sticky: true }, urgent);
    } else if (result.verdict === 'NOT_AVAILABLE') {
      const msg = `Checked ${now.toLocaleString()}: ${result.detail}` + (opts.rush ? ' Rush mode keeps checking.' : '');
      if (cfg.schedule.notifyNotAvailable && !quietNa) await notify('na', 'No Mess not open yet', msg, { silent: true });
      if (cfg.notify.phoneOnNotOpen && !quietNa) await pushPhone(cfg, 'No Mess not open yet', msg, { priority: 'min', tags: ['zzz'] });
    } else if (result.verdict === 'ALREADY') {
      if (firstOfMonth) await notify('done', 'No Mess is already set', result.detail, { silent: true });
    } else if (result.verdict === 'RESTRICTED') {
      if (firstOfMonth) await alertBoth(cfg, 'na', 'Mess change locked this month', result.detail + ' I will look again next month.', {}, { priority: 'default', tags: ['lock'] });
    } else if (result.verdict === 'FULL' || result.verdict === 'NO_OPTION') {
      if (firstOfMonth || trigger === 'manual') await alertBoth(cfg, 'unk', result.verdict === 'FULL' ? 'No Mess seats are full' : 'Portal open without No Mess', result.detail + (result.verdict === 'FULL' ? ' I will keep an eye out in case seats free up.' : ''), { tabId: keepOpen ? ctx.tabId : null }, { priority: 'high', tags: ['rice_ball', 'warning'] });
    } else if (result.verdict === 'UNKNOWN') {
      await alertBoth(cfg, 'unk', "Couldn't tell if No Mess is open", 'Reached the Student Mess Selection page but could not read its status. Please have a look.', { tabId: ctx.tabId, sticky: true }, { priority: 'high', tags: ['thinking'] });
    } else {
      const a = st.attempts || {};
      const retry = trigger === 'schedule' && !result.credError && (a.count || 0) < (a.max || MAX_ATTEMPTS_PER_DAY);
      const title = result.credError ? 'ERP check paused: fix your details' : 'ERP no-mess check failed';
      const body = result.detail + (retry ? ' Will retry in about an hour.' : '');
      await alertBoth(cfg, 'err', title, body, { tabId: keepOpen ? ctx.tabId : null, sticky: result.credError, openOptions: result.credError }, retry ? null : { priority: 'high', tags: ['warning'], text: result.credError ? 'ERP did not accept a saved detail, or asked something new. Open Settings on your computer to fix it.' : body });
    }

    if (closeTab) await ctx.closeAll();
  } catch (e) {
    console.error(e);
  } finally {
    ctx.dispose();
    busy = false;
    await patchState({ running: null }).catch(() => {});
  }
}
