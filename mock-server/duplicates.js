import crypto from 'node:crypto';

// In-memory data layer for manual adjudication of suspected duplicate groups
// inside one import staging batch. Every value below is a fictional synthetic
// example generated locally; no real person, company, or client data is used.

export const BATCH_ID = 'batch-imp-8821';
export const ACTOR = 'reviewer-fictional-a';

const FIELDS = [
  'name',
  'credit_code',
  'legal_person',
  'registered_capital_fen',
  'phone',
  'address',
];

export class AppError extends Error {
  constructor(status, code, message, details = null) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

const stamp = () => new Date().toISOString();
const uuid = () => crypto.randomUUID();

function businessFields(extra = {}) {
  return {
    id: uuid(),
    org_id: 'org-fictional-01',
    site_id: 'site-fictional-sh',
    created_at: stamp(),
    created_by: ACTOR,
    updated_at: stamp(),
    deleted_at: null,
    ...extra,
  };
}

function row(id, batchId, groupId, values) {
  return {
    ...businessFields({ id }),
    batch_id: batchId,
    group_id: groupId,
    ...values,
    source: 'import_staging',
    status: 'staging',
    target_id: null,
    merged_field_choices: null,
  };
}

// Four fictional groups: one level-1 auto group, two level-2 review groups,
// and one level-3 review group. Differing field values drive the highlight.
function seed() {
  const batch = {
    ...businessFields(),
    id: BATCH_ID,
    source_name: 'fictional_member_import_2026_q4.csv',
    status: 'staging',
    row_count: 8,
  };

  const groups = [
    {
      id: 'grp-auto-01',
      batch_id: BATCH_ID,
      level: 1,
      similarity: 1.0,
      reason: 'same_credit_code',
      auto_determined: true,
      read_only: true,
    },
    {
      id: 'grp-review-merge',
      batch_id: BATCH_ID,
      level: 2,
      similarity: 0.94,
      reason: 'name_and_phone_match',
      auto_determined: false,
      read_only: false,
    },
    {
      id: 'grp-review-defer',
      batch_id: BATCH_ID,
      level: 2,
      similarity: 0.87,
      reason: 'address_and_person_match',
      auto_determined: false,
      read_only: false,
    },
    {
      id: 'grp-review-distinct',
      batch_id: BATCH_ID,
      level: 3,
      similarity: 0.72,
      reason: 'fuzzy_name_match',
      auto_determined: false,
      read_only: false,
    },
  ];

  const rows = {
    // Level 1: identical credit code, adjudication is automatic and read-only.
    'row-a1': row('row-a1', BATCH_ID, 'grp-auto-01', {
      name: 'Lumen Fictional Trading Co., Ltd.',
      credit_code: '91310000MA1FLX7246',
      legal_person: 'Fictional Person One',
      registered_capital_fen: 500000000,
      phone: '13900001111',
      address: '11 Fictional Road, Shanghai',
    }),
    'row-a2': row('row-a2', BATCH_ID, 'grp-auto-01', {
      name: 'Lumen Fictional Trading Co., Ltd.',
      credit_code: '91310000MA1FLX7246',
      legal_person: 'Fictional Person One',
      registered_capital_fen: 500000000,
      phone: '13900001111',
      address: '11 Fictional Road, Shanghai',
    }),
    // Level 2 merge candidate: primary has the best capital and address.
    'row-m1': row('row-m1', BATCH_ID, 'grp-review-merge', {
      name: 'Northstar Fictional Supply Co.',
      credit_code: '91310000MA1FLY8101',
      legal_person: 'Fictional Person Two',
      registered_capital_fen: 128000000,
      phone: '13900002222',
      address: '22 Synthetic Avenue, Shanghai',
    }),
    'row-m2': row('row-m2', BATCH_ID, 'grp-review-merge', {
      name: 'Northstar Fictional Supply Co. Ltd',
      credit_code: '91310000MA1FLY8101',
      legal_person: 'Fictional Person Two',
      registered_capital_fen: 96000000,
      phone: '13900002223',
      address: '',
    }),
    // Level 2 defer candidate: evidence is insufficient, rows must fail later.
    'row-d1': row('row-d1', BATCH_ID, 'grp-review-defer', {
      name: 'Orion Fictional Logistics Studio',
      credit_code: '91310000MA1FLZ3318',
      legal_person: 'Fictional Person Three',
      registered_capital_fen: 30000000,
      phone: '13900003333',
      address: '33 Imaginary Lane, Hangzhou',
    }),
    'row-d2': row('row-d2', BATCH_ID, 'grp-review-defer', {
      name: 'Orion Fictional Logistics Studio',
      credit_code: '',
      legal_person: 'Fictional Person Three',
      registered_capital_fen: 30000000,
      phone: '13900003334',
      address: '33 Imaginary Lane, Hangzhou',
    }),
    // Level 3 distinct candidate: similar name but genuinely separate entities.
    'row-s1': row('row-s1', BATCH_ID, 'grp-review-distinct', {
      name: 'Willow Fictional Design Works',
      credit_code: '91310000MA1FLW5512',
      legal_person: 'Fictional Person Four',
      registered_capital_fen: 8000000,
      phone: '13900004444',
      address: '44 Notional Street, Suzhou',
    }),
    'row-s2': row('row-s2', BATCH_ID, 'grp-review-distinct', {
      name: 'Willow Fictional Design Workshop',
      credit_code: '91310000MA1FLW9987',
      legal_person: 'Fictional Person Five',
      registered_capital_fen: 12000000,
      phone: '13900004555',
      address: '88 Notional Street, Suzhou',
    }),
  };

  // Auto-determined level-1 decision is written at import time.
  const decisions = {
    'grp-auto-01': {
      ...businessFields(),
      batch_id: BATCH_ID,
      group_id: 'grp-auto-01',
      decision: 'merge',
      master_ref: 'row-a1',
      field_choices: Object.fromEntries(FIELDS.map((key) => [key, 'row-a1'])),
      decided_by: 'system-auto-level-1',
      decided_at: stamp(),
      auto_determined: true,
    },
  };

  const db = {
    batches: { [BATCH_ID]: batch },
    groups,
    rows,
    decisions,
    // External reference table: a distinct conclusion survives later imports.
    external_refs: [],
    // Committed member records created by a rehearsal for distinct groups.
    records: [],
    dry_runs: [],
    last_dry_run: null,
  };
  return db;
}

export let db = seed();

export function resetDatabase() {
  const fresh = seed();
  for (const key of Object.keys(db)) delete db[key];
  Object.assign(db, fresh);
  return db;
}

function groupMemberIds(groupId) {
  return Object.values(db.rows)
    .filter((item) => item.group_id === groupId && item.batch_id === BATCH_ID)
    .map((item) => item.id);
}

function findBatch(batchId) {
  const batch = db.batches[batchId];
  if (!batch) throw new AppError(404, 'BATCH_NOT_FOUND', `Import batch ${batchId} was not found.`);
  return batch;
}

function findGroup(batchId, groupId) {
  const group = db.groups.find((item) => item.id === groupId && item.batch_id === batchId);
  if (!group) throw new AppError(404, 'GROUP_NOT_FOUND', `Duplicate group ${groupId} was not found in this batch.`);
  return group;
}

function decisionView(group) {
  const decision = db.decisions[group.id] ?? null;
  return {
    adjudication_status: decision ? 'adjudicated' : 'unadjudicated',
    decision: decision ? decision.decision : null,
    master_ref: decision ? decision.master_ref : null,
    field_choices: decision ? decision.field_choices : null,
    decided_by: decision ? decision.decided_by : null,
    decided_at: decision ? decision.decided_at : null,
  };
}

export function listGroups(batchId, { level, status } = {}) {
  findBatch(batchId);
  let items = db.groups.filter((item) => item.batch_id === batchId);
  if (level !== undefined && level !== null && level !== '') {
    const wanted = Number(level);
    items = items.filter((item) => item.level === wanted);
  }
  if (status && status !== 'all') {
    items = items.filter((item) => decisionView(item).adjudication_status === status);
  }
  const priority = (group) => (decisionView(group).adjudication_status === 'unadjudicated' ? 0 : 1);
  items.sort((a, b) => priority(a) - priority(b) || a.level - b.level || b.similarity - a.similarity);

  return {
    batch_id: batchId,
    batch_status: db.batches[batchId].status,
    total: db.groups.filter((item) => item.batch_id === batchId).length,
    adjudicated: db.groups.filter(
      (item) => item.batch_id === batchId && decisionView(item).adjudication_status === 'adjudicated',
    ).length,
    groups: items.map((group) => ({
      ...group,
      ...decisionView(group),
      members: groupMemberIds(group.id).map((id) => ({ ...db.rows[id] })),
    })),
  };
}

export function setDecision(batchId, groupId, input = {}) {
  const batch = findBatch(batchId);
  const group = findGroup(batchId, groupId);
  if (batch.status === 'committed') {
    throw new AppError(
      409,
      'BATCH_ALREADY_COMMITTED',
      'Adjudication cannot be modified after the batch is committed.',
    );
  }
  if (group.read_only) {
    throw new AppError(
      409,
      'GROUP_READ_ONLY',
      'Level 1 groups share one credit code and are auto-determined; they are read-only.',
    );
  }
  const decision = input.decision;
  if (!['merge', 'distinct', 'defer'].includes(decision)) {
    throw new AppError(400, 'INVALID_DECISION', 'decision must be merge, distinct, or defer.');
  }

  const memberIds = groupMemberIds(groupId);
  let masterRef = null;
  let fieldChoices = null;

  if (decision === 'merge') {
    masterRef = input.master_ref ?? memberIds[0];
    if (!memberIds.includes(masterRef)) {
      throw new AppError(400, 'INVALID_MASTER_REF', 'master_ref must belong to this group.');
    }
    fieldChoices = {};
    for (const key of FIELDS) {
      const chosen = input.field_choices?.[key] ?? masterRef;
      if (!memberIds.includes(chosen)) {
        throw new AppError(400, 'INVALID_FIELD_CHOICE', `field_choices.${key} must belong to this group.`);
      }
      fieldChoices[key] = chosen;
    }
  }

  const previous = db.decisions[groupId];
  const record = {
    ...(previous ?? businessFields()),
    batch_id: batchId,
    group_id: groupId,
    decision,
    master_ref: masterRef,
    field_choices: fieldChoices,
    decided_by: input.decided_by ?? ACTOR,
    decided_at: stamp(),
    updated_at: stamp(),
    auto_determined: false,
  };
  db.decisions[groupId] = record;
  return { ...record };
}

function externalKeyFor(group, memberIds) {
  const codes = memberIds.map((id) => db.rows[id].credit_code).filter(Boolean).sort();
  const names = memberIds.map((id) => db.rows[id].name).sort();
  return crypto
    .createHash('sha256')
    .update(`${group.id}|${codes.join(',')}|${names.join(',')}`)
    .digest('hex')
    .slice(0, 24);
}

export function dryRun(batchId) {
  findBatch(batchId);
  const executedAt = stamp();
  const actions = [];

  for (const group of db.groups.filter((item) => item.batch_id === batchId)) {
    const decision = db.decisions[group.id];
    if (!decision) continue;
    const memberIds = groupMemberIds(group.id);
    const groupActions = [];

    for (const memberId of memberIds) {
      const source = db.rows[memberId];
      const target = { row_id: memberId, group_id: group.id, decision: decision.decision };

      if (decision.decision === 'merge') {
        const merged = {};
        for (const key of FIELDS) {
          const chosenRow = db.rows[decision.field_choices?.[key] ?? decision.master_ref];
          merged[key] = chosenRow ? chosenRow[key] : source[key];
        }
        source.status = 'merged';
        source.target_id = decision.master_ref;
        source.merged_field_choices = { ...decision.field_choices };
        Object.assign(target, {
          target_id: decision.master_ref,
          status: 'merged',
          merged_values: merged,
        });
      } else if (decision.decision === 'defer') {
        source.status = 'DEDUP_PENDING';
        source.target_id = null;
        source.merged_field_choices = null;
        Object.assign(target, { target_id: null, status: 'DEDUP_PENDING' });
      } else {
        const recordId = `rec-${memberId}`;
        let record = db.records.find((item) => item.id === recordId);
        if (!record) {
          record = {
            ...businessFields(),
            id: recordId,
            source_row_id: memberId,
            name: source.name,
            credit_code: source.credit_code,
            legal_person: source.legal_person,
            registered_capital_fen: source.registered_capital_fen,
            phone: source.phone,
            address: source.address,
          };
          db.records.push(record);
        }
        source.status = 'distinct';
        source.target_id = recordId;
        source.merged_field_choices = null;
        Object.assign(target, { target_id: recordId, status: 'distinct' });
      }
      groupActions.push(target);
    }

    if (decision.decision === 'distinct') {
      const key = externalKeyFor(group, memberIds);
      if (!db.external_refs.some((item) => item.external_key === key)) {
        db.external_refs.push({
          ...businessFields(),
          external_key: key,
          batch_id: batchId,
          group_id: group.id,
          decision: 'distinct',
          member_ids: memberIds,
          note: 'Fictional distinct conclusion recorded so later imports do not re-prompt.',
        });
      }
    }

    actions.push({
      group_id: group.id,
      level: group.level,
      decision: decision.decision,
      master_ref: decision.master_ref,
      rows: groupActions,
    });
  }

  const result = {
    ...businessFields(),
    batch_id: batchId,
    executed_at: executedAt,
    action_count: actions.length,
    row_count: actions.reduce((sum, item) => sum + item.rows.length, 0),
    actions,
  };
  db.dry_runs.push(result);
  db.last_dry_run = result;
  return { ...result };
}

export function commitBatch(batchId) {
  const batch = findBatch(batchId);
  batch.status = 'committed';
  batch.updated_at = stamp();
  return { ...batch };
}

export function getLastDryRun(batchId) {
  findBatch(batchId);
  return db.last_dry_run && db.last_dry_run.batch_id === batchId ? { ...db.last_dry_run } : null;
}

export function getState() {
  return JSON.parse(JSON.stringify(db));
}
