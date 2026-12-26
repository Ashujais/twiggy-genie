import crypto from 'node:crypto';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type { GenieStreamEvent, ToolTrace } from './types.js';

export interface McpToolSession {
  callTool(
    toolName: string,
    args: Record<string, unknown>
  ): Promise<{ data: Record<string, unknown>; isError: boolean; trace: ToolTrace }>;
  listToolNames(): Promise<string[]>;
  getTraces(): ToolTrace[];
  close(): Promise<void>;
}

/**
 * Connects Genie Agent to the real remote Twiggy MCP Server over Streamable HTTP
 * using the official @modelcontextprotocol/sdk client and the user's bearer token.
 * Guarantees zero bypass between Genie and external MCP clients.
 */
export async function connectMcpToolSession(
  mcpUrl: string,
  bearerToken: string,
  onEvent?: (event: GenieStreamEvent) => void
): Promise<McpToolSession> {
  const client = new Client({
    name: 'twiggy-genie-agent',
    version: '1.0.0',
  });

  const transport = new StreamableHTTPClientTransport(new URL(mcpUrl), {
    requestInit: {
      headers: {
        Authorization: `Bearer ${bearerToken}`,
      },
    },
  });

  await client.connect(transport);
  const traces: ToolTrace[] = [];

  return {
    async listToolNames() {
      const res = await client.listTools();
      return res.tools.map((t) => t.name);
    },

    async callTool(toolName: string, args: Record<string, unknown>) {
      const id = `tc_${crypto.randomBytes(6).toString('hex')}`;
      const started = Date.now();
      onEvent?.({ type: 'tool_start', toolName, args, id });

      const raw = await client.callTool({
        name: toolName,
        arguments: args,
      });

      const durationMs = Date.now() - started;
      const isError = Boolean(raw.isError);
      let data: Record<string, unknown> = {};

      if (raw.structuredContent && typeof raw.structuredContent === 'object') {
        data = raw.structuredContent as Record<string, unknown>;
      } else if (Array.isArray(raw.content)) {
        const textBlock = raw.content.find(
          (c): c is { type: 'text'; text: string } =>
            c && typeof c === 'object' && 'type' in c && c.type === 'text' && 'text' in c
        );
        if (textBlock) {
          try {
            data = JSON.parse(textBlock.text) as Record<string, unknown>;
          } catch {
            data = { text: textBlock.text };
          }
        }
      }

      const trace: ToolTrace = {
        id,
        toolName,
        args,
        result: data,
        isError,
        durationMs,
        timestamp: new Date().toISOString(),
      };
      traces.push(trace);
      onEvent?.({ type: 'tool_end', trace });

      if (!isError && (toolName === 'add_to_cart' || toolName === 'place_order')) {
        onEvent?.({ type: 'cart_updated' });
      }

      return { data, isError, trace };
    },

    getTraces() {
      return [...traces];
    },

    async close() {
      try {
        await client.close();
      } catch {
        // Ignore teardown noise
      }
    },
  };
}
