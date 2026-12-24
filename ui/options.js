import { getConfig, saveConfig, getState, setupProblems } from '../lib/storage.js';
import { connectGmail, testGmail, redirectUri } from '../lib/gmail.js';
import { makeTopic } from '../lib/push.js';
import { sleep, ym, slotHours } from '../lib/util.js';
import { monthLabel } from '../lib/mess.js';
import { dotClass, nextCheckText, messSummary } from './messinfo.js';
import { mascotSVG, mascotLine } from './mascot.js';
import { startSky, addScenery, startPetals, revealOnScroll, ripples, typeInto } from './fx.js';

const $ = (id) => document.getElementById(id);
let emailTouched = false;
let lastMood = '';

function setStatus(el, text, kind = '') {
  el.textContent = text;
  el.className = 'status ' + kind;
}

let toastTimer;
function toast(text, bad = false) {
  const t = $('toast');
  t.textContent = text;
  t.className = 'toast show' + (bad ? ' bad' : '');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.className = 'toast'), 4200);
}

function renderQA(questions) {
  const box = $('qaList');
  box.innerHTML = '';
  questions.slice(0, 3).forEach((q, i) => {
    const row = document.createElement('div');
    row.className = 'qa';
    row.innerHTML = `
      <div class="num">${i + 1}</div>
      <div><label for="q${i}">Question</label><input type="text" id="q${i}" autocomplete="off" placeholder="Exactly as ERP shows it" /></div>
      <div><label for="a${i}">Answer</label><input type="password" id="a${i}" autocomplete="new-password" placeholder="Your answer" /></div>`;
    box.appendChild(row);
    row.querySelector(`#q${i}`).value = q.q;
    const a = row.querySelector(`#a${i}`);
    a.value = q.a;
    a.addEventListener('focus', () => (a.type = 'text'));
    a.addEventListener('blur', () => (a.type = 'password'));
  });
}

// ---------- shortcuts editor ----------
function scRow(sc = { name: '', path: [] }) {
  const row = document.createElement('div');
  row.className = 'sc-row';
  row.innerHTML = `
    <input type="text" class="sc-name" placeholder="Button name, e.g. Attendance" />
    <input type="text" class="sc-path" placeholder="Menu path, e.g. Academic > Attendance" />
    <button type="button" class="danger" title="Remove">✕</button>`;
  row.querySelector('.sc-name').value = sc.name;
  row.querySelector('.sc-path').value = sc.path.join(' > ');
  row.querySelector('button').addEventListener('click', () => row.remove());
  return row;
}
function renderShortcuts(list) {
  const box = $('scList');
  box.innerHTML = '';
  list.forEach((s) => box.appendChild(scRow(s)));
  if (!list.length) box.appendChild(scRow());
}
function readShortcuts() {
  return [...document.querySelectorAll('.sc-row')]
    .map((r) => ({
      name: r.querySelector('.sc-name').value.trim(),
      path: r.querySelector('.sc-path').value.split('>').map((s) => s.trim()).filter(Boolean),
    }))
    .filter((s) => s.path.length)
    .map((s) => ({ name: s.name || s.path[s.path.length - 1], path: s.path }))
    .slice(0, 12);
}

// Real menu items of the IITJ ERP (Academic and HMC modules).
const ERP_MENU = [
  ['Attendance', 'Academic', 'Attendance Details'],
  ['My Grades', 'Academic', 'My Grades'],
  ['Pre-Major Total', 'Academic', 'Pre-Major Total'],
  ['My Subjects', 'Academic', 'My Subjects'],
  ['Subject Registration', 'Academic', 'Subject Registration'],
  ['Fees', 'Academic', 'Student Fees'],
  ['Mess Bill', 'HMC', 'Mess Bill (Students)'],
  ['Mess Selection', 'HMC', 'Student Mess Selection'],
  ['Mess-Off Application', 'Academic', 'Apply For Mess-Off Application'],
  ['Bonafide Certificate', 'Academic', 'Apply for Bonafied Certificate'],
  ['Hostel Room', 'HMC', 'Hostel Room Application'],
  ['Student Profile', 'Academic', 'Student Profile'],
  ['ID Card', 'Academic', 'ID Card Application'],
  ['No Dues', 'Academic', 'No Dues Request'],
  ['Feedback Form', 'Academic', 'Feedback Form'],
];
function renderChips() {
  const box = $('scChips');
  for (const [name, ...path] of ERP_MENU) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'chip';
    b.textContent = '+ ' + name;
    b.title = path.join(' > ');
    b.addEventListener('click', () => {
      const rows = [...document.querySelectorAll('.sc-row')];
      if (rows.some((r) => r.querySelector('.sc-path').value.replace(/\s+/g, ' ').trim() === path.join(' > '))) return toast(`${name} is already there.`);
      const empty = rows.find((r) => !r.querySelector('.sc-name').value.trim() && !r.querySelector('.sc-path').value.trim());
      const row = scRow({ name, path });
      if (empty) empty.replaceWith(row);
      else $('scList').appendChild(row);
      toast(`Added ${name}. Press Save to keep it.`);
    });
    box.appendChild(b);
  }
}

function updateSlotNote() {
  const n = Number((document.querySelector('input[name=tpd]:checked') || {}).value || 1);
  const hs = slotHours(parseInt($('hour').value, 10) || 0, n);
  $('slotNote').textContent = `Checks run at ${hs.map((h) => `${String(h).padStart(2, '0')}:00`).join(', ')} each day of the window. More checks catch a portal that opens mid-day sooner.`;
}

async function load() {
  const c = await getConfig();
  $('loginId').value = c.erp.loginId;
  $('password').value = c.erp.password;
  $('email').value = c.erp.email;
  emailTouched = !!c.erp.email && c.erp.email.toLowerCase() !== `${c.erp.loginId.toLowerCase()}@iitj.ac.in`;
  renderQA(c.questions);
  $('method').value = c.gmail.method;
  $('clientId').value = c.gmail.clientId;
  $('sender').value = c.gmail.senderFilter;
  $('enabled').checked = c.schedule.enabled;
  $('autoSelect').checked = c.schedule.autoSelect;
  $('startDay').value = c.schedule.startDay;
  $('hour').value = c.schedule.hour;
  (document.querySelector(`input[name=rush][value="${c.schedule.rush}"]`) || document.querySelector('input[name=rush][value="0"]')).checked = true;
  const tpd = document.querySelector(`input[name=tpd][value="${c.schedule.timesPerDay}"]`) || document.querySelector('input[name=tpd][value="1"]');
  tpd.checked = true;
  $('notifyNA').checked = c.schedule.notifyNotAvailable;
  $('closeTab').checked = c.schedule.closeTabAfter;
  $('ntfyTopic').value = c.notify.ntfyTopic;
  $('phoneNA').checked = c.notify.phoneOnNotOpen;
  $('loginButton').checked = c.helper.loginButton;
  $('autoOnVisit').checked = c.helper.autoOnVisit;
  renderShortcuts(c.shortcuts);
  $('navSteps').value = c.advanced.navSteps.join('\n');
  $('posRe').value = c.advanced.positiveRegex;
  $('negRe').value = c.advanced.negativeRegex;
  $('redirect').textContent = redirectUri();
  updateSlotNote();
  await refreshState();
}

function readForm(base) {
  const c = structuredClone(base);
  c.erp.loginId = $('loginId').value.trim();
  c.erp.password = $('password').value;
  c.erp.email = $('email').value.trim().toLowerCase();
  c.questions = [0, 1, 2].map((i) => ({ q: $(`q${i}`).value.trim(), a: $(`a${i}`).value }));
  c.gmail.method = $('method').value;
  c.gmail.clientId = $('clientId').value.trim();
  c.gmail.senderFilter = $('sender').value.trim();
  c.schedule.enabled = $('enabled').checked;
  c.schedule.autoSelect = $('autoSelect').checked;
  c.schedule.startDay = Math.min(31, Math.max(1, parseInt($('startDay').value, 10) || 24));
  c.schedule.hour = Math.min(23, Math.max(0, parseInt($('hour').value, 10) || 0));
  c.schedule.timesPerDay = Number((document.querySelector('input[name=tpd]:checked') || {}).value || 1);
  c.schedule.rush = Number((document.querySelector('input[name=rush]:checked') || {}).value || 0);
  c.schedule.notifyNotAvailable = $('notifyNA').checked;
  c.schedule.closeTabAfter = $('closeTab').checked;
  c.notify.ntfyTopic = $('ntfyTopic').value.trim();
  c.notify.phoneOnNotOpen = $('phoneNA').checked;
  c.helper.loginButton = $('loginButton').checked;
  c.helper.autoOnVisit = $('autoOnVisit').checked;
  c.shortcuts = readShortcuts();
  c.advanced.navSteps = $('navSteps').value.split('\n').map((s) => s.trim()).filter(Boolean);
  if (!c.advanced.navSteps.length) c.advanced.navSteps = ['HMC', 'HMC Information', 'Student Mess Selection'];
  c.advanced.positiveRegex = $('posRe').value.trim();
  c.advanced.negativeRegex = $('negRe').value.trim();
  return c;
}

function validRegex(s) {
  if (!s) return true;
  try {
    new RegExp(s, 'i');
    return true;
  } catch (e) {
    return false;
  }
}

async function save(quiet = false) {
  const c = readForm(await getConfig());
  if (!validRegex(c.advanced.positiveRegex) || !validRegex(c.advanced.negativeRegex)) {
    toast('One of the Advanced regex patterns is invalid.', true);
    return null;
  }
  const qs = c.questions.map((q) => q.q.toLowerCase()).filter(Boolean);
  if (new Set(qs).size !== qs.length) {
    toast('Two security questions are identical. Enter three different ones.', true);
    return null;
  }
  if (c.notify.ntfyTopic && !/^[A-Za-z0-9_-]{6,64}$/.test(c.notify.ntfyTopic)) {
    toast('ntfy topic: use 6 to 64 letters, digits, - or _.', true);
    return null;
  }
  await saveConfig(c);
  await chrome.runtime.sendMessage({ type: 'configSaved' });
  const probs = setupProblems(c);
  if (!quiet || probs.length) toast(probs.length ? 'Saved! Still missing: ' + probs.join(', ') : 'Saved! Setup complete.', probs.length > 0);
  await refreshState();
  return probs.length ? null : c;
}

async function run(mode) {
  const c = await save(true);
  if (!c) return;
  const r = await chrome.runtime.sendMessage({ type: 'run', mode });
  toast(r.error ? r.error : mode === 'login' ? 'Logging in! The ERP tab will open.' : 'Checking in a background tab. Watch the history!', !!r.error);
}

// ERP returns one random question per request, so ask a few times to collect all three.
async function fetchQuestions() {
  const id = $('loginId').value.trim();
  const st = $('fetchStatus');
  if (!id) return setStatus(st, 'Enter your login ID first.', 'bad');
  $('fetchQs').disabled = true;
  setStatus(st, 'Asking ERP...');
  try {
    await fetch('https://erp.iitj.ac.in/SSOAdministration/login.htm', { credentials: 'include', cache: 'no-store' });
    const found = [];
    for (let i = 0; i < 25 && found.length < 3; i++) {
      const r = await fetch('https://erp.iitj.ac.in/SSOAdministration/getSecurityQues.htm', {
        method: 'POST',
        credentials: 'include',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8', 'X-Requested-With': 'XMLHttpRequest' },
        body: 'user_id=' + encodeURIComponent(id),
      });
      const raw = (await r.text()).trim();
      if (!r.ok || raw.length > 400 || /<html|<body|<!doctype/i.test(raw)) throw new Error('ERP returned an unexpected response');
      if (raw.includes('FALSE')) throw new Error('ERP says this login ID is not valid');
      const tmp = document.createElement('div');
      tmp.innerHTML = raw;
      const q = tmp.textContent.replace(/\s+/g, ' ').trim();
      if (q && !found.includes(q)) found.push(q);
      setStatus(st, `Found ${found.length} of 3...`);
      await sleep(500);
    }
    if (!found.length) throw new Error('no questions returned');
    const current = [0, 1, 2].map((i) => ({ q: $(`q${i}`).value.trim(), a: $(`a${i}`).value }));
    const next = found.map((q) => ({ q, a: (current.find((c) => c.q.toLowerCase() === q.toLowerCase()) || {}).a || '' }));
    while (next.length < 3) next.push({ q: '', a: '' });
    renderQA(next);
    setStatus(st, found.length === 3 ? 'Got all 3! Type your answers, then Save.' : `Only got ${found.length}. Type the rest yourself.`, 'ok');
  } catch (e) {
    setStatus(st, `Could not fetch them automatically (${e.message}). Type the questions exactly as ERP shows them.`, 'bad');
  } finally {
    $('fetchQs').disabled = false;
  }
}

function pill(text, kind) {
  const p = document.createElement('span');
  p.className = 'pill ' + kind;
  p.innerHTML = '<span class="dot"></span>';
  p.append(text);
  return p;
}

const fmt = (d) => d.toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

function renderRadar(st) {
  const ms = messSummary(st);
  if (ms) {
    $('rTitle').textContent = ms.title;
    $('rSub').textContent = [ms.sub, ms.at ? 'Read ' + fmt(new Date(ms.at)) : ''].filter(Boolean).join(' · ');
    $('rSeat').hidden = !ms.seats;
    if (ms.seats) {
      const pct = Math.min(100, Math.round((100 * ms.seats.used) / ms.seats.cap));
      $('rSeatFill').style.width = pct + '%';
      $('rSeatFill').className = pct >= 90 ? 'hot' : '';
      $('rSeatTxt').textContent = `${ms.seats.left} of ${ms.seats.cap} No Mess seats left`;
    }
  }
  const hist = (st.mess && st.mess.history) || [];
  const tb = $('mhist');
  tb.innerHTML = hist.length ? '<tr><th>Month</th><th>Mess</th><th>Chosen on</th><th>Note</th></tr>' : '';
  for (const h of hist.slice(0, 8)) {
    const tr = document.createElement('tr');
    if (h.messId === 0) tr.className = 'nomess';
    for (const v of [monthLabel(h.month, h.year), h.mess, h.date.split(' ')[0], h.remarks.toLowerCase().replace(/_/g, ' ')]) {
      const td = document.createElement('td');
      td.textContent = v;
      tr.appendChild(td);
    }
    tb.appendChild(tr);
  }
  $('qrBox').hidden = !st.messQr;
  if (st.messQr) {
    if ($('qrImg').getAttribute('src') !== st.messQr.dataUrl) $('qrImg').src = st.messQr.dataUrl;
    $('qrCap').textContent = `Mess pass: ${st.messQr.mess} · ${monthLabel(st.messQr.month, st.messQr.year)}`;
  }
}

async function refreshState() {
  const st = await getState();
  const c = await getConfig();
  const probs = setupProblems(c);
  const { busy } = await chrome.runtime.sendMessage({ type: 'isBusy' }).catch(() => ({ busy: false }));
  const month = ym();

  $('stopRun').hidden = !busy;
  $('runLogin').hidden = $('runCheck').hidden = busy;

  const line = mascotLine(c, st, probs, busy);
  if (line.mood !== lastMood) {
    $('mascot').innerHTML = mascotSVG(line.mood);
    lastMood = line.mood;
  }
  typeInto($('bubble'), line.text);

  const pills = $('pills');
  pills.innerHTML = '';
  pills.append(pill(probs.length ? 'Setup incomplete' : 'Setup complete', probs.length ? 'bad' : 'ok'));
  if (st.credError) pills.append(pill('Autopilot paused', 'bad'));
  else pills.append(pill(c.schedule.enabled ? 'Autopilot on' : 'Autopilot off', c.schedule.enabled ? 'ok' : 'warn'));
  const skipping = st.skipMonth === month;
  pills.append(pill(skipping ? 'Mess month (no auto-select)' : c.schedule.autoSelect ? 'Auto-select No Mess' : 'Notify only', skipping || !c.schedule.autoSelect ? 'warn' : 'ok'));
  if (c.notify.ntfyTopic) pills.append(pill('Phone alerts', 'ok'));
  if (c.schedule.enabled && !st.credError) pills.append(pill('Next check: ' + nextCheckText(c, st, fmt), ''));
  if (Number(c.schedule.rush)) pills.append(pill(`Rush ${c.schedule.rush} min`, 'ok'));
  renderRadar(st);
  $('skipMonth').textContent = skipping ? 'Turn auto-select back on this month' : 'Skip auto-select this month';

  // history
  const hist = (st.history || []).filter((h) => h.mode === 'check');
  $('stRuns').textContent = hist.length;
  $('stMonth').textContent = hist.filter((h) => ym(new Date(h.at)) === month).length;
  const finished = hist.filter((h) => h.verdict !== 'STOPPED');
  $('stRate').textContent = finished.length ? Math.round((100 * finished.filter((h) => h.ok).length) / finished.length) + '%' : '-';
  $('stDone').textContent = st.noMessDone && st.noMessDone.month === month ? (st.noMessDone.status === 'DONE' ? 'Done' : 'Sent') : 'Not yet';
  const tl = $('timeline');
  const tsig = hist.length + ':' + (hist.length ? hist[hist.length - 1].at : 0);
  if (tl.dataset.sig !== tsig) {
  tl.dataset.sig = tsig;
  tl.innerHTML = '';
  hist.slice(-40).forEach((h, i) => {
    const d = document.createElement('i');
    d.className = dotClass(h);
    d.style.setProperty('--i', i);
    d.title = `${new Date(h.at).toLocaleString()}: ${h.verdict}${h.detail ? ', ' + h.detail : ''}`;
    tl.appendChild(d);
  });
  if (!hist.length) tl.innerHTML = '<span class="note">No checks yet.</span>';
  }

  const { logs = [] } = await chrome.storage.local.get('logs');
  const box = $('log');
  // Rebuild only when the log changed (this runs every 2 seconds).
  const sig = logs.length + ':' + (logs.length ? logs[logs.length - 1].t : 0);
  if (box.dataset.sig !== sig) {
  box.dataset.sig = sig;
  const atBottom = box.scrollTop + box.clientHeight >= box.scrollHeight - 5;
  box.innerHTML = '';
  for (const l of logs.slice(-200)) {
    const d = document.createElement('div');
    d.className = 'lv-' + l.level;
    const t = document.createElement('span');
    t.className = 't';
    t.textContent = new Date(l.t).toLocaleString([], { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit' });
    d.append(t, l.msg);
    box.appendChild(d);
  }
  if (!logs.length) box.textContent = 'Nothing yet. Run a test login to see it in action!';
  if (atBottom) box.scrollTop = box.scrollHeight;
  }

  if (st.snapshot) {
    const s = st.snapshot;
    const snap = $('snap');
    snap.className = '';
    snap.innerHTML = '';
    const p = document.createElement('p');
    p.textContent = `${new Date(s.at).toLocaleString()}: verdict ${s.verdict}${s.reason ? ' (' + s.reason + ')' : ''}`;
    const ev = document.createElement('pre');
    ev.className = 'snap';
    ev.textContent = ['Evidence:', ...(s.evidence.length ? s.evidence : ['(none)']), '', 'Lines mentioning "mess":', ...s.messLines].join('\n');
    const full = document.createElement('pre');
    full.className = 'snap';
    full.textContent = s.text;
    snap.append(p, ev, full);
  }
}

$('loginId').addEventListener('input', () => {
  if (!emailTouched) {
    const id = $('loginId').value.trim().toLowerCase();
    $('email').value = id ? `${id}@iitj.ac.in` : '';
  }
});
$('email').addEventListener('input', () => (emailTouched = true));
$('togglePw').addEventListener('click', () => {
  const p = $('password');
  p.type = p.type === 'password' ? 'text' : 'password';
  $('togglePw').textContent = p.type === 'password' ? 'Show' : 'Hide';
});
$('hour').addEventListener('input', updateSlotNote);
document.querySelectorAll('input[name=tpd]').forEach((r) => r.addEventListener('change', updateSlotNote));
$('fetchQs').addEventListener('click', fetchQuestions);
$('save').addEventListener('click', () => save());
$('stopRun').addEventListener('click', async () => {
  const r = await chrome.runtime.sendMessage({ type: 'stop' });
  toast(r.error || 'Stopped.', !!r.error);
  refreshState();
});
$('runLogin').addEventListener('click', () => run('login'));
$('runCheck').addEventListener('click', () => run('check'));
$('openChromeSettings').addEventListener('click', () => chrome.tabs.create({ url: 'chrome://settings/system' }));
$('skipMonth').addEventListener('click', async () => {
  const r = await chrome.runtime.sendMessage({ type: 'skipMonth' });
  toast(r.skipMonth ? 'Mess month! Auto-select paused until next month.' : 'Auto-select is back on.');
  refreshState();
});
$('genTopic').addEventListener('click', () => {
  $('ntfyTopic').value = makeTopic();
  toast('Topic made. Subscribe to it in the ntfy app, then Save.');
});
$('testPhone').addEventListener('click', async () => {
  if (!(await save(true))) return;
  setStatus($('phoneStatus'), 'Sending...');
  const r = await chrome.runtime.sendMessage({ type: 'testPhone' });
  setStatus($('phoneStatus'), r.error || 'Sent! Check your phone.', r.error ? 'bad' : 'ok');
});
$('addSc').addEventListener('click', () => $('scList').appendChild(scRow()));
renderChips();
$('connect').addEventListener('click', async () => {
  const c = readForm(await getConfig());
  await saveConfig(c);
  setStatus($('gmailStatus'), 'Opening Google sign-in...');
  try {
    await connectGmail(c);
    setStatus($('gmailStatus'), 'Gmail connected (read-only).', 'ok');
  } catch (e) {
    setStatus($('gmailStatus'), 'Connect failed: ' + e.message, 'bad');
  }
});
$('testGmail').addEventListener('click', async () => {
  const c = readForm(await getConfig());
  if (!c.erp.email) return setStatus($('gmailStatus'), 'Enter the Gmail address first.', 'bad');
  await saveConfig(c);
  setStatus($('gmailStatus'), 'Testing...');
  const out = await testGmail(c);
  setStatus($('gmailStatus'), out.join('\n'), out.some((l) => /FAILED/.test(l)) ? 'bad' : 'ok');
});
$('clearLog').addEventListener('click', async () => {
  await chrome.storage.local.set({ logs: [] });
  refreshState();
});
$('wipe').addEventListener('click', async () => {
  if (!confirm('Delete your ERP password, security answers, Gmail token and all settings from this browser?')) return;
  await chrome.storage.local.clear();
  await load();
  toast('All data deleted.');
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && (changes.logs || changes.state)) refreshState();
});
setInterval(refreshState, 5000);

addScenery();
startSky({ stars: 120 });
startPetals(14);
ripples();
load().then(() => revealOnScroll());
