'use strict';

const express = require('express');
const { asyncHandler } = require('./errors');

function referenceRouter({ middleware, pool }) {
  const router = express.Router();
  const chain = [middleware.authenticate, middleware.resolveTenant];

  router.get('/list-status', ...chain, asyncHandler(async (request, response) => {
    const result = await pool.query(
      `SELECT s.code,
              s.authority,
              s.name,
              s.is_blocking,
              s.is_active,
              s.sync_cron,
              lv.fetched_at      AS last_sync_at,
              lv.published_at,
              lv.entry_count,
              lv.status          AS sync_status,
              lv.added_count,
              lv.removed_count
         FROM list_sources s
         LEFT JOIN LATERAL (
           SELECT fetched_at, published_at, entry_count, status, added_count, removed_count
             FROM list_versions
            WHERE source_code = s.code
            ORDER BY fetched_at DESC
            LIMIT 1
         ) lv ON TRUE
        WHERE s.is_active = TRUE
        ORDER BY s.authority, s.code`
    );
    response.json({ lists: result.rows });
  }));

  router.get('/countries', ...chain, asyncHandler(async (request, response) => {
    const query = String(request.query.q || '').trim();
    const limit = Math.min(50, Math.max(5, Number.parseInt(request.query.limit || '20', 10)));
    const params = [];
    let filter = '';
    if (query) {
      params.push(`%${query}%`);
      filter = `AND (code ILIKE $1 OR name_en ILIKE $1 OR COALESCE(name_ar, '') ILIKE $1)`;
    }
    params.push(limit);
    const result = await pool.query(
      `SELECT code, name_en, name_ar, is_embargoed, diversion_risk
         FROM countries
        WHERE is_active = TRUE
          ${filter}
        ORDER BY name_en, code
        LIMIT $${params.length}`,
      params
    );
    response.json({ countries: result.rows });
  }));

  return router;
}

module.exports = { referenceRouter };