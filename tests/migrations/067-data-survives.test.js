// Migration 067 (a database home for chapterless scenes) against a throwaway
// Postgres (MWS_TEST_PG_URL): every existing row it touches survives, re-running
// is a no-op, and the tools keep every version and refuse to lose saved work.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert';
import { pgUrl, createThrowawayDb, migrationSql, seedBasics } from '../helpers/throwaway-db.js';
import { SceneDocumentsHandlers } from '../../src/mcps/outline-server/handlers/scene-documents-handlers.js';
import { WorksHandlers } from '../../src/mcps/outline-server/handlers/works-handlers.js';
import { SceneHandlers } from '../../src/mcps/book-server/handlers/scene-handlers.js';
import { EditingNotesHandlers } from '../../src/mcps/book-server/handlers/editing-notes-handlers.js';

const FILE = '067_scene_database_home.sql';

describe('067_scene_database_home', { skip: !pgUrl && 'MWS_TEST_PG_URL not set (no throwaway Postgres)' }, () => {
    let db, handlers, works, scenes, notes, ids, before067;

    const snapshot = async () => {
        const out = {};
        for (const [table, columns] of Object.entries({
            chapter_scenes: 'id, chapter_id, scene_number, scene_content, updated_at',
            chapter_scenes_history: 'id, scene_id, old_content',
            chapter_drafts: 'id, chapter_id, draft_number, content, source, created_at',
            editing_notes: 'id, chapter_id, draft_number, line_quote, reason, status',
            outline_works: 'id, parent_id, title, content, scene_id, updated_at'
        })) {
            out[table] = (await db.client.query(`SELECT ${columns} FROM ${table} ORDER BY id`)).rows;
        }
        return out;
    };

    before(async () => {
        db = await createThrowawayDb(67);
        const c = db.client;
        const { seriesId, bookId } = await seedBasics(c);
        const one = async (sql, params) => (await c.query(sql, params)).rows[0].id;
        const chapterId = await one(`INSERT INTO chapters (book_id, chapter_number) VALUES ($1, 1) RETURNING id`, [bookId]);
        const oldSceneId = await one(
            `INSERT INTO chapter_scenes (chapter_id, scene_number, scene_content) VALUES ($1, 1, 'first') RETURNING id`, [chapterId]);
        await c.query(`UPDATE chapter_scenes SET scene_content = 'chapter one text' WHERE id = $1`, [oldSceneId]);
        await c.query(`INSERT INTO chapter_drafts (chapter_id, draft_number, content) VALUES ($1, 1, 'old draft')`, [chapterId]);
        await c.query(`INSERT INTO editing_notes (chapter_id, draft_number, line_quote, reason) VALUES ($1, 1, 'q', 'old note')`, [chapterId]);
        const add = (parent, type, title) => one(
            `INSERT INTO outline_works (series_id, parent_id, work_type, title, content, sequence)
             VALUES ($1, $2, $3, $4, 'outline entry', 5) RETURNING id`, [seriesId, parent, type, title]);
        const series = await add(null, 'series', 'series');
        const act = await add(series, 'act', 'act');
        ids = { chapterId, oldSceneId, series, act, scene: await add(act, 'scene', 'S'.repeat(300)), empty: await add(act, 'scene', 'empty') };
        before067 = await snapshot();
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
        scenes = new SceneHandlers(wrapper);
        notes = new EditingNotesHandlers(wrapper);
    });
    after(async () => { if (db) await db.dispose(); });

    const save = (kind, content, extra = {}) =>
        handlers.handleSaveSceneDocument({ work_id: ids.scene, kind, content, ...extra });

    it('keeps every existing row and is safe to re-run', async () => {
        await db.client.query(migrationSql(FILE));
        assert.deepStrictEqual(await snapshot(), before067);
    });

    it('gives a chapterless scene a row once, linked from its outline scene', async () => {
        assert.strictEqual((await handlers.handleOpenWorkScene({ work_id: ids.scene, create: false })).scene_id, null);
        const first = await handlers.handleOpenWorkScene({ work_id: ids.scene });
        assert.strictEqual(first.created, true);
        assert.deepStrictEqual(await handlers.handleOpenWorkScene({ work_id: ids.scene }), { ...first, created: false });
        ids.sceneId = first.scene_id;
        const { scene } = await scenes.handleGetScene({ scene_id: ids.sceneId });
        assert.strictEqual(scene.chapter_id, null);
        assert.strictEqual(scene.scene_number, 5);
        await assert.rejects(handlers.handleOpenWorkScene({ work_id: ids.act }), /is a act/);
    });

    it('saves her text in chapter_scenes with history, restore and a stale-save refusal', async () => {
        const read = async () => (await scenes.handleGetScene({ scene_id: ids.sceneId })).scene;
        // Round-trip updated_at through JSON, as an HTTP caller does.
        const stamp = async () => JSON.parse(JSON.stringify((await read()).updated_at));
        const stale = await stamp();
        await new Promise(r => setTimeout(r, 10));
        await scenes.handleUpdateScene({ scene_id: ids.sceneId, scene_content: 'one', expected_updated_at: stale });
        await scenes.handleUpdateScene({ scene_id: ids.sceneId, scene_content: 'two', expected_updated_at: await stamp() });
        const refused = await scenes.handleUpdateScene({ scene_id: ids.sceneId, scene_content: 'mine', expected_updated_at: stale });
        assert.strictEqual(refused.error, 'conflict');
        const { versions } = await scenes.handleListSceneVersions({ scene_id: ids.sceneId });
        const { version } = await scenes.handleGetSceneVersion({ version_id: versions[0].version_id });
        assert.strictEqual(version.scene_content, 'one');
        await scenes.handleRestoreSceneVersion({ version_id: versions[0].version_id });
        assert.strictEqual((await read()).scene_content, 'one');
    });

    it('keeps drafts in chapter_drafts and the rest in scene_documents, every version', async () => {
        assert.strictEqual((await save('ghost', 'g one', { meta: { b: 1, a: 2 }, base_version: 0 })).version, 1);
        assert.strictEqual((await save('ghost', 'g one', { meta: { a: 2, b: 1 } })).unchanged, true);
        assert.strictEqual((await save('ghost', 'g two', { base_version: 1 })).version, 2);
        await assert.rejects(save('ghost', 'mine', { base_version: 1 }), /stale_version/);
        await save('take', 'a', { name: 'take-a', created_at: '2026-11-28T00:00:00Z' });
        await save('take', 'b', { name: 'take-b' });
        await save('picks', '{"p":1}');
        await save('picks', '{"p":2}', { base_version: 1 });
        await assert.rejects(save('picks', 'x', { base_version: 1 }), /stale_version/);

        const old = await handlers.handleGetSceneDocument({ work_id: ids.scene, kind: 'ghost', version: 1 });
        assert.strictEqual(old.document.content, 'g one');
        assert.strictEqual(old.document.latest_version, 2);
        assert.deepStrictEqual(old.document.meta, { a: 2, b: 1 });
        const list = await handlers.handleListSceneDocuments({ work_id: ids.scene });
        assert.deepStrictEqual(list.documents.map(d => [d.kind, d.name, d.latest_version]),
            [['ghost', '', 2], ['picks', '', 2], ['take', 'take-a', 1], ['take', 'take-b', 1]]);
        assert.strictEqual(list.documents[2].saved_at.toISOString(), '2026-11-28T00:00:00.000Z');
        const versions = await handlers.handleListSceneDocumentVersions({ work_id: ids.scene, kind: 'ghost' });
        assert.deepStrictEqual(versions.versions.map(v => v.version), [2, 1]);
        assert.match(versions.versions[0].sha256, /^[0-9a-f]{64}$/);

        const count = async table => (await db.client.query(`SELECT count(*)::int n FROM ${table}`)).rows[0].n;
        assert.strictEqual(await count('chapter_drafts'), 1 + 4);
        assert.strictEqual(await count('scene_document_versions'), 2);
        assert.strictEqual((await handlers.handleGetSceneDocument({ work_id: ids.empty, kind: 'ghost' })).document, null);
        await assert.rejects(save('text', 'x'), /update_scene/);
    });

    it('keeps scene notes in editing_notes, and their lessons count once the scene has a chapter', async () => {
        const { note } = await notes.handleAddEditingNote({ scene_id: ids.sceneId, reason: 'whole scene note' });
        assert.strictEqual(note.line_quote, null);
        assert.strictEqual((await notes.handleGetEditingNotes({ scene_id: ids.sceneId })).notes.length, 1);
        assert.strictEqual((await notes.handleGetEditingNotes({ chapter_id: ids.chapterId })).notes.length, 1);
        await notes.handleUpdateEditingNoteStatus({ note_id: note.id, status: 'applied', lesson: 'L' });
        await assert.rejects(notes.handleAddEditingNote({ reason: 'x' }), /chapter_id/);
        await assert.rejects(notes.handleAddEditingNote({ chapter_id: ids.chapterId, reason: 'x' }), /line_quote/);
    });

    it('switches a scene on and off without touching saved work', async () => {
        await handlers.handleSetSceneInDatabase({ work_id: ids.scene, in_database: true });
        assert.deepStrictEqual((await handlers.handleListDatabaseScenes()).scenes.map(s => s.work_id), [ids.scene]);
        await handlers.handleSetSceneInDatabase({ work_id: ids.scene, in_database: false });
        assert.strictEqual((await handlers.handleListDatabaseScenes()).count, 0);
        assert.strictEqual((await handlers.handleListSceneDocuments({ work_id: ids.scene })).count, 4);
    });

    it('refuses to lose or detach saved work, and still deletes an empty scene', async () => {
        await assert.rejects(works.handleDeleteWork({ work_id: ids.scene, confirm: true }), /holds saved text/);
        await assert.rejects(works.handleDeleteWork({ work_id: ids.series, confirm: true }), /holds saved text/);
        await assert.rejects(db.client.query(`UPDATE outline_works SET scene_id = NULL WHERE id = $1`, [ids.scene]), /holds saved text/);
        await assert.rejects(db.client.query(`DELETE FROM chapter_scenes WHERE id = $1`, [ids.sceneId]), /foreign key/);
        await handlers.handleOpenWorkScene({ work_id: ids.empty });
        await works.handleDeleteWork({ work_id: ids.empty, confirm: true });
        assert.strictEqual((await db.client.query(`SELECT count(*)::int n FROM outline_works`)).rows[0].n, 3);
    });

    it('counts the lesson from a scene note after chaptering', async () => {
        await db.client.query(`UPDATE chapter_scenes SET chapter_id = $2, scene_number = 2 WHERE id = $1`, [ids.sceneId, ids.chapterId]);
        const book = (await db.client.query(`SELECT book_id FROM chapters WHERE id = $1`, [ids.chapterId])).rows[0].book_id;
        const { lessons } = await notes.handleGetLessons({ book_id: book, before_chapter_number: 2 });
        assert.deepStrictEqual(lessons.map(l => l.lesson), ['L']);
    });
});
