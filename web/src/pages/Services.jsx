import { useCallback, useEffect, useState } from 'react';
import { api } from '../api.js';
import ConfirmDialog from '../components/ConfirmDialog.jsx';

const EMPTY = { id: null, name: '', target_url: '', description: '', enabled: true };

export default function Services() {
  const [services, setServices] = useState([]);
  const [form, setForm] = useState(EMPTY);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [confirmDlg, setConfirmDlg] = useState(null); // { title, message, confirmLabel, onConfirm }
  const closeConfirm = useCallback(() => setConfirmDlg(null), []);

  const load = useCallback(() => {
    api('GET', '/api/manage/services').then(setServices).catch((e) => setError(e.message));
  }, []);

  useEffect(() => { load(); }, [load]);

  function set(field, value) {
    setForm((f) => ({ ...f, [field]: value }));
  }

  async function submit(e) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const body = {
        name: form.name,
        target_url: form.target_url,
        description: form.description,
        enabled: form.enabled,
      };
      if (form.id) await api('PUT', `/api/manage/services/${form.id}`, body);
      else await api('POST', '/api/manage/services', body);
      setForm(EMPTY);
      load();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  function askRemove(id) {
    setConfirmDlg({
      title: 'Delete service',
      message: 'Delete this service and all of its API keys?',
      confirmLabel: 'Delete service',
      onConfirm: () => doRemove(id),
    });
  }

  async function doRemove(id) {
    setConfirmDlg(null);
    setError(null);
    try {
      await api('DELETE', `/api/manage/services/${id}`);
      if (form.id === id) setForm(EMPTY);
      load();
    } catch (err) {
      setError(err.message);
    }
  }

  async function toggle(svc) {
    setError(null);
    try {
      await api('PUT', `/api/manage/services/${svc.id}`, { enabled: !svc.enabled });
      load();
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <div>
      <div className="page-head">
        <div>
          <p className="sub">Register local HTTP services to expose through the gateway at <span className="mono">/v1/&#123;name&#125;</span>.</p>
        </div>
      </div>

      {error && <p className="err">{error}</p>}

      <div className="card">
        <h2>{form.id ? `Edit service: ${form.name}` : 'Add Service'}</h2>
        <form onSubmit={submit}>
          <div className="form-grid">
            <div className="field">
              <label htmlFor="svc-name">Service Name</label>
              <input id="svc-name" value={form.name} onChange={(e) => set('name', e.target.value)}
                     placeholder="ollama (unique, URL-safe)" required />
            </div>
            <div className="field">
              <label htmlFor="svc-target">Target URL</label>
              <input id="svc-target" type="url" value={form.target_url}
                     onChange={(e) => set('target_url', e.target.value)}
                     placeholder="http://192.168.1.20:11434" required />
            </div>
          </div>
          <div className="field">
            <label htmlFor="svc-desc">Description</label>
            <input id="svc-desc" value={form.description} onChange={(e) => set('description', e.target.value)} />
          </div>
          <div className="field inline-row">
            <button type="button" className={`toggle ${form.enabled ? 'on' : ''}`}
                    onClick={() => set('enabled', !form.enabled)} aria-label="Enabled" />
            <span className="muted fine">Enabled</span>
          </div>
          <div className="btn-row">
            <button className="btn btn-primary" disabled={busy}>{form.id ? 'Save Changes' : 'Add Service'}</button>
            {form.id && (
              <button type="button" className="btn btn-ghost" onClick={() => setForm(EMPTY)}>Cancel</button>
            )}
          </div>
        </form>
      </div>

      <div className="card">
        <h2>Services ({services.length})</h2>
        {services.length === 0 ? (
          <p className="muted">No services registered yet.</p>
        ) : (
          <table>
            <thead>
              <tr><th>Name</th><th>Target URL</th><th>Description</th><th>Enabled</th><th>Gateway</th><th>Keys</th><th>Actions</th></tr>
            </thead>
            <tbody>
              {services.map((s) => (
                <tr key={s.id}>
                  <td className="mono">{s.name}</td>
                  <td className="mono muted">{s.target_url}</td>
                  <td className="muted">{s.description}</td>
                  <td>
                    <button type="button" className={`toggle ${s.enabled ? 'on' : ''}`}
                            onClick={() => toggle(s)} aria-label={`Toggle ${s.name}`} />
                  </td>
                  <td className="mono muted">/v1/{s.name}</td>
                  <td>{s.key_count}</td>
                  <td className="actions">
                    <button className="btn btn-ghost btn-sm" onClick={() => setForm({ ...EMPTY, ...s })}>Edit</button>
                    <button className="btn btn-danger-ghost btn-sm" onClick={() => askRemove(s.id)}>Delete</button>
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