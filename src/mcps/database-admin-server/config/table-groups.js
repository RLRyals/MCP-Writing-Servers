// Tables that hold the same kind of thing, listed by hand from reading the
// migrations (mws-b7x). A group is something to look at, not proof of a
// duplicate. db_report_all_tables shows a group when at least two of its
// tables exist in the database.

export const TABLE_GROUPS = [
    { kind: 'Scene text and its versions', tables: ['chapter_scenes', 'chapter_scenes_history', 'scene_documents', 'scene_document_versions'] },
    { kind: 'Drafts', tables: ['chapter_drafts', 'scene_documents'] },
    { kind: 'Notes on the text', tables: ['editing_notes', 'scene_documents', 'outline_scene_state_notes'] },
    { kind: 'Version history', tables: ['chapter_scenes_history', 'outline_works_history', 'scene_document_versions', 'fictionlab.workflow_versions'] },
    { kind: 'Record of which migrations have run', tables: ['migrations', 'schema_migrations'] },
    { kind: 'Timelines and events', tables: ['series_timeline', 'timeline_events', 'character_timeline_events', 'event_chapter_mappings', 'outline_scene_events'] },
    { kind: 'Who knows or learns what', tables: ['character_knowledge', 'information_reveals', 'information_flow', 'npe_information_economy', 'outline_facts'] },
    { kind: 'Relationships between characters', tables: ['relationship_arcs', 'relationship_dynamics', 'npe_relationship_tension'] },
    { kind: 'Story threads', tables: ['plot_threads', 'character_throughlines', 'storyweave_tracks'] },
    { kind: 'Writing progress and word counts', tables: ['writing_sessions', 'writing_goals', 'word_count_snapshots', 'session_chapters'] },
    { kind: 'Exports', tables: ['exports', 'manuscript_exports'] },
    { kind: 'Validation results', tables: ['validation_results', 'npe_scene_validation', 'npe_compliance_summary'] }
];
