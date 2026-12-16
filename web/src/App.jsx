import { useCallback, useEffect, useState } from 'react';
import { api, setCsrf } from './api.js';
import Setup from './pages/Setup.jsx';
import Login from './pages/Login.jsx';
import Dashboard from './pages/Dashboard.jsx';
import Services from './pages/Services.jsx';
import Keys from './pages/Keys.jsx';
import SettingsPage from './pages/Settings.jsx';
import Requests from './pages/Requests.jsx';

const TITLES = {
  dashboard: 'Dashboard',
  services: 'Services',
  keys: 'API Keys',
  requests: 'Requests',
  settings: 'Settings',
};

export default function App() {
  const [state, setState] = useState(null); // null = loading
  const [page, setPage] = useState('dashboard');
  const [error, setError] = useState(null);

  const refresh = useCallback(async () => {
    try {
      const s = await api('GET', '/api/auth/status');
      setCsrf(s.csrf);
      setError(null);
      setState(s);
    } catch (e) {
      setError(e.message);
      setState({ unreachable: true });
    }
  }, []);

  useEffect(() => { refresh(); }, [refresh]);

  if (state === null) {
    return <div className="loading">Loading NaviGater…</div>;
  }

  if (state.unreachable) {
    return (
      <div className="auth-wrap">
        <div className="auth-card">
          <h1>Cannot reach NaviGater</h1>
          <p className="sub">{error}</p>
          <button className="btn btn-primary btn-block" onClick={refresh}>Retry</button>
        </div>
      </div>
    );
  }

  if (!state.initialized) return <Setup onDone={refresh} />;
  if (!state.authenticated) return <Login onDone={refresh} />;

  const views = {
    dashboard: <Dashboard />,
    services: <Services />,
    keys: <Keys />,
    requests: <Requests />,
    settings: <SettingsPage />,
  };

  async function logout() {
    try { await api('POST', '/api/auth/logout'); } catch { /* session already gone */ }
    setPage('dashboard');
    refresh();
  }

  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="brand">
          <div className="logo">N</div>
          <div className="name">{state.instanceName || 'NaviGater'}</div>
        </div>
        <nav>
          {Object.keys(TITLES).map((key) => (
            <a
              key={key}
              href="#"
              className={page === key ? 'active' : ''}
              onClick={(e) => { e.preventDefault(); setPage(key); }}
            >
              {TITLES[key]}
            </a>
          ))}
        </nav>
      </aside>
      <main className="main">
        <div className="topbar">
          <h1>{TITLES[page]}</h1>
          <div className="user">
            <span>{state.username}</span>
            <div className="avatar">{(state.username || '?')[0].toUpperCase()}</div>
            <button className="btn btn-ghost btn-sm" onClick={logout}>Sign out</button>
          </div>
        </div>
        {views[page]}
      </main>
    </div>
  );
}