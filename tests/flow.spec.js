import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';

const BATCH = 'batch-imp-8821';
const PAGE_URL = `/data/imports/${BATCH}/duplicates`;
const SHOT = path.join('test-results', 'comparison-highlight.png');

test.beforeEach(async ({ request }) => {
  const response = await request.post('/api/test/reset');
  expect(response.ok()).toBeTruthy();
});

async function state(request) {
  const response = await request.get('/api/state');
  expect(response.ok()).toBeTruthy();
  return response.json();
}

test('AC4: differing comparison cells are highlighted, asserted in the browser, and screenshotted', async ({ page }) => {
  await page.goto(PAGE_URL);
  await expect(page.getByTestId('comparison-table')).toBeVisible();
  await expect(page.getByTestId('adjudicated-count')).toContainText('Adjudicated 1 / 4');

  // Fields are rows and members are columns.
  await expect(page.getByTestId('cell-name-row-m1')).toBeVisible();
  await expect(page.getByTestId('cell-name-row-m2')).toBeVisible();
  await expect(page.getByTestId('cell-phone-row-m1')).toBeVisible();

  const diffCells = page.locator('.diff-cell');
  expect(await diffCells.count()).toBeGreaterThan(0);
  const background = await diffCells.first().evaluate((element) => getComputedStyle(element).backgroundColor);
  expect(background).toBe('rgb(255, 240, 179)');
  await expect(page.getByTestId('cell-phone-row-m1')).toHaveClass(/diff-cell/);

  fs.mkdirSync('test-results', { recursive: true });
  await page.screenshot({ path: SHOT, fullPage: true });
  expect(fs.statSync(SHOT).size).toBeGreaterThan(1000);
});

test('Frontend flow: adjudicate, rehearse, and observe row statuses', async ({ page }) => {
  await page.goto(PAGE_URL);
  await expect(page.getByTestId('adjudicated-count')).toContainText('Adjudicated 1 / 4');

  await page.getByTestId('action-merge').click();
  await expect(page.getByTestId('adjudicated-count')).toContainText('Adjudicated 2 / 4');

  await page.getByTestId('group-grp-review-defer').click();
  await page.getByTestId('action-defer').click();
  await expect(page.getByTestId('adjudicated-count')).toContainText('Adjudicated 3 / 4');

  await page.getByTestId('run-dry-run').click();
  await expect(page.getByTestId('dry-run-summary')).toBeVisible();
  await expect(page.getByTestId('dryrun-row-row-m1')).toContainText('merged');
  await expect(page.getByTestId('dryrun-row-row-d1')).toContainText('DEDUP_PENDING');

  await page.getByTestId('commit-batch').click();
  await expect(page.getByTestId('action-defer')).toBeDisabled();
});

test('AC1, AC2 and AC3 over HTTP: merge targets, deferred status, committed conflict', async ({ request }) => {
  const merge = await request.put(`/api/imports/${BATCH}/dedup-groups/grp-review-merge/decision`, {
    data: {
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
      decided_by: 'reviewer-fictional-a',
    },
  });
  expect(merge.status()).toBe(200);

  const defer = await request.put(`/api/imports/${BATCH}/dedup-groups/grp-review-defer/decision`, {
    data: { decision: 'defer', decided_by: 'reviewer-fictional-a' },
  });
  expect(defer.status()).toBe(200);

  const run = await request.post(`/api/imports/${BATCH}/dry-run`);
  expect(run.status()).toBe(200);
  expect((await run.json()).action_count).toBeGreaterThanOrEqual(3);

  const current = await state(request);
  expect(current.rows['row-m1'].target_id).toBe('row-m1');
  expect(current.rows['row-m2'].target_id).toBe('row-m1');
  expect(current.rows['row-d1'].status).toBe('DEDUP_PENDING');
  expect(current.rows['row-d2'].status).toBe('DEDUP_PENDING');

  const commit = await request.post(`/api/imports/${BATCH}/commit`);
  expect(commit.status()).toBe(200);

  const locked = await request.put(`/api/imports/${BATCH}/dedup-groups/grp-review-distinct/decision`, {
    data: { decision: 'distinct', decided_by: 'reviewer-fictional-a' },
  });
  expect(locked.status()).toBe(409);
  expect((await locked.json()).error.code).toBe('BATCH_ALREADY_COMMITTED');
});

test('Level 1 read-only group and filters in the browser', async ({ page, request }) => {
  const readOnly = await request.put(`/api/imports/${BATCH}/dedup-groups/grp-auto-01/decision`, {
    data: { decision: 'defer', decided_by: 'reviewer-fictional-a' },
  });
  expect(readOnly.status()).toBe(409);
  expect((await readOnly.json()).error.code).toBe('GROUP_READ_ONLY');

  await page.goto(PAGE_URL);
  await page.getByTestId('level-filter').selectOption('1');
  await expect(page.getByTestId('group-grp-auto-01')).toBeVisible();
  await expect(page.getByTestId('action-merge')).toBeDisabled();
  await expect(page.locator('.readonly')).toContainText('read-only');
});
