// Guard (Rebecca's ruling 2026-10-27): schema changes never lose data already in
// the table. Every migration numbered >= 062 must not drop/truncate/retype/rename
// existing columns or tables, and must not DELETE rows without an explicit
// `-- data-safe:` justification on the same or preceding line. A column type
// change that only widens (no value can be lost) is allowed with the same
// justification. Deprecate and keep
// (COMMENT ON COLUMN ... DEPRECATED), copy forward, drop only in a later migration
// once the data is confirmed migrated or empty.
//
// This is a static scan of the SQL text; the data-survival tests next to it
// execute the SQL against a throwaway Postgres when MWS_TEST_PG_URL is set.

import { describe, it } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'migrations');
const FIRST_GUARDED = 62;

const FORBIDDEN = [
    [/\bDROP\s+COLUMN\b/i, 'DROP COLUMN'],
    [/\bDROP\s+TABLE\b/i, 'DROP TABLE'],
    [/\bTRUNCATE\b/i, 'TRUNCATE'],
    [/\bRENAME\s+(COLUMN|TO)\b/i, 'RENAME'],
];

// Allowed only with a `-- data-safe: <why>` comment on the same or preceding line.
const NEEDS_JUSTIFICATION = [
    [/\bDELETE\s+FROM\b/i, 'unguarded DELETE'],
    [/\bALTER\s+COLUMN\s+\S+\s+(SET\s+DATA\s+)?TYPE\b/i, 'unjustified ALTER COLUMN TYPE (widening only)'],
];

function stripComments(sql) {
    return sql.split(/\r?\n/).map(l => l.replace(/--.*$/, ''));
}

function findProblems(sql) {
    const raw = sql.split(/\r?\n/);
    const marked = i => /--\s*data-safe:\s*\S/i.test(raw[i]) || (i > 0 && /--\s*data-safe:\s*\S/i.test(raw[i - 1]));
    const problems = [];
    stripComments(sql).forEach((line, i) => {
        for (const [re, label] of FORBIDDEN) {
            if (re.test(line)) problems.push(`line ${i + 1}: ${label}: ${raw[i].trim()}`);
        }
        for (const [re, label] of NEEDS_JUSTIFICATION) {
            if (re.test(line) && !marked(i)) {
                problems.push(`line ${i + 1}: ${label} (add a "-- data-safe: <why>" comment): ${raw[i].trim()}`);
            }
        }
    });
    return problems;
}

describe('migration data-safety guard (>= 062)', () => {
    const files = fs.readdirSync(dir)
        .filter(f => /^\d+_.*\.sql$/.test(f) && parseInt(f, 10) >= FIRST_GUARDED)
        .sort();

    it('finds migrations to scan', () => assert.ok(files.length > 0));

    it('flags a type change or DELETE only when it has no justification', () => {
        const alter = 'ALTER TABLE t ALTER COLUMN c TYPE VARCHAR(100);';
        assert.strictEqual(findProblems(alter).length, 1);
        assert.strictEqual(findProblems(`-- data-safe:\n${alter}`).length, 1);
        assert.deepStrictEqual(findProblems(`-- data-safe: widening\n${alter}`), []);
        assert.strictEqual(findProblems('DELETE FROM t;').length, 1);
        assert.strictEqual(findProblems('-- data-safe: no\nDROP TABLE t;').length, 1);
    });

    for (const f of files) {
        it(`${f} does not destroy existing data`, () => {
            assert.deepStrictEqual(findProblems(fs.readFileSync(path.join(dir, f), 'utf8')), []);
        });
    }
});
