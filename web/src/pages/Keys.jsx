import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import ConfirmDialog from '../components/ConfirmDialog.jsx';

// Copy with a fallback: navigator.clipboard only exists in secure contexts, so
// the admin UI reached over plain HTTP on a LAN address (http://10.x.x.x:8420)
// has no Clipboard API at all. execCommand('copy') still works there.
async function copyText(text) {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch { /* fall through to the legacy path */ }
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.setAttribute('readonly', '');
  ta.style.position = 'fixed';
  ta.style.opacity = '0';
  document.body.appendChild(ta);
  ta.select();
  let ok = false;
  try { ok = document.execCommand('copy'); } catch { ok = false; }
  document.body.removeChild(ta);
  return ok;
}

export default function Keys() {
  const [keys, setKeys] = useState([]);
  const [services, setServices] = useState([]);
  const [form, setForm] = useState({ name: '', service_id: '', expires_at: '' });
  const [revealed, setRevealed] = useState(null); // {label, key} shown once
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(null); // null | 'ok' | 'fail' — feedback for the Copy button
  const copyTimer = useRef(null);
  const [confirmDlg, setConfirmDlg] = useState(null); // { title, message, confirmLabel, onConfirm }
  const closeConfirm = useCallback(() => setConfirmDlg(null), []);
  useEffect(() => () => clearTimeout(copyTimer.current), []);

  async function copyKey(text) {
    const ok = await copyText(text);
    setCopied(ok ? 'ok' : 'fail');
    clearTimeout(copyTimer.current);
    copyTimer.current = setTimeout(() => setCopied(null), 1500);
  }

  const load = useCallback(() => {
    Promise.all([api('GET', '/api/manage/keys'), api('GET', '/api/manage/services')])
      .then(([k, s]) => { setKeys(k); setServices(s); })
      .catch((e) => setError(e.message));
  }, []);

  useEffect(() => { load(); }, [load]);

  async function submit(e) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const body = { name: form.name, service_id: Number(form.service_id) };
      if (form.expires_at) body.expires_at = form.expires_at;
      const res = await api('POST', '/api/manage/keys', body);
      setRevealed({ label: res.name, key: res.key });
      setForm({ name: '', service_id: '', expires_at: '' });
      load();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  function askRotate(key) {
    setConfirmDlg({
      title: 'Rotate API key',
      message: `Rotate "${key.name}"? The current key stops working immediately.`,
      confirmLabel: 'Rotate key',
      onConfirm: () => doRotate(key),
    });
  }

  async function doRotate(key) {
    setConfirmDlg(null);
    setError(null);
    try {
      const res = await api('POST', `/api/manage/keys/${key.id}/rotate`);
      setRevealed({ label: key.name, key: res.key });
      load();
    } catch (err) {
      setError(err.message);
    }
  }

  async function setEnabled(key, enabled) {
    setError(null);
    try {
      await api('PATCH', `/api/manage/keys/${key.id}`, { enabled });
      load();
    } catch (err) {
      setError(err.message);
    }
  }

  function askRemove(key) {
    setConfirmDlg({
      title: 'Delete API key',
      message: `Delete key "${key.name}" permanently?`,
      confirmLabel: 'Delete key',
      onConfirm: () => doRemove(key),
    });
  }

  async function doRemove(key) {
    setConfirmDlg(null);
    setError(null);
    try {
      await api('DELETE', `/api/manage/keys/${key.id}`);
      load();
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <div>
      <div className="page-head">
        <div>
          <p className="sub">Keys belong to a service. Format: <span className="mono">ng-ak-xxxxxxxxxxxxxxxx</span></p>
        </div>
      </div>

      <div className="note">Keys are stored <strong>hashed only</strong> — copy the full key once, at creation or rotation. It cannot be shown again.</div>

      {revealed && (
        <div className="banner">
          New key for <strong>{revealed.label}</strong>: <span className="mono">{revealed.key}</span>{' '}
          <button className="btn btn-ghost btn-sm" onClick={() => copyKey(revealed.key)}>
            {copied === 'ok' ? 'Copied ✓' : copied === 'fail' ? 'Copy failed — select manually' : 'Copy'}
          </button>{' '}
          <button className="btn btn-ghost btn-sm" onClick={() => setRevealed(null)}>Dismiss</button>
        </div>
      )}

      {error && <p className="err">{error}</p>}

      <div className="card">
        <h2>Create Key</h2>
        <form onSubmit={submit}>
          <div className="form-grid">
            <div className="field">
              <label htmlFor="key-name">Name</label>
              <input id="key-name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })}
                     placeholder="Production" required />
            </div>
            <div className="field">
              <label htmlFor="key-svc">Service</label>
              <select id="key-svc" value={form.service_id}
                      onChange={(e) => setForm({ ...form, service_id: e.target.value })} required>
                <option value="" disabled>Select a service…</option>
                {services.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </div>
          </div>
          <div className="field">
            <label htmlFor="key-exp">Expiration (optional)</label>
            <input id="key-exp" type="date" value={form.expires_at}
                   onChange={(e) => setForm({ ...form, expires_at: e.target.value })} />
          </div>
          <button className="btn btn-primary" disabled={busy || services.length === 0}>
            {services.length === 0 ? 'Add a service first' : 'Generate Key'}
          </button>
        </form>
      </div>

      <div className="card">
        <h2>API Keys ({keys.length})</h2>
        {keys.length === 0 ? (
          <p className="muted">No keys yet.</p>
        ) : (
          <table>
            <thead>
              <tr><th>Name</th><th>Service</th><th>Created</th><th>Expires</th><th>Status</th><th>Actions</th></tr>
            </thead>
            <tbody>
              {keys.map((k) => (
                <tr key={k.id}>
                  <td>{k.name}</td>
                  <td className="mono">{k.service_name}</td>
                  <td className="muted">{k.created_at.slice(0, 10)}</td>
                  <td className="muted">{k.expires_at ? k.expires_at.slice(0, 10) : 'Never'}</td>
                  <td>
                    <span className={`badge ${k.enabled ? 'badge-green' : 'badge-gray'}`}>
                      {k.enabled ? 'Enabled' : 'Disabled'}
                    </span>
                  </td>
                  <td className="actions">
                    <button className="btn btn-ghost btn-sm" onClick={() => askRotate(k)}>Rotate</button>
                    <button className="btn btn-ghost btn-sm" onClick={() => setEnabled(k, !k.enabled)}>
                      {k.enabled ? 'Disable' : 'Enable'}
                    </button>
                    <button className="btn btn-danger-ghost btn-sm" onClick={() => askRemove(k)}>Delete</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {confirmDlg && (
        <ConfirmDialog
          open
          title={confirmDlg.title}
          message={confirmDlg.message}
          confirmLabel={confirmDlg.confirmLabel}
          onCancel={closeConfirm}
          onConfirm={confirmDlg.onConfirm}
        />
      )}
    </div>
  );
}