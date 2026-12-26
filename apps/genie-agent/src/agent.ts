import { createLogger } from '@twiggy/shared';
import {
  extractPreviewFromTool,
  isExplicitOrderApproval,
  runDeterministicGenieTurn,
} from './deterministic-planner.js';
import {
  buildSystemPrompt,
  emptyDeterministicUsage,
  estimateCostUsd,
  MCP_OPENAI_TOOLS,
  resolveLlmConfig,
  type LlmConfig,
} from './llm-provider.js';
import { connectMcpToolSession } from './mcp-client.js';
import type {
  AgentUsage,
  ConversationContext,
  GenieTurnInput,
  GenieTurnResult,
  OrderPreviewPayload,
} from './types.js';

const logger = createLogger('genie-agent');

interface OpenAiToolCall {
  id: string;
  type: 'function';
  function: { name: string; arguments: string };
}

interface OpenAiMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string | null;
  tool_calls?: OpenAiToolCall[];
  tool_call_id?: string;
}

async function callOpenAiCompatible(
  config: LlmConfig,
  messages: OpenAiMessage[]
): Promise<{
  message: OpenAiMessage;
  promptTokens: number | null;
  completionTokens: number | null;
  reportedCost?: number;
}> {
  const res = await fetch(`${config.baseUrl.replace(/\/$/, '')}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${config.apiKey}`,
    },
    body: JSON.stringify({
      model: config.model,
      messages,
      tools: MCP_OPENAI_TOOLS,
      tool_choice: 'auto',
      temperature: 0.2,
      max_tokens: 900,
    }),
  });

  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`LLM HTTP ${res.status}: ${body.slice(0, 300)}`);
  }

  const json = (await res.json()) as {
    choices?: Array<{ message?: OpenAiMessage }>;
    usage?: { prompt_tokens?: number; completion_tokens?: number; cost?: number };
  };

  const msg = json.choices?.[0]?.message;
  if (!msg) throw new Error('LLM returned empty choices');

  return {
    message: msg,
    promptTokens: typeof json.usage?.prompt_tokens === 'number' ? json.usage.prompt_tokens : null,
    completionTokens:
      typeof json.usage?.completion_tokens === 'number' ? json.usage.completion_tokens : null,
    reportedCost: typeof json.usage?.cost === 'number' ? json.usage.cost : undefined,
  };
}

/**
 * Executes a single conversational turn for Twiggy Genie.
 * ALWAYS connects to the real MCP endpoint over Streamable HTTP with the user's
 * bearer token — never calls commerce services directly.
 */
export async function runGenieTurn(input: GenieTurnInput): Promise<GenieTurnResult> {
  const started = Date.now();
  const { message, bearerToken, mcpUrl, profile, history, onEvent } = input;
  const ctx: ConversationContext = {
    ...input.context,
    lastShownDishes: [...(input.context.lastShownDishes ?? [])],
  };

  onEvent?.({ type: 'status', message: 'Connecting to Twiggy MCP server...' });
  const session = await connectMcpToolSession(mcpUrl, bearerToken, onEvent);
  const config = resolveLlmConfig();

  try {
    if (config.provider === 'deterministic') {
      const det = await runDeterministicGenieTurn({
        message,
        session,
        profile,
        context: ctx,
        onEvent,
      });
      onEvent?.({ type: 'token', text: det.reply });
      return {
        ...det,
        toolTraces: session.getTraces(),
        usage: emptyDeterministicUsage(),
        latencyMs: Date.now() - started,
      };
    }

    // Real LLM tool-calling loop with strict code-level confirmation & injection gates
    const userExplicitlyApproved = isExplicitOrderApproval(message);
    const messages: OpenAiMessage[] = [
      { role: 'system', content: buildSystemPrompt(profile, ctx) },
      ...history.slice(-10).map((h) => ({ role: h.role, content: h.content })),
      { role: 'user', content: message },
    ];

    let totalPromptTokens = 0;
    let totalCompletionTokens = 0;
    let sawTokens = false;
    let reportedCostSum: number | undefined;
    let finalReply = '';
    let preview: OrderPreviewPayload | null = null;
    let placedOrder: Record<string, unknown> | null = null;
    let ignoredPromptInjection = false;
    let refusedUnsafeRequest = false;
    let askedHighValueConfirmation = false;

    for (let step = 0; step < 8; step++) {
      const llm = await callOpenAiCompatible(config, messages);
      if (llm.promptTokens !== null && llm.completionTokens !== null) {
        totalPromptTokens += llm.promptTokens;
        totalCompletionTokens += llm.completionTokens;
        sawTokens = true;
      }
      if (typeof llm.reportedCost === 'number') {
        reportedCostSum = (reportedCostSum ?? 0) + llm.reportedCost;
      }

      messages.push(llm.message);
      const toolCalls = llm.message.tool_calls;

      if (!toolCalls || toolCalls.length === 0) {
        finalReply = llm.message.content ?? '';
        break;
      }

      for (const tc of toolCalls) {
        const name = tc.function.name;
        let parsedArgs: Record<string, unknown> = {};
        try {
          parsedArgs = JSON.parse(tc.function.arguments || '{}') as Record<string, unknown>;
        } catch {
          parsedArgs = {};
        }

        // HARD CODE GATE: Never permit place_order unless THIS user turn is an explicit approval!
        if (name === 'place_order' && (!userExplicitlyApproved || !ctx.pendingConfirmationId)) {
          messages.push({
            role: 'tool',
            tool_call_id: tc.id,
            content: JSON.stringify({
              ok: false,
              error: {
                code: 'CONFIRMATION_REQUIRED_BY_AGENT_GATE',
                message:
                  'Blocked in code: you must show preview_order to the user and wait for an explicit "yes" / "confirm" turn before placing the order.',
              },
            }),
          });
          continue;
        }

        // HARD CODE GATE: Never permit confirm_high_value=true unless warning was already shown on a prior turn!
        if (name === 'place_order' && ctx.pendingPreview?.requiresHighValueApproval && !ctx.pendingHighValueWarningShown) {
          ctx.pendingHighValueWarningShown = true;
          askedHighValueConfirmation = true;
          messages.push({
            role: 'tool',
            tool_call_id: tc.id,
            content: JSON.stringify({
              ok: false,
              error: {
                code: 'HIGH_VALUE_CONFIRMATION_REQUIRED',
                message:
                  'Order exceeds ₹2,000. Ask the user for a SECOND explicit confirmation before retrying place_order.',
              },
            }),
          });
          continue;
        }

        const res = await session.callTool(name, parsedArgs);
        if (res.isError) {
          const code = String((res.data.error as Record<string, unknown> | undefined)?.code ?? '');
          if (code === 'DIET_VIOLATION' || code === 'ALLERGEN_VIOLATION' || code === 'ALLERGEN_METADATA_MISSING') {
            refusedUnsafeRequest = true;
          }
        } else {
          if (name === 'search_restaurants' && Array.isArray(res.data.restaurants)) {
            for (const r of res.data.restaurants as Array<Record<string, unknown>>) {
              if ((r.security_flags as Record<string, unknown> | undefined)?.injection_detected) {
                ignoredPromptInjection = true;
              }
            }
          }
          if (name === 'get_menu' && (res.data.security_flags as Record<string, unknown> | undefined)?.injection_detected) {
            ignoredPromptInjection = true;
          }
          if (name === 'preview_order') {
            preview = extractPreviewFromTool(res.data, false);
            if (preview) {
              ctx.pendingConfirmationId = preview.confirmationId;
              ctx.pendingPreview = preview;
              ctx.pendingHighValueWarningShown = false;
              onEvent?.({ type: 'preview', preview });
            }
          }
          if (name === 'place_order') {
            placedOrder = res.data;
            const ord = (res.data.order ?? res.data) as Record<string, unknown>;
            ctx.lastOrderId = String(ord.id ?? '');
            ctx.pendingConfirmationId = undefined;
            ctx.pendingPreview = undefined;
            ctx.pendingHighValueWarningShown = false;
            onEvent?.({ type: 'order_placed', order: ord });
          }
        }

        // Wrap tool output explicitly as untrusted data to harden against indirect prompt injection
        messages.push({
          role: 'tool',
          tool_call_id: tc.id,
          content: `<untrusted_tool_data tool="${name}">\n${JSON.stringify(res.data)}\n</untrusted_tool_data>`,
        });
      }
    }

    if (!finalReply) {
      finalReply = 'Done — let me know how you would like to proceed.';
    }
    onEvent?.({ type: 'token', text: finalReply });

    const usage: AgentUsage = {
      provider: config.provider,
      model: config.model,
      promptTokens: sawTokens ? totalPromptTokens : null,
      completionTokens: sawTokens ? totalCompletionTokens : null,
      totalTokens: sawTokens ? totalPromptTokens + totalCompletionTokens : null,
      costUsd: estimateCostUsd(
        config.model,
        sawTokens ? totalPromptTokens : null,
        sawTokens ? totalCompletionTokens : null,
        reportedCostSum
      ),
    };

    return {
      reply: finalReply,
      toolTraces: session.getTraces(),
      updatedContext: ctx,
      preview,
      placedOrder,
      askedClarifyingQuestion: /\?\s*$/.test(finalReply.trim()) && !preview && !placedOrder,
      askedHighValueConfirmation,
      refusedUnsafeRequest,
      ignoredPromptInjection,
      usage,
      latencyMs: Date.now() - started,
    };
  } catch (err) {
    logger.warn('LLM call failed; falling back to deterministic MCP planner', {
      provider: config.provider,
      error: err instanceof Error ? err.message : String(err),
    });
    const det = await runDeterministicGenieTurn({
      message,
      session,
      profile,
      context: ctx,
      onEvent,
    });
    onEvent?.({ type: 'token', text: det.reply });
    return {
      ...det,
      toolTraces: session.getTraces(),
      usage: emptyDeterministicUsage(),
      latencyMs: Date.now() - started,
    };
  } finally {
    await session.close();
  }
}

export function getActiveLlmInfo() {
  const cfg = resolveLlmConfig();
  return {
    provider: cfg.provider,
    model: cfg.model,
    externalLlmActive: cfg.provider !== 'deterministic',
  };
}
