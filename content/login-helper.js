// On the ERP login page you open yourself: a floating "Auto sign-in" button, and optional sign-in on visit.
// It only messages the extension; credentials stay in the extension and are never given to this page.
(() => {
  if (window.top !== window || window.__erpLoginHelper) return;
  window.__erpLoginHelper = true;
  if (!document.querySelector('#login_form #user_id')) return;
  // Tabs the extension is already driving have this flag; leave them alone.
  if (sessionStorage.getItem('__erpAutoActive') === '1') return;

  chrome.runtime.sendMessage({ type: 'loginPageOpened' }, (r) => {
    if (chrome.runtime.lastError || !r || !r.showButton) return;
    const host = document.createElement('div');
    const root = host.attachShadow({ mode: 'closed' });
    root.innerHTML = `
      <style>
        .b{position:fixed;right:22px;bottom:22px;z-index:2147483647;display:flex;align-items:center;gap:10px;
          padding:12px 18px 12px 14px;border:0;border-radius:16px;cursor:pointer;color:#fff;
          font:700 14px 'Segoe UI',system-ui,sans-serif;letter-spacing:.3px;
          background:linear-gradient(135deg,#ff4fa3,#8b5cff);box-shadow:0 10px 30px rgba(255,79,163,.45),0 0 0 1px rgba(255,255,255,.2) inset;
          animation:pop .5s cubic-bezier(.3,1.6,.5,1) both}
        .b:hover{filter:brightness(1.1);transform:translateY(-2px)}
        .b[disabled]{opacity:.7;cursor:default}
        .o{width:26px;height:26px;border-radius:50%;background:#fff;display:grid;place-items:center;font-size:16px}
        @keyframes pop{from{transform:scale(.4) translateY(30px);opacity:0}}
      </style>
      <button class="b" type="button"><span class="o">🍙</span><span class="t">Auto sign-in</span></button>`;
    const btn = root.querySelector('button');
    btn.addEventListener('click', () => {
      btn.disabled = true;
      root.querySelector('.t').textContent = 'Signing in...';
      chrome.runtime.sendMessage({ type: 'loginHere' }, (res) => {
        if (chrome.runtime.lastError || (res && res.error)) {
          btn.disabled = false;
          root.querySelector('.t').textContent = (res && res.error) || 'Try again';
        } else {
          host.remove();
        }
      });
    });
    document.documentElement.appendChild(host);
    if (r.autoStarted) host.remove();
  });
})();
