// "Does a place for this already exist?" for db_report_all_tables (mws-b7x).
// Everything here is worked out from the relations read from the database it
// runs against; there is no list of table names to fall out of date.

const BOOKKEEPING = new Set(['id', 'created_at', 'updated_at']);
const MAX_DETAILED_MATCHES = 15;

/** Lower-case words of a name or phrase, with plurals folded to the singular. */
export function words(text) {
    return String(text || '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean).map(w => {
        if (w === 'series') return w;
        if (w.endsWith('statuses')) return w.slice(0, -2);
        if (w.length > 4 && w.endsWith('ies')) return `${w.slice(0, -3)}y`;
        if (w.length > 3 && w.endsWith('s') && !/(ss|us|is)$/.test(w)) return w.slice(0, -1);
        return w;
    });
}

const bare = name => name.slice(name.indexOf('.') + 1);

/**
 * Groups of tables (not views) that may hold the same kind of thing. Each group
 * says how it was formed.
 */
export function nameGroups(tables, relations) {
    const real = tables.map((t, i) => ({ name: t.name, rel: relations[i], type: t.type }))
        .filter(t => t.type === 'table');
    const groups = [];

    const sameName = new Map();
    const byWord = new Map();
    for (const t of real) {
        sameName.set(t.rel.name, [...(sameName.get(t.rel.name) || []), t.name]);
        for (const word of new Set(words(bare(t.name)))) {
            byWord.set(word, [...(byWord.get(word) || []), t.name]);
        }
    }

    for (const [name, list] of sameName) {
        if (list.length > 1) {
            groups.push({ kind: `Same table name in two places: ${name}`, formed_by: 'the same table name in more than one schema', tables: list });
        }
    }
    for (const [word, list] of [...byWord].sort(([a], [b]) => a.localeCompare(b))) {
        if (list.length > 1) {
            groups.push({ kind: `Named with "${word}"`, formed_by: `the word "${word}" (singular or plural) in the table name`, tables: list });
        }
    }

    const columns = real.map(t => ({
        name: t.name,
        set: new Set((t.rel.columns || []).map(c => c.name).filter(c => !BOOKKEEPING.has(c)))
    }));
    columns.forEach((a, i) => {
        for (const b of columns.slice(i + 1)) {
            const shared = [...a.set].filter(c => b.set.has(c)).length;
            if (shared >= 4 && shared / (a.set.size + b.set.size - shared) >= 0.6) {
                groups.push({
                    kind: `Mostly the same columns (${shared} shared)`,
                    formed_by: 'at least 4 shared column names, 60% or more of both tables\' columns (id and row dates left out)',
                    tables: [a.name, b.name]
                });
            }
        }
    });
    return groups;
}

/**
 * The part of a full report that answers looking_for: relations whose name,
 * column names or comments use any of the words, best match first. A word in
 * the table name counts for more than one found only in columns or comments.
 */
export function searchTables(report, relations, lookingFor) {
    const wanted = [...new Set(words(lookingFor))];
    const found = new Set();

    const scored = report.tables.map((table, i) => {
        const rel = relations[i];
        const columns = rel.columns || [];
        const inName = new Set(words(bare(table.name)));
        const matched = [];
        let score = 0;
        for (const word of wanted) {
            const inColumns = columns.filter(c => words(c.name).includes(word)).map(c => c.name);
            const inComments = [rel.comment, ...columns.map(c => c.comment)].some(t => words(t).includes(word));
            if (inName.has(word)) matched.push(`"${word}" in the table name`);
            if (inColumns.length) matched.push(`"${word}" in column ${inColumns.join(', ')}`);
            if (inComments) matched.push(`"${word}" in a database comment`);
            const points = (inName.has(word) ? 3 : 0) + (inColumns.length || inComments ? 1 : 0);
            if (points) found.add(word);
            score += points;
        }
        return { score, table, rel, matched };
    }).filter(m => m.score > 0)
        .sort((a, b) => b.score - a.score || a.table.name.localeCompare(b.table.name));

    return {
        success: true,
        generated_at: report.generated_at,
        looking_for: lookingFor,
        words_searched: wanted,
        words_not_found: wanted.filter(w => !found.has(w)),
        match_count: scored.length,
        matches: scored.slice(0, MAX_DETAILED_MATCHES).map(({ table, rel, matched }) => ({
            matched,
            ...table,
            ...(rel.comment ? { comment: rel.comment } : {}),
            columns: (rel.columns || []).map(c => `${c.name} ${c.type}`)
        })),
        more_matches: scored.slice(MAX_DETAILED_MATCHES).map(m => m.table.name),
        named_in_code_no_such_table: report.summary.named_in_code_no_such_table
            .filter(n => words(n.name).some(w => wanted.includes(w))),
        caveats: [
            'Only names, column names and database comments were searched. No match, or a weak one, does not prove that nothing fits: try other words, or call without looking_for for the full list.',
            ...report.caveats
        ]
    };
}
