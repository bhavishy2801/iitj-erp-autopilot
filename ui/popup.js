import { getConfig, getState, setupProblems } from '../lib/storage.js';
import { ym } from '../lib/util.js';
import { monthLabel } from '../lib/mess.js';
import { SHORT, dotClass, nextCheckText, messSummary } from './messinfo.js';
import { mascotSVG, mascotLine } from './mascot.js';
import { startSky, addScenery, startPetals, ripples, typeInto } from './fx.js';

const $ = (id) => document.getElementById(id);
const fmt = (d) => d.toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
let lastMood = '';
let scKey = '';

async function render() {
  const c = await getConfig();
  const st = await getState();
  const { busy } = await chrome.runtime.sendMessage({ type: 'isBusy' }).catch(() => ({ busy: false }));
  const probs = setupProblems(c);

  const line = mascotLine(c, st, probs, busy);
  if (line.mood !== lastMood) {
    $('mascot').innerHTML = mascotSVG(line.mood);
    lastMood = line.mood;
  }
  typeInto($('bubble'), line.text);

  const lr = (st.history || []).filter((h) => h.mode === 'check').slice(-1)[0];
  $('last').textContent = lr ? `${SHORT[lr.verdict] || lr.verdict} · ${fmt(new Date(lr.at))}` : 'Never';
  $('next').textContent = nextCheckText(c, st, fmt);

  const ms = messSummary(st);
  $('messCard').hidden = !ms && !st.messQr;
  if (ms) {
    $('mcTitle').textContent = ms.title;
    $('mcSub').textContent = ms.sub + (ms.at ? `${ms.sub ? ' · ' : ''}read ${fmt(new Date(ms.at))}` : '');
    $('seatBar').hidden = !ms.seats;
    if (ms.seats) {
      const pct = Math.min(100, Math.round((100 * ms.seats.used) / ms.seats.cap));
      $('seatFill').style.width = pct + '%';
      $('seatFill').className = pct >= 90 ? 'hot' : '';
      $('seatTxt').textContent = `${ms.seats.left} of ${ms.seats.cap} No Mess seats left`;
    }
  } else {
    $('mcTitle').textContent = 'Run a check to load your mess info';
    $('mcSub').textContent = '';
    $('seatBar').hidden = true;
  }
  $('qrBtn').hidden = !st.messQr;
  if (st.messQr) {
    $('qrImg').src = st.messQr.dataUrl;
    $('qrCap').textContent = `${st.messQr.mess} · ${monthLabel(st.messQr.month, st.messQr.year)}`;
  }

  const tl = $('timeline');
  const checks = (st.history || []).filter((h) => h.mode === 'check').slice(-24);
  // Redraw only when a run was added (render runs every 2 seconds and the dots animate in).
  const sig = checks.map((h) => h.at).join();
  const redraw = tl.dataset.sig !== sig;
  tl.dataset.sig = sig;
  if (redraw) tl.innerHTML = '';
  if (redraw)
    checks.forEach((h, i) => {
      const d = document.createElement('i');
      d.className = dotClass(h);
      d.style.setProperty('--i', i);
      d.title = `${new Date(h.at).toLocaleString()}: ${h.verdict}`;
      tl.appendChild(d);
    });

  const skipping = st.skipMonth === ym();
  $('skip').textContent = skipping ? 'Mess month: turn auto-select back on' : 'Skip auto-select this month';
  $('stop').hidden = !busy;
  $('check').hidden = busy;
  $('check').disabled = $('login').disabled = busy || probs.length > 0;

  const key = JSON.stringify(c.shortcuts) + busy + probs.length;
  if (key !== scKey) {
    scKey = key;
    const box = $('scs');
    box.innerHTML = '';
    for (const s of c.shortcuts) {
      const b = document.createElement('button');
      b.textContent = s.name;
      b.title = s.path.join(' > ');
      b.disabled = busy || probs.length > 0;
      b.addEventListener('click', () => start('goto', s));
      box.appendChild(b);
    }
    $('scWrap').hidden = !c.shortcuts.length;
  }
}

async function start(mode, sc) {
  const r = await chrome.runtime.sendMessage({ type: 'run', mode, path: sc && sc.path, name: sc && sc.name });
  const ok = mode === 'login' ? 'On it! The ERP tab will open.' : mode === 'goto' ? `Opening ${sc.name}...` : 'Checking in the background. You will get a notification.';
  $('msg').textContent = r.error || ok;
  $('msg').className = 'status ' + (r.error ? 'bad' : 'ok');
  render();
}

$('check').addEventListener('click', () => start('check'));
$('stop').addEventListener('click', async () => {
  const r = await chrome.runtime.sendMessage({ type: 'stop' });
  $('msg').textContent = r.error || 'Stopped.';
  $('msg').className = 'status ' + (r.error ? 'bad' : 'ok');
  render();
});
$('qrBtn').addEventListener('click', () => ($('qrOverlay').hidden = false));
$('qrClose').addEventListener('click', () => ($('qrOverlay').hidden = true));
$('qrOverlay').addEventListener('click', (e) => {
  if (e.target === $('qrOverlay')) $('qrOverlay').hidden = true;
});
$('login').addEventListener('click', () => start('login'));
$('settings').addEventListener('click', () => chrome.runtime.openOptionsPage());
$('skip').addEventListener('click', async () => {
  await chrome.runtime.sendMessage({ type: 'skipMonth' });
  render();
});
chrome.storage.onChanged.addListener(render);
setInterval(render, 2000);
addScenery({ skyline: false });
startSky({ stars: 60, shooting: true });
startPetals(7);
ripples();
render();
