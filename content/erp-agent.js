// Injected on demand (isolated world) into erp.iitj.ac.in frames by the background worker.
// It never sees stored credentials except the exact values passed for a single fill command.
(() => {
  if (globalThis.__erpAgent) return;

  const $ = (s) => document.querySelector(s);
  const norm = (s) => String(s || '').replace(/\s+/g, ' ').trim().toLowerCase();
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

  function visible(el) {
    if (!el || !el.isConnected) return false;
    if (!el.getClientRects().length) return false;
    const cs = getComputedStyle(el);
    return cs.visibility !== 'hidden' && cs.display !== 'none' && Number(cs.opacity) !== 0;
  }

  function setVal(el, v) {
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, v);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    el.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true }));
  }

  function readAlerts() {
    try {
      return JSON.parse(sessionStorage.getItem('__erpAutoAlerts') || '[]');
    } catch (e) {
      return [];
    }
  }

  function msgText() {
    const d = $('#msg_div');
    if (d && visible(d)) return norm($('#msg') ? $('#msg').textContent : d.textContent);
    return '';
  }

  function submitBtn() {
    return document.querySelector('#login_form button[type="submit"]');
  }

  const CLICKABLE = 'a,button,[role=button],[role=menuitem],[role=tab],[role=link],[onclick],input[type=button],input[type=submit],summary';
  const CANDIDATES =
    'a,button,[role=button],[role=menuitem],[role=tab],[role=link],[role=treeitem],[onclick],li,span,div,td,th,label,h1,h2,h3,h4,h5,h6,p,b,strong,font,i,small,img[alt],[title],[aria-label],input[type=button],input[type=submit],input[type=image],summary';

  /** Every document/shadow root reachable in this frame (some UI kits render menus in shadow DOM). */
  function roots() {
    const out = [document];
    for (let i = 0; i < out.length && i < 50; i++) {
      for (const el of out[i].querySelectorAll('*')) if (el.shadowRoot) out.push(el.shadowRoot);
    }
    return out;
  }

  function findBest(text) {
    const target = norm(text);
    if (!target) return null;
    const wordRe = new RegExp('(^|[^a-z0-9])' + esc(target) + '($|[^a-z0-9])');
    let best = null;
    const all = roots().flatMap((r) => [...r.querySelectorAll(CANDIDATES)]);
    for (const el of all) {
      const raw = el.tagName === 'INPUT' ? el.value || el.alt : el.innerText || el.textContent;
      const txt = norm(raw);
      const attrs = [el.getAttribute('aria-label'), el.getAttribute('title'), el.getAttribute('alt')].map(norm).filter(Boolean);
      const short = txt && txt.length <= target.length * 3 + 25;
      let base;
      if (txt === target) base = 100;
      else if (attrs.includes(target)) base = 95; // icon/image link named by title/alt/aria-label
      else if (txt && txt.length <= 300 && String(raw).split('\n').map(norm).includes(target)) base = 80; // card whose title line matches, e.g. "HMC\nHostel Management"
      else if (short && txt.startsWith(target) && wordRe.test(txt)) base = 55;
      else if (short && wordRe.test(txt)) base = 40;
      else continue;
      const exact = base >= 80;
      const vis = visible(el);
      const clickable = el.closest(CLICKABLE);
      const score = base + (vis ? 20 : 0) + (clickable ? 10 : 0) - Math.min(el.getElementsByTagName('*').length, 50) * 0.05;
      if (!best || score > best.score) best = { score, exact, el: clickable || el, txt: exact ? target : txt, vis };
    }
    return best;
  }

  function listLinks() {
    const seen = new Set();
    const out = [];
    for (const r of roots()) {
      for (const el of r.querySelectorAll(CLICKABLE + ',li,img[alt]')) {
        const t = norm(el.tagName === 'INPUT' ? el.value : el.innerText || el.getAttribute('title') || el.getAttribute('aria-label') || el.getAttribute('alt'));
        if (!t || t.length > 60 || seen.has(t)) continue;
        seen.add(t);
        out.push(visible(el) ? t : t + ' (hidden)');
        if (out.length >= 120) return out;
      }
    }
    return out;
  }

  function clickEl(el) {
    if (el.tagName === 'A' && (el.getAttribute('target') || '').toLowerCase() === '_blank') el.removeAttribute('target');
    try {
      el.scrollIntoView({ block: 'center' });
    } catch (e) {}
    for (const type of ['mouseover', 'mousedown', 'mouseup']) {
      el.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, view: window }));
    }
    el.click();
  }

  function controlLabel(el) {
    const parts = [];
    if (el.labels) for (const l of el.labels) parts.push(l.innerText);
    // Parent text only when it wraps this one input (else every radio in a group would inherit all labels).
    if (el.parentElement && el.parentElement.querySelectorAll('input,select').length === 1) parts.push(el.parentElement.innerText);
    if (el.nextSibling && el.nextSibling.textContent) parts.push(el.nextSibling.textContent);
    parts.push(el.value || '', el.id || '', el.name || '');
    return parts.join(' ');
  }

  function isDisabled(el) {
    return (
      el.disabled ||
      el.getAttribute('aria-disabled') === 'true' ||
      /(^|\s)disabled(\s|$)/i.test(el.className || '') ||
      !!el.closest('fieldset[disabled]')
    );
  }

  const NO_MESS = /no[\s\-_]*mess/i;

  /** Enabled, visible "No Mess" options / radios / checkboxes (or the already-selected one). */
  function noMessControls(selectedOnly = false) {
    const out = [];
    for (const o of document.querySelectorAll('option')) {
      if (!NO_MESS.test(o.textContent) && !NO_MESS.test(o.value)) continue;
      const sel = o.closest('select');
      if (!sel || o.disabled || isDisabled(sel) || !visible(sel)) continue;
      if (selectedOnly && sel.value !== o.value) continue;
      out.push({ kind: 'option', el: o, sel, label: o.textContent.trim() });
    }
    for (const el of document.querySelectorAll('input[type=radio],input[type=checkbox]')) {
      if (!NO_MESS.test(controlLabel(el))) continue;
      if (isDisabled(el) || !(visible(el) || visible(el.parentElement))) continue;
      if (selectedOnly && !el.checked) continue;
      out.push({ kind: el.type, el, label: norm(controlLabel(el)).slice(0, 60) });
    }
    return out;
  }
  const NEG = [
    /not\s+(?:yet\s+)?(?:open|opened|available|allowed|active|started|enabled)/i,
    /(?:window|period|date|time|schedule|selection|portal|facility)\s+(?:is\s+|has\s+)?(?:been\s+)?(?:closed|expired|over|ended|disabled)/i,
    /\bclosed\s+(?:for|now|till|until)\b/i,
    /(?:can\s?not|cannot|can't|unable\s+to)\s+(?:select|apply|change|opt|choose|submit)/i,
    /no\s+(?:active\s+)?(?:selection\s+)?(?:window|schedule|period)\s+(?:is\s+)?(?:open|available|active)/i,
  ];
  const POS = /no[\s\-_]*mess[^.\n]{0,80}?(?:is\s+)?(?:now\s+)?(?:open|opened|available|allowed|enabled|active|started)/i;

  const cmds = {
    /** Open an ERP menu item by its name (menulist pages use showMenu(...) links, usually hidden in a collapsed group). */
    openMenu({ name, link }) {
      const items = [...document.querySelectorAll('a[onclick*="showMenu"]')].map((a) => {
        const m = (a.getAttribute('onclick') || '').match(/showMenu\((.*)\)/);
        const args = m ? m[1].split(',').map((s) => s.trim().replace(/^['"]|['"]$/g, '')) : [];
        return { a, link: args[2] || '', active: args[4] || 'Y', name: (args[7] || a.textContent || '').trim() };
      });
      if (!items.length) return { found: false, menus: 0 };
      let hit = link ? items.filter((i) => i.link === link) : [];
      if (!hit.length && name) hit = items.filter((i) => norm(i.name) === norm(name) || norm(i.a.textContent) === norm(name));
      if (!hit.length) return { found: false, menus: items.length, names: items.map((i) => i.name).slice(0, 80) };
      const on = hit.filter((i) => i.active !== 'N');
      if (!on.length) return { found: true, inactive: true, name: hit[0].name };
      on[0].a.click();
      return { found: true, clicked: true, name: on[0].name, link: on[0].link };
    },

    /** Mess selection data straight from ERP (the same JSON the page's tables show). */
    async messApi() {
      if (!/foodMessRegistration/i.test(location.pathname)) return { error: 'not the mess page' };
      const get = async (u) => {
        const r = await fetch(new URL(u, location.href), { credentials: 'include', cache: 'no-store' });
        if (!r.ok) throw new Error(`${u} answered HTTP ${r.status}`);
        const t = await r.text();
        try {
          return JSON.parse(t);
        } catch (e) {
          throw new Error(`${u} did not return data (signed out?)`);
        }
      };
      try {
        const active = await get('getAllConfigs.htm?active=true');
        let all = null;
        let history = null;
        try {
          all = await get('getAllConfigs.htm');
        } catch (e) {}
        try {
          history = await get('getStudentHistory.htm');
        } catch (e) {}
        return { ok: true, url: location.href, active, all: Array.isArray(all) ? all.slice(0, 8) : null, history: Array.isArray(history) ? history.slice(0, 12) : null };
      } catch (e) {
        return { error: String(e.message || e) };
      }
    },

    /** The mess QR code image (as a data: URL) for a mess id. */
    async messQr({ messId }) {
      const r = await fetch(new URL('getQRCode.htm?messId=' + encodeURIComponent(messId), location.href), { credentials: 'include', cache: 'no-store' });
      const b = await r.blob();
      if (!r.ok || !/^image\//.test(b.type) || b.size > 300000) return { error: 'no QR image' };
      const dataUrl = await new Promise((res, rej) => {
        const fr = new FileReader();
        fr.onload = () => res(fr.result);
        fr.onerror = rej;
        fr.readAsDataURL(b);
      });
      return { dataUrl };
    },

    /** Choose No Mess through the page's own "Select / Change" dialog and press its Submit. */
    async messSubmitUI({ month, year }) {
      const wait = async (fn, ms) => {
        const end = Date.now() + ms;
        while (Date.now() < end) {
          const v = fn();
          if (v) return v;
          await new Promise((r) => setTimeout(r, 200));
        }
        return null;
      };
      const rows = [...document.querySelectorAll('#activePortalTable tbody tr')].filter((r) => r.querySelector('.selectMessBtn'));
      if (!rows.length) return { error: 'no "Select / Change" button on the page', noButton: true };
      let row = rows.find((r) => {
        const c = [...r.cells].map((td) => td.textContent.trim());
        return Number(c[0]) === Number(month) && Number(c[1]) === Number(year);
      });
      if (!row) {
        if (rows.length !== 1) return { error: `several open windows and none is ${month}/${year}` };
        row = rows[0];
      }
      row.querySelector('.selectMessBtn').click();
      const radio = await wait(() => document.querySelector('#modalVendorCards input[name="modalVendorRadio"][value="0"]'), 6000);
      if (!radio) return { error: 'the No Mess choice did not appear in the dialog' };
      const lab = document.querySelector(`label[for="${radio.id}"]`);
      const label = lab ? lab.textContent.trim() : '';
      if (!/^\s*no\s*mess\s*$/i.test(label)) return { error: `the choice with id 0 is called "${label}", not "No Mess"` };
      if (radio.disabled) return { error: 'No Mess is greyed out (full) in the dialog' };
      radio.click();
      const checked = document.querySelectorAll('input[name="modalVendorRadio"]:checked');
      if (!radio.checked || checked.length !== 1) return { error: 'could not tick No Mess cleanly' };
      const btn = document.getElementById('submitSelection');
      if (!btn) return { error: 'no Submit button in the dialog' };
      const before = document.querySelectorAll('#toastContainer .toast-body').length;
      btn.click();
      const t = await wait(() => {
        const all = document.querySelectorAll('#toastContainer .toast-body');
        return all.length > before ? all[all.length - 1] : null;
      }, 12000);
      const toast = t ? t.textContent.trim() : '';
      const toastOk = t ? !!t.closest('.bg-success') : null;
      return { pressed: true, label, toast, toastOk };
    },

    /** Same request the dialog's Submit sends; used only if the dialog button is missing. */
    async messPost({ month, year }) {
      const r = await fetch(new URL('saveSelection.htm', location.href), {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8', 'X-Requested-With': 'XMLHttpRequest' },
        body: new URLSearchParams({ month: String(month), year: String(year), mess_id: '0' }),
      });
      const text = await r.text();
      let j = null;
      try {
        j = JSON.parse(text);
      } catch (e) {}
      return { http: r.status, status: j ? j.status : null, msg: j ? String(j.msg || '') : text.slice(0, 200) };
    },

    status() {
      return {
        url: location.href,
        top: window === window.top,
        isLogin: !!$('#login_form #user_id'),
        title: document.title,
        ready: document.readyState,
        msg: msgText(),
        alerts: readAlerts(),
        textLen: document.body ? document.body.innerText.length : 0,
      };
    },

    setAutomation({ on }) {
      try {
        if (on) {
          sessionStorage.setItem('__erpAutoActive', '1');
          sessionStorage.setItem('__erpAutoAlerts', '[]');
        } else {
          sessionStorage.removeItem('__erpAutoActive');
        }
      } catch (e) {
        return { error: String(e) };
      }
      return { ok: true };
    },

    loginStart({ userId }) {
      const u = $('#user_id');
      if (!u) return { error: 'Login ID field not found' };
      $('#question') && ($('#question').textContent = '');
      setVal(u, userId);
      // The page loads the security question on "blur". Fire it exactly once (each call
      // fetches a new random question), and never focus() the field so no second blur happens.
      u.dispatchEvent(new FocusEvent('blur'));
      return { ok: true };
    },

    question() {
      const div = $('#answer_div');
      const q = $('#question');
      return {
        question: q ? q.textContent.replace(/\s+/g, ' ').trim() : '',
        shown: !!div && !div.classList.contains('hidden'),
        msg: msgText(),
      };
    },

    fill({ answer, password }) {
      const a = $('#answer');
      const p = $('#password');
      if (!a || !p) return { error: 'Answer/password field not found' };
      setVal(p, password);
      setVal(a, answer);
      return { ok: true };
    },

    sendOtp() {
      const b = $('#getotp1');
      if (!b) return { error: 'Send OTP button not found' };
      if (b.disabled) return { error: 'Send OTP button is disabled' };
      sessionStorage.setItem('__erpAutoAlerts', '[]');
      clickEl(b);
      return { ok: true };
    },

    otpState() {
      const f = $('#email_otp1');
      const s = submitBtn();
      return {
        alerts: readAlerts(),
        otpVisible: visible(f),
        submitEnabled: !!s && !s.disabled,
        loading: !!$('#loadingImage'),
        msg: msgText(),
      };
    },

    fillOtp({ otp, onlyIfEmpty }) {
      const f = $('#email_otp1');
      if (!f) return { error: 'OTP field not found' };
      if (onlyIfEmpty && f.value && f.value !== otp) return { taken: true, ok: true };
      setVal(f, otp);
      return f.value === otp ? { ok: true } : {};
    },

    submit() {
      const s = submitBtn();
      if (!s) return { error: 'Sign In button not found' };
      if (s.disabled) return { error: 'Sign In button is disabled' };
      clickEl(s);
      return { ok: true };
    },

    findText({ text }) {
      const b = findBest(text);
      return b ? { found: true, score: b.score, exact: b.exact, text: b.txt, visible: b.vis } : { found: false };
    },

    clickText({ text }) {
      const b = findBest(text);
      if (!b) return { clicked: false };
      const href = b.el.getAttribute('href') || '';
      clickEl(b.el);
      return { clicked: true, text: b.txt, tag: b.el.tagName, href: href.slice(0, 120) };
    },

    links() {
      return { url: location.href, links: listLinks() };
    },

    // Selects the single enabled "No Mess" choice. Refuses if there are zero or several,
    // so it can never pick a wrong mess or touch more fields than intended.
    selectNoMess() {
      const found = noMessControls();
      if (found.length !== 1) {
        return { error: found.length ? `found ${found.length} "No Mess" choices, not sure which one to pick` : 'no selectable "No Mess" choice on the page' };
      }
      const c = found[0];
      if (c.kind === 'option') {
        c.sel.value = c.el.value;
        c.el.selected = true;
        c.sel.dispatchEvent(new Event('input', { bubbles: true }));
        c.sel.dispatchEvent(new Event('change', { bubbles: true }));
      } else if (!c.el.checked) {
        clickEl(c.el);
      }
      return { ok: true, label: c.label };
    },

    submitNoMess() {
      const found = noMessControls(true);
      const ctrl = found[0];
      if (!ctrl) return { error: '"No Mess" is no longer selected' };
      const selected = ctrl.kind === 'option' ? ctrl.sel.value === ctrl.el.value : ctrl.el.checked;
      if (!selected) return { error: '"No Mess" did not stay selected' };
      const SUBMIT = /\b(submit|save|apply|confirm|update|proceed|opt)\b/i;
      const AVOID = /cancel|reset|back|delete|remove|logout|log out|sign out|clear|close|print|download|search|view|report|history/i;
      const pick = (scope) =>
        [...scope.querySelectorAll('button,input[type=submit],input[type=button],a.btn,[role=button]')].filter((b) => {
          const t = (b.tagName === 'INPUT' ? b.value : b.innerText) || '';
          return visible(b) && !isDisabled(b) && SUBMIT.test(t) && !AVOID.test(t);
        });
      const form = ctrl.el.closest('form');
      let btns = form ? pick(form) : [];
      if (!btns.length) btns = pick(document);
      if (btns.length !== 1) {
        return { error: btns.length ? `found ${btns.length} possible submit buttons, not sure which one to press` : 'no Submit/Save button found' };
      }
      try {
        sessionStorage.setItem('__erpAutoAlerts', '[]');
      } catch (e) {}
      const label = norm(btns[0].tagName === 'INPUT' ? btns[0].value : btns[0].innerText);
      clickEl(btns[0]);
      return { ok: true, button: label };
    },

    submitOutcome() {
      const alerts = readAlerts().map((a) => a.msg);
      const text = document.body ? document.body.innerText : '';
      const all = alerts.join('\n') + '\n' + text;
      const bad = /\b(error|failed|failure|invalid|not allowed|cannot|can't|unable)\b/i;
      const good = /\b(success(fully)?|saved|submitted|updated|recorded|applied|approved)\b/i;
      const line = (re) => (all.split('\n').find((l) => re.test(l)) || '').trim().slice(0, 160);
      const alertBad = alerts.find((a) => bad.test(a));
      const alertGood = alerts.find((a) => good.test(a));
      if (alertBad) return { outcome: 'FAILED', message: alertBad };
      if (alertGood) return { outcome: 'DONE', message: alertGood };
      if (bad.test(text) && /mess/i.test(line(bad))) return { outcome: 'FAILED', message: line(bad) };
      if (good.test(text)) return { outcome: 'DONE', message: line(good) };
      return { outcome: 'UNCONFIRMED', message: alerts.join(' | ') };
    },

    analyzeMess({ positiveRegex, negativeRegex }) {
      const text = document.body ? document.body.innerText || '' : '';
      const lines = text
        .split('\n')
        .map((s) => s.replace(/\s+/g, ' ').trim())
        .filter(Boolean);
      const messLines = lines.filter((l) => /mess/i.test(l)).slice(0, 40);
      const evidence = [];
      let enabledNoMess = 0;
      let disabledNoMess = 0;

      for (const o of document.querySelectorAll('option')) {
        if (!NO_MESS.test(o.textContent) && !NO_MESS.test(o.value)) continue;
        const sel = o.closest('select');
        const en = !o.disabled && !(sel && isDisabled(sel)) && (!sel || visible(sel));
        en ? enabledNoMess++ : disabledNoMess++;
        evidence.push(`dropdown option "${o.textContent.trim()}" ${en ? 'ENABLED' : 'disabled'}`);
      }
      for (const el of document.querySelectorAll('input[type=radio],input[type=checkbox]')) {
        if (!NO_MESS.test(controlLabel(el))) continue;
        const en = !isDisabled(el) && (visible(el) || visible(el.parentElement));
        en ? enabledNoMess++ : disabledNoMess++;
        evidence.push(`${el.type} "${norm(controlLabel(el)).slice(0, 60)}" ${en ? 'ENABLED' : 'disabled'}`);
      }
      for (const el of document.querySelectorAll('button,input[type=button],input[type=submit],a.btn,[role=button]')) {
        const t = el.tagName === 'INPUT' ? el.value : el.innerText;
        if (!NO_MESS.test(t || '')) continue;
        const en = !isDisabled(el) && visible(el);
        en ? enabledNoMess++ : disabledNoMess++;
        evidence.push(`button "${norm(t).slice(0, 60)}" ${en ? 'ENABLED' : 'disabled'}`);
      }

      const negLine = lines.find((l) => NEG.some((r) => r.test(l)) && /mess|window|period|date|selection|schedule/i.test(l));
      const posLine = lines.find((l) => POS.test(l) && !NEG.some((r) => r.test(l)));

      let verdict = 'UNKNOWN';
      let reason = '';
      const tryRe = (src) => {
        try {
          return src ? new RegExp(src, 'i') : null;
        } catch (e) {
          return null;
        }
      };
      const userNeg = tryRe(negativeRegex);
      const userPos = tryRe(positiveRegex);
      if (userNeg && userNeg.test(text)) {
        verdict = 'NOT_AVAILABLE';
        reason = 'matched your "not available" pattern';
      } else if (userPos && userPos.test(text)) {
        verdict = 'AVAILABLE';
        reason = 'matched your "available" pattern';
      } else if (enabledNoMess > 0) {
        verdict = 'AVAILABLE';
        reason = 'a "No Mess" option is selectable';
      } else if (disabledNoMess > 0) {
        verdict = 'NOT_AVAILABLE';
        reason = 'the "No Mess" option exists but is disabled';
      } else if (negLine) {
        verdict = 'NOT_AVAILABLE';
        reason = `page says: "${negLine.slice(0, 140)}"`;
      } else if (posLine) {
        verdict = 'AVAILABLE';
        reason = `page says: "${posLine.slice(0, 140)}"`;
      }

      return {
        url: location.href,
        verdict,
        reason,
        evidence,
        messLines,
        textSample: text.slice(0, 12000),
        textLen: text.length,
      };
    },
  };

  globalThis.__erpAgent = {
    run(cmd, args) {
      try {
        if (!cmds[cmd]) return { error: 'unknown command ' + cmd };
        return cmds[cmd](args || {});
      } catch (e) {
        return { error: String((e && e.message) || e) };
      }
    },
  };
})();
