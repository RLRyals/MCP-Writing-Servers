# Database Migrations

This directory contains standalone SQL migration files that can be applied to existing databases.

## Before Adding or Changing a Table

Reuse an existing table unless none fits. Ask the running database first: call
`db_report_all_tables` (database-admin server, port 3010) with
`{"looking_for": "<words for what you want to store>"}`, and say in the PR which existing tables you
checked and why they do not fit.

## How to Apply Migrations

### Using psql
```bash
psql -U your_username -d your_database -f migrations/023_npe_tables.sql
```

### Using Docker Compose
If your database is running in Docker Compose:
```bash
docker-compose exec db psql -U your_username -d your_database -f /path/to/migrations/023_npe_tables.sql
```

### Using environment variables from .env
```bash
# Load environment variables
source .env

# Apply migration
psql -h $DB_HOST -U $DB_USER -d $DB_NAME -f migrations/023_npe_tables.sql
```

## Migration Files

- **023_npe_tables.sql** - (DEPRECATED - replaced by 024) Initial NPE tables
- **024_update_npe_schema.sql** - Comprehensive NPE (Narrative Physics Engine) schema:
  - **Causality tracking** (npe_causality_chains, npe_causal_links) - Track cause-and-effect narrative chains
  - **Character decisions** (npe_character_decisions) - Log decisions with NPE alignment checks and alternatives
  - **Scene validation** (npe_scene_validation) - Validate scene architecture, pacing, dialogue, POV physics
  - **Pacing analysis** (npe_pacing_analysis) - Analyze energy distribution and temporal mechanics
  - **Stakes pressure** (npe_stakes_pressure) - Track escalation and pressure levels
  - **Information economy** (npe_information_economy) - Track reveals and their impact on choices
  - **Relationship tension** (npe_relationship_tension) - Bidirectional tension tracking between characters
  - **Compliance summary** (npe_compliance_summary) - Overall NPE compliance scores and violations
- **058_text_history_triggers.sql** - Automatic text history. BEFORE UPDATE/DELETE triggers copy the old `chapter_scenes.scene_content` / `outline_works.content` into `chapter_scenes_history` / `outline_works_history` whenever the text changes (all write paths, incl. direct SQL). Read/restore via `list_scene_versions`/`get_scene_version`/`restore_scene_version` (book-server) and `list_work_versions`/`get_work_version`/`restore_work_version` (outline-server); restore is an ordinary update, so it is itself versioned. `chapter_scenes.scene_revisions` is deprecated and unused (not backfilled).

## Notes

- All migrations are idempotent and can be run multiple times safely
- Migrations check the `migrations` table to avoid duplicate application
- The `init.sql` file includes all migrations for new database installations
- These standalone files are for updating existing databases
- **067_scene_database_home.sql** - A database home for a scene with no chapter yet. `chapter_scenes.chapter_id` may be empty (linked from the outline scene by `outline_works.scene_id`); ghost drafts, takes and plans go in `chapter_drafts`; scene notes in `editing_notes`; the per-scene switch is `outline_works.in_database`; only parts, picks, checks, reports and the video script get new tables (`scene_documents` + append-only `scene_document_versions`). Additive. All reachable on the outline server (:3013). Back up before applying.
- **066_widen_world_text_columns.sql** - (mws-mq9) Changes no schema; kept so the filename stays recorded. `world_elements.rarity` and `organizations.status` are VARCHAR(50). World-server create/update handlers reject over-long strings up front with `field: N characters, limit M` (src/shared/field-validation.js).
