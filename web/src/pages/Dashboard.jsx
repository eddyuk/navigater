import { useEffect, useState } from 'react';
import { api } from '../api.js';

export default function Dashboard() {
  const [stats, setStats] = useState(null);
  const [services, setServices] = useState([]);
  const [error, setError] = useState(null);

  useEffect(() => {
    Promise.all([api('GET', '/api/manage/stats'), api('GET', '/api/manage/services')])
      .then(([s, svcs]) => { setStats(s); setServices(svcs); })
      .catch((e) => setError(e.message));
  }, []);

  if (error) return <p className="err">{error}</p>;
  if (!stats) return <p className="muted">Loading…</p>;

  return (
    <div>
      <div className="stat-grid">
        <div className="stat"><div className="label">Registered Services</div><div className="value">{stats.services}</div></div>
        <div className="stat"><div className="label">Active Keys</div><div className="value">{stats.activeKeys}</div></div>
        <div className="stat"><div className="label">Requests Today</div><div className="value">{stats.requestsToday}</div></div>
        <div className="stat"><div className="label">Failed Requests</div><div className="value warn">{stats.failedToday}</div></div>
      </div>

      <div className="card">
        <h2>Registered Services</h2>
        {services.length === 0 ? (
          <p className="muted">No services yet. Add one under Services.</p>
        ) : (
          <table>
            <thead>
              <tr><th>Name</th><th>Target URL</th><th>Status</th><th>Gateway</th></tr>
            </thead>
            <tbody>
              {services.map((s) => (
                <tr key={s.id}>
                  <td className="mono">{s.name}</td>
                  <td className="mono muted">{s.target_url}</td>
                  <td>
                    <span className={`badge ${s.enabled ? 'badge-green' : 'badge-gray'}`}>
                      {s.enabled ? 'Enabled' : 'Disabled'}
                    </span>
                  </td>
                  <td className="mono muted">/v1/{s.name}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}