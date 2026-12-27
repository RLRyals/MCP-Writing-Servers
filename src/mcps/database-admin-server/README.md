# Database Admin Server

**Phases 1-5: Complete Database Management Suite**

A secure MCP (Model Context Protocol) server that provides comprehensive database management including CRUD operations, batch processing, schema introspection, security controls, and backup/restore capabilities.

> **Not the normal authoring path.** This server is for admin, migration, and bulk-repair work against whitelisted tables. Writing a chapter, character, scene, or plot thread through `db_insert_record`/`db_update_records` bypasses the continuity/knowledge-state/arc invariants the purpose-built domain servers enforce. For normal authoring, use those servers instead — see the [routing map in the root README](../../../README.md#which-server-for-which-task).

## 🎯 Overview

The Database Admin Server enables AI assistants to safely manage database records with:

- ✅ **Security-first design** - Parameterized queries only, no string concatenation
- ✅ **Comprehensive whitelisting** - Table and column access strictly controlled
- ✅ **SQL injection prevention** - Multiple layers of validation
- ✅ **Soft delete support** - Preserve data with `deleted_at` timestamps
- ✅ **Rich query operators** - Support for filtering, sorting, pagination
- ✅ **Batch operations** - Transactional bulk insert/update/delete
- ✅ **Schema introspection** - Dynamic schema discovery
- ✅ **Security & audit logging** - Comprehensive access control and audit trails
- ✅ **Backup & restore** - Full database backup, restore, and export/import capabilities
- ✅ **90%+ test coverage** - Thoroughly tested and validated

## 📦 Implemented Phases

### Phase 1: Core CRUD Operations ✅
4 tools for basic database operations (query, insert, update, delete)

### Phase 2: Batch Operations ✅
3 tools for bulk data management with transactions

### Phase 3: Schema Introspection ✅
4 tools for dynamic schema discovery and relationship mapping

### Phase 4: Security & Audit ✅
2 tools for audit logging and security monitoring

### Phase 5: Backup & Restore ✅
12 tools for database backup, restore, and data migration

## 🚀 Features

### Four Primary Tools

#### 1. `db_query_records`
Retrieve records with advanced filtering and pagination.

**Capabilities:**
- Column selection (all or specific columns)
- Complex WHERE conditions with operators
- Multi-column sorting
- Pagination (limit/offset)
- Total count tracking

**Supported Operators:**
- `=` - Exact match (default)
- `$gt`, `$gte` - Greater than, greater than or equal
- `$lt`, `$lte` - Less than, less than or equal
- `$ne` - Not equal
- `$like`, `$ilike` - Pattern matching (case-sensitive/insensitive)
- `$in` - Match any value in array
- `$null` - IS NULL / IS NOT NULL

**Example:**
```javascript
{
  "table": "authors",
  "columns": ["id", "name", "bio"],
  "where": {
    "id": { "$gt": 5 },
    "name": { "$like": "John%" }
  },
  "order_by": [
    { "column": "name", "direction": "ASC" }
  ],
  "limit": 10,
  "offset": 0
}
```

#### 2. `db_insert_record`
Insert new records with comprehensive validation.

**Features:**
- Automatic column validation
- Foreign key integrity checks
- Duplicate key detection
- Returns inserted record with generated IDs

**Example:**
```javascript
{
  "table": "authors",
  "data": {
    "name": "Jane Smith",
    "bio": "Award-winning author"
  }
}
```

#### 3. `db_update_records`
Update existing records with partial updates.

**Features:**
- Partial updates (only specified fields)
- Automatic `updated_at` timestamp
- WHERE clause required (prevents mass updates)
- Returns all updated records

**Example:**
```javascript
{
  "table": "authors",
  "data": {
    "bio": "Updated biography"
  },
  "where": {
    "id": 1
  }
}
```

#### 4. `db_delete_records`
Delete records with soft-delete support.

**Features:**
- Soft delete (sets `deleted_at`) when supported
- Hard delete option
- WHERE clause required (prevents mass deletions)
- Foreign key constraint checking

**Example:**
```javascript
{
  "table": "books",
  "where": { "id": 5 },
  "soft_delete": true  // Optional, defaults to true if table supports it
}
```

## All-tables report (`db_report_all_tables`)

**Call it before writing a migration that adds or changes a table.** It is read-only, **not**
limited by the table whitelist and returns no row contents.

- `{"looking_for": "scene notes"}` answers "does a place for this already exist?": the tables whose
  name, column names or database comments use those words (best first, with their columns, row
  counts and the code that uses them). No match is not proof that nothing fits; try other words.
- No arguments: every table and view with row count, size, newest row date, the migration that
  created it and the server files that read or write it; the tables nothing uses and the empty ones;
  groups built from the live database (shared name word, same name in two schemas, mostly the same
  columns; each says how it was formed); and names listed in the access lists or this README that
  have no table.

Code use covers this server only; the app, plugins and web app must be checked before a table is
removed.

```bash
curl -s -X POST localhost:3010/api/tool-call -H "content-type: application/json" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"db_report_all_tables","arguments":{"looking_for":"scene notes"}}}'
```

## 🔒 Security Architecture

### Multi-Layer Protection

1. **Whitelist Validation**
   - Only pre-approved tables accessible
   - Only pre-approved columns per table
   - Read-only table enforcement

2. **SQL Injection Prevention**
   - 100% parameterized queries
   - Zero string concatenation
   - Pattern validation (only `[a-z_]` allowed)
   - Operator whitelisting

3. **Input Validation**
   - Type checking for all parameters
   - Range validation (e.g., limit 1-1000)
   - Required field enforcement
   - WHERE clause mandatory for updates/deletes

### Whitelisted Tables

**Core Entities:**
- `authors`, `series`, `books`, `chapters`, `scenes`

**Character Management:**
- `characters`, `character_arcs`, `character_relationships`
- `character_timeline_events`, `character_knowledge`

**World Building:**
- `locations`, `world_elements`, `organizations`

**Plot & Story:**
- `plot_threads`, `tropes`

**Metadata:**
- `genres` (read-only), `lookup_values` (read-only)

**Junction Tables:**
- `series_genres`, `book_genres`, `book_tropes`, `character_scenes`

**Operations:**
- `writing_sessions`, `exports`

### Soft Delete Support

Tables with `deleted_at` column support soft deletion:
- `books`, `chapters`, `scenes`
- `characters`, `character_arcs`
- `locations`, `world_elements`, `organizations`
- `plot_threads`

## 📊 Configuration

### Server Details
- **Name:** database-admin-server
- **Version:** 1.0.0
- **Port:** 3010 (when running in HTTP mode)
- **Database:** PostgreSQL via shared connection pool

### Database Connection

Uses the shared `DatabaseManager` from `src/shared/database.js`:
- Connection pooling (2-20 connections)
- Automatic reconnection
- Health check support
- Transaction support

For PgBouncer integration, update the `DATABASE_URL` in `.env`:
```bash
# Direct PostgreSQL (default)
DATABASE_URL=postgresql://writer:password@localhost:5432/mcp_series

# Via PgBouncer
DATABASE_URL=postgresql://writer:password@localhost:6432/mcp_series
```

## 🧪 Testing

### Test Coverage

Comprehensive test suite with 90%+ coverage:

```bash
# Run tests
node tests/database-admin-server/run-tests.js
```

**Test Suites:**
1. **SecurityValidator Tests** (60+ tests)
   - Table/column whitelisting
   - SQL injection prevention
   - Input validation
   - Pagination validation

2. **QueryBuilder Tests** (40+ tests)
   - SELECT query generation
   - INSERT/UPDATE/DELETE queries
   - WHERE clause operators
   - Parameterized query safety

### Manual Testing

```bash
# Start the server directly
node src/mcps/database-admin-server/index.js

# Or via orchestrator (recommended)
node server.js
```

## 📚 Usage Examples

### Query with Complex Filters

```javascript
// Find all books in a series, published after 2020, sorted by publication year
{
  "table": "books",
  "columns": ["id", "title", "publication_year", "status"],
  "where": {
    "series_id": 1,
    "publication_year": { "$gte": 2020 },
    "status": { "$in": ["published", "completed"] }
  },
  "order_by": [
    { "column": "publication_year", "direction": "DESC" },
    { "column": "book_number", "direction": "ASC" }
  ],
  "limit": 20
}
```

### Bulk Insert with Validation

```javascript
// Insert new character
{
  "table": "characters",
  "data": {
    "series_id": 1,
    "name": "John Doe",
    "role": "protagonist",
    "description": "Main character",
    "personality": "Brave and intelligent"
  }
}
```

### Conditional Update

```javascript
// Update all draft chapters in a book
{
  "table": "chapters",
  "data": {
    "status": "review"
  },
  "where": {
    "book_id": 5,
    "status": "draft"
  }
}
```

### Safe Deletion

```javascript
// Soft delete a book (preserves data)
{
  "table": "books",
  "where": { "id": 10 },
  "soft_delete": true
}

// Hard delete (permanent)
{
  "table": "writing_sessions",
  "where": { "id": 100 },
  "soft_delete": false
}
```

## 🛠️ Architecture

### Directory Structure

```
src/mcps/database-admin-server/
├── index.js                    # Main server class
├── handlers/
│   └── database-handlers.js    # CRUD operation handlers
├── schemas/
│   └── database-tools-schema.js # Tool definitions
└── utils/
    ├── security-validator.js   # Whitelisting & validation
    └── query-builder.js        # Safe SQL query construction
```

### Component Responsibilities

**SecurityValidator**
- Table/column whitelisting
- Format validation (regex patterns)
- Read-only table enforcement
- Soft delete capability detection

**QueryBuilder**
- Parameterized query generation
- Operator translation
- WHERE clause construction
- Pagination handling

**DatabaseHandlers**
- Business logic implementation
- Error handling and messaging
- Response formatting
- Database interaction

## 🔧 Development

### Adding New Tables

1. Update `WHITELIST` in `utils/security-validator.js`:
```javascript
export const WHITELIST = {
  my_new_table: ['id', 'name', 'description', 'created_at', 'updated_at'],
  // ... existing tables
};
```

2. Add to soft delete list if applicable:
```javascript
export const SOFT_DELETE_TABLES = new Set([
  'my_new_table',
  // ... existing tables
]);
```

3. Mark as read-only if needed:
```javascript
export const READ_ONLY_TABLES = new Set([
  'my_read_only_table',
  // ... existing tables
]);
```

### Adding New Operators

Edit `buildWhereClause` in `utils/query-builder.js`:
```javascript
case '$my_operator':
  conditions.push(`${column} MY_SQL_OPERATOR $${paramCount++}`);
  params.push(operatorValue);
  break;
```

## 🚨 Error Handling

The server provides detailed error messages for common issues:

- **23505** - Duplicate key violation
- **23503** - Foreign key violation
- **23502** - Not null violation
- **Validation errors** - Clear messages about what went wrong

All errors are logged to stderr for debugging.

## 📈 Performance

- Connection pooling prevents connection exhaustion
- Parameterized queries enable query plan caching
- Pagination limits prevent memory issues
- Maximum limit of 1000 records per query

## 🔐 Best Practices

1. **Always use WHERE clauses** for updates/deletes
2. **Use soft delete** when available to preserve data
3. **Validate foreign keys** before inserting
4. **Use pagination** for large result sets
5. **Test queries** with LIMIT first
6. **Check table schema** before operations

## 📚 Additional Documentation

- **[BATCH-OPERATIONS.md](./BATCH-OPERATIONS.md)** - Batch CRUD operations guide
- **[SCHEMA-INTROSPECTION.md](./SCHEMA-INTROSPECTION.md)** - Schema discovery and introspection
- **[SECURITY.md](./SECURITY.md)** - Security controls and audit logging
- **[BACKUP-RESTORE.md](./BACKUP-RESTORE.md)** - Database backup and restore guide

## 📞 Support

For issues or questions:
- Check test suite for examples
- Review error messages carefully
- Verify table/column whitelisting
- Ensure WHERE clauses are provided
- Consult phase-specific documentation above

## 📄 License

Part of the MCP Writing Servers project.

---

## 📊 Implementation Status

**Phase 1:** ✅ Core CRUD Operations (4 tools)
**Phase 2:** ✅ Batch Operations (3 tools)
**Phase 3:** ✅ Schema Introspection (4 tools)
**Phase 4:** ✅ Security & Audit (2 tools)
**Phase 5:** ✅ Backup & Restore (12 tools)

**Total Tools:** 25
**Test Coverage:** 90%+
**Security Audit:** ✅ Passed
**SQL Injection Protection:** ✅ Verified

**Last Updated:** 2025-11-17
