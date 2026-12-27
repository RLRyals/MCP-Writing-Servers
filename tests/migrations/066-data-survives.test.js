// Migration 066 changes no schema (mws-mq9). Runs the real SQL against a
// throwaway Postgres (MWS_TEST_PG_URL): a fresh database keeps rarity and
// organization status at VARCHAR(50), existing rows are untouched.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert';
import { pgUrl, createThrowawayDb, migrationSql, seedBasics } from '../helpers/throwaway-db.js';

describe('066_widen_world_text_columns', { skip: !pgUrl && 'MWS_TEST_PG_URL not set (no throwaway Postgres)' }, () => {
    let db;
    before(async () => {
        db = await createThrowawayDb(66);
        const c = db.client;
        const { seriesId } = await seedBasics(c);
        await c.query(`INSERT INTO world_elements (series_id, name, element_type, rarity) VALUES ($1, 'E', 'magic_system', 'rare')`, [seriesId]);
        await c.query(`INSERT INTO organizations (series_id, name, organization_type, status) VALUES ($1, 'O', 'guild', 'secret')`, [seriesId]);
        await c.query(migrationSql('066_widen_world_text_columns.sql'));
    });
    after(async () => { if (db) await db.dispose(); });

    it('both columns stay VARCHAR(50) and existing rows are unchanged', async () => {
        const c = db.client;
        const widths = await c.query(`SELECT table_name, character_maximum_length AS n FROM information_schema.columns
            WHERE (table_name, column_name) IN (('world_elements', 'rarity'), ('organizations', 'status')) ORDER BY table_name`);
        assert.deepStrictEqual(widths.rows, [{ table_name: 'organizations', n: 50 }, { table_name: 'world_elements', n: 50 }]);
        assert.strictEqual((await c.query(`SELECT rarity FROM world_elements`)).rows[0].rarity, 'rare');
        assert.strictEqual((await c.query(`SELECT status FROM organizations`)).rows[0].status, 'secret');
        await assert.rejects(c.query(`UPDATE world_elements SET rarity = $1`, ['r'.repeat(51)]), /too long/);
        await assert.rejects(c.query(`UPDATE organizations SET status = $1`, ['s'.repeat(51)]), /too long/);
    });

    it('records itself once, and re-running is a no-op', async () => {
        await db.client.query(migrationSql('066_widen_world_text_columns.sql'));
        const r = await db.client.query(`SELECT count(*)::int n FROM migrations WHERE filename = '066_widen_world_text_columns.sql'`);
        assert.strictEqual(r.rows[0].n, 1);
    });
});
