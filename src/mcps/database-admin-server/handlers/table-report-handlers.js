// db_report_all_tables (mws-b7x): for an agent about to add or change a table --
// every relation in the database, what uses it, what is empty and what already
// holds the same kind of thing.
// Deliberately not limited by the access-control whitelist, so it returns only
// names, counts, sizes and dates -- never row contents.

import { tableReportToolsSchema } from '../schemas/table-report-tools-schema.js';
import { REPO_ROOT, loadServerCode, loadCreators, codeUse, sqlUse } from '../utils/table-usage.js';
import { loadNamedTables } from '../utils/named-tables.js';
import { nameGroups, searchTables, words } from '../utils/table-matching.js';

const NOT_SYSTEM = `n.nspname NOT LIKE 'pg\\_%' AND n.nspname <> 'information_schema'`;

// Columns that record when a row was written, as opposed to due dates and the like.
const WRITE_DATE_COLUMNS = ['updated_at', 'created_at', 'changed_at', 'applied_at', 'recorded_at',
    'saved_at', 'imported_at', 'completed_at', 'exported_at', 'logged_at', 'timestamp'];

const KINDS = { r: 'table', p: 'table', f: 'table', v: 'view', m: 'view' };

const CAVEATS = [
    'Code use covers this writing server only. The FictionLab app, its plugins and the web app can also use a table; check them before removing one.',
    'Every table can also be reached by hand through the generic db_* admin tools if it is on their allowed list; that is not counted as use.',
    'The newest row date comes from the date columns in the table. Deleted rows and tables without a date column leave no trace.',
    'The same-kind groups are formed mechanically from names and columns (see formed_by). They are things to compare, not proof of a duplicate, and two tables can hold the same thing without being grouped.'
];

const quote = ident => `"${ident.replace(/"/g, '""')}"`;
const display = (schema, name) => (schema === 'public' ? name : `${schema}.${name}`);

export class TableReportHandlers {
    constructor(db, { root = REPO_ROOT } = {}) {
        this.db = db;
        this.root = root;
    }

    getTableReportTools() {
        return tableReportToolsSchema;
    }

    async handleReportAllTables(args = {}) {
        try {
            const lookingFor = args?.looking_for;
            if (lookingFor !== undefined && (typeof lookingFor !== 'string' || !words(lookingFor).length)) {
                throw new Error('looking_for must be one or more words, e.g. "scene notes"');
            }
            const sources = loadServerCode(this.root);
            const { creators, migrationsFound } = loadCreators(this.root, sources);
            const live = await this.db.transaction(client => this._readDatabase(client));
            const report = this._build(live, sources, creators, migrationsFound);
            return lookingFor === undefined ? report : searchTables(report, live.relations, lookingFor);
        } catch (error) {
            console.error('[TABLE-REPORT] Error:', error);
            return { success: false, error: error.message };
        }
    }

    async _readDatabase(client) {
        await client.query('SET TRANSACTION READ ONLY');

        const relations = (await client.query(`
            SELECT c.oid::int AS oid, n.nspname AS schema, c.relname AS name, c.relkind AS relkind,
                   pg_total_relation_size(c.oid)::bigint AS size_bytes,
                   (s.n_tup_ins + s.n_tup_upd + s.n_tup_del)::bigint AS writes,
                   obj_description(c.oid, 'pg_class') AS comment,
                   (SELECT json_agg(json_build_object('name', a.attname,
                                                      'type', format_type(a.atttypid, a.atttypmod),
                                                      'comment', col_description(a.attrelid, a.attnum))
                                    ORDER BY a.attnum)
                      FROM pg_attribute a
                     WHERE a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped) AS columns,
                   (SELECT json_agg(a.attname) FROM pg_attribute a
                     WHERE a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
                       AND a.atttypid IN ('timestamp'::regtype, 'timestamptz'::regtype, 'date'::regtype)) AS date_columns
            FROM pg_class c
            JOIN pg_namespace n ON n.oid = c.relnamespace
            LEFT JOIN pg_stat_user_tables s ON s.relid = c.oid
            WHERE c.relkind IN ('r', 'p', 'f', 'v', 'm') AND ${NOT_SYSTEM}
            ORDER BY n.nspname, c.relname`)).rows;

        for (const rel of relations) {
            const target = `${quote(rel.schema)}.${quote(rel.name)}`;
            const dates = (rel.date_columns || []).filter(c => WRITE_DATE_COLUMNS.includes(c));
            const newest = dates.map((c, i) => `, max(${quote(c)})::text AS d${i}`).join('');
            // A savepoint keeps one unreadable table from aborting the whole report.
            await client.query('SAVEPOINT rel');
            try {
                const row = (await client.query(`SELECT count(*)::bigint AS n${newest} FROM ${target}`)).rows[0];
                rel.rows = Number(row.n);
                dates.forEach((column, i) => {
                    const value = row[`d${i}`];
                    if (value && (!rel.newest || value > rel.newest)) {
                        rel.newest = value;
                        rel.newestColumn = column;
                    }
                });
                await client.query('RELEASE SAVEPOINT rel');
            } catch (error) {
                await client.query('ROLLBACK TO SAVEPOINT rel');
                rel.rows = null;
                rel.error = error.message;
            }
        }

        const foreignKeys = (await client.query(`
            SELECT conrelid::int AS from_oid, confrelid::int AS to_oid
            FROM pg_constraint WHERE contype = 'f'`)).rows;

        const views = (await client.query(`
            SELECT DISTINCT d.refobjid::int AS table_oid, r.ev_class::int AS view_oid
            FROM pg_depend d
            JOIN pg_rewrite r ON r.oid = d.objid
            WHERE d.classid = 'pg_rewrite'::regclass AND d.refclassid = 'pg_class'::regclass
              AND d.refobjid <> r.ev_class`)).rows;

        const functions = (await client.query(`
            SELECT n.nspname || '.' || p.proname AS name, p.prosrc AS text
            FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
            WHERE ${NOT_SYSTEM}`)).rows;

        const statsSince = (await client.query(`
            SELECT stats_reset::text AS since FROM pg_stat_database WHERE datname = current_database()`)).rows[0]?.since || null;

        return { relations, foreignKeys, views, functions, statsSince };
    }

    _build({ relations, foreignKeys, views, functions, statsSince }, sources, creators, migrationsFound) {
        const byOid = new Map(relations.map(r => [r.oid, display(r.schema, r.name)]));
        const related = (rows, match, pick) =>
            [...new Set(rows.filter(match).map(r => byOid.get(pick(r))).filter(Boolean))].sort();

        const tables = relations.map(rel => {
            const code = codeUse(sources, rel.schema, rel.name);
            const usedByViews = related(views, v => v.table_oid === rel.oid, v => v.view_oid);
            const usedByFunctions = functions
                .filter(f => {
                    const use = sqlUse(f.text, rel.schema, rel.name, 'i');
                    return use.reads || use.writes;
                })
                .map(f => f.name);

            let usage = 'no_code_uses';
            if (code.read_by.length || code.written_by.length) usage = 'server_code';
            else if (usedByViews.length || usedByFunctions.length) usage = 'only_inside_database';
            else if (code.named_in.length) usage = 'only_named_in_code';

            const creator = creators.get(`${rel.schema}.${rel.name}`.toLowerCase());

            return {
                name: display(rel.schema, rel.name),
                type: KINDS[rel.relkind],
                row_count: rel.rows,
                ...(rel.error ? { row_count_error: rel.error } : {}),
                size_bytes: Number(rel.size_bytes),
                newest_row_date: rel.newest || null,
                newest_row_date_column: rel.newestColumn || null,
                writes_since_stats_reset: rel.writes === null ? null : Number(rel.writes),
                created_by: creator
                    || (migrationsFound ? 'not created by this server' : 'unknown (migration files not installed)'),
                usage,
                ...code,
                used_by_views: usedByViews,
                used_by_functions: usedByFunctions,
                references: related(foreignKeys, k => k.from_oid === rel.oid, k => k.to_oid),
                referenced_by: related(foreignKeys, k => k.to_oid === rel.oid, k => k.from_oid)
            };
        });

        const names = predicate => tables.filter(predicate).map(t => t.name);
        const listed = relations.filter(r => ['public', 'fictionlab'].includes(r.schema)
            && !r.name.startsWith('pg_') && !r.name.startsWith('sql_') && ['r', 'p', 'v', 'f'].includes(r.relkind));

        const named = loadNamedTables(this.root);
        const present = new Set(tables.map(t => t.name));

        return {
            success: true,
            generated_at: new Date().toISOString(),
            total: tables.length,
            total_tables: tables.filter(t => t.type === 'table').length,
            total_views: tables.filter(t => t.type === 'view').length,
            // Same population db_list_tables counts as total_in_database.
            total_in_public_and_fictionlab: listed.length,
            write_counts_since: statsSince,
            summary: {
                nothing_uses: names(t => t.usage === 'no_code_uses'),
                only_named_in_code: names(t => t.usage === 'only_named_in_code'),
                only_used_inside_database: names(t => t.usage === 'only_inside_database'),
                empty: names(t => t.type === 'table' && t.row_count === 0),
                could_not_count: names(t => t.row_count === null),
                not_created_by_this_server: migrationsFound ? names(t => t.created_by === 'not created by this server') : [],
                same_kind_groups: nameGroups(tables, relations),
                named_in_code_no_such_table: named.names.filter(n => !present.has(n.name))
            },
            caveats: [
                ...(migrationsFound ? [] : ['The migration files are not installed with this server, so "created by" is incomplete.']),
                ...named.unread.map(f => `${f} could not be read, so table names listed only there were not checked.`),
                ...CAVEATS
            ],
            tables
        };
    }
}
