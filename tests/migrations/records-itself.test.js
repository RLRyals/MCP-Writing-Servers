// The app's update button runs every migrations/*.sql whose filename is not in
// the migrations table, so a file that never records itself runs on every
// update (mws-pnq).

import { describe, it } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import { createThrowawayDb, migrationSql, migrationsDir, pgUrl } from '../helpers/throwaway-db.js';

const files = fs.readdirSync(migrationsDir).filter(f => f.endsWith('.sql')).sort();

describe('every migration records its own filename', () => {
    it('finds migrations to scan', () => assert.ok(files.length > 0));

    for (const f of files) {
        it(f, () => {
            const code = migrationSql(f).replace(/--.*$/gm, '');
            const name = f.replace(/\./g, '\\.');
            const record = new RegExp(
                `INSERT\\s+INTO\\s+migrations\\s*\\([^)]*\\)\\s*VALUES\\s*\\(\\s*'${name}'`, 'i');
            assert.match(code, record, `${f} has no INSERT INTO migrations for itself`);
        });
    }
});

describe('026 and 035 against postgres', { skip: !pgUrl && 'MWS_TEST_PG_URL not set' }, () => {
    for (const f of ['026_revision_and_metrics.sql', '035_add_available_nodes.sql']) {
        it(`${f} records itself once, even if run twice`, async () => {
            const db = await createThrowawayDb(parseInt(f, 10));
            try {
                await db.client.query(migrationSql(f));
                await db.client.query(migrationSql(f));
                const r = await db.client.query(
                    'SELECT count(*)::int AS n FROM migrations WHERE filename = $1', [f]);
                assert.strictEqual(r.rows[0].n, 1);
            } finally {
                await db.dispose();
            }
        });
    }
});
