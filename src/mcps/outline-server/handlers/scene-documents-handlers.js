// src/mcps/outline-server/handlers/scene-documents-handlers.js
// A scene's drafts and documents, keyed on its outline scene (migration 067).
// ghost / take / plan are rows of chapter_drafts; the rest are scene_documents.
// Versions are append-only: there is deliberately no update or delete of saved content.
// Handlers return plain objects so HTTP callers can parse them.

import {
    sceneDocumentsToolsSchema, SCENE_DOCUMENT_KINDS, SCENE_DRAFT_KINDS
} from '../schemas/scene-documents-tools-schema.js';

// Both stores as one list of versions, for reading.
const VERSIONS = `(
    SELECT d.work_id, d.kind, d.name, x.version, x.content, x.meta, x.saved_by, x.created_at
      FROM scene_documents d
      JOIN scene_document_versions x ON x.document_id = d.id
    UNION ALL
    SELECT w.id, c.draft_kind, c.name, c.draft_number, c.content, c.meta, c.source, c.created_at
      FROM outline_works w
      JOIN chapter_drafts c ON c.scene_id = w.scene_id
) AS v`;

const SHA = `encode(sha256(convert_to(v.content, 'UTF8')), 'hex') AS sha256`;

function requireKind(kind) {
    if (!SCENE_DOCUMENT_KINDS.includes(kind)) {
        throw new Error(`Invalid kind: ${kind}. Use one of: ${SCENE_DOCUMENT_KINDS.join(', ')}. ` +
            'Her text is saved with update_scene (open_work_scene gives the scene_id) and notes with add_editing_note.');
    }
}

// Key order does not survive a JSONB round trip, so compare with sorted keys.
function stable(value) {
    if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`;
    if (value && typeof value === 'object') {
        return `{${Object.keys(value).sort().map(k => `${JSON.stringify(k)}:${stable(value[k])}`).join(',')}}`;
    }
    return JSON.stringify(value);
}

export class SceneDocumentsHandlers {
    constructor(db) {
        this.db = db;
    }

    getSceneDocumentsTools() {
        return sceneDocumentsToolsSchema;
    }

    async requireScene(workId, db = this.db, lock = '') {
        const w = await db.query(
            `SELECT id, work_type, title, sequence, scene_id FROM outline_works WHERE id = $1 ${lock}`, [workId]);
        if (w.rows.length === 0) throw new Error(`Work ${workId} not found.`);
        if (w.rows[0].work_type !== 'scene') {
            throw new Error(`Work ${workId} is a ${w.rows[0].work_type}; scene documents belong on scenes.`);
        }
        return w.rows[0];
    }

    // The chapter_scenes row of an outline scene. Must run inside a transaction:
    // the outline row is locked so two callers cannot both create one.
    async ensureWorkScene(client, workId) {
        const work = await this.requireScene(workId, client, 'FOR UPDATE');
        if (work.scene_id) return { sceneId: work.scene_id, created: false };
        const scene = await client.query(
            `INSERT INTO chapter_scenes (scene_number, scene_title) VALUES ($1, left($2, 255)) RETURNING id`,
            [work.sequence, work.title]
        );
        await client.query(`UPDATE outline_works SET scene_id = $2 WHERE id = $1`, [workId, scene.rows[0].id]);
        return { sceneId: scene.rows[0].id, created: true };
    }

    async handleOpenWorkScene(args) {
        const { work_id, create = true } = args;
        if (!create) {
            const work = await this.requireScene(work_id);
            return { work_id, scene_id: work.scene_id, created: false };
        }
        const { sceneId, created } = await this.db.transaction(client => this.ensureWorkScene(client, work_id));
        return { work_id, scene_id: sceneId, created };
    }

    async handleSaveSceneDocument(args) {
        const { work_id, kind, name = '', content, meta, saved_by = null, base_version, created_at = null } = args;
        requireKind(kind);
        if (typeof content !== 'string') throw new Error('content must be a string.');
        const isDraft = SCENE_DRAFT_KINDS.includes(kind);

        return this.db.transaction(async (client) => {
            let sceneId, documentId;
            if (isDraft) {
                ({ sceneId } = await this.ensureWorkScene(client, work_id));
                // Two outline scenes may link one scene row, so lock that row too.
                await client.query(`SELECT id FROM chapter_scenes WHERE id = $1 FOR UPDATE`, [sceneId]);
            } else {
                await this.requireScene(work_id, client);
                // The no-op DO UPDATE locks the row, so two saves of one document cannot
                // both take the same next version number.
                const doc = await client.query(
                    `INSERT INTO scene_documents (work_id, kind, name) VALUES ($1, $2, $3)
                     ON CONFLICT (work_id, kind, name) DO UPDATE SET name = EXCLUDED.name
                     RETURNING id`,
                    [work_id, kind, name]
                );
                documentId = doc.rows[0].id;
            }

            const last = await client.query(
                `SELECT v.version, v.content, v.meta FROM ${VERSIONS}
                  WHERE v.work_id = $1 AND v.kind = $2 AND v.name = $3
                  ORDER BY v.version DESC LIMIT 1`,
                [work_id, kind, name]
            );
            const latest = last.rows[0];
            const current = latest ? latest.version : 0;
            const nextMeta = meta === undefined ? (latest ? latest.meta : {}) : meta;

            // Checked before base_version so that retrying a save that already landed succeeds.
            if (latest && latest.content === content && stable(latest.meta) === stable(nextMeta)) {
                return { work_id, kind, name, version: current, unchanged: true };
            }
            if (base_version !== undefined && base_version !== null && base_version !== current) {
                throw new Error(`stale_version: this was saved from version ${base_version}, but version ${current} is now the latest. Nothing was saved.`);
            }
            const values = [current + 1, content, JSON.stringify(nextMeta), saved_by, created_at];
            if (isDraft) {
                await client.query(
                    `INSERT INTO chapter_drafts (draft_number, content, meta, source, created_at, scene_id, draft_kind, name, word_count)
                     VALUES ($1, $2, $3, $4, COALESCE($5::timestamptz, NOW()), $6, $7, $8, $9)`,
                    [...values, sceneId, kind, name, content.split(/\s+/).filter(Boolean).length]
                );
            } else {
                await client.query(
                    `INSERT INTO scene_document_versions (version, content, meta, saved_by, created_at, document_id)
                     VALUES ($1, $2, $3, $4, COALESCE($5::timestamptz, NOW()), $6)`,
                    [...values, documentId]
                );
            }
            return { work_id, kind, name, version: current + 1, unchanged: false };
        });
    }

    async handleGetSceneDocument(args) {
        const { work_id, kind, name = '', version = null } = args;
        requireKind(kind);
        const res = await this.db.query(
            `SELECT * FROM (
                 SELECT v.work_id, v.kind, v.name, v.version, max(v.version) OVER () AS latest_version,
                        v.content, v.meta, v.saved_by, v.created_at
                   FROM ${VERSIONS}
                  WHERE v.work_id = $1 AND v.kind = $2 AND v.name = $3
             ) AS d
             WHERE $4::int IS NULL OR d.version = $4
             ORDER BY d.version DESC
             LIMIT 1`,
            [work_id, kind, name, version]
        );
        return { document: res.rows[0] || null };
    }

    async handleListSceneDocuments(args) {
        const { work_id, kind = null } = args;
        if (kind !== null) requireKind(kind);
        const res = await this.db.query(
            `SELECT DISTINCT ON (v.kind, v.name)
                    v.kind, v.name, v.version AS latest_version, length(v.content) AS content_length,
                    ${SHA}, v.meta, v.saved_by, v.created_at AS saved_at
               FROM ${VERSIONS}
              WHERE v.work_id = $1 AND ($2::text IS NULL OR v.kind = $2)
              ORDER BY v.kind, v.name, v.version DESC`,
            [work_id, kind]
        );
        return { documents: res.rows, count: res.rows.length };
    }

    async handleListSceneDocumentVersions(args) {
        const { work_id, kind, name = '' } = args;
        requireKind(kind);
        const res = await this.db.query(
            `SELECT v.version, length(v.content) AS content_length, ${SHA}, v.meta, v.saved_by, v.created_at
               FROM ${VERSIONS}
              WHERE v.work_id = $1 AND v.kind = $2 AND v.name = $3
              ORDER BY v.version DESC`,
            [work_id, kind, name]
        );
        return { versions: res.rows, count: res.rows.length };
    }

    async handleSetSceneInDatabase(args) {
        const { work_id, in_database } = args;
        if (typeof in_database !== 'boolean') throw new Error('in_database must be true or false.');
        await this.requireScene(work_id);
        await this.db.query(`UPDATE outline_works SET in_database = $2 WHERE id = $1`, [work_id, in_database]);
        return { work_id, in_database };
    }

    async handleListDatabaseScenes() {
        const res = await this.db.query(
            `SELECT id AS work_id, parent_id, sequence, title, scene_id
               FROM outline_works
              WHERE in_database
              ORDER BY parent_id, sequence, id`
        );
        return { scenes: res.rows, count: res.rows.length };
    }
}
