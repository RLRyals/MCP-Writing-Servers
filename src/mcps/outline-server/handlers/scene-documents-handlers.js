// src/mcps/outline-server/handlers/scene-documents-handlers.js
// Versioned scene documents (migration 067). Versions are append-only: there is
// deliberately no update or delete of saved content here.
// Handlers return plain objects so HTTP callers can parse them.

import { sceneDocumentsToolsSchema, SCENE_DOCUMENT_KINDS } from '../schemas/scene-documents-tools-schema.js';

const SHA = `encode(sha256(convert_to(v.content, 'UTF8')), 'hex') AS sha256`;

function requireKind(kind) {
    if (!SCENE_DOCUMENT_KINDS.includes(kind)) {
        throw new Error(`Invalid kind: ${kind}. Use one of: ${SCENE_DOCUMENT_KINDS.join(', ')}.`);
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

    async requireScene(workId) {
        const w = await this.db.query(`SELECT id, work_type FROM outline_works WHERE id = $1`, [workId]);
        if (w.rows.length === 0) throw new Error(`Work ${workId} not found.`);
        if (w.rows[0].work_type !== 'scene') {
            throw new Error(`Work ${workId} is a ${w.rows[0].work_type}; scene documents belong on scenes.`);
        }
    }

    async handleSaveSceneDocument(args) {
        const { work_id, kind, name = '', content, meta, saved_by = null, base_version, created_at = null } = args;
        requireKind(kind);
        if (typeof content !== 'string') throw new Error('content must be a string.');
        await this.requireScene(work_id);

        return this.db.transaction(async (client) => {
            // The no-op DO UPDATE locks the row, so two saves of one document cannot
            // both take the same next version number.
            const doc = await client.query(
                `INSERT INTO scene_documents (work_id, kind, name) VALUES ($1, $2, $3)
                 ON CONFLICT (work_id, kind, name) DO UPDATE SET name = EXCLUDED.name
                 RETURNING id`,
                [work_id, kind, name]
            );
            const documentId = doc.rows[0].id;
            const last = await client.query(
                `SELECT version, content, meta FROM scene_document_versions
                  WHERE document_id = $1 ORDER BY version DESC LIMIT 1`,
                [documentId]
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
            await client.query(
                `INSERT INTO scene_document_versions (document_id, version, content, meta, saved_by, created_at)
                 VALUES ($1, $2, $3, $4, $5, COALESCE($6::timestamptz, NOW()))`,
                [documentId, current + 1, content, JSON.stringify(nextMeta), saved_by, created_at]
            );
            return { work_id, kind, name, version: current + 1, unchanged: false };
        });
    }

    async handleGetSceneDocument(args) {
        const { work_id, kind, name = '', version = null } = args;
        requireKind(kind);
        const res = await this.db.query(
            `SELECT d.work_id, d.kind, d.name, v.version,
                    (SELECT max(version) FROM scene_document_versions WHERE document_id = d.id) AS latest_version,
                    v.content, v.meta, v.saved_by, v.created_at
               FROM scene_documents d
               JOIN scene_document_versions v ON v.document_id = d.id
              WHERE d.work_id = $1 AND d.kind = $2 AND d.name = $3
                AND ($4::int IS NULL OR v.version = $4)
              ORDER BY v.version DESC
              LIMIT 1`,
            [work_id, kind, name, version]
        );
        return { document: res.rows[0] || null };
    }

    async handleListSceneDocuments(args) {
        const { work_id, kind = null } = args;
        if (kind !== null) requireKind(kind);
        const res = await this.db.query(
            `SELECT DISTINCT ON (d.kind, d.name)
                    d.kind, d.name, v.version AS latest_version, length(v.content) AS content_length,
                    ${SHA}, v.meta, v.saved_by, v.created_at AS saved_at
               FROM scene_documents d
               JOIN scene_document_versions v ON v.document_id = d.id
              WHERE d.work_id = $1 AND ($2::text IS NULL OR d.kind = $2)
              ORDER BY d.kind, d.name, v.version DESC`,
            [work_id, kind]
        );
        return { documents: res.rows, count: res.rows.length };
    }

    async handleListSceneDocumentVersions(args) {
        const { work_id, kind, name = '' } = args;
        requireKind(kind);
        const res = await this.db.query(
            `SELECT v.version, length(v.content) AS content_length, ${SHA}, v.meta, v.saved_by, v.created_at
               FROM scene_documents d
               JOIN scene_document_versions v ON v.document_id = d.id
              WHERE d.work_id = $1 AND d.kind = $2 AND d.name = $3
              ORDER BY v.version DESC`,
            [work_id, kind, name]
        );
        return { versions: res.rows, count: res.rows.length };
    }

    async handleSetSceneInDatabase(args) {
        const { work_id, in_database } = args;
        if (typeof in_database !== 'boolean') throw new Error('in_database must be true or false.');
        await this.requireScene(work_id);
        if (in_database) {
            await this.db.query(
                `INSERT INTO database_scenes (work_id) VALUES ($1) ON CONFLICT (work_id) DO NOTHING`, [work_id]);
        } else {
            await this.db.query(`DELETE FROM database_scenes WHERE work_id = $1`, [work_id]);
        }
        return { work_id, in_database };
    }

    async handleListDatabaseScenes() {
        const res = await this.db.query(
            `SELECT s.work_id, w.parent_id, w.sequence, w.title, s.marked_at
               FROM database_scenes s
               JOIN outline_works w ON w.id = s.work_id
              ORDER BY w.parent_id, w.sequence, s.work_id`
        );
        return { scenes: res.rows, count: res.rows.length };
    }
}
