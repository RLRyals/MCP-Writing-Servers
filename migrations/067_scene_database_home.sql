-- Migration: 067_scene_database_home
-- Description: a database home for a scene that has no chapter yet (Rebecca's rulings
-- 2026-12-14: her data and notes live in the writing database; use the tables that exist).
-- Additive only; every existing row keeps its values.
--   * chapter_scenes: chapter_id may be empty. Such a scene is reached from its outline
--     scene through the existing outline_works.scene_id link. Its text and text
--     history stay in scene_content / chapter_scenes_history (058).
--   * chapter_drafts (054): ghost drafts, takes and plans of a scene.
--   * editing_notes (054): notes on a scene, with or without a quoted line.
--   * outline_works.in_database: the per-scene switch.
--   * scene_documents / scene_document_versions: NEW, only for what has no existing home
--     (parts, picks, check results, reports, video script).
-- Deleting is refused (RESTRICT / trigger) where it would lose or detach saved work.

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM migrations WHERE filename = '067_scene_database_home.sql') THEN
        RAISE NOTICE 'Migration 067_scene_database_home.sql already applied, skipping.';
        RETURN;
    END IF;

    ALTER TABLE chapter_scenes ALTER COLUMN chapter_id DROP NOT NULL;

    ALTER TABLE chapter_drafts ALTER COLUMN chapter_id DROP NOT NULL;
    ALTER TABLE chapter_drafts ADD COLUMN IF NOT EXISTS scene_id INTEGER
        REFERENCES chapter_scenes(id) ON DELETE RESTRICT;
    ALTER TABLE chapter_drafts ADD COLUMN IF NOT EXISTS draft_kind TEXT;
    ALTER TABLE chapter_drafts ADD COLUMN IF NOT EXISTS name TEXT NOT NULL DEFAULT '';
    ALTER TABLE chapter_drafts ADD COLUMN IF NOT EXISTS meta JSONB NOT NULL DEFAULT '{}'::jsonb;
    ALTER TABLE chapter_drafts DROP CONSTRAINT IF EXISTS chapter_drafts_has_owner;
    ALTER TABLE chapter_drafts ADD CONSTRAINT chapter_drafts_has_owner
        CHECK (chapter_id IS NOT NULL OR (scene_id IS NOT NULL AND draft_kind IS NOT NULL));
    -- draft_number is the version number of one (scene, kind, name) draft.
    CREATE UNIQUE INDEX IF NOT EXISTS uq_chapter_drafts_scene_version
        ON chapter_drafts(scene_id, draft_kind, name, draft_number) WHERE scene_id IS NOT NULL;

    ALTER TABLE editing_notes ALTER COLUMN chapter_id DROP NOT NULL;
    ALTER TABLE editing_notes ALTER COLUMN line_quote DROP NOT NULL;
    ALTER TABLE editing_notes ADD COLUMN IF NOT EXISTS scene_id INTEGER
        REFERENCES chapter_scenes(id) ON DELETE RESTRICT;
    ALTER TABLE editing_notes DROP CONSTRAINT IF EXISTS editing_notes_has_owner;
    ALTER TABLE editing_notes ADD CONSTRAINT editing_notes_has_owner
        CHECK (chapter_id IS NOT NULL OR scene_id IS NOT NULL);
    CREATE INDEX IF NOT EXISTS idx_editing_notes_scene ON editing_notes(scene_id);

    ALTER TABLE outline_works ADD COLUMN IF NOT EXISTS in_database BOOLEAN NOT NULL DEFAULT FALSE;

    CREATE TABLE IF NOT EXISTS scene_documents (
        id SERIAL PRIMARY KEY,
        work_id INTEGER NOT NULL REFERENCES outline_works(id) ON DELETE RESTRICT,
        kind TEXT NOT NULL CHECK (kind IN ('parts','picks','checks','report','script')),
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

    -- A scene with no chapter is only reachable through its outline scene's link, so
    -- refuse to delete or repoint that link while the scene holds saved work.
    CREATE OR REPLACE FUNCTION guard_outline_scene_saved_work() RETURNS TRIGGER AS $fn$
    BEGIN
        IF OLD.scene_id IS NOT NULL
           AND (TG_OP = 'DELETE' OR NEW.scene_id IS DISTINCT FROM OLD.scene_id)
           AND EXISTS (
               SELECT 1 FROM chapter_scenes s
                WHERE s.id = OLD.scene_id AND s.chapter_id IS NULL
                  AND (COALESCE(s.scene_content, '') <> ''
                       OR EXISTS (SELECT 1 FROM chapter_scenes_history h
                                   WHERE h.scene_id = s.id AND COALESCE(h.old_content, '') <> '')
                       OR EXISTS (SELECT 1 FROM chapter_drafts d WHERE d.scene_id = s.id)
                       OR EXISTS (SELECT 1 FROM editing_notes n WHERE n.scene_id = s.id)))
        THEN
            RAISE EXCEPTION 'outline scene % holds saved text or notes in the database', OLD.id
                USING ERRCODE = 'foreign_key_violation', CONSTRAINT = 'outline_scene_saved_work';
        END IF;
        IF TG_OP = 'DELETE' THEN
            RETURN OLD;
        END IF;
        RETURN NEW;
    END;
    $fn$ LANGUAGE plpgsql;

    DROP TRIGGER IF EXISTS outline_works_guard_saved_work ON outline_works;
    CREATE TRIGGER outline_works_guard_saved_work
        BEFORE DELETE OR UPDATE OF scene_id ON outline_works
        FOR EACH ROW EXECUTE FUNCTION guard_outline_scene_saved_work();

    INSERT INTO migrations (filename) VALUES ('067_scene_database_home.sql')
    ON CONFLICT (filename) DO NOTHING;

    RAISE NOTICE 'Migration 067_scene_database_home.sql completed successfully.';
END $$;
