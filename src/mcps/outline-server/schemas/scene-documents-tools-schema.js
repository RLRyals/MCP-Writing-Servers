// src/mcps/outline-server/schemas/scene-documents-tools-schema.js
// Tools that reach a scene's database home from its outline scene (migration 067).
// Her text is NOT here: it is chapter_scenes.scene_content (open_work_scene, then
// get_scene / update_scene). Notes are editing_notes (add_editing_note).

// Kept in chapter_drafts.
export const SCENE_DRAFT_KINDS = ['ghost', 'take', 'plan'];
// Kept in scene_documents: nothing older holds these.
export const SCENE_FILE_KINDS = ['parts', 'picks', 'checks', 'report', 'script'];
export const SCENE_DOCUMENT_KINDS = [...SCENE_DRAFT_KINDS, ...SCENE_FILE_KINDS];

const workId = { type: 'integer', description: 'The scene (outline_works.id, work_type scene)' };
const kind = {
    type: 'string', enum: SCENE_DOCUMENT_KINDS,
    description: 'ghost = ghost draft; take = one model take; plan; parts / picks; checks = check results; report; script = video script'
};
const name = { type: 'string', description: 'Tells documents of one kind apart (e.g. a take label or a check name). Omit when the scene has only one.' };

export const sceneDocumentsToolsSchema = [
    {
        name: 'open_work_scene',
        description: 'Get the scene record (chapter_scenes id) that holds the text and notes of an outline scene, creating an empty one with no chapter if there is none. Then use get_scene / update_scene (pass expected_updated_at) / list_scene_versions / restore_scene_version for the text and add_editing_note / get_editing_notes for notes.',
        inputSchema: {
            type: 'object',
            properties: {
                work_id: workId,
                create: { type: 'boolean', description: 'false = only look; scene_id is null when there is none. Default true.' }
            },
            required: ['work_id']
        }
    },
    {
        name: 'save_scene_document',
        description: 'Save a ghost draft, take, plan, parts, picks, check result, report or video script of a scene. Every change is kept as a new version; nothing is overwritten. Saving identical content adds no version. Pass base_version (the version you loaded, 0 for a new document) to be refused with "stale_version" instead of saving over a newer one. To restore an old version, get it and save it again.',
        inputSchema: {
            type: 'object',
            properties: {
                work_id: workId,
                kind,
                name,
                content: { type: 'string', description: 'The whole document (plain text, markdown, JSON or HTML)' },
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
        description: 'List the drafts and documents a scene holds (metadata only: latest version, size, sha256, meta, date).',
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
        description: 'Turn the per-scene switch on or off: whether this scene is worked on in the database instead of in files. Saved work is untouched either way.',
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
