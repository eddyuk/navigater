import { useCallback, useEffect, useState } from 'react';
import { api } from '../api.js';

export default function Requests() {
  const [rows, setRows] = useState([]);
  const [filter, setFilter] = useState('all'); // all | ok | failed
  const [error, setError] = useState(null);
  const [clearing, setClearing] = useState(false);

  const load = useCallback(() => {
    api('GET', '/api/manage/requests?limit=200')
      .then((data) => { setRows(data); setError(null); })
      .catch((e) => setError(e.message));
  }, []);

  // Light polling: this page is a live view of gateway traffic.
  useEffect(() => {
    load();
    const timer = setInterval(load, 5000);
    return () => clearInterval(timer);
  }, [load]);

  async function clearLogs() {
    if (!window.confirm('Delete ALL gateway request logs? This cannot be undone.')) return;
    setError(null);
    setClearing(true);
    try {
      await api('DELETE', '/api/manage/requests');
      load();
    } catch (e) {
      setError(e.message);
    } finally {
      setClearing(false);
    }
  }

  const shown = rows.filter((r) =>
    filter === 'all' ? true : filter === 'ok' ? r.ok : !r.ok
  );

  return (
    <div>
      <div className="page-head">
        <div>
          <p className="sub">
            Recent gateway-proxied requests (newest first, auto-refreshes every 5s).
            Auth rejections (401) are not logged — they never reach a target.
          </p>
        </div>
        <div>
          {['all', 'ok', 'failed'].map((f) => (
            <button
              key={f}
              className={`btn btn-sm ${filter === f ? 'btn-primary' : 'btn-ghost'}`}
              style={{ marginLeft: 6 }}
              onClick={() => setFilter(f)}
            >
              {f === 'all' ? 'All' : f === 'ok' ? 'OK' : 'Failed'}
            </button>
          ))}
          <button className="btn btn-ghost btn-sm" style={{ marginLeft: 6 }} onClick={load}>Refresh</button>
          <button className="btn btn-danger-ghost btn-sm" style={{ marginLeft: 6 }} disabled={clearing} onClick={clearLogs}>
            {clearing ? 'Clearing…' : 'Clear logs'}
          </button>
        </div>
      </div>

      {error && <p className="err">{error}</p>}

      <div className="card">
        {shown.length === 0 ? (
          <p className="muted">No requests logged{filter !== 'all' ? ` matching "${filter}"` : ''} yet.</p>
        ) : (
          <table>
            <thead>
              <tr><th>Time</th><th>Service</th><th>Method</th><th>Path</th><th>Status</th><th>Result</th><th>Latency</th></tr>
            </thead>
            <tbody>
              {shown.map((r) => (
                <tr key={r.id}>
                  <td className="muted">{r.created_at.slice(11, 19)}</td>
                  <td className="mono">{r.service_name || <span className="muted">(deleted service)</span>}</td>
                  <td>{r.method}</td>
                  <td className="mono" title={r.path}>{r.path.length > 60 ? `${r.path.slice(0, 60)}…` : r.path}</td>
                  <td>
                    <span className={`badge ${r.status < 400 ? 'badge-green' : 'badge-gray'}`}
                          style={r.status >= 400 ? { background: '#fee2e2', color: 'var(--red)' } : undefined}>
                      {r.status}
                    </span>
                  </td>
                  <td>
                    <span className={`badge ${r.ok ? 'badge-green' : 'badge-gray'}`}
                          style={!r.ok ? { background: '#fee2e2', color: 'var(--red)' } : undefined}>
                      {r.ok ? 'ok' : 'failed'}
                    </span>
                  </td>
                  <td className="muted">{r.latency_ms}ms</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}