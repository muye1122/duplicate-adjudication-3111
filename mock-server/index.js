import express from 'express';
import {
  AppError,
  commitBatch,
  dryRun,
  getLastDryRun,
  getState,
  listGroups,
  resetDatabase,
  setDecision,
} from './duplicates.js';

// Express adapter for the in-memory adjudication store. Interface stubs for
// S2-WB (Workbench Frontend Framework) are intentionally kept local; no client
// account, external database, or overseas SDK is contacted.

export function createApp() {
  const app = express();
  app.use(express.json());

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', service: 'duplicate-adjudication' });
  });

  app.get('/api/imports/:id', (req, res, next) => {
    try {
      const state = getState();
      const batch = state.batches[req.params.id];
      if (!batch) throw new AppError(404, 'BATCH_NOT_FOUND', `Import batch ${req.params.id} was not found.`);
      res.json({ batch });
    } catch (error) {
      next(error);
    }
  });

  // GET /api/imports/{id}/dedup-groups — filter by level and adjudication status,
  // and return field values for every member of each group.
  app.get('/api/imports/:id/dedup-groups', (req, res, next) => {
    try {
      res.json(listGroups(req.params.id, { level: req.query.level, status: req.query.status }));
    } catch (error) {
      next(error);
    }
  });

  // PUT /api/imports/{id}/dedup-groups/{group_id}/decision
  app.put('/api/imports/:id/dedup-groups/:groupId/decision', (req, res, next) => {
    try {
      res.json(setDecision(req.params.id, req.params.groupId, req.body ?? {}));
    } catch (error) {
      next(error);
    }
  });

  // Rehearsal (dry run): adjudications take effect here, not at decision time.
  app.post('/api/imports/:id/dry-run', (req, res, next) => {
    try {
      res.json(dryRun(req.params.id));
    } catch (error) {
      next(error);
    }
  });

  app.get('/api/imports/:id/dry-run', (req, res, next) => {
    try {
      res.json({ result: getLastDryRun(req.params.id) });
    } catch (error) {
      next(error);
    }
  });

  app.post('/api/imports/:id/commit', (req, res, next) => {
    try {
      res.json(commitBatch(req.params.id));
    } catch (error) {
      next(error);
    }
  });

  // Local verification hooks, documented in README.
  app.get('/api/state', (_req, res) => {
    res.json(getState());
  });

  app.post('/api/test/reset', (_req, res) => {
    resetDatabase();
    res.json({ status: 'reset' });
  });

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Unknown API route' } });
  });

  app.use((error, _req, res, _next) => {
    if (error instanceof AppError) {
      res.status(error.status).json({
        error: { code: error.code, message: error.message, details: error.details },
      });
      return;
    }
    res.status(500).json({
      error: { code: 'INTERNAL_ERROR', message: String(error?.message ?? error) },
    });
  });

  return app;
}

export { resetDatabase, getState } from './duplicates.js';
