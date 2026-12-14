-- Migration: 067_scene_documents
-- Description: a database home for everything a scene is made of besides its outline entry
-- (Rebecca's ruling 2026-12-14: her data and notes live in the writing database, not files).
-- Additive only.
--   * scene_documents: one row per scene (outline_works id) + kind + name
--   * scene_document_versions: every save appends a row; rows are never updated
--   * database_scenes: the per-scene switch "this scene lives in the database, not in files"
-- ON DELETE RESTRICT is deliberate: deleting an outline scene (or an ancestor, which
-- cascades) is refused while the scene holds saved text.

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM migrations WHERE filename = '067_scene_documents.sql') THEN
        RAISE NOTICE 'Migration 067_scene_documents.sql already applied, skipping.';
        RETURN;
    END IF;

    CREATE TABLE IF NOT EXISTS scene_documents (
        id SERIAL PRIMARY KEY,
        work_id INTEGER NOT NULL REFERENCES outline_works(id) ON DELETE RESTRICT,
        kind TEXT NOT NULL CHECK (kind IN
            ('text','ghost','take','parts','picks','checks','report','script','notes','plan')),
        name TEXT NOT NULL DEFAULT '',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE (work_id, kind, name)
    );

    CREATE TABLE IF NOT EXISTS scene_document_versions (
        id SERIAL PRIMARY KEY,
        document_id INTEGER NOT NULL REFERENCES scene_documents(id) ON DELETE RESTRICT,
        version INTEGER NOT NULL,
        content TEXT NOT NULL,
        meta JSONB NOT NULL DEFAULT '{}'::jsonb,
        saved_by TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE (document_id, version)
    );

    CREATE TABLE IF NOT EXISTS database_scenes (
        work_id INTEGER PRIMARY KEY REFERENCES outline_works(id) ON DELETE RESTRICT,
        marked_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    INSERT INTO migrations (filename) VALUES ('067_scene_documents.sql')
    ON CONFLICT (filename) DO NOTHING;

    RAISE NOTICE 'Migration 067_scene_documents.sql completed successfully.';
END $$;
