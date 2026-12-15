-- Migration: 066_widen_world_text_columns
-- Description: intentionally changes no schema (bead mws-mq9, Rebecca's ruling
-- 2026-12-14). It used to widen world_elements.rarity and organizations.status
-- from VARCHAR(50) to VARCHAR(100) because a model wrote a sentence into
-- rarity. The value was wrong, not the column: over-long input is rejected by
-- the handlers (src/shared/field-validation.js). The file keeps its name
-- because databases record applied migrations by filename.

DO $$
BEGIN
    INSERT INTO migrations (filename) VALUES ('066_widen_world_text_columns.sql')
    ON CONFLICT (filename) DO NOTHING;
END $$;
