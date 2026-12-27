// Table names this server lists by hand: the access lists, the column whitelist
// and the README. db_report_all_tables (mws-b7x) reports the ones that have no
// table, so an agent does not take a listed name for a table that exists.

import fs from 'node:fs';
import path from 'node:path';
import { ACCESS_CONTROL } from './access-control.js';
import { WHITELIST } from './security-validator.js';

const README = 'src/mcps/database-admin-server/README.md';

/** Backticked names under the README's "Whitelisted Tables" heading. */
export function readmeTables(text) {
    const section = text.split(/^### Whitelisted Tables[ \t]*\r?$/m)[1]?.split(/^##/m)[0] || '';
    return [...section.matchAll(/`([a-z_][a-z0-9_.]*)`/g)].map(m => m[1]);
}

/** { names: [{ name, named_in }], unread: [files that could not be read] } */
export function loadNamedTables(root) {
    const names = new Map();
    const unread = [];
    const add = (name, where) => names.set(name, (names.get(name) || new Set()).add(where));

    for (const [list, tables] of Object.entries(ACCESS_CONTROL)) {
        for (const name of tables) add(name, `utils/access-control.js (${list})`);
    }
    for (const name of Object.keys(WHITELIST)) add(name, 'utils/security-validator.js (WHITELIST)');

    const readme = path.join(root, README);
    const listed = fs.existsSync(readme) ? readmeTables(fs.readFileSync(readme, 'utf8')) : [];
    if (!listed.length) unread.push(README);
    for (const name of listed) add(name, 'README.md (Whitelisted Tables)');

    return {
        names: [...names].sort(([a], [b]) => a.localeCompare(b))
            .map(([name, where]) => ({ name, named_in: [...where] })),
        unread
    };
}
