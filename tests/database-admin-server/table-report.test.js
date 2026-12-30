// db_report_all_tables (mws-b7x). The static scans run everywhere; the report
// itself runs when MWS_TEST_PG_URL points at a DISPOSABLE Postgres.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert';
import { sqlUse, codeUse, loadServerCode, loadCreators, REPO_ROOT } from '../../src/mcps/database-admin-server/utils/table-usage.js';
import { TableReportHandlers } from '../../src/mcps/database-admin-server/handlers/table-report-handlers.js';
import { loadNamedTables, readmeTables } from '../../src/mcps/database-admin-server/utils/named-tables.js';
import { ACCESS_CONTROL } from '../../src/mcps/database-admin-server/utils/access-control.js';
import { words } from '../../src/mcps/database-admin-server/utils/table-matching.js';
import { pgUrl, createThrowawayDb } from '../helpers/throwaway-db.js';

describe('table usage scan', () => {
    it('tells reads from writes', () => {
        assert.deepStrictEqual(sqlUse('SELECT * FROM books b', 'public', 'books'), { reads: true, writes: false });
        assert.deepStrictEqual(sqlUse('DELETE FROM public.books', 'public', 'books'), { reads: false, writes: true });
        assert.deepStrictEqual(sqlUse('INSERT INTO\n   books (id)', 'public', 'books'), { reads: false, writes: true });
    });

    it('ignores prose, longer names and the same name in another schema', () => {
        const none = { reads: false, writes: false };
        assert.deepStrictEqual(sqlUse('Get books from series', 'public', 'series'), none);
        assert.deepStrictEqual(sqlUse('SELECT 1 FROM series_genres', 'public', 'series'), none);
        assert.deepStrictEqual(sqlUse('SELECT 1 FROM fictionlab.series', 'public', 'series'), none);
        assert.deepStrictEqual(sqlUse('SELECT 1 FROM biz_kpis', 'fictionlab', 'biz_kpis'), none);
    });

    it('reports a table named only as a string separately', () => {
        const use = codeUse([{ file: 'a.js', text: "const t = { table: 'genres' };" }], 'public', 'genres');
        assert.deepStrictEqual(use, { read_by: [], written_by: [], named_in: ['a.js'] });
    });

    it('finds the creating migration, inside init.sql too', () => {
        const { creators, migrationsFound } = loadCreators();
        assert.ok(migrationsFound);
        assert.strictEqual(creators.get('public.authors'), '001_create_core_schema.sql');
        assert.strictEqual(creators.get('public.editing_notes'), '054_chapter_drafts_editing_notes.sql');
        assert.ok(creators.get('fictionlab.biz_kpis').startsWith('053_'));
    });

    it('sees real server code', () => {
        const use = codeUse(loadServerCode(), 'public', 'chapter_scenes');
        assert.ok(use.read_by.length > 0);
        assert.ok(use.written_by.length > 0);
    });
});

describe('names and words', () => {
    it('folds plurals', () => {
        assert.deepStrictEqual(words('editing_notes Scene_Histories status analysis series statuses'), ['editing', 'note', 'scene', 'history', 'status', 'analysis', 'series', 'status']);
    });

    it('reads only the README whitelist section', () => {
        const text = '`not_me`\r\n### Whitelisted Tables\r\n**A:**\r\n- `authors`, `exports`\r\n### Next\r\n`nor_me`';
        assert.deepStrictEqual(readmeTables(text), ['authors', 'exports']);
    });

    it('collects the hand-listed names with where each is listed', () => {
        const { names, unread } = loadNamedTables(REPO_ROOT);
        assert.deepStrictEqual(unread, []);
        const entry = names.find(n => n.name === 'character_knowledge');
        assert.ok(entry.named_in.some(w => w.startsWith('utils/access-control.js')));
        assert.ok(entry.named_in.includes('README.md (Whitelisted Tables)'));
    });

    it('lists no table that no migration creates, apart from the blocked names', () => {
        const { creators } = loadCreators();
        const blocked = [...ACCESS_CONTROL.restricted, ...ACCESS_CONTROL.adminOnly];
        const missing = loadNamedTables(REPO_ROOT).names
            .map(n => n.name)
            .filter(n => !blocked.includes(n) && !creators.has(n.includes('.') ? n : `public.${n}`));
        assert.deepStrictEqual(missing, []);
    });
});

describe('db_report_all_tables', { skip: !pgUrl && 'MWS_TEST_PG_URL not set (no throwaway Postgres)' }, () => {
    let db, report, byName;
    const wrap = client => ({
        async transaction(callback) {
            await client.query('BEGIN');
            try {
                return await callback(client);
            } finally {
                await client.query('ROLLBACK');
            }
        }
    });

    before(async () => {
        db = await createThrowawayDb(Infinity);
        await db.client.query(`INSERT INTO authors (name) VALUES ('secret row text')`);
        await db.client.query(`CREATE TABLE hand_made (id int, note text)`);
        await db.client.query(`INSERT INTO hand_made VALUES (1, 'secret row text')`);
        await db.client.query(`CREATE SCHEMA other; CREATE TABLE other.books (id int)`);
        report = await new TableReportHandlers(wrap(db.client)).handleReportAllTables();
        byName = new Map((report.tables || []).map(t => [t.name, t]));
    });
    after(async () => { if (db) await db.dispose(); });

    it('lists every relation, matching the database catalog', async () => {
        assert.strictEqual(report.success, true, report.error);
        const n = (await db.client.query(`
            SELECT count(*)::int AS n FROM information_schema.tables
            WHERE table_schema IN ('public', 'fictionlab')`)).rows[0].n;
        assert.strictEqual(report.total_in_public_and_fictionlab, n);
        assert.strictEqual(report.total, n + 1); // other.books
        assert.strictEqual(report.total_tables + report.total_views, report.total);
        assert.deepStrictEqual(report.summary.could_not_count, []);
    });

    it('counts rows, dates them and names the migration', () => {
        const authors = byName.get('authors');
        assert.ok(authors.row_count >= 1);
        assert.ok(authors.newest_row_date);
        assert.strictEqual(authors.created_by, '001_create_core_schema.sql');
        assert.strictEqual(authors.usage, 'server_code');
    });

    it('flags tables nothing uses, empty tables and tables from elsewhere', () => {
        assert.strictEqual(byName.get('hand_made').usage, 'no_code_uses');
        assert.strictEqual(byName.get('hand_made').row_count, 1);
        assert.ok(report.summary.nothing_uses.includes('hand_made'));
        assert.ok(report.summary.nothing_uses.includes('word_count_snapshots'));
        assert.ok(report.summary.empty.includes('word_count_snapshots'));
        assert.ok(report.summary.not_created_by_this_server.includes('hand_made'));
    });

    it('builds groups only from tables that exist, and says how', () => {
        const groups = report.summary.same_kind_groups;
        for (const g of groups) {
            assert.ok(g.formed_by, g.kind);
            assert.ok(g.tables.length > 1, g.kind);
            for (const name of g.tables) assert.strictEqual(byName.get(name)?.type, 'table', `${g.kind}: ${name}`);
        }
        assert.ok(groups.some(g => g.kind === 'Same table name in two places: books' && g.tables.includes('other.books')));
        const notes = groups.find(g => g.kind === 'Named with "note"');
        assert.ok(notes.tables.includes('editing_notes') && !notes.tables.includes('hand_made'));
    });

    it('reports names listed in code that have no table', () => {
        const missing = report.summary.named_in_code_no_such_table.map(n => n.name);
        assert.ok(missing.includes('users'));
        assert.ok(missing.includes('system_settings'));
        assert.ok(!missing.includes('authors'));
        for (const name of missing) assert.ok(!byName.has(name), name);
    });

    it('answers whether a place for something already exists', async () => {
        const handlers = new TableReportHandlers(wrap(db.client));
        const found = await handlers.handleReportAllTables({ looking_for: 'editing notes zzznothing' });
        assert.strictEqual(found.success, true, found.error);
        assert.strictEqual(found.matches[0].name, 'editing_notes');
        assert.ok(found.matches[0].columns.length > 0);
        assert.ok([...found.matches.map(m => m.name), ...found.more_matches].includes('hand_made'), 'column-only match');
        const byColumn = await handlers.handleReportAllTables({ looking_for: 'note' });
        assert.ok(byColumn.match_count > byColumn.matches.length);
        assert.strictEqual(byColumn.match_count, byColumn.matches.length + byColumn.more_matches.length);
        assert.deepStrictEqual(found.words_not_found, ['zzznothing']);
        assert.ok(!JSON.stringify(found).includes('secret row text'));

        const empty = await handlers.handleReportAllTables({ looking_for: '  ' });
        assert.strictEqual(empty.success, false);
    });

    it('returns no row contents and leaves the session writable afterwards', async () => {
        assert.ok(!JSON.stringify(report).includes('secret row text'));
        await db.client.query(`INSERT INTO hand_made VALUES (2, 'x')`);
    });
});
