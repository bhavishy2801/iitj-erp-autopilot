// Fetches the ERP OTP from the user's IITJ Gmail.
// Two methods:
//  - "api":  Gmail API (read-only scope) via Google OAuth. Most reliable. Needs a one-time OAuth client ID.
//  - "feed": Gmail's Atom inbox feed using the Google session already signed in to this Chrome profile.
//            Zero setup; needs you to stay signed in to the IITJ Google account in Chrome.
// Your Google password is never stored: Google blocks scripted password sign-in (and 2-step verification
// would break it anyway), so access is granted through Google's own sign-in instead.

import { getState, patchState, log } from './storage.js';
import { sleep, extractOtp, decodeEntities, htmlToText } from './util.js';

const SCOPE = 'https://www.googleapis.com/auth/gmail.readonly';
const OTP_HINT = /otp|one[\s-]*time|verification\s*code|pass\s*code|login\s*code/i;

let clockOffset = 0; // Google's clock minus this computer's, in ms

function syncClock(r) {
  const t = Date.parse(r.headers.get('date') || '');
  if (t) clockOffset = t - Date.now();
}

export function redirectUri() {
  return chrome.identity.getRedirectURL('oauth2');
}

// ---------- Gmail API ----------

async function authFlow(cfg, interactive) {
  const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  url.searchParams.set('client_id', cfg.gmail.clientId.trim());
  url.searchParams.set('response_type', 'token');
  url.searchParams.set('redirect_uri', redirectUri());
  url.searchParams.set('scope', SCOPE);
  url.searchParams.set('login_hint', cfg.erp.email.trim());
  url.searchParams.set('include_granted_scopes', 'true');
  if (!interactive) url.searchParams.set('prompt', 'none');
  const resp = await chrome.identity.launchWebAuthFlow({ url: url.toString(), interactive });
  const params = new URLSearchParams(new URL(resp).hash.slice(1));
  if (params.get('error')) throw new Error('Google sign-in: ' + params.get('error'));
  const token = params.get('access_token');
  if (!token) throw new Error('Google sign-in returned no token');
  const expiry = Date.now() + (Number(params.get('expires_in')) || 3600) * 1000;
  const prof = await apiGet('users/me/profile', token);
  const email = String(prof.emailAddress || '').toLowerCase();
  if (email !== cfg.erp.email.trim().toLowerCase()) {
    throw new Error(`Signed in to Gmail as ${email}, but the OTP goes to ${cfg.erp.email}. Connect the right account.`);
  }
  await patchState({ gmailToken: { token, expiry, email } });
  return token;
}

export async function connectGmail(cfg) {
  if (!cfg.gmail.clientId.trim()) throw new Error('Enter the OAuth client ID first.');
  await authFlow(cfg, true);
  return true;
}

async function getToken(cfg) {
  const st = await getState();
  const t = st.gmailToken;
  if (t && t.token && t.expiry > Date.now() + 60000 && t.email === cfg.erp.email.trim().toLowerCase()) return t.token;
  // Silent refresh (works while you're signed in to that Google account in Chrome).
  return authFlow(cfg, false);
}

async function apiGet(path, token) {
  const r = await fetch('https://gmail.googleapis.com/gmail/v1/' + path, {
    headers: { Authorization: 'Bearer ' + token },
    signal: AbortSignal.timeout(10000), // a stuck request must not end the whole wait
    cache: 'no-store',
  });
  syncClock(r);
  if (r.status === 401) {
    await patchState({ gmailToken: null });
    const e = new Error('Gmail token expired');
    e.code = 401;
    throw e;
  }
  if (!r.ok) throw new Error(`Gmail API ${r.status}: ${(await r.text()).slice(0, 200)}`);
  return r.json();
}

function b64url(s) {
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/'));
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  return new TextDecoder('utf-8').decode(bytes);
}

function bodyText(payload) {
  let plain = '';
  let html = '';
  const walk = (p) => {
    if (!p) return;
    if (p.body && p.body.data) {
      if (p.mimeType === 'text/plain') plain += b64url(p.body.data) + '\n';
      else if (p.mimeType === 'text/html') html += b64url(p.body.data) + '\n';
    }
    (p.parts || []).forEach(walk);
  };
  walk(payload);
  return plain || htmlToText(html);
}

async function listApi(cfg, sinceMs) {
  let token = await getToken(cfg);
  const after = Math.floor((sinceMs + clockOffset - 120000) / 1000);
  const path = `users/me/messages?maxResults=10&includeSpamTrash=true&q=${encodeURIComponent('after:' + after)}`;
  let found;
  try {
    found = await apiGet(path, token);
  } catch (e) {
    if (e.code !== 401) throw e;
    token = await getToken(cfg);
    found = await apiGet(path, token);
  }
  return Promise.all(
    (found.messages || []).map(async ({ id }) => {
      const full = await apiGet(`users/me/messages/${id}?format=full`, token);
      const h = (n) => ((full.payload.headers || []).find((x) => x.name.toLowerCase() === n) || {}).value || '';
      return { id, when: Number(full.internalDate) || 0, from: h('from'), subject: h('subject'), body: bodyText(full.payload) };
    })
  );
}

// ---------- Atom feed ----------

function tag(xml, name) {
  const m = xml.match(new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`, 'i'));
  return m ? decodeEntities(m[1]).trim() : '';
}

async function fetchFeed(u) {
  const r = await fetch(`https://mail.google.com/mail/u/${u}/feed/atom?_=${Date.now()}`, {
    credentials: 'include',
    signal: AbortSignal.timeout(10000),
    cache: 'no-store',
  });
  if (!r.ok) return null;
  syncClock(r);
  const xml = await r.text();
  if (!/<feed/i.test(xml)) return null;
  return xml;
}

/** Find the /mail/u/N/ index of the IITJ account in this Chrome profile. */
export async function findFeedAccount(cfg) {
  const email = cfg.erp.email.trim().toLowerCase();
  const st = await getState();
  const order = [st.feedIndex, 0, 1, 2, 3, 4, 5, 6, 7].filter((v, i, a) => v != null && a.indexOf(v) === i);
  for (const u of order) {
    const xml = await fetchFeed(u).catch(() => null);
    if (xml && tag(xml, 'title').toLowerCase().includes(email)) {
      if (st.feedIndex !== u) await patchState({ feedIndex: u });
      return { index: u, xml };
    }
  }
  throw new Error(`${cfg.erp.email} is not signed in to Gmail in this Chrome profile (open mail.google.com and sign in).`);
}

/** Codes in an opened Gmail conversation, newest message first. Waits for a code that is not in `stale`,
 *  because Gmail can show the older messages of a conversation before it has loaded the new one.
 *  `partial` is the visible start of a code that was cut off in the feed, if any. */
async function readCodesInTab(link, stale, partial, stopped) {
  const wanted = (link.match(/[?&]message_id=([0-9a-f]+)/i) || [])[1] || '';
  let tab;
  try {
    tab = await chrome.tabs.create({ url: link, active: false });
  } catch (e) {
    // Chrome running in the background with no window open.
    tab = (await chrome.windows.create({ url: link, focused: false, state: 'minimized' })).tabs[0];
  }
  let codes = [];
  try {
    let shownAt = 0;
    for (let i = 0; i < 25 && !stopped(); i++) {
      await sleep(1000);
      const [res] = await chrome.scripting
        .executeScript({
          target: { tabId: tab.id },
          args: [wanted],
          func: (id) => {
            const all = [...document.querySelectorAll('.a3s, .ii.gt')].map((n) => n.innerText).filter((t) => t.trim());
            const own = id && document.querySelector(`[data-legacy-message-id="${id}"] .a3s`);
            return { texts: [all[all.length - 1] || '', own ? own.innerText : ''], own: !!own };
          },
        })
        .catch(() => [{}]);
      const page = (res && res.result) || { texts: [], own: false };
      codes = page.texts.map(extractOtp).filter((c) => c && c.startsWith(partial));
      if (page.texts[0] && !shownAt) shownAt = Date.now();
      const ready = !wanted || page.own || Date.now() - shownAt > 8000; // the message the feed pointed to is on screen
      if (ready && codes.some((c) => !stale.has(c))) break;
      if (shownAt && Date.now() - shownAt > 10000) break;
    }
    return codes;
  } finally {
    chrome.tabs.remove(tab.id).catch(() => {});
  }
}

/** Finds the OTP email through Gmail's own search in a background tab. The feed lists unread mail only, so this
 *  is what finds an email that was already opened (on your phone, say) or that Gmail filed elsewhere.
 *  Only messages received after `clicked` count. Returns their codes, newest first. */
async function searchCodesInTab(cfg, clicked, stopped) {
  const { feedIndex } = await getState();
  const base = `https://mail.google.com/mail/u/${feedIndex || 0}/`;
  const url = base + '#search/' + encodeURIComponent('in:anywhere newer_than:1d (otp OR "one time password" OR "verification code")');
  let tab;
  try {
    tab = await chrome.tabs.create({ url, active: false });
  } catch (e) {
    tab = (await chrome.windows.create({ url, focused: false, state: 'minimized' })).tabs[0];
  }
  const run = async (func, args) => {
    const [r] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func, args }).catch(() => []);
    return (r && r.result) || null;
  };
  try {
    let hit = null;
    for (let i = 0; i < 15 && !hit && !stopped(); i++) {
      await sleep(1000);
      const rows = await run(
        (email) =>
          document.title.toLowerCase().includes(email) // the right account
            ? [...document.querySelectorAll('tr [data-legacy-last-message-id]')].map((n) => ({
                msg: n.getAttribute('data-legacy-last-message-id'),
                thread: n.getAttribute('data-legacy-thread-id'),
              }))
            : [],
        [cfg.erp.email.trim().toLowerCase()]
      );
      // Gmail message ids start with the time of arrival in ms (first 11 hex digits).
      hit = (rows || [])
        .filter((r) => /^[0-9a-f]{16}$/.test(r.msg || '') && r.thread)
        .map((r) => ({ ...r, when: parseInt(r.msg.slice(0, 11), 16) }))
        .filter((r) => r.when >= clicked - 5000)
        .sort((a, b) => b.when - a.when)[0];
    }
    if (!hit) return [];
    await run((h) => void (location.hash = h), ['#all/' + hit.thread]);
    let codes = [];
    for (let i = 0; i < 12 && !stopped(); i++) {
      await sleep(1000);
      const mail = await run(
        (id) => {
          const n = document.querySelector(`[data-legacy-message-id="${id}"]`);
          const body = n && n.querySelector('.a3s');
          return body ? { from: [...n.querySelectorAll('[email]')].map((x) => x.getAttribute('email')).join(' '), text: body.innerText } : null;
        },
        [hit.msg]
      );
      if (!mail || !mail.text.trim()) continue;
      const f = cfg.gmail.senderFilter.trim().toLowerCase();
      if (f && f.includes('@') && mail.from && !mail.from.toLowerCase().includes(f)) return [];
      codes = [extractOtp(mail.text)].filter(Boolean);
      break;
    }
    return codes;
  } finally {
    chrome.tabs.remove(tab.id).catch(() => {});
  }
}

async function listFeed(cfg) {
  const { xml } = await findFeedAccount(cfg);
  return [...xml.matchAll(/<entry>([\s\S]*?)<\/entry>/gi)].map((x) => {
    const e = x[1];
    const linkM = e.match(/<link[^>]*href="([^"]+)"/i);
    return {
      id: tag(e, 'id'),
      // A conversation can keep its first date in "issued", so use the later of the two.
      when: Math.max(Date.parse(tag(e, 'issued')) || 0, Date.parse(tag(e, 'modified')) || 0),
      from: tag(e, 'name') + ' ' + tag(e, 'email'),
      subject: tag(e, 'title'),
      body: tag(e, 'summary'),
      link: linkM ? decodeEntities(linkM[1]).replace(/^http:/, 'https:') : '',
    };
  });
}

// ---------- shared ----------

function senderOk(cfg, m) {
  const f = cfg.gmail.senderFilter.trim().toLowerCase();
  return !f || m.from.toLowerCase().includes(f);
}

const list = (method, cfg, sinceMs) => (method === 'api' ? listApi(cfg, sinceMs) : listFeed(cfg));
// Includes the text: a conversation can keep its id and date when a new OTP joins it.
const keyOf = (m) => `${m.id}|${m.when}|${m.body}`;

/** OTP emails only, newest first. */
function otpMails(cfg, msgs) {
  return msgs.filter((m) => senderOk(cfg, m) && OTP_HINT.test(m.subject + ' ' + m.body)).sort((a, b) => b.when - a.when);
}

/** Code in the listed text. Feed text is cut after about 100 characters, so digits right at its end may be
 *  only part of the code: those do not count, and the email gets opened instead. */
function listedCode(m) {
  return cutCode(m) ? null : extractOtp(m.subject + '\n' + m.body);
}

/** Digits at the very end of feed text, or ''. */
function cutCode(m) {
  return (m.link && (m.body.match(/(\d+)[\s.\u2026]*$/) || [])[1]) || '';
}

function methods(cfg) {
  const m = cfg.gmail.method;
  if (m === 'api') return ['api'];
  if (m === 'feed') return ['feed'];
  return cfg.gmail.clientId.trim() ? ['api', 'feed'] : ['feed'];
}

/** Remember which OTP emails and codes exist already. Call right before "Send OTP", so that an older,
 *  still unread OTP can never be mistaken for the new one. */
export async function snapshotOtpMail(cfg) {
  const { otpCodes = [] } = await chrome.storage.session.get('otpCodes');
  const snap = { ids: new Set(), keys: new Set(), codes: new Set(otpCodes) };
  await Promise.all(
    methods(cfg).map(async (method) => {
      const mails = await list(method, cfg, Date.now() - 15 * 60000).catch(() => []); // problems are reported by waitForOtp
      for (const m of otpMails(cfg, mails)) {
        snap.keys.add(keyOf(m));
        snap.ids.add(m.id);
        const code = listedCode(m);
        if (code) snap.codes.add(code);
      }
    })
  );
  return snap;
}

/** Codes that were used once are never the next one. Kept in memory only, until Chrome closes. */
async function rememberCode(code) {
  const { otpCodes = [] } = await chrome.storage.session.get('otpCodes');
  await chrome.storage.session.set({ otpCodes: [...otpCodes.filter((c) => c !== code), code].slice(-10) });
}

const DOUBT_MS = 25000;
const SEARCH_AFTER_MS = 15000; // with nothing in the feed by then, look through Gmail itself
const FEED_TRIES = 5;

/** Wait for the OTP email caused by a "Send OTP" click at `sinceMs`. `before` is the snapshotOtpMail() result
 *  from just before it. Returns the code or throws. `stopped()` turning true ends the wait early. */
export async function waitForOtp(cfg, sinceMs, before, { timeoutMs = 150000, stopped = () => false } = {}) {
  const deadline = Date.now() + timeoutMs;
  const errors = {};
  const ms = methods(cfg);
  let doubt = null; // a code that looks old; used only if nothing better arrives (ERP may resend the same code)
  let toldOld = false;
  let nextSearch = Date.now() + SEARCH_AFTER_MS;
  const use = async (code, method) => {
    await rememberCode(code);
    await log(`OTP received from Gmail (${{ api: 'Gmail API', feed: 'inbox feed', search: 'Gmail search' }[method]}).`);
    return code;
  };
  while (Date.now() < deadline) {
    if (stopped()) throw new Error('Stopped.');
    for (const method of ms) {
      if (errors[method] && errors[method].fatal) continue;
      try {
        const mails = otpMails(cfg, await list(method, cfg, sinceMs));
        delete errors[method];
        if (stopped()) throw new Error('Stopped.');
        const clicked = sinceMs + clockOffset; // on Google's clock, like the email times
        const fresh = mails.filter((m) => !before.keys.has(keyOf(m)) && (before.ids.has(m.id) || m.when > clicked - 120000));
        if (mails.length > fresh.length && !toldOld) {
          toldOld = true;
          await log('Ignoring older OTP emails in the inbox; waiting for the new one.');
        }
        const m = fresh[0]; // newest: ERP accepts only its latest OTP
        if (m) {
          let codes = [listedCode(m)].filter(Boolean);
          if (m.link && !codes.some((c) => !before.codes.has(c))) codes = [...(await readCodesInTab(m.link, before.codes, cutCode(m), stopped)), ...codes];
          if (stopped()) throw new Error('Stopped.');
          const code = codes.find((c) => !before.codes.has(c));
          if (code && (before.ids.has(m.id) || m.when >= clicked - 5000)) return await use(code, method);
          if (code || codes[0]) doubt = { code: code || codes[0], method, at: doubt ? doubt.at : Date.now() };
        }
      } catch (e) {
        if (stopped()) throw e;
        const msg = String(e.message || e);
        if (!errors[method] || errors[method].msg !== msg) await log(`Gmail (${method}): ${msg}`, 'warn');
        // Account / auth problems won't fix themselves within this run.
        // The feed can also fail for a moment, so only repeated failures count as "not signed in".
        const tries = ((errors[method] && errors[method].tries) || 0) + 1;
        const fatal = (/not signed in/i.test(msg) && tries >= FEED_TRIES) || /Signed in to Gmail as|Google sign-in|interaction.required|login.required|consent|could not be loaded|did not approve|invalid_client|unauthorized_client/i.test(msg);
        errors[method] = { msg, fatal, tries };
      }
    }
    if (!doubt && Date.now() > nextSearch && ms.includes('feed') && !(errors.feed && errors.feed.fatal)) {
      const codes = await searchCodesInTab(cfg, sinceMs + clockOffset, stopped).catch(() => []);
      if (stopped()) throw new Error('Stopped.');
      const code = codes.find((c) => !before.codes.has(c));
      if (code) return use(code, 'search');
      if (codes[0]) doubt = { code: codes[0], method: 'search', at: Date.now() };
      nextSearch = Date.now() + 20000;
    }
    if (doubt && Date.now() - doubt.at > DOUBT_MS) return use(doubt.code, doubt.method);
    if (ms.every((m) => errors[m] && errors[m].fatal)) break;
    await sleep(3000);
  }
  const why = Object.entries(errors)
    .map(([k, v]) => `${k}: ${v.msg}`)
    .join(' | ');
  throw new Error('OTP email not found in Gmail' + (why ? ` (${why})` : ' within the time limit'));
}

/** For the options page "Test Gmail" button. */
export async function testGmail(cfg) {
  const out = [];
  for (const method of methods(cfg)) {
    try {
      if (method === 'api') {
        await getToken(cfg);
        out.push(`Gmail API: OK (${cfg.erp.email})`);
      } else {
        const { index, xml } = await findFeedAccount(cfg);
        const n = (xml.match(/<entry>/gi) || []).length;
        out.push(`Inbox feed: OK (${cfg.erp.email} is account #${index}, ${n} unread)`);
      }
    } catch (e) {
      out.push(`${method === 'api' ? 'Gmail API' : 'Inbox feed'}: FAILED - ${e.message || e}`);
    }
  }
  return out;
}
