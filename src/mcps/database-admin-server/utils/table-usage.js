// Static facts about each table for db_report_all_tables (mws-b7x): which
// migration creates it and which server code reads or writes it. Scans the
// files shipped with the server; touches no database.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = path.join(here, '..', '..', '..', '..');

function listFiles(dir, ext) {
    if (!fs.existsSync(dir)) return [];
    return fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => {
        const full = path.join(dir, e.name);
        if (e.isDirectory()) return listFiles(full, ext);
        return e.name.endsWith(ext) ? [full] : [];
    });
}

// Comments mention tables that no code touches, so drop whole-line and block comments.
function stripComments(text) {
    return text
        .replace(/^[ \t]*\/\*[\s\S]*?\*\//gm, '')
        .replace(/^[ \t]*(\/\/|--).*$/gm, '');
}

function escapeRe(s) {
    return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// SQL reference to schema.name. `public` may be written bare; other schemas must be qualified.
function namePattern(schema, name) {
    const prefix = schema === 'public' ? '(?:"?public"?\\.)?' : `"?${escapeRe(schema)}"?\\.`;
    return `${prefix}"?${escapeRe(name)}"?(?![\\w.])`;
}

/**
 * Does this text read or write schema.name? Server code writes SQL keywords in
 * upper case, so matching is case-sensitive there (prose such as "books from
 * series" in a tool description is not a use). Pass 'i' for database functions.
 */
export function sqlUse(text, schema, name, flags = '') {
    const table = namePattern(schema, name);
    const write = new RegExp(`\\b(?:INSERT\\s+INTO|UPDATE|DELETE\\s+FROM|TRUNCATE(?:\\s+TABLE)?|MERGE\\s+INTO)\\s+(?:ONLY\\s+)?${table}`, flags);
    const read = new RegExp(`(?<!\\bDELETE\\s+)\\b(?:FROM|JOIN)\\s+(?:ONLY\\s+)?${table}`, flags);
    return { reads: read.test(text), writes: write.test(text) };
}

export function loadServerCode(root = REPO_ROOT) {
    const src = path.join(root, 'src');
    return listFiles(src, '.js').map(file => ({
        file: path.relative(src, file).split(path.sep).join('/'),
        text: stripComments(fs.readFileSync(file, 'utf8'))
    }));
}

/** Which server files read, write, or only name (as a quoted string) the table. */
export function codeUse(sources, schema, name) {
    const readBy = [];
    const writtenBy = [];
    const namedIn = [];
    const qualified = schema === 'public' ? name : `${schema}.${name}`;
    const literal = new RegExp(`['"\`]${escapeRe(qualified)}['"\`]`);
    for (const { file, text } of sources) {
        const { reads, writes } = sqlUse(text, schema, name);
        if (reads) readBy.push(file);
        if (writes) writtenBy.push(file);
        // The admin server's access lists name tables without using them.
        if (!reads && !writes && !file.startsWith('mcps/database-admin-server/') && literal.test(text)) {
            namedIn.push(file);
        }
    }
    return { read_by: readBy, written_by: writtenBy, named_in: namedIn };
}

const CREATE_OR_MARKER = new RegExp(
    // a migration-block marker inside init.sql ...
    "filename\\s*=\\s*'([^']+\\.sql)'" +
    // ... or a table/view creation, or a table rename
    '|CREATE\\s+(?:OR\\s+REPLACE\\s+)?(?:UNLOGGED\\s+)?(?:TABLE|MATERIALIZED\\s+VIEW|VIEW)\\s+(?:IF\\s+NOT\\s+EXISTS\\s+)?([\\w."]+)' +
    '|ALTER\\s+TABLE\\s+(?:IF\\s+EXISTS\\s+)?([\\w."]+)\\s+RENAME\\s+TO\\s+([\\w"]+)',
    'gi'
);

function qualify(raw) {
    const name = raw.replace(/"/g, '').toLowerCase();
    return name.includes('.') ? name : `public.${name}`;
}

/**
 * Map of "schema.table" -> the migration (or file) that first creates it.
 * migrationsFound is false when the SQL files are not installed with the server.
 */
export function loadCreators(root = REPO_ROOT, sources = loadServerCode(root)) {
    const creators = new Map();
    const scan = (text, label) => {
        let current = label;
        for (const m of stripComments(text).matchAll(CREATE_OR_MARKER)) {
            const [, marker, created, renamedFrom, renamedTo] = m;
            if (marker) {
                if (label === 'init.sql') current = marker;
            } else if (created) {
                const key = qualify(created);
                if (!creators.has(key)) creators.set(key, current);
            } else {
                const from = qualify(renamedFrom);
                const to = `${from.split('.')[0]}.${renamedTo.replace(/"/g, '').toLowerCase()}`;
                if (!creators.has(to)) creators.set(to, creators.get(from) || current);
            }
        }
    };

    const init = path.join(root, 'init.sql');
    const hasInit = fs.existsSync(init);
    if (hasInit) scan(fs.readFileSync(init, 'utf8'), 'init.sql');
    const migrations = listFiles(path.join(root, 'migrations'), '.sql').sort();
    for (const file of migrations) scan(fs.readFileSync(file, 'utf8'), path.basename(file));
    // Some ledger tables are created by server code, not by a SQL file.
    for (const { file, text } of sources) scan(text, `server code: ${file}`);

    return { creators, migrationsFound: hasInit && migrations.length > 0 };
}
