// Tool definition for the all-tables report (mws-b7x)

export const tableReportToolsSchema = [
    {
        name: 'db_report_all_tables',
        description: 'Read-only report on EVERY table and view in the database (no whitelist): row count, size, newest row date, the migration that created it, which server code reads or writes it, which tables nothing uses or are empty, and groups of tables that hold the same kind of thing. Returns no row contents and changes nothing.',
        inputSchema: {
            type: 'object',
            properties: {},
            required: []
        }
    }
];
