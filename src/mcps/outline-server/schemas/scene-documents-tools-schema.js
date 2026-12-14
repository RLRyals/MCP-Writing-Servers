// src/mcps/outline-server/schemas/scene-documents-tools-schema.js
// Tool schemas for versioned scene documents (migration 067): her text, ghost draft, takes,
// picks/parts, check results, reports, video script, notes and plan, keyed on the outline scene.

export const SCENE_DOCUMENT_KINDS = [
    'text', 'ghost', 'take', 'parts', 'picks', 'checks', 'report', 'script', 'notes', 'plan'
];

const workId = { type: 'integer', description: 'The scene (outline_works.id, work_type scene)' };
const kind = {
    type: 'string', enum: SCENE_DOCUMENT_KINDS,
    description: 'text = the author\'s scene; ghost = ghost draft; take = one model take; parts / picks; checks = check results; report; script = video script; notes; plan'
};
const name = { type: 'string', description: 'Tells documents of one kind apart (e.g. a take label or a check name). Omit when the scene has only one.' };

export const sceneDocumentsToolsSchema = [
    {
        name: 'save_scene_document',
        description: 'Save a scene document. Every change is kept as a new version; nothing is overwritten. Saving identical content adds no version. Pass base_version (the version you loaded, 0 for a new document) to be refused with "stale_version" instead of saving over a newer one. To restore an old version, get it and save it again.',
        inputSchema: {
            type: 'object',
            properties: {
                work_id: workId,
                kind,
                name,
                content: { type: 'string', description: 'The whole document (plain text, markdown, JSON or HTML). Inline comment markup is stored as written.' },
                meta: { type: 'object', description: 'Facts about this version (label, model, author of the take, ...)' },
                saved_by: { type: 'string', description: 'Who or what saved it' },
                base_version: { type: 'integer', description: 'The version this edit started from' },
                created_at: { type: 'string', description: 'ISO date of this version; only for importing older material (import oldest first)' }
            },
            required: ['work_id', 'kind', 'content']
        }
    },
    {
        name: 'get_scene_document',
        description: 'Read one scene document, the latest version unless version is given. document is null when nothing was saved.',
        inputSchema: {
            type: 'object',
            properties: { work_id: workId, kind, name, version: { type: 'integer' } },
            required: ['work_id', 'kind']
        }
    },
    {
        name: 'list_scene_documents',
        description: 'List the documents a scene holds (metadata only: latest version, size, sha256, meta, date).',
        inputSchema: {
            type: 'object',
            properties: { work_id: workId, kind },
            required: ['work_id']
        }
    },
    {
        name: 'list_scene_document_versions',
        description: 'List every version of one scene document, newest first (metadata only).',
        inputSchema: {
            type: 'object',
            properties: { work_id: workId, kind, name },
            required: ['work_id', 'kind']
        }
    },
    {
        name: 'set_scene_in_database',
        description: 'Turn the per-scene switch on or off: whether this scene is worked on in the database instead of in files. Saved documents are untouched either way.',
        inputSchema: {
            type: 'object',
            properties: { work_id: workId, in_database: { type: 'boolean' } },
            required: ['work_id', 'in_database']
        }
    },
    {
        name: 'list_database_scenes',
        description: 'List the scenes switched to the database.',
        inputSchema: { type: 'object', properties: {} }
    }
];
