import { monthLabel, shortDmy } from '../lib/mess.js';

// "Oni-chan", the onigiri mascot. Moods: happy, sleepy, worried, thinking, idle.

const EYES = {
  happy: `
    <path d="M37 63 q7 -9 14 0" class="ink" fill="none" stroke-width="3.4" stroke-linecap="round"/>
    <path d="M69 63 q7 -9 14 0" class="ink" fill="none" stroke-width="3.4" stroke-linecap="round"/>`,
  sleepy: `
    <path d="M37 61 q7 6 14 0" class="ink" fill="none" stroke-width="3" stroke-linecap="round"/>
    <path d="M69 61 q7 6 14 0" class="ink" fill="none" stroke-width="3" stroke-linecap="round"/>`,
  worried: `
    <path d="M36 50 l12 4" class="ink" stroke-width="2.6" stroke-linecap="round"/>
    <path d="M84 50 l-12 4" class="ink" stroke-width="2.6" stroke-linecap="round"/>
    ${bigEye(44, 64)}${bigEye(76, 64)}`,
  thinking: `${bigEye(44, 62, -2)}${bigEye(76, 62, -2)}`,
  idle: `${bigEye(44, 62)}${bigEye(76, 62)}`,
};

const MOUTH = {
  happy: `<path d="M53 72 q7 9 14 0 z" fill="#ff6f9f" class="ink" stroke-width="2.2" stroke-linejoin="round"/>`,
  sleepy: `<ellipse cx="60" cy="75" rx="3" ry="3.6" fill="#ff8fb4" class="ink" stroke-width="2"/>`,
  worried: `<path d="M51 77 q3 -4 6 0 t6 0 t6 0" fill="none" class="ink" stroke-width="2.4" stroke-linecap="round"/>`,
  thinking: `<path d="M55 75 q5 -3 10 0" fill="none" class="ink" stroke-width="2.4" stroke-linecap="round"/>`,
  idle: `<path d="M54 72 q3 4 6 0 q3 4 6 0" fill="none" class="ink" stroke-width="2.4" stroke-linecap="round"/>`,
};

const EXTRA = {
  happy: `
    <g class="m-sparkle"><path d="M104 22 l3 8 8 3 -8 3 -3 8 -3 -8 -8 -3 8 -3z" fill="#ffd36e"/></g>
    <g class="m-sparkle d2"><path d="M14 34 l2 5 5 2 -5 2 -2 5 -2 -5 -5 -2 5 -2z" fill="#9fe7ff"/></g>`,
  sleepy: `<text x="88" y="30" class="m-zzz">z</text><text x="98" y="20" class="m-zzz d2">Z</text>`,
  worried: `<path class="m-sweat" d="M94 44 q6 10 0 14 q-6 -4 0 -14z" fill="#8fd8ff" stroke="#3b2a4a" stroke-width="1.6"/>`,
  thinking: `<text x="92" y="30" class="m-q">?</text>`,
  idle: '',
};

function bigEye(cx, cy, look = 0) {
  return `
    <ellipse cx="${cx}" cy="${cy}" rx="7" ry="9" fill="#2b1d3a"/>
    <ellipse cx="${cx}" cy="${cy + 4}" rx="5" ry="4" fill="#7a5cff" opacity=".55"/>
    <circle cx="${cx + 2 + look}" cy="${cy - 4}" r="2.8" fill="#fff"/>
    <circle cx="${cx - 2.5 + look}" cy="${cy + 3}" r="1.2" fill="#fff"/>`;
}

export function mascotSVG(mood = 'idle') {
  const m = EYES[mood] ? mood : 'idle';
  return `
<svg class="mascot mood-${m}" viewBox="0 0 120 120" role="img" aria-label="Oni-chan the onigiri mascot, feeling ${m}">
  <defs>
    <clipPath id="oni-body"><path d="M60 12 C73 12 111 78 107 93 C103 107 17 107 13 93 C9 78 47 12 60 12 Z"/></clipPath>
    <radialGradient id="oni-rice" cx="45%" cy="35%" r="70%">
      <stop offset="0" stop-color="#ffffff"/><stop offset="1" stop-color="#f1e9ff"/>
    </radialGradient>
  </defs>
  <style>.ink{stroke:#3b2a4a}</style>
  <g class="m-body">
    <path d="M60 12 C73 12 111 78 107 93 C103 107 17 107 13 93 C9 78 47 12 60 12 Z" fill="url(#oni-rice)" stroke="#3b2a4a" stroke-width="3.2"/>
    <g clip-path="url(#oni-body)">
      <rect x="38" y="84" width="44" height="30" rx="3" fill="#25313a"/>
      <rect x="42" y="88" width="10" height="2" rx="1" fill="#3e5260"/>
      <circle cx="30" cy="40" r="1.6" fill="#e6dcf7"/><circle cx="88" cy="46" r="1.6" fill="#e6dcf7"/><circle cx="70" cy="28" r="1.4" fill="#e6dcf7"/>
    </g>
    <ellipse cx="33" cy="74" rx="7" ry="4" fill="#ff9ec4" opacity=".75"/>
    <ellipse cx="87" cy="74" rx="7" ry="4" fill="#ff9ec4" opacity=".75"/>
    <g class="m-eyes">${EYES[m]}</g>
    ${MOUTH[m]}
  </g>
  ${EXTRA[m]}
</svg>`;
}

/** What the mascot says, and which mood, for the current state. */
export function mascotLine(cfg, st, problems, busy) {
  if (busy) return { mood: 'thinking', text: 'Working on it! Signing in and peeking at the mess page...' };
  if (problems.length) return { mood: 'worried', text: `Hi! I still need your ${problems[0]} before I can help.` };
  if (st.credError) return { mood: 'worried', text: `ERP did not like your details: ${st.credError} Fix them and press Save, then I will start again.` };
  const lr = st.lastRun;
  const now = new Date();
  const month = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  if (st.noMessDone && st.noMessDone.month === month) {
    if (st.noMessDone.status === 'RESTRICTED') return { mood: 'idle', text: 'ERP locks mess changes for this month (vacation). Nothing to do, see you next month!' };
    return st.noMessDone.status === 'DONE'
      ? { mood: 'happy', text: 'No Mess is selected for this month. Enjoy the outside food!' }
      : { mood: 'thinking', text: 'I submitted No Mess this month, but ERP gave no clear receipt. Please double-check once.' };
  }
  if (!lr) return { mood: 'idle', text: 'All set up? Press "Test login" once so we know everything works!' };
  if (lr.verdict === 'STOPPED') return { mood: 'idle', text: `${lr.detail} Ready when you are!` };
  if (!lr.ok) return { mood: 'worried', text: `Last run tripped: ${lr.detail}` };
  if (lr.verdict === 'AVAILABLE') return { mood: 'happy', text: 'The No Mess portal is OPEN! Go go go!' };
  if (lr.verdict === 'FULL') return { mood: 'worried', text: 'No Mess seats are all taken this month. I will keep watching in case some free up.' };
  if (lr.verdict === 'NO_OPTION') return { mood: 'worried', text: 'The portal is open, but ERP offers no No Mess option this month.' };
  if (lr.verdict === 'UNKNOWN') return { mood: 'thinking', text: 'I reached the mess page but could not read it. Have a look yourself?' };
  if (lr.verdict === 'LOGGED_IN') return { mood: 'happy', text: 'Logged in to ERP for you. Easy!' };
  if (lr.verdict === 'OPENED') return { mood: 'happy', text: `Done! ${lr.detail}` };
  if (st.skipMonth === month) return { mood: 'idle', text: 'Mess month it is! I will still watch the portal and ping you, but I will not select No Mess.' };
  const r = st.mess && st.mess.radar;
  if (r) return { mood: 'sleepy', text: `Not open yet, but ERP already lists the ${monthLabel(r.month, r.year)} window: ${shortDmy(r.start)} to ${shortDmy(r.end)}. I will pounce on day one!` };
  return { mood: 'sleepy', text: 'Portal is not open yet. I will check again on my next round.' };
}
