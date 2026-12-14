// Migration 067 (scene documents) against a throwaway Postgres (MWS_TEST_PG_URL):
// existing outline text survives, re-running is a no-op, and the scene document
// tools keep every version and refuse to lose saved text.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert';
import { pgUrl, createThrowawayDb, migrationSql, seedBasics } from '../helpers/throwaway-db.js';
import { SceneDocumentsHandlers } from '../../src/mcps/outline-server/handlers/scene-documents-handlers.js';
import { WorksHandlers } from '../../src/mcps/outline-server/handlers/works-handlers.js';

const FILE = '067_scene_documents.sql';

describe('067_scene_documents', { skip: !pgUrl && 'MWS_TEST_PG_URL not set (no throwaway Postgres)' }, () => {
    let db, handlers, works, seriesWork, scene, act;
    before(async () => {
        db = await createThrowawayDb(67);
        const c = db.client;
        const { seriesId } = await seedBasics(c);
        const add = async (parent, type, content) => (await c.query(
            `INSERT INTO outline_works (series_id, parent_id, work_type, title, content) VALUES ($1, $2, $3, $3, $4) RETURNING id`,
            [seriesId, parent, type, content])).rows[0].id;
        seriesWork = await add(null, 'series', 'series text');
        act = await add(seriesWork, 'act', 'act text');
        scene = await add(act, 'scene', 'the outline entry');
        await c.query(migrationSql(FILE));

        const wrapper = {
            query: (text, params) => c.query(text, params),
            async transaction(fn) {
                await c.query('BEGIN');
                try {
                    const out = await fn(c);
                    await c.query('COMMIT');
                    return out;
                } catch (err) {
                    await c.query('ROLLBACK');
                    throw err;
                }
            }
        };
        handlers = new SceneDocumentsHandlers(wrapper);
        works = new WorksHandlers(wrapper);
    });
    after(async () => { if (db) await db.dispose(); });

    const save = (content, extra = {}) =>
        handlers.handleSaveSceneDocument({ work_id: scene, kind: 'text', content, ...extra });

    it('leaves existing outline text alone and is safe to re-run', async () => {
        await db.client.query(migrationSql(FILE));
        const r = await db.client.query(`SELECT content FROM outline_works WHERE id = $1`, [scene]);
        assert.strictEqual(r.rows[0].content, 'the outline entry');
    });

    it('keeps every version and adds none for identical content', async () => {
        assert.strictEqual((await save('one', { meta: { b: 1, a: 2 }, base_version: 0 })).version, 1);
        assert.strictEqual((await save('one', { meta: { a: 2, b: 1 } })).unchanged, true);
        assert.strictEqual((await save('two {>>a comment<<}', { base_version: 1 })).version, 2);
        const old = await handlers.handleGetSceneDocument({ work_id: scene, kind: 'text', version: 1 });
        assert.strictEqual(old.document.content, 'one');
        assert.strictEqual(old.document.latest_version, 2);
        const now = await handlers.handleGetSceneDocument({ work_id: scene, kind: 'text' });
        assert.strictEqual(now.document.content, 'two {>>a comment<<}');
        assert.deepStrictEqual(now.document.meta, { a: 2, b: 1 }, 'meta carries forward when not sent');
    });

    it('refuses a stale save without writing, but accepts a retry that already landed', async () => {
        await assert.rejects(save('mine', { base_version: 1 }), /stale_version/);
        const list = await handlers.handleListSceneDocumentVersions({ work_id: scene, kind: 'text' });
        assert.deepStrictEqual(list.versions.map(v => v.version), [2, 1]);
        assert.match(list.versions[0].sha256, /^[0-9a-f]{64}$/);
        assert.strictEqual((await save('two {>>a comment<<}', { base_version: 1 })).unchanged, true);
    });

    it('keeps documents of one scene apart and keeps imported dates', async () => {
        await handlers.handleSaveSceneDocument({ work_id: scene, kind: 'take', name: 'ghost-a', content: 'a', created_at: '2026-11-28T00:00:00Z' });
        await handlers.handleSaveSceneDocument({ work_id: scene, kind: 'take', name: 'ghost-b', content: 'b' });
        const takes = await handlers.handleListSceneDocuments({ work_id: scene, kind: 'take' });
        assert.deepStrictEqual(takes.documents.map(d => d.name), ['ghost-a', 'ghost-b']);
        assert.strictEqual(takes.documents[0].saved_at.toISOString(), '2026-11-28T00:00:00.000Z');
        assert.strictEqual((await handlers.handleListSceneDocuments({ work_id: scene })).count, 3);
        assert.strictEqual((await handlers.handleGetSceneDocument({ work_id: scene, kind: 'script' })).document, null);
    });

    it('rejects non-scenes and unknown kinds', async () => {
        await assert.rejects(handlers.handleSaveSceneDocument({ work_id: act, kind: 'text', content: 'x' }), /is a act/);
        await assert.rejects(save('x', { kind: 'nope' }), /Invalid kind/);
    });

    it('switches a scene on and off without touching its documents', async () => {
        await handlers.handleSetSceneInDatabase({ work_id: scene, in_database: true });
        await handlers.handleSetSceneInDatabase({ work_id: scene, in_database: true });
        assert.deepStrictEqual((await handlers.handleListDatabaseScenes()).scenes.map(s => s.work_id), [scene]);
        await handlers.handleSetSceneInDatabase({ work_id: scene, in_database: false });
        assert.strictEqual((await handlers.handleListDatabaseScenes()).count, 0);
        assert.strictEqual((await handlers.handleListSceneDocuments({ work_id: scene })).count, 3);
    });

    it('refuses to delete an outline scene, or an ancestor, that holds saved text', async () => {
        await assert.rejects(works.handleDeleteWork({ work_id: scene, confirm: true }), /holds saved text/);
        await assert.rejects(works.handleDeleteWork({ work_id: seriesWork, confirm: true }), /holds saved text/);
        const r = await db.client.query(`SELECT count(*)::int AS n FROM outline_works`);
        assert.strictEqual(r.rows[0].n, 3);
    });
});
