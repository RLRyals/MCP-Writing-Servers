// Tool definition for the all-tables report (mws-b7x)

export const tableReportToolsSchema = [
    {
        name: 'db_report_all_tables',
        description: 'CALL THIS BEFORE WRITING A MIGRATION that adds or changes a table. Pass looking_for (words for the thing you want to store, e.g. "scene notes") to get the existing tables and columns that may already hold it. With no arguments: a read-only report on EVERY table and view in the database (no whitelist): row count, size, newest row date, the migration that created it, which server code reads or writes it, which tables nothing uses or are empty, and groups of tables with shared name words or columns, and table names listed in code that do not exist. Returns no row contents and changes nothing.',
        inputSchema: {
            type: 'object',
            properties: {
                looking_for: {
                    type: 'string',
                    description: 'Words for the kind of thing to be stored. Matched against table names, column names and database comments.'
                }
            },
            required: []
        }
    }
];
