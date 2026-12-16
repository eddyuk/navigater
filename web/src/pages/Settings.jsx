import { useEffect, useState } from 'react';
import { api } from '../api.js';

export default function SettingsPage() {
  const [general, setGeneral] = useState({ instance_name: '', public_url: '' });
  const [pw, setPw] = useState({ current: '', next: '', confirm: '' });
  const [generalMsg, setGeneralMsg] = useState(null);
  const [pwMsg, setPwMsg] = useState(null);
  const [generalErr, setGeneralErr] = useState(null);
  const [pwErr, setPwErr] = useState(null);

  useEffect(() => {
    api('GET', '/api/manage/settings')
      .then(setGeneral)
      .catch((e) => setGeneralErr(e.message));
  }, []);

  async function saveGeneral(e) {
    e.preventDefault();
    setGeneralErr(null);
    setGeneralMsg(null);
    try {
      await api('PUT', '/api/manage/settings', general);
      setGeneralMsg('Settings saved.');
    } catch (err) {
      setGeneralErr(err.message);
    }
  }

  async function changePassword(e) {
    e.preventDefault();
    setPwErr(null);
    setPwMsg(null);
    if (pw.next !== pw.confirm) return setPwErr('New passwords do not match');
    try {
      await api('POST', '/api/manage/password', { current: pw.current, next: pw.next });
      setPw({ current: '', next: '', confirm: '' });
      setPwMsg('Password changed.');
    } catch (err) {
      setPwErr(err.message);
    }
  }

  return (
    <div>
      <div className="card">
        <h2>General</h2>
        <form onSubmit={saveGeneral}>
          <div className="form-grid">
            <div className="field">
              <label htmlFor="inst-name">Instance Name</label>
              <input id="inst-name" value={general.instance_name}
                     onChange={(e) => setGeneral({ ...general, instance_name: e.target.value })} required />
            </div>
            <div className="field">
              <label htmlFor="pub-url">Public URL</label>
              <input id="pub-url" type="url" value={general.public_url}
                     onChange={(e) => setGeneral({ ...general, public_url: e.target.value })}
                     placeholder="https://example.com" />
            </div>
          </div>
          {generalErr && <p className="err">{generalErr}</p>}
          {generalMsg && <p className="muted" style={{ marginBottom: 8 }}>{generalMsg}</p>}
          <button className="btn btn-primary">Save</button>
        </form>
      </div>

      <div className="card">
        <h2>Change Password</h2>
        <form onSubmit={changePassword}>
          <div className="field">
            <label htmlFor="cur-pw">Current Password</label>
            <input id="cur-pw" type="password" value={pw.current}
                   onChange={(e) => setPw({ ...pw, current: e.target.value })} autoComplete="current-password" required />
          </div>
          <div className="form-grid">
            <div className="field">
              <label htmlFor="new-pw">New Password</label>
              <input id="new-pw" type="password" value={pw.next}
                   onChange={(e) => setPw({ ...pw, next: e.target.value })} autoComplete="new-password" required />
            </div>
            <div className="field">
              <label htmlFor="conf-pw">Confirm New Password</label>
              <input id="conf-pw" type="password" value={pw.confirm}
                   onChange={(e) => setPw({ ...pw, confirm: e.target.value })} autoComplete="new-password" required />
            </div>
          </div>
          {pwErr && <p className="err">{pwErr}</p>}
          {pwMsg && <p className="muted" style={{ marginBottom: 8 }}>{pwMsg}</p>}
          <button className="btn btn-primary">Change Password</button>
        </form>
      </div>

      <p className="muted" style={{ fontSize: 12.5 }}>
        v2 may add rate limiting, IP allowlists, key expiration policies and more.
      </p>
    </div>
  );
}