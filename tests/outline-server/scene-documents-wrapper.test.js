// The HTTP outline server (:3013) must both list and handle the scene document
// and work version tools. No database is queried.
import { describe, it } from 'node:test';
import assert from 'node:assert';

process.env.DATABASE_URL ||= 'postgres://test:test@localhost:5432/test';
const { OutlinePhaseMCPServer } = await import('../../src/config-mcps/outline-server/index.js');
const { OutlineMCPServer } = await import('../../src/mcps/outline-server/index.js');

const TOOLS = [
    'open_work_scene', 'save_scene_document', 'get_scene_document', 'list_scene_documents', 'list_scene_document_versions',
    'set_scene_in_database', 'list_database_scenes',
    'list_work_versions', 'get_work_version', 'restore_work_version'
];

describe('outline servers expose scene documents and work versions', () => {
    for (const [label, Server] of [['HTTP phase server', OutlinePhaseMCPServer], ['stdio server', OutlineMCPServer]]) {
        it(label, async () => {
            const server = new Server();
            const listed = new Set(server.tools.map(t => t.name));
            for (const tool of TOOLS) {
                assert.ok(listed.has(tool), `${tool} is not listed`);
                assert.strictEqual(typeof server.getToolHandler(tool), 'function', `${tool} has no handler`);
            }
        });
    }

    it('HTTP phase server also serves her text, its versions and notes', () => {
        const server = new OutlinePhaseMCPServer();
        const listed = new Set(server.tools.map(t => t.name));
        for (const tool of ['get_scene', 'update_scene', 'list_scene_versions', 'get_scene_version',
            'restore_scene_version', 'add_editing_note', 'get_editing_notes', 'update_editing_note_status']) {
            assert.ok(listed.has(tool), `${tool} is not listed`);
            assert.strictEqual(typeof server.getToolHandler(tool), 'function', `${tool} has no handler`);
        }
    });
});
