import { useState } from 'react';
import { api } from '../api.js';

export default function Setup({ onDone }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    setError(null);
    if (password !== confirm) return setError('Passwords do not match');
    setBusy(true);
    try {
      await api('POST', '/api/auth/setup', { username, password });
      onDone();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth-wrap">
      <div className="auth-card">
        <div className="brand">
          <div className="logo">N</div>
          <div className="name">NaviGater</div>
        </div>
        <h1>Create your administrator account</h1>
        <p className="sub">No administrator exists yet. This one-time setup secures your gateway.</p>
        <form onSubmit={submit}>
          <div className="field">
            <label htmlFor="username">Username</label>
            <input id="username" value={username} onChange={(e) => setUsername(e.target.value)}
                   autoComplete="username" placeholder="admin" required />
          </div>
          <div className="field">
            <label htmlFor="password">Password</label>
            <input id="password" type="password" value={password} onChange={(e) => setPassword(e.target.value)}
                   autoComplete="new-password" required />
          </div>
          <div className="field">
            <label htmlFor="confirm">Confirm Password</label>
            <input id="confirm" type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)}
                   autoComplete="new-password" required />
          </div>
          {error && <p className="err">{error}</p>}
          <button className="btn btn-primary btn-block" disabled={busy}>
            {busy ? 'Creating…' : 'Create Administrator'}
          </button>
        </form>
        <p className="auth-foot">After setup, /setup becomes unavailable. You will be signed in.</p>
      </div>
    </div>
  );
}