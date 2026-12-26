import { Router, type Request, type Response } from 'express';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { AppError, createLogger, ERROR_CODES } from '@twiggy/shared';
import { createTwiggyMcpServer } from './server.js';
import type { BearerAuthenticator, CommerceOperations } from './types.js';

const logger = createLogger('mcp-http');

export interface McpRouterOptions {
  ops: CommerceOperations;
  authenticateBearer: BearerAuthenticator;
}

/**
 * Express Router implementing the MCP Streamable HTTP endpoint (/mcp).
 * Uses stateless per-request server/transport instances so every request is
 * strictly isolated to the authenticated bearer-token user and fully compatible
 * with Claude Desktop, Cursor, MCP Inspector, and concurrent automated tests.
 */
export function createMcpExpressRouter(options: McpRouterOptions): Router {
  const router = Router();

  const authGuard = async (req: Request, res: Response) => {
    try {
      return await options.authenticateBearer(req.headers.authorization);
    } catch (err) {
      const statusCode = err instanceof AppError ? err.statusCode : 401;
      const code = err instanceof AppError ? err.code : ERROR_CODES.UNAUTHORIZED;
      const message =
        err instanceof AppError
          ? err.message
          : 'Valid Authorization: Bearer <token> header is required.';
      res.status(statusCode).json({
        jsonrpc: '2.0',
        error: { code: -32001, message: `${code}: ${message}` },
        id: null,
      });
      return null;
    }
  };

  router.post('/', async (req: Request, res: Response) => {
    const user = await authGuard(req, res);
    if (!user) return;

    const server = createTwiggyMcpServer(options.ops, user);
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });

    res.on('close', () => {
      transport.close().catch(() => {});
      server.close().catch(() => {});
    });

    try {
      await server.connect(transport);
      await transport.handleRequest(req, res, req.body);
    } catch (err) {
      logger.error('MCP Streamable HTTP request failed', {
        userId: user.id,
        error: err instanceof Error ? err.message : String(err),
      });
      if (!res.headersSent) {
        res.status(500).json({
          jsonrpc: '2.0',
          error: { code: -32603, message: 'Internal MCP server error' },
          id: null,
        });
      }
    }
  });

  // Stateless MCP server: still authenticate GET/DELETE and return 405 per Streamable HTTP spec.
  router.get('/', async (req: Request, res: Response) => {
    const user = await authGuard(req, res);
    if (!user) return;
    res.status(405).json({
      jsonrpc: '2.0',
      error: { code: -32000, message: 'Method not allowed: server runs in stateless Streamable HTTP mode.' },
      id: null,
    });
  });

  router.delete('/', async (req: Request, res: Response) => {
    const user = await authGuard(req, res);
    if (!user) return;
    res.status(405).json({
      jsonrpc: '2.0',
      error: { code: -32000, message: 'Method not allowed: no server-side session to terminate.' },
      id: null,
    });
  });

  return router;
}
