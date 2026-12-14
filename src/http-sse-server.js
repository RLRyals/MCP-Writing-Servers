#!/usr/bin/env node
// src/http-sse-server.js
// Multi-Port HTTP/SSE server for all MCP Writing Servers
// Each server runs on its own dedicated port (3001-3011) with SSE session management

import express from 'express';
import cors from 'cors';
import { SSEServerTransport } from '@modelcontextprotocol/sdk/server/sse.js';
import dotenv from 'dotenv';
import { randomUUID } from 'crypto';
import { handleStreamableHttpPost, methodNotAllowed } from './shared/streamable-http.js';

// Load environment variables
dotenv.config();

// Active SSE transports Map - tracks sessions by sessionId
const activeTransports = new Map();

// Reusable MCP server instances - one per server type (singleton pattern)
const serverInstances = new Map();

async function getServerInstance(serverClass, name) {
    if (!serverInstances.has(name)) {
        console.error(`[${name}] Creating singleton MCP server instance...`);
        const instance = new serverClass();
        serverInstances.set(name, instance);
    }
    return serverInstances.get(name);
}

// Dynamically import all MCP servers
async function loadServers() {
    const servers = [];

    console.error('\n🔄 Loading MCP servers...\n');

    try {
        // Book Planning Server
        const { BookPlanningMCPServer } = await import('./config-mcps/book-planning-server/index.js');
        servers.push({
            name: 'book-planning',
            path: '/book-planning',
            serverClass: BookPlanningMCPServer,
            port: 3001
        });
        console.error('✓ Book Planning Server loaded');
    } catch (error) {
        console.error('✗ Failed to load Book Planning Server:', error.message);
    }

    try {
        // Series Planning Server
        const { SeriesPlanningMCPServer } = await import('./config-mcps/series-planning-server/index.js');
        servers.push({
            name: 'series-planning',
            path: '/series-planning',
            serverClass: SeriesPlanningMCPServer,
            port: 3002
        });
        console.error('✓ Series Planning Server loaded');
    } catch (error) {
        console.error('✗ Failed to load Series Planning Server:', error.message);
    }

    try {
        // Chapter Planning Server
        const { ChapterPlanningMCPServer } = await import('./config-mcps/chapter-planning-server/index.js');
        servers.push({
            name: 'chapter-planning',
            path: '/chapter-planning',
            serverClass: ChapterPlanningMCPServer,
            port: 3003
        });
        console.error('✓ Chapter Planning Server loaded');
    } catch (error) {
        console.error('✗ Failed to load Chapter Planning Server:', error.message);
    }

    try {
        // Character Planning Server
        const { CharacterPlanningMCPServer } = await import('./config-mcps/character-planning-server/index.js');
        servers.push({
            name: 'character-planning',
            path: '/character-planning',
            serverClass: CharacterPlanningMCPServer,
            port: 3004
        });
        console.error('✓ Character Planning Server loaded');
    } catch (error) {
        console.error('✗ Failed to load Character Planning Server:', error.message);
    }

    try {
        // Scene Server
        const { SceneWritingMCPServer } = await import('./config-mcps/scene-server/index.js');
        servers.push({
            name: 'scene',
            path: '/scene',
            serverClass: SceneWritingMCPServer,
            port: 3005
        });
        console.error('✓ Scene Server loaded');
    } catch (error) {
        console.error('✗ Failed to load Scene Server:', error.message);
    }

    try {
        // Core Continuity Server
        const { CoreContinuityMCPServer } = await import('./config-mcps/core-continuity-server/index.js');
        servers.push({
            name: 'core-continuity',
            path: '/core-continuity',
            serverClass: CoreContinuityMCPServer,
            port: 3006
        });
        console.error('✓ Core Continuity Server loaded');
    } catch (error) {
        console.error('✗ Failed to load Core Continuity Server:', error.message);
    }

    try {
        // Review Server
        const { ReviewMCPServer } = await import('./config-mcps/review-server/index.js');
        servers.push({
            name: 'review',
            path: '/review',
            serverClass: ReviewMCPServer,
            port: 3007
        });
        console.error('✓ Review Server loaded');
    } catch (error) {
        console.error('✗ Failed to load Review Server:', error.message);
    }

    try {
        // Reporting Server
        const { ReportingMCPServer } = await import('./config-mcps/reporting-server/index.js');
        servers.push({
            name: 'reporting',
            path: '/reporting',
            serverClass: ReportingMCPServer,
            port: 3008
        });
        console.error('✓ Reporting Server loaded');
    } catch (error) {
        console.error('✗ Failed to load Reporting Server:', error.message);
    }

    try {
        // Author Server
        const { AuthorMCPServer } = await import('./config-mcps/author-server/index.js');
        servers.push({
            name: 'author',
            path: '/author',
            serverClass: AuthorMCPServer,
            port: 3009
        });
        console.error('✓ Author Server loaded');
    } catch (error) {
        console.error('✗ Failed to load Author Server:', error.message);
    }

    try {
        // Database Admin Server
        const { DatabaseAdminMCPServer } = await import('./mcps/database-admin-server/index.js');
        servers.push({
            name: 'database-admin',
            path: '/database-admin',
            serverClass: DatabaseAdminMCPServer,
            port: 3010
        });
        console.error('✓ Database Admin Server loaded');
    } catch (error) {
        console.error('✗ Failed to load Database Admin Server:', error.message);
    }

    try {
        // NPE (Narrative Physics Engine) Server
        const { NPEConfigMCPServer } = await import('./config-mcps/npe-server/index.js');
        servers.push({
            name: 'npe',
            path: '/npe',
            serverClass: NPEConfigMCPServer,
            port: 3011
        });
        console.error('✓ NPE Server loaded');
    } catch (error) {
        console.error('✗ Failed to load NPE Server:', error.message);
    }

    try {
        // Workflow Manager Server
        const { WorkflowManagerMCPServer } = await import('./mcps/workflow-manager-server/index.js');
        servers.push({
            name: 'workflow-manager',
            path: '/workflow-manager',
            serverClass: WorkflowManagerMCPServer,
            port: 3012
        });
        console.error('✓ Workflow Manager Server loaded');
    } catch (error) {
        console.error('✗ Failed to load Workflow Manager Server:', error.message);
    }

    try {
        // Outline Server (phase aggregator)
        const { OutlinePhaseMCPServer } = await import('./config-mcps/outline-server/index.js');
        servers.push({
            name: 'outline',
            path: '/outline',
            serverClass: OutlinePhaseMCPServer,
            port: 3013
        });
        console.error('✓ Outline Server loaded');
    } catch (error) {
        console.error('✗ Failed to load Outline Server:', error.message);
    }

    try {
        // Kanban Server (S11 kanban board plugin, GH issue #58)
        const { KanbanMCPServer } = await import('./mcps/kanban-server/index.js');
        servers.push({
            name: 'kanban',
            path: '/kanban',
            serverClass: KanbanMCPServer,
            port: 3015
        });
        console.error('✓ Kanban Server loaded');
    } catch (error) {
        console.error('✗ Failed to load Kanban Server:', error.message);
    }

    try {
        // Biz Server (S15 broadquill business tracker, bead mws-s0l)
        const { BizMCPServer } = await import('./mcps/biz-server/index.js');
        servers.push({
            name: 'biz',
            path: '/biz',
            serverClass: BizMCPServer,
            port: 3014
        });
        console.error('✓ Biz Server loaded');
    } catch (error) {
        console.error('✗ Failed to load Biz Server:', error.message);
    }

    try {
        // Story Analysis Server (phase-based wrapper, bead mws-1783883496278-4-e2749385)
        const { StoryAnalysisMCPServer } = await import('./config-mcps/story-analysis-server/index.js');
        servers.push({
            name: 'story-analysis',
            path: '/story-analysis',
            serverClass: StoryAnalysisMCPServer,
            port: 3016
        });
        console.error('✓ Story Analysis Server loaded');
    } catch (error) {
        console.error('✗ Failed to load Story Analysis Server:', error.message);
    }

    console.error(`\n✅ Successfully loaded ${servers.length}/16 servers\n`);
    return servers;
}

// Create HTTP/SSE server for a single MCP server on dedicated port
function createServerEndpoint(serverConfig) {
    const { name, port, serverClass } = serverConfig;
    const app = express();

    // Middleware
    app.use(cors({
        origin: '*',
        credentials: true
    }));

    app.use((req, res, next) => {
        res.setHeader('Cache-Control', 'no-cache');
        res.setHeader('X-Accel-Buffering', 'no');
        next();
    });

    // Streamable HTTP endpoint (stateless, survives container restarts -- bead mws-10c).
    // Claude Code user-scope entries point here instead of `docker exec ... stdio-adapter.js`.
    app.post('/mcp', express.json({ limit: '10mb' }), async (req, res) => {
        const mcpServer = await getServerInstance(serverClass, name);
        await handleStreamableHttpPost(mcpServer, req, res);
    });
    app.get('/mcp', methodNotAllowed);
    app.delete('/mcp', methodNotAllowed);

    // Root SSE endpoint - GET creates SSE stream, POST handles messages
    app.get('/', async (req, res) => {
        const sessionId = randomUUID();
        console.error(`[${name}] New SSE connection - Session: ${sessionId}`);

        try {
            // Get singleton instance of the MCP server
            const mcpServer = await getServerInstance(serverClass, name);

            // Create SSE transport with session endpoint
            const transport = new SSEServerTransport(`/${sessionId}`, res);

            // Store in active transports map
            activeTransports.set(sessionId, { transport, mcpServer, name });

            // Connect the MCP server to the transport
            await mcpServer.server.connect(transport);

            console.error(`[${name}] MCP server connected - Session: ${sessionId}`);

            // Handle client disconnect
            req.on('close', () => {
                console.error(`[${name}] SSE connection closed - Session: ${sessionId}`);
                activeTransports.delete(sessionId);
            });

        } catch (error) {
            console.error(`[${name}] Error setting up SSE connection:`, error);
            if (!res.headersSent) {
                res.status(500).json({ error: 'Failed to initialize MCP server' });
            }
        }
    });

    // POST endpoint for SSE message handling - matches the session-specific path
    // The SSEServerTransport creates POST endpoint at /<sessionId>
    app.post('/:sessionId', express.json(), async (req, res) => {
        const sessionId = req.params.sessionId;

        console.error(`[${name}] Received POST request for session: ${sessionId}`);

        try {
            const session = activeTransports.get(sessionId);
            if (!session) {
                console.error(`[${name}] No active session found for: ${sessionId}`);
                return res.status(404).json({
                    error: 'Session not found',
                    message: `No active session with id: ${sessionId}`
                });
            }

            // Let the transport handle the incoming message
            await session.transport.handlePostMessage(req, res, req.body);

        } catch (error) {
            console.error(`[${name}] Error handling POST:`, error);
            if (!res.headersSent) {
                res.status(500).json({ error: error.message });
            }
        }
    });

    // Health check endpoint
    app.get('/health', async (req, res) => {
        try {
            const mcpServer = await getServerInstance(serverClass, name);
            const health = await mcpServer.db.healthCheck();
            res.json({
                server: name,
                status: 'healthy',
                database: health,
                activeSessions: Array.from(activeTransports.entries())
                    .filter(([_, session]) => session.name === name)
                    .length,
                timestamp: new Date().toISOString()
            });
        } catch (error) {
            res.status(500).json({
                server: name,
                status: 'unhealthy',
                error: error.message,
                timestamp: new Date().toISOString()
            });
        }
    });

    // Info endpoint - lists available tools
    app.get('/info', async (req, res) => {
        try {
            const mcpServer = await getServerInstance(serverClass, name);
            res.json({
                server: name,
                port: port,
                version: mcpServer.serverVersion,
                tools: mcpServer.tools.map(tool => ({
                    name: tool.name,
                    description: tool.description
                })),
                endpoints: {
                    sse: `http://localhost:${port}/`,
                    mcp: `http://localhost:${port}/mcp`,
                    health: `http://localhost:${port}/health`,
                    info: `http://localhost:${port}/info`,
                    tools: `http://localhost:${port}/tools`,
                    api: `http://localhost:${port}/api/tool-call`
                }
            });
        } catch (error) {
            res.status(500).json({
                error: 'Failed to get server info',
                message: error.message
            });
        }
    });

    // Tools endpoint for Typing Mind and generic HTTP clients
    app.get('/tools', async (req, res) => {
        try {
            const mcpServer = await getServerInstance(serverClass, name);
            res.json({
                tools: mcpServer.tools
            });
        } catch (error) {
            res.status(500).json({
                error: 'Failed to get tools',
                message: error.message
            });
        }
    });

    // Direct API endpoint for tool calls (without SSE session)
    // This endpoint is designed for simple HTTP clients like Electron apps
    app.post('/api/tool-call', express.json({ limit: '10mb' }), async (req, res) => {
        console.error(`[${name}] Direct API tool call request`);

        try {
            const { jsonrpc, method, params, id } = req.body;

            // Validate JSON-RPC 2.0 request
            if (jsonrpc !== '2.0') {
                return res.status(400).json({
                    jsonrpc: '2.0',
                    error: {
                        code: -32600,
                        message: 'Invalid Request: jsonrpc must be "2.0"'
                    },
                    id: id || null
                });
            }

            if (method !== 'tools/call') {
                return res.status(400).json({
                    jsonrpc: '2.0',
                    error: {
                        code: -32601,
                        message: 'Method not found: only "tools/call" is supported'
                    },
                    id: id || null
                });
            }

            if (!params || !params.name) {
                return res.status(400).json({
                    jsonrpc: '2.0',
                    error: {
                        code: -32602,
                        message: 'Invalid params: "name" is required'
                    },
                    id: id || null
                });
            }

            // Get singleton MCP server instance
            const mcpServer = await getServerInstance(serverClass, name);

            // Find the requested tool (for validation)
            const tool = mcpServer.tools.find(t => t.name === params.name);
            if (!tool) {
                return res.status(404).json({
                    jsonrpc: '2.0',
                    error: {
                        code: -32601,
                        message: `Tool not found: ${params.name}`
                    },
                    id: id || null
                });
            }

            console.error(`[${name}] Executing tool: ${params.name}`);

            // Get the tool handler from the server instance
            const handler = mcpServer.getToolHandler(params.name);
            if (!handler) {
                return res.status(500).json({
                    jsonrpc: '2.0',
                    error: {
                        code: -32603,
                        message: `Handler not found for tool: ${params.name}`
                    },
                    id: id || null
                });
            }

            // Execute the tool with the handler
            const args = params.arguments || {};
            const result = await handler(args);

            // Return MCP-style response
            res.json({
                jsonrpc: '2.0',
                result: {
                    content: [
                        {
                            type: 'text',
                            text: JSON.stringify(result)
                        }
                    ]
                },
                id: id || null
            });

            console.error(`[${name}] Tool ${params.name} completed successfully`);

        } catch (error) {
            console.error(`[${name}] Error executing tool:`, error);
            // Argument validation failures (e.g. a string longer than its column)
            // are the caller's mistake: report them as JSON-RPC "Invalid params"
            // with the field-level message, not as a bare 500.
            if (error.name === 'FieldValidationError') {
                return res.status(400).json({
                    jsonrpc: '2.0',
                    error: {
                        code: error.code,
                        message: error.message,
                        data: error.violations
                    },
                    id: req.body?.id || null
                });
            }
            res.status(500).json({
                jsonrpc: '2.0',
                error: {
                    code: -32603,
                    message: 'Internal error',
                    data: error.message
                },
                id: req.body.id || null
            });
        }
    });

    return app;
}

// Display formatted startup table
function displayStartupTable(servers) {
    const width = 80;
    console.error('═'.repeat(width));
    console.error('  MCP Writing System - Multi-Port HTTP/SSE Server');
    console.error('═'.repeat(width));
    console.error('  Architecture: Each server runs on dedicated port with SSE transport');
    console.error('  Session Management: activeTransports Map tracks all connections');
    console.error('═'.repeat(width));
    console.error('\n  📡 Active Servers:\n');

    // Table header
    console.error('  ┌─────────────────────┬──────┬──────────────────────────────────────────┐');
    console.error('  │ Server              │ Port │ SSE Endpoint                             │');
    console.error('  ├─────────────────────┼──────┼──────────────────────────────────────────┤');

    // Table rows
    servers.forEach(server => {
        const nameCol = `  │ ${server.name.padEnd(19)}`;
        const portCol = ` │ ${server.port.toString().padEnd(4)}`;
        const endpointCol = ` │ http://localhost:${server.port}/`.padEnd(43) + '│';
        console.error(nameCol + portCol + endpointCol);
    });

    console.error('  └─────────────────────┴──────┴──────────────────────────────────────────┘\n');

    // Additional endpoints
    console.error('  📋 Additional Endpoints (append to any server URL):\n');
    console.error('     • /health   - Database status and active sessions');
    console.error('     • /info     - Server details and available tools\n');

    console.error('═'.repeat(width));
    console.error('  🚀 All servers ready for TypingMind connections!');
    console.error('═'.repeat(width));
    console.error('');
}

// Main server setup
async function startServer() {
    // Load all servers
    const servers = await loadServers();

    if (servers.length === 0) {
        console.error('❌ ERROR: No servers could be loaded!');
        process.exit(1);
    }

    // Create and start Express app for each server on its dedicated port
    const httpServerInstances = [];

    for (const serverConfig of servers) {
        const app = createServerEndpoint(serverConfig);

        try {
            const serverInstance = app.listen(serverConfig.port, () => {
                // Silently start - table will show all at once
            });

            httpServerInstances.push({
                ...serverConfig,
                instance: serverInstance
            });
        } catch (error) {
            console.error(`❌ Failed to start ${serverConfig.name} on port ${serverConfig.port}:`, error.message);
        }
    }

    // Display formatted table after all servers started
    displayStartupTable(servers);

    // Graceful shutdown handler
    const shutdown = async () => {
        console.error('\n\n🛑 Shutting down Multi-Port HTTP/SSE server...\n');

        // Close all active transports
        console.error(`   Closing ${activeTransports.size} active session(s)...`);
        activeTransports.clear();

        // Close the shared database pool (only once, not per MCP server instance)
        if (serverInstances.size > 0) {
            try {
                // Get any MCP server instance to access the shared db
                const anyInstance = serverInstances.values().next().value;
                if (anyInstance && anyInstance.db) {
                    await anyInstance.db.close();
                    console.error(`   ✓ Shared database pool closed`);
                }
            } catch (error) {
                console.error(`   ✗ Error closing shared database pool:`, error.message);
            }
        }

        // Clear MCP server instance cache
        console.error(`   Clearing ${serverInstances.size} MCP server instance(s)...`);
        serverInstances.clear();

        // Close all HTTP server instances
        let shutdownCount = 0;
        httpServerInstances.forEach(({ name, instance }) => {
            instance.close(() => {
                shutdownCount++;
                console.error(`   ✓ ${name} HTTP server closed`);

                if (shutdownCount === httpServerInstances.length) {
                    console.error('\n✅ All servers shut down gracefully\n');
                    process.exit(0);
                }
            });
        });

        // Force exit after 5 seconds if graceful shutdown fails
        setTimeout(() => {
            console.error('⚠️  Forcing shutdown after timeout');
            process.exit(1);
        }, 5000);
    };

    // Register shutdown handlers
    process.on('SIGINT', shutdown);
    process.on('SIGTERM', shutdown);
}

// Start the server
startServer().catch(error => {
    console.error('💥 Fatal error starting server:', error);
    process.exit(1);
});
