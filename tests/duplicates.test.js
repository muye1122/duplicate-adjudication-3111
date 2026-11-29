import test, { after, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createApp, resetDatabase } from '../mock-server/index.js';
import { ACTOR, BATCH_ID } from '../mock-server/duplicates.js';

let server;
let base;

before(async () => {
  const app = createApp();
  await new Promise((resolve) => {
    server = app.listen(0, '127.0.0.1', resolve);
  });
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
});

beforeEach(() => {
  resetDatabase();
});

async function api(path, options = {}) {
  const { headers, ...rest } = options;
  const response = await fetch(`${base}${path}`, {
    ...rest,
    headers: { 'Content-Type': 'application/json', ...(headers ?? {}) },
  });
  const body = await response.json();
  return { status: response.status, body };
}

async function decide(groupId, payload) {
  return api(`/api/imports/${BATCH_ID}/dedup-groups/${groupId}/decision`, {
    method: 'PUT',
    body: JSON.stringify({ decided_by: ACTOR, ...payload }),
  });
}

test('AC1: after a merge adjudication the rehearsal points every row to the primary record', async () => {
  const put = await decide('grp-review-merge', {
    decision: 'merge',
    master_ref: 'row-m1',
    field_choices: {
      name: 'row-m1',
      credit_code: 'row-m1',
      legal_person: 'row-m1',
      registered_capital_fen: 'row-m1',
      phone: 'row-m2',
      address: 'row-m1',
    },
  });
  assert.equal(put.status, 200);
  assert.equal(put.body.decision, 'merge');
  assert.equal(put.body.master_ref, 'row-m1');

  const run = await api(`/api/imports/${BATCH_ID}/dry-run`, { method: 'POST' });
  assert.equal(run.status, 200);
  assert.ok(run.body.action_count >= 1);

  const state = await api('/api/state');
  for (const id of ['row-m1', 'row-m2']) {
    assert.equal(state.body.rows[id].target_id, 'row-m1', `${id} target_id`);
    assert.equal(state.body.rows[id].status, 'merged', `${id} status`);
  }

  const action = run.body.actions.find((item) => item.group_id === 'grp-review-merge');
  assert.ok(action);
  assert.equal(action.rows.length, 2);
  for (const item of action.rows) {
    assert.equal(item.target_id, 'row-m1');
  }
  assert.equal(action.rows.find((item) => item.row_id === 'row-m2').merged_values.phone, '13900002223');

  // Re-running the rehearsal is stable: target_id does not drift.
  await api(`/api/imports/${BATCH_ID}/dry-run`, { method: 'POST' });
  const again = await api('/api/state');
  assert.equal(again.body.rows['row-m2'].target_id, 'row-m1');
});

test('AC2: deferred group rows become DEDUP_PENDING after the rehearsal', async () => {
  const put = await decide('grp-review-defer', { decision: 'defer' });
  assert.equal(put.status, 200);
  assert.equal(put.body.decision, 'defer');

  const before = await api('/api/state');
  assert.equal(before.body.rows['row-d1'].status, 'staging');

  const run = await api(`/api/imports/${BATCH_ID}/dry-run`, { method: 'POST' });
  assert.equal(run.status, 200);

  const after = await api('/api/state');
  for (const id of ['row-d1', 'row-d2']) {
    assert.equal(after.body.rows[id].status, 'DEDUP_PENDING', `${id} status`);
    assert.equal(after.body.rows[id].target_id, null, `${id} target_id`);
  }
  const action = run.body.actions.find((item) => item.group_id === 'grp-review-defer');
  assert.equal(action.decision, 'defer');
  assert.deepEqual(
    action.rows.map((item) => item.status),
    ['DEDUP_PENDING', 'DEDUP_PENDING'],
  );
});

test('AC3: modifying an adjudication after the batch is committed returns 409', async () => {
  const commit = await api(`/api/imports/${BATCH_ID}/commit`, { method: 'POST' });
  assert.equal(commit.status, 200);
  assert.equal(commit.body.status, 'committed');

  const put = await decide('grp-review-defer', { decision: 'defer' });
  assert.equal(put.status, 409);
  assert.equal(put.body.error.code, 'BATCH_ALREADY_COMMITTED');

  const other = await api(`/api/imports/${BATCH_ID}/dedup-groups`, {
    method: 'PUT',
    body: JSON.stringify({}),
  });
  assert.equal(other.status, 404);

  const listing = await api(`/api/imports/${BATCH_ID}/dedup-groups`);
  assert.equal(listing.body.batch_status, 'committed');
});

test('Level 1 groups are auto-determined, read-only, and cannot be changed', async () => {
  const listing = await api(`/api/imports/${BATCH_ID}/dedup-groups`);
  assert.equal(listing.body.total, 4);
  assert.equal(listing.body.adjudicated, 1);

  const auto = listing.body.groups.find((item) => item.id === 'grp-auto-01');
  assert.equal(auto.level, 1);
  assert.equal(auto.auto_determined, true);
  assert.equal(auto.read_only, true);
  assert.equal(auto.decision, 'merge');
  assert.deepEqual(auto.members.map((item) => item.credit_code), [
    '91310000MA1FLX7246',
    '91310000MA1FLX7246',
  ]);

  const put = await decide('grp-auto-01', { decision: 'defer' });
  assert.equal(put.status, 409);
  assert.equal(put.body.error.code, 'GROUP_READ_ONLY');
});

test('GET dedup-groups filters by level and adjudication status and returns member values', async () => {
  await decide('grp-review-defer', { decision: 'defer' });

  const pending = await api(`/api/imports/${BATCH_ID}/dedup-groups?level=2&status=unadjudicated`);
  assert.equal(pending.status, 200);
  assert.deepEqual(pending.body.groups.map((item) => item.id), ['grp-review-merge']);
  assert.equal(pending.body.groups[0].members.length, 2);
  assert.equal(pending.body.groups[0].members[0].name, 'Northstar Fictional Supply Co.');

  const done = await api(`/api/imports/${BATCH_ID}/dedup-groups?status=adjudicated`);
  assert.deepEqual(
    done.body.groups.map((item) => item.id).sort(),
    ['grp-auto-01', 'grp-review-defer'],
  );
  assert.equal(done.body.adjudicated, 2);

  const levelThree = await api(`/api/imports/${BATCH_ID}/dedup-groups?level=3`);
  assert.deepEqual(levelThree.body.groups.map((item) => item.id), ['grp-review-distinct']);
});

test('A distinct conclusion is stored in the external reference table and rehearsal is repeatable', async () => {
  const put = await decide('grp-review-distinct', { decision: 'distinct' });
  assert.equal(put.status, 200);

  const first = await api(`/api/imports/${BATCH_ID}/dry-run`, { method: 'POST' });
  const firstState = await api('/api/state');
  assert.equal(firstState.body.rows['row-s1'].status, 'distinct');
  assert.equal(firstState.body.rows['row-s1'].target_id, 'rec-row-s1');
  assert.equal(firstState.body.rows['row-s2'].status, 'distinct');
  assert.equal(firstState.body.external_refs.length, 1);
  assert.equal(firstState.body.external_refs[0].decision, 'distinct');
  assert.equal(first.body.row_count >= 2, true);

  await api(`/api/imports/${BATCH_ID}/dry-run`, { method: 'POST' });
  const secondState = await api('/api/state');
  assert.equal(secondState.body.external_refs.length, 1);
  assert.equal(secondState.body.records.length, 2);
  assert.equal(secondState.body.rows['row-s1'].target_id, 'rec-row-s1');
});

test('Invalid inputs and unknown identifiers are rejected', async () => {
  const badDecision = await decide('grp-review-merge', { decision: 'unknown' });
  assert.equal(badDecision.status, 400);
  assert.equal(badDecision.body.error.code, 'INVALID_DECISION');

  const badMaster = await decide('grp-review-merge', { decision: 'merge', master_ref: 'row-x1' });
  assert.equal(badMaster.status, 400);
  assert.equal(badMaster.body.error.code, 'INVALID_MASTER_REF');

  const badChoice = await decide('grp-review-merge', {
    decision: 'merge',
    field_choices: { phone: 'row-x1' },
  });
  assert.equal(badChoice.status, 400);
  assert.equal(badChoice.body.error.code, 'INVALID_FIELD_CHOICE');

  const missing = await api('/api/imports/batch-missing/dedup-groups');
  assert.equal(missing.status, 404);
  assert.equal(missing.body.error.code, 'BATCH_NOT_FOUND');
});
