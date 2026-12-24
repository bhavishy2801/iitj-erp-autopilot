// Phone alerts through ntfy (free app for Android/iOS, https://ntfy.sh). You subscribe to a topic name
// in the app; the extension posts short status lines to it. No credentials or ERP data are ever sent,
// only messages like "No Mess portal is OPEN". Pick a long random topic: anyone who knows it can read it.
import { log } from './storage.js';

export async function pushPhone(cfg, title, message, { priority = 'default', tags = [] } = {}) {
  const topic = (cfg.notify && cfg.notify.ntfyTopic ? cfg.notify.ntfyTopic : '').trim();
  if (!topic) return false;
  try {
    const r = await fetch('https://ntfy.sh/' + encodeURIComponent(topic), {
      method: 'POST',
      signal: AbortSignal.timeout(10000), // a slow network must not hold up the run
      body: String(message).slice(0, 500),
      headers: {
        // header values must be plain Latin-1 text
        Title: String(title).replace(/[^\x20-\x7e]/g, '').slice(0, 120),
        Priority: priority,
        Tags: tags.join(','),
      },
    });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return true;
  } catch (e) {
    await log('Phone alert failed: ' + (e.message || e), 'warn');
    return false;
  }
}

export function makeTopic() {
  const a = new Uint8Array(9);
  crypto.getRandomValues(a);
  return 'erp-nomess-' + [...a].map((b) => b.toString(36).padStart(2, '0')).join('').slice(0, 14);
}
