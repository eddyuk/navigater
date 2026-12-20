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

// Inline stroke icons (16px, currentColor) — no icon library, keeps deps minimal.
const svgProps = {
  width: 16,
  height: 16,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.8,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
  'aria-hidden': true,
};
const ICONS = {
  dashboard: (
    <svg {...svgProps}>
      <rect x="3" y="3" width="7.5" height="7.5" rx="1.8" />
      <rect x="13.5" y="3" width="7.5" height="7.5" rx="1.8" />
      <rect x="3" y="13.5" width="7.5" height="7.5" rx="1.8" />
      <rect x="13.5" y="13.5" width="7.5" height="7.5" rx="1.8" />
    </svg>
  ),
  services: (
    <svg {...svgProps}>
      <rect x="3" y="4" width="18" height="7" rx="2" />
      <rect x="3" y="13" width="18" height="7" rx="2" />
      <circle cx="7" cy="7.5" r="0.7" fill="currentColor" stroke="none" />
      <circle cx="7" cy="16.5" r="0.7" fill="currentColor" stroke="none" />
    </svg>
  ),
  keys: (
    <svg {...svgProps}>
      <circle cx="7.5" cy="16" r="4.5" />
      <path d="M10.8 12.7L21 3m-4 0h4v4" />
    </svg>
  ),
  requests: (
    <svg {...svgProps}>
      <polyline points="22 12 18 12 15 21 9 3 6 12 2 12" />
    </svg>
  ),
  settings: (
    <svg {...svgProps}>
      <line x1="4" y1="21" x2="4" y2="14" />
      <line x1="4" y1="10" x2="4" y2="3" />
      <line x1="12" y1="21" x2="12" y2="12" />
      <line x1="12" y1="8" x2="12" y2="3" />
      <line x1="20" y1="21" x2="20" y2="16" />
      <line x1="20" y1="12" x2="20" y2="3" />
      <line x1="1" y1="14" x2="7" y2="14" />
      <line x1="9" y1="8" x2="15" y2="8" />
      <line x1="17" y1="16" x2="23" y2="16" />
    </svg>
  ),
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
          <div className="brand">
            <div className="logo">N</div>
            <div className="name">NaviGater</div>
          </div>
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
              {ICONS[key]}
              <span className="nav-label">{TITLES[key]}</span>
            </a>
          ))}
        </nav>
        <div className="user-foot">
          <div className="avatar">{(state.username || '?')[0].toUpperCase()}</div>
          <span className="user-name">{state.username}</span>
          <button className="btn btn-ghost btn-sm" onClick={logout}>Sign out</button>
        </div>
        {state.version ? <div className="sidebar-version">v{state.version}</div> : null}
      </aside>
      <main className="main">
        <div className="topbar">
          <h1>{TITLES[page]}</h1>
        </div>
        {views[page]}
      </main>
    </div>
  );
}