import React, { useEffect, useMemo, useState } from 'react';

const FIELDS = [
  { key: 'name', label: 'Company name' },
  { key: 'credit_code', label: 'Unified credit code' },
  { key: 'legal_person', label: 'Legal representative' },
  { key: 'registered_capital_fen', label: 'Registered capital (cents)' },
  { key: 'phone', label: 'Contact phone' },
  { key: 'address', label: 'Registered address' },
];

const DEFAULT_BATCH = 'batch-imp-8821';

function parseBatchId(pathname) {
  const match = pathname.match(/\/data\/imports\/([^/]+)\/duplicates/);
  return match ? decodeURIComponent(match[1]) : DEFAULT_BATCH;
}

function display(value) {
  const text = String(value ?? '');
  return text.length ? text : '(empty)';
}

export default function App() {
  const batchId = useMemo(() => parseBatchId(window.location.pathname), []);
  const [data, setData] = useState(null);
  const [levelFilter, setLevelFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [selectedId, setSelectedId] = useState(null);
  const [masterRef, setMasterRef] = useState(null);
  const [fieldChoices, setFieldChoices] = useState({});
  const [dryRunResult, setDryRunResult] = useState(null);
  const [message, setMessage] = useState('');

  useEffect(() => {
    const qs = new URLSearchParams();
    if (levelFilter) qs.set('level', levelFilter);
    if (statusFilter) qs.set('status', statusFilter);
    fetch(`/api/imports/${batchId}/dedup-groups?${qs.toString()}`)
      .then((response) => response.json())
      .then((body) => setData(body))
      .catch((error) => setMessage(String(error)));
  }, [batchId, levelFilter, statusFilter, reloadKey]);

  useEffect(() => {
    if (!data?.groups?.length) return;
    if (!data.groups.some((item) => item.id === selectedId)) {
      setSelectedId(data.groups[0].id);
    }
  }, [data, selectedId]);

  const group = data?.groups?.find((item) => item.id === selectedId) ?? null;
  const locked = data?.batch_status === 'committed';

  useEffect(() => {
    if (!group) return;
    const master = group.master_ref ?? group.members[0]?.id ?? null;
    setMasterRef(master);
    setFieldChoices(
      group.field_choices ?? Object.fromEntries(FIELDS.map((field) => [field.key, master])),
    );
  }, [group?.id, group?.decision]);

  const differing = useMemo(() => {
    const keys = new Set();
    if (!group) return keys;
    for (const field of FIELDS) {
      const values = group.members.map((member) => display(member[field.key]));
      if (new Set(values).size > 1) keys.add(field.key);
    }
    return keys;
  }, [group]);

  async function submitDecision(decision) {
    if (!group || locked) return;
    const payload = { decision, decided_by: 'reviewer-fictional-a' };
    if (decision === 'merge') {
      payload.master_ref = masterRef;
      payload.field_choices = fieldChoices;
    }
    const response = await fetch(
      `/api/imports/${batchId}/dedup-groups/${group.id}/decision`,
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      },
    );
    const body = await response.json();
    if (!response.ok) {
      setMessage(body?.error?.message ?? 'Decision was rejected.');
      return;
    }
    setMessage(`Saved ${decision} for ${group.id}. Re-run the rehearsal to apply it.`);
    setReloadKey((value) => value + 1);
  }

  async function runDryRun() {
    const response = await fetch(`/api/imports/${batchId}/dry-run`, { method: 'POST' });
    const body = await response.json();
    if (!response.ok) {
      setMessage(body?.error?.message ?? 'Rehearsal failed.');
      return;
    }
    setDryRunResult(body);
    setMessage(`Rehearsal finished: ${body.row_count} staging rows processed.`);
  }

  async function commitBatch() {
    const response = await fetch(`/api/imports/${batchId}/commit`, { method: 'POST' });
    const body = await response.json();
    if (!response.ok) {
      setMessage(body?.error?.message ?? 'Commit failed.');
      return;
    }
    setMessage(`Batch ${batchId} is now committed; adjudications are locked.`);
    setReloadKey((value) => value + 1);
  }

  if (!data) {
    return <div className="loading">Loading fictional import batch…</div>;
  }

  return (
    <div className="app-shell">
      <header className="topbar">
        <div>
          <h1>Suspected Duplicate Adjudication</h1>
          <p className="subtitle">
            Import batch {batchId} · staging only · fictional synthetic records
          </p>
        </div>
        <div className="topbar-actions">
          <span className="counter" data-testid="adjudicated-count">
            Adjudicated {data.adjudicated} / {data.total}
          </span>
          <button type="button" onClick={runDryRun} data-testid="run-dry-run">
            Run rehearsal
          </button>
          <button type="button" onClick={commitBatch} data-testid="commit-batch">
            Commit batch
          </button>
        </div>
      </header>

      {message && <div className="message">{message}</div>}

      <div className="filters">
        <label>
          Level
          <select value={levelFilter} onChange={(event) => setLevelFilter(event.target.value)} data-testid="level-filter">
            <option value="">All levels</option>
            <option value="1">Level 1 (same credit code)</option>
            <option value="2">Level 2</option>
            <option value="3">Level 3</option>
          </select>
        </label>
        <label>
          Status
          <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)} data-testid="status-filter">
            <option value="">All</option>
            <option value="unadjudicated">Unadjudicated</option>
            <option value="adjudicated">Adjudicated</option>
          </select>
        </label>
      </div>

      <div className="workspace">
        <aside className="group-list" aria-label="Duplicate groups">
          <h2>Groups</h2>
          {data.groups.length === 0 && <p className="empty">No groups match these filters.</p>}
          {data.groups.map((item) => (
            <button
              type="button"
              key={item.id}
              data-testid={`group-${item.id}`}
              className={`group-card ${item.id === selectedId ? 'selected' : ''}`}
              onClick={() => setSelectedId(item.id)}
            >
              <span className="group-top">
                <span className={`level-badge level-${item.level}`}>L{item.level}</span>
                <strong>{item.id}</strong>
                <span className="score">{Math.round(item.similarity * 100)}%</span>
              </span>
              <span className="group-meta">
                {item.auto_determined ? 'Auto-determined · read-only' : `Reason: ${item.reason}`}
              </span>
              <span className="group-meta">
                Members: {item.members.length} · {item.adjudication_status}
                {item.decision ? ` (${item.decision})` : ''}
              </span>
            </button>
          ))}
        </aside>

        <main className="detail">
          {!group ? (
            <p className="empty">Select a group to compare its members.</p>
          ) : (
            <>
              <div className="detail-head">
                <h2>{group.id}</h2>
                <span className={`level-badge level-${group.level}`}>Level {group.level}</span>
                <span className="score">Similarity {Math.round(group.similarity * 100)}%</span>
                {group.read_only && <span className="readonly">Auto-determined · read-only</span>}
              </div>

              <table className="compare-table" data-testid="comparison-table">
                <thead>
                  <tr>
                    <th>Field</th>
                    {group.members.map((member) => (
                      <th key={member.id} className={member.id === masterRef ? 'master-col' : ''}>
                        <span className="member-id">{member.id}</span>
                        {!group.read_only && (
                          <label className="primary-label">
                            <input
                              type="radio"
                              name={`primary-${group.id}`}
                              checked={masterRef === member.id}
                              onChange={() => setMasterRef(member.id)}
                            />
                            Primary
                          </label>
                        )}
                      </th>
                    ))}
                    {!group.read_only && <th>Chosen source</th>}
                  </tr>
                </thead>
                <tbody>
                  {FIELDS.map((field) => (
                    <tr key={field.key}>
                      <th scope="row">{field.label}</th>
                      {group.members.map((member) => (
                        <td
                          key={member.id}
                          className={differing.has(field.key) ? 'diff-cell' : ''}
                          data-testid={`cell-${field.key}-${member.id}`}
                        >
                          {display(member[field.key])}
                        </td>
                      ))}
                      {!group.read_only && (
                        <td>
                          <select
                            aria-label={`Source for ${field.label}`}
                            value={fieldChoices[field.key] ?? masterRef ?? ''}
                            onChange={(event) =>
                              setFieldChoices((previous) => ({
                                ...previous,
                                [field.key]: event.target.value,
                              }))
                            }
                          >
                            {group.members.map((member) => (
                              <option key={member.id} value={member.id}>
                                {member.id}
                              </option>
                            ))}
                          </select>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>

              <div className="actions">
                <button type="button" data-testid="action-merge" disabled={group.read_only || locked} onClick={() => submitDecision('merge')}>
                  Merge
                </button>
                <button type="button" data-testid="action-distinct" disabled={group.read_only || locked} onClick={() => submitDecision('distinct')}>
                  Not Duplicates
                </button>
                <button type="button" data-testid="action-defer" disabled={group.read_only || locked} onClick={() => submitDecision('defer')}>
                  Defer
                </button>
              </div>

              {dryRunResult && (
                <section className="rehearsal" data-testid="dry-run-summary">
                  <h3>Rehearsal result</h3>
                  <p>
                    {dryRunResult.action_count} groups · {dryRunResult.row_count} rows · executed at{' '}
                    {dryRunResult.executed_at}
                  </p>
                  <table>
                    <thead>
                      <tr>
                        <th>Row</th>
                        <th>Group</th>
                        <th>Decision</th>
                        <th>Status</th>
                        <th>target_id</th>
                      </tr>
                    </thead>
                    <tbody>
                      {dryRunResult.actions.flatMap((action) =>
                        action.rows.map((item) => (
                          <tr key={item.row_id} data-testid={`dryrun-row-${item.row_id}`}>
                            <td>{item.row_id}</td>
                            <td>{item.group_id}</td>
                            <td>{item.decision}</td>
                            <td>{item.status}</td>
                            <td>{item.target_id ?? '—'}</td>
                          </tr>
                        )),
                      )}
                    </tbody>
                  </table>
                </section>
              )}
            </>
          )}
        </main>
      </div>
    </div>
  );
}
