// Runs in the page's own JS world at document_start on erp.iitj.ac.in.
// The ERP shows OTP results with alert(), which would freeze an unattended tab.
// Only while the extension is driving this tab (sessionStorage flag set by the extension),
// alert/confirm are recorded instead of shown. When you use the ERP yourself they behave normally.
(() => {
  if (window.__erpAlertGuard) return;
  window.__erpAlertGuard = true;
  const FLAG = '__erpAutoActive';
  const LOG = '__erpAutoAlerts';
  const active = () => {
    try {
      return sessionStorage.getItem(FLAG) === '1';
    } catch (e) {
      return false;
    }
  };
  const record = (kind, msg) => {
    try {
      const list = JSON.parse(sessionStorage.getItem(LOG) || '[]');
      list.push({ kind, msg: String(msg == null ? '' : msg), at: Date.now() });
      sessionStorage.setItem(LOG, JSON.stringify(list.slice(-30)));
    } catch (e) {
      /* ignore */
    }
  };
  const origAlert = window.alert;
  const origConfirm = window.confirm;
  window.alert = function (msg) {
    if (active()) {
      record('alert', msg);
      return undefined;
    }
    return origAlert.apply(this, arguments);
  };
  window.confirm = function (msg) {
    if (active()) {
      record('confirm', msg);
      return true;
    }
    return origConfirm.apply(this, arguments);
  };
})();
