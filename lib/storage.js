// Everything lives in chrome.storage.local (this browser profile only; never synced, never sent anywhere
// except: ERP credentials -> erp.iitj.ac.in, Gmail token -> Google). storage.local is not readable by
// content scripts or web pages.

export const DEFAULT_CONFIG = {
  erp: { loginId: '', password: '', email: '' },
  questions: [
    { q: '', a: '' },
    { q: '', a: '' },
    { q: '', a: '' },
  ],
  gmail: {
    method: 'auto', // auto | api | feed
    clientId: '',
    senderFilter: '',
  },
  schedule: {
    enabled: true,
    startDay: 24,
    hour: 9,
    closeTabAfter: true,
    notifyNotAvailable: true,
    autoSelect: true, // pick No Mess and submit when the portal is open
    timesPerDay: 1, // 1 to 4 checks per day inside the window
    rush: 30, // minutes between rush checks once the window may be open (0 = off); No Mess seats run out
  },
  notify: {
    ntfyTopic: '', // phone alerts through the free ntfy app (ntfy.sh); empty = off
    phoneOnNotOpen: false,
  },
  helper: {
    loginButton: true, // floating "Auto sign-in" button on the ERP login page
    autoOnVisit: false, // sign in by itself whenever you open the ERP login page
  },
  shortcuts: [
    // [{name, path}] buttons in the popup; paths use the real ERP menu names
    { name: 'Attendance', path: ['Academic', 'Attendance Details'] },
    { name: 'My Grades', path: ['Academic', 'My Grades'] },
    { name: 'Mess Bill', path: ['HMC', 'Mess Bill (Students)'] },
    { name: 'Fees', path: ['Academic', 'Student Fees'] },
  ],
  advanced: {
    navSteps: ['HMC', 'HMC Information', 'Student Mess Selection'],
    positiveRegex: '',
    negativeRegex: '',
  },
};

const DEFAULT_STATE = {
  lastRun: null, // {at, trigger, mode, ok, verdict, detail}
  lastSuccessDate: null,
  attempts: null, // {date, count, lastAt}
  credError: null, // string when ERP rejected credentials; scheduled runs pause until settings are saved
  running: null, // {at, mode}
  snapshot: null, // last mess page snapshot
  usedOtpIds: [],
  gmailToken: null, // {token, expiry, email}
  feedIndex: null,
  history: [], // last runs: {at, mode, trigger, ok, verdict, detail, sel}
  skipMonth: null, // 'YYYY-MM': keep checking but don't auto-select this month
  lastSlotDone: null, // 'YYYY-MM-DD#slot' of the last completed check
  noMessDone: null, // {month: 'YYYY-MM', at, status, message} once No Mess was submitted
  mess: null, // last mess data read from ERP: {at, month, verdict, reason, window, seats, current, radar, startDays, history}
  messQr: null, // {messId, mess, month, year, dataUrl, at} your mess QR code
  notedOnce: null, // 'YYYY-MM:VERDICT' so some alerts fire once a month
  naNotifiedDay: null, // rush mode: 'not open yet' is notified once a day
};

function merge(def, val) {
  if (Array.isArray(def)) return Array.isArray(val) ? val : def;
  if (def && typeof def === 'object') {
    const out = {};
    for (const k of Object.keys(def)) out[k] = merge(def[k], val ? val[k] : undefined);
    if (val && typeof val === 'object') for (const k of Object.keys(val)) if (!(k in out)) out[k] = val[k];
    return out;
  }
  return val === undefined || val === null ? def : val;
}

export async function getConfig() {
  const { config } = await chrome.storage.local.get('config');
  const c = merge(DEFAULT_CONFIG, config || {});
  while (c.questions.length < 3) c.questions.push({ q: '', a: '' });
  return c;
}

export async function saveConfig(config) {
  await chrome.storage.local.set({ config });
}

export async function getState() {
  const { state } = await chrome.storage.local.get('state');
  return merge(DEFAULT_STATE, state || {});
}

export async function patchState(patch) {
  const s = await getState();
  const next = { ...s, ...patch };
  await chrome.storage.local.set({ state: next });
  return next;
}

export function setupProblems(c) {
  const p = [];
  if (!c.erp.loginId.trim()) p.push('ERP login ID');
  if (!c.erp.password) p.push('ERP password');
  if (!c.erp.email.trim()) p.push('Gmail address');
  c.questions.slice(0, 3).forEach((q, i) => {
    if (!q.q.trim() || !q.a) p.push(`security question ${i + 1}`);
  });
  if (c.gmail.method === 'api' && !c.gmail.clientId.trim()) p.push('Google OAuth client ID (Gmail API mode)');
  return p;
}

export async function log(msg, level = 'info') {
  const { logs = [] } = await chrome.storage.local.get('logs');
  logs.push({ t: Date.now(), level, msg: String(msg) });
  await chrome.storage.local.set({ logs: logs.slice(-300) });
  (level === 'error' ? console.error : console.log)('[ERP]', msg);
}
