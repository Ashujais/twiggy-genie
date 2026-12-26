'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  Bell,
  Bot,
  Clock,
  Mic,
  MicOff,
  Minus,
  Plus,
  PlusCircle,
  Send,
  ShoppingBag,
  Sparkles,
  Trash2,
  User,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { apiFetch, API_BASE, getStoredToken, streamGenieChat } from '@/lib/api';
import type { CartState, ChatMessage, OrderPreviewPayload, ToolTrace } from '@/lib/types';
import { AppShell } from '@/components/AppShell';
import { useAuth } from '@/components/AuthProvider';
import { ToolTracePanel } from '@/components/ToolTracePanel';
import { OrderPreviewCard } from '@/components/OrderPreviewCard';
import { VegIndicator } from '@/components/DietBadge';

interface ConversationRow {
  id: string;
  title: string;
  updatedAt: string;
}

function renderSimpleMarkdown(text: string) {
  return text.split('\n').map((line, i) => {
    const html = line
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/`([^`]+)`/g, '<code class="font-mono text-[12px] bg-cream-200 px-1 py-0.5 rounded">$1</code>')
      .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
      .replace(/(^|\s)_([^_\n]+)_(?=\s|$|[.,!?;:])/g, '$1<em>$2</em>');
    return (
      <p
        key={i}
        className={line.trim() === '' ? 'h-2' : 'leading-relaxed'}
        dangerouslySetInnerHTML={{ __html: html }}
      />
    );
  });
}

export default function ChatPage() {
  const { user } = useAuth();
  const [conversations, setConversations] = useState<ConversationRow[]>([]);
  const [activeConvId, setActiveConvId] = useState<string | undefined>(undefined);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [statusNote, setStatusNote] = useState<string | null>(null);
  const [cart, setCart] = useState<CartState | null>(null);
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [liveToast, setLiveToast] = useState<string | null>(null);
  const [ttsEnabled, setTtsEnabled] = useState(false);
  const [listening, setListening] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);

  const loadCart = useCallback(async () => {
    try {
      const data = await apiFetch<CartState>('/api/cart');
      setCart(data);
    } catch {
      // ignore
    }
  }, []);

  const loadConversations = useCallback(async () => {
    try {
      const data = await apiFetch<{ conversations: ConversationRow[] }>('/api/conversations');
      setConversations(data.conversations ?? []);
    } catch {
      // ignore
    }
  }, []);

  const loadSuggestions = useCallback(async () => {
    try {
      const data = await apiFetch<{ prompts: string[] }>('/api/suggestions');
      setSuggestions(data.prompts ?? []);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    if (!user) return;
    void loadCart();
    void loadConversations();
    void loadSuggestions();

    // Live order tracking SSE pushed straight into the chat view
    const token = getStoredToken();
    if (!token) return;
    const es = new EventSource(`${API_BASE}/api/events/orders?token=${encodeURIComponent(token)}`);
    es.addEventListener('order_status', (e) => {
      try {
        const ev = JSON.parse((e as MessageEvent).data) as {
          orderId: string;
          toStatus: string;
          note: string;
        };
        const text = `Live update for **${ev.orderId}**: status is now **${ev.toStatus}** — ${ev.note}`;
        setLiveToast(`${ev.orderId}: ${ev.toStatus}`);
        setMessages((prev) => [
          ...prev,
          {
            id: `sys_${Date.now()}`,
            role: 'system',
            content: text,
            createdAt: new Date().toISOString(),
          },
        ]);
        setTimeout(() => setLiveToast(null), 6000);
      } catch {
        // ignore
      }
    });
    return () => es.close();
  }, [user, loadCart, loadConversations, loadSuggestions]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, sending, statusNote]);

  const openConversation = async (id: string) => {
    setActiveConvId(id);
    const data = await apiFetch<{
      messages: Array<{
        id: string;
        role: 'user' | 'assistant' | 'system';
        content: string;
        toolTraces?: ToolTrace[];
        metadata?: { preview?: OrderPreviewPayload | null; latencyMs?: number; usage?: ChatMessage['usage'] };
        createdAt: string;
      }>;
    }>(`/api/conversations/${id}`);
    setMessages(
      (data.messages ?? []).map((m) => ({
        id: m.id,
        role: m.role,
        content: m.content,
        toolTraces: m.toolTraces ?? [],
        preview: m.metadata?.preview ?? null,
        latencyMs: m.metadata?.latencyMs,
        usage: m.metadata?.usage,
        createdAt: m.createdAt,
      }))
    );
  };

  const startNewChat = () => {
    setActiveConvId(undefined);
    setMessages([]);
  };

  const speak = (text: string) => {
    if (!ttsEnabled || typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    const clean = text.replace(/[*_`#]/g, '').slice(0, 320);
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(clean);
    u.lang = 'en-IN';
    window.speechSynthesis.speak(u);
  };

  const sendMessage = async (rawText: string) => {
    const text = rawText.trim();
    if (!text || sending) return;
    setInput('');
    setSending(true);
    setStatusNote('Connecting to Twiggy MCP server…');

    const userMsg: ChatMessage = {
      id: `u_${Date.now()}`,
      role: 'user',
      content: text,
      createdAt: new Date().toISOString(),
    };
    const tempAssistantId = `a_${Date.now()}`;
    const placeholder: ChatMessage = {
      id: tempAssistantId,
      role: 'assistant',
      content: '',
      toolTraces: [],
      createdAt: new Date().toISOString(),
    };

    setMessages((prev) => [...prev, userMsg, placeholder]);

    try {
      await streamGenieChat(
        { conversationId: activeConvId, message: text },
        {
          onMeta: ({ conversationId }) => setActiveConvId(conversationId),
          onStatus: (msg) => setStatusNote(msg),
          onToolStart: (ev) => setStatusNote(`Calling MCP tool: ${ev.toolName}…`),
          onToolEnd: ({ trace }) => {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === tempAssistantId
                  ? { ...m, toolTraces: [...(m.toolTraces ?? []), trace as unknown as ToolTrace] }
                  : m
              )
            );
          },
          onToken: (tok) => {
            setMessages((prev) =>
              prev.map((m) => (m.id === tempAssistantId ? { ...m, content: tok } : m))
            );
          },
          onPreview: (prevPayload) => {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === tempAssistantId
                  ? { ...m, preview: prevPayload as unknown as OrderPreviewPayload }
                  : m
              )
            );
          },
          onCartUpdated: () => {
            void loadCart();
          },
          onOrderPlaced: () => {
            void loadCart();
            void loadSuggestions();
          },
          onDone: (payload) => {
            const reply = String(payload.reply ?? '');
            setMessages((prev) =>
              prev.map((m) =>
                m.id === tempAssistantId
                  ? {
                      ...m,
                      content: reply,
                      preview: (payload.preview as OrderPreviewPayload | null) ?? null,
                      placedOrder: (payload.placedOrder as Record<string, unknown> | null) ?? null,
                      latencyMs: Number(payload.latencyMs ?? 0),
                      usage: payload.usage as ChatMessage['usage'],
                    }
                  : m
              )
            );
            speak(reply);
            void loadCart();
            void loadConversations();
          },
        }
      );
    } catch (err) {
      setMessages((prev) =>
        prev.map((m) =>
          m.id === tempAssistantId
            ? {
                ...m,
                content: `Sorry, something went wrong: ${err instanceof Error ? err.message : 'Unable to reach Genie.'}`,
              }
            : m
        )
      );
    } finally {
      setSending(false);
      setStatusNote(null);
    }
  };

  const toggleVoice = () => {
    if (typeof window === 'undefined') return;
    const SpeechRec =
      (window as unknown as { SpeechRecognition?: new () => unknown; webkitSpeechRecognition?: new () => unknown })
        .SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: new () => unknown }).webkitSpeechRecognition;
    if (!SpeechRec) {
      setLiveToast('Voice input requires Chrome/Edge Web Speech API.');
      setTimeout(() => setLiveToast(null), 4000);
      return;
    }
    if (listening) {
      setListening(false);
      return;
    }
    const rec = new (SpeechRec as new () => {
      lang: string;
      interimResults: boolean;
      onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
      onend: () => void;
      onerror: () => void;
      start: () => void;
    })();
    rec.lang = 'en-IN';
    rec.interimResults = false;
    rec.onresult = (e) => {
      const transcript = e.results?.[0]?.[0]?.transcript ?? '';
      if (transcript) {
        setInput(transcript);
      }
    };
    rec.onend = () => setListening(false);
    rec.onerror = () => setListening(false);
    setListening(true);
    rec.start();
  };

  const updateCartQty = async (dishId: string, nextQty: number) => {
    if (nextQty <= 0) {
      await apiFetch(`/api/cart/items/${dishId}`, { method: 'DELETE' });
    } else {
      await apiFetch(`/api/cart/items/${dishId}`, {
        method: 'PATCH',
        body: JSON.stringify({ quantity: nextQty }),
      });
    }
    await loadCart();
  };

  const clearCart = async () => {
    await apiFetch('/api/cart', { method: 'DELETE' });
    await loadCart();
  };

  const sidebarExtra = (
    <div className="space-y-2">
      <button
        onClick={startNewChat}
        className="w-full flex items-center justify-center gap-2 rounded-xl border border-dashed border-cream-300 hover:border-saffron-500 hover:text-saffron-700 bg-white/70 py-2 text-xs font-bold transition"
      >
        <PlusCircle className="h-3.5 w-3.5" />
        New conversation
      </button>
      <p className="text-[10px] font-bold uppercase tracking-wider text-ink-400 px-2 pt-1">
        Recent chats
      </p>
      {conversations.length === 0 ? (
        <p className="text-xs text-ink-400 px-2">No conversations yet.</p>
      ) : (
        <div className="space-y-1">
          {conversations.slice(0, 12).map((c) => (
            <button
              key={c.id}
              onClick={() => void openConversation(c.id)}
              className={`w-full text-left px-2.5 py-2 rounded-lg text-xs font-medium truncate transition ${
                activeConvId === c.id
                  ? 'bg-saffron-50 text-saffron-800 border border-saffron-200'
                  : 'text-ink-700 hover:bg-cream-200/70'
              }`}
            >
              {c.title}
            </button>
          ))}
        </div>
      )}
    </div>
  );

  return (
    <AppShell sidebarExtra={sidebarExtra}>
      <div className="flex-1 flex flex-col lg:flex-row h-[calc(100vh-56px)] md:h-screen overflow-hidden">
        {/* Chat Column */}
        <div className="flex-1 flex flex-col min-w-0">
          {/* Top Bar */}
          <div className="h-14 px-5 border-b border-cream-300 bg-cream-50/90 flex items-center justify-between shrink-0">
            <div className="flex items-center gap-2">
              <div className="h-2.5 w-2.5 rounded-full bg-herb-500 animate-pulse" />
              <span className="text-sm font-bold text-ink-900">Genie Assistant</span>
              <span className="hidden sm:inline font-mono text-[10px] bg-cream-200 text-ink-600 px-2 py-0.5 rounded-full">
                via /mcp Streamable HTTP
              </span>
            </div>
            <div className="flex items-center gap-2">
              {liveToast && (
                <div className="inline-flex items-center gap-1.5 rounded-full bg-herb-50 border border-herb-500/30 px-3 py-1 text-xs font-semibold text-herb-700">
                  <Bell className="h-3 w-3" />
                  {liveToast}
                </div>
              )}
              <button
                type="button"
                onClick={() => setTtsEnabled((v) => !v)}
                title={ttsEnabled ? 'Mute voice replies' : 'Read replies aloud'}
                className={`p-2 rounded-lg border text-xs transition ${
                  ttsEnabled
                    ? 'bg-saffron-50 border-saffron-300 text-saffron-700'
                    : 'bg-white border-cream-300 text-ink-500 hover:text-ink-900'
                }`}
              >
                {ttsEnabled ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
              </button>
            </div>
          </div>

          {/* Messages */}
          <div className="flex-1 overflow-y-auto scrollbar-thin px-4 sm:px-6 py-6 space-y-5">
            {messages.length === 0 && (
              <div className="max-w-xl mx-auto text-center pt-6 pb-4 space-y-5">
                <div className="h-14 w-14 mx-auto rounded-2xl bg-gradient-to-br from-saffron-500 to-saffron-700 text-white flex items-center justify-center shadow-glow">
                  <Sparkles className="h-7 w-7" />
                </div>
                <div>
                  <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight">
                    What are we craving in{' '}
                    <span className="font-display italic text-saffron-600">{user?.profile.city}</span>?
                  </h1>
                  <p className="text-sm text-ink-500 mt-2">
                    Try natural English or Hinglish. I call the live Twiggy MCP tools, protect your{' '}
                    <strong>{user?.profile.diet}</strong> diet, and always ask before placing an order.
                  </p>
                </div>
                <div className="grid sm:grid-cols-2 gap-2.5 text-left">
                  {suggestions.map((s) => (
                    <button
                      key={s}
                      onClick={() => void sendMessage(s)}
                      className="rounded-2xl bg-white border border-cream-300 hover:border-saffron-400 p-3.5 text-xs font-semibold text-ink-800 shadow-sm transition text-left"
                    >
                      “{s}”
                    </button>
                  ))}
                </div>
              </div>
            )}

            {messages.map((m) => {
              if (m.role === 'system') {
                return (
                  <div
                    key={m.id}
                    className="max-w-xl mx-auto rounded-2xl bg-herb-50 border border-herb-500/30 px-4 py-2.5 text-xs text-herb-700 flex items-center gap-2"
                  >
                    <Bell className="h-4 w-4 shrink-0" />
                    <div>{renderSimpleMarkdown(m.content)}</div>
                  </div>
                );
              }

              const isUser = m.role === 'user';
              return (
                <div
                  key={m.id}
                  className={`flex gap-3 max-w-3xl mx-auto ${isUser ? 'justify-end' : 'justify-start'}`}
                >
                  {!isUser && (
                    <div className="h-8 w-8 rounded-xl bg-ink-900 text-white flex items-center justify-center shrink-0 mt-1">
                      <Bot className="h-4 w-4" />
                    </div>
                  )}
                  <div className={`min-w-0 max-w-[88%] ${isUser ? 'items-end' : 'items-start'} flex flex-col`}>
                    <div
                      className={`rounded-2xl px-4 py-3 text-sm shadow-sm ${
                        isUser
                          ? 'bg-ink-900 text-cream-50 rounded-br-md'
                          : 'bg-white border border-cream-300 text-ink-900 rounded-bl-md w-full'
                      }`}
                    >
                      {!isUser && m.toolTraces && m.toolTraces.length > 0 && (
                        <ToolTracePanel traces={m.toolTraces} />
                      )}

                      {m.content ? (
                        <div className="space-y-1">{renderSimpleMarkdown(m.content)}</div>
                      ) : (
                        <div className="flex items-center gap-2 text-xs text-ink-400">
                          <span className="h-2 w-2 rounded-full bg-saffron-500 animate-bounce" />
                          <span>{statusNote ?? 'Thinking…'}</span>
                        </div>
                      )}

                      {!isUser && m.preview && (
                        <OrderPreviewCard
                          preview={m.preview}
                          disabled={sending}
                          onConfirm={() => void sendMessage('yes, confirm')}
                          onCancel={() => void sendMessage('no, let me tweak it')}
                        />
                      )}
                    </div>

                    <div className="flex items-center gap-2 px-1 mt-1 text-[10px] text-ink-400">
                      <span>{new Date(m.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                      {m.latencyMs ? <span className="font-mono">{m.latencyMs}ms</span> : null}
                      {m.usage?.model ? <span className="font-mono">{m.usage.provider}</span> : null}
                    </div>
                  </div>
                  {isUser && (
                    <div className="h-8 w-8 rounded-xl bg-saffron-100 text-saffron-700 flex items-center justify-center shrink-0 mt-1">
                      <User className="h-4 w-4" />
                    </div>
                  )}
                </div>
              );
            })}
            <div ref={endRef} />
          </div>

          {/* Composer */}
          <div className="p-4 border-t border-cream-300 bg-cream-50/90 shrink-0">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void sendMessage(input);
              }}
              className="max-w-3xl mx-auto flex items-center gap-2 bg-white border border-cream-300 focus-within:border-saffron-500 focus-within:ring-2 focus-within:ring-saffron-100 rounded-2xl p-2 shadow-soft transition"
            >
              <button
                type="button"
                onClick={toggleVoice}
                title="Voice order input"
                className={`p-2.5 rounded-xl transition ${
                  listening
                    ? 'bg-rose-600 text-white animate-pulse'
                    : 'text-ink-500 hover:bg-cream-200 hover:text-ink-900'
                }`}
              >
                {listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
              </button>
              <input
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder="Ask Genie — e.g. 'spicy veg under ₹300 in 30 min' or 'make it two'"
                className="flex-1 bg-transparent text-sm outline-none px-1 py-1.5 text-ink-900 placeholder:text-ink-400"
              />
              <button
                type="submit"
                disabled={sending || !input.trim()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-saffron-600 hover:bg-saffron-700 disabled:opacity-40 text-white font-bold text-sm px-4 py-2.5 transition"
              >
                <Send className="h-4 w-4" />
                <span className="hidden sm:inline">Send</span>
              </button>
            </form>
          </div>
        </div>

        {/* Live Cart Panel */}
        <aside className="hidden lg:flex w-72 xl:w-80 shrink-0 flex-col border-l border-cream-300 bg-cream-50/95">
          <div className="h-14 px-5 border-b border-cream-300 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <ShoppingBag className="h-4 w-4 text-saffron-600" />
              <span className="text-sm font-bold">Live Cart</span>
              {cart && cart.item_count > 0 && (
                <span className="rounded-full bg-saffron-600 text-white text-[10px] font-bold px-2 py-0.5">
                  {cart.item_count}
                </span>
              )}
            </div>
            {cart && cart.items.length > 0 && (
              <button
                onClick={() => void clearCart()}
                className="text-xs font-semibold text-ink-400 hover:text-rose-600 flex items-center gap-1"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Clear
              </button>
            )}
          </div>

          <div className="flex-1 overflow-y-auto scrollbar-thin p-5">
            {!cart || cart.items.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center text-ink-400 space-y-2 py-12">
                <ShoppingBag className="h-10 w-10 stroke-[1.5]" />
                <p className="text-sm font-semibold text-ink-700">Your cart is empty</p>
                <p className="text-xs max-w-[200px]">
                  Ask Genie to find dishes or browse the restaurant catalogue — updates appear live here.
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                {cart.restaurant && (
                  <div className="rounded-xl bg-white border border-cream-300 p-3">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-ink-400">
                      Kitchen
                    </p>
                    <p className="text-sm font-bold text-ink-900">{cart.restaurant.name}</p>
                    <p className="text-xs text-ink-500">
                      {cart.restaurant.cuisine} · {cart.restaurant.city}
                    </p>
                    {cart.eta && (
                      <p className="text-xs font-semibold text-saffron-700 mt-1.5 inline-flex items-center gap-1">
                        <Clock className="h-3.5 w-3.5" />~{cart.eta.total_eta_minutes} min ({cart.eta.prep_minutes}m prep + {cart.eta.travel_minutes}m travel)
                      </p>
                    )}
                  </div>
                )}

                <div className="space-y-2.5">
                  {cart.items.map((item) => (
                    <div
                      key={item.dish_id}
                      className="rounded-xl bg-white border border-cream-300 p-3 flex items-start justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 mb-0.5">
                          <VegIndicator vegType={item.veg_type} />
                          <p className="text-xs font-bold text-ink-900 truncate">{item.name}</p>
                        </div>
                        <p className="text-[11px] text-ink-500">₹{item.unit_price} each</p>
                      </div>
                      <div className="flex flex-col items-end gap-1.5 shrink-0">
                        <div className="inline-flex items-center rounded-lg border border-cream-300 bg-cream-50">
                          <button
                            onClick={() => void updateCartQty(item.dish_id, item.quantity - 1)}
                            className="p-1 text-ink-600 hover:text-ink-900"
                          >
                            <Minus className="h-3 w-3" />
                          </button>
                          <span className="px-2 text-xs font-bold">{item.quantity}</span>
                          <button
                            onClick={() => void updateCartQty(item.dish_id, item.quantity + 1)}
                            className="p-1 text-ink-600 hover:text-ink-900"
                          >
                            <Plus className="h-3 w-3" />
                          </button>
                        </div>
                        <span className="text-xs font-bold text-ink-900">₹{item.line_total}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {cart && cart.items.length > 0 && (
            <div className="p-5 border-t border-cream-300 bg-white space-y-3">
              <div className="space-y-1 text-xs text-ink-500">
                <div className="flex justify-between">
                  <span>Subtotal</span>
                  <span>₹{cart.pricing.subtotal}</span>
                </div>
                <div className="flex justify-between">
                  <span>GST (5%)</span>
                  <span>₹{cart.pricing.taxes}</span>
                </div>
                <div className="flex justify-between">
                  <span>Delivery</span>
                  <span>{cart.pricing.delivery_fee === 0 ? 'FREE' : `₹${cart.pricing.delivery_fee}`}</span>
                </div>
                {cart.pricing.discount > 0 && (
                  <div className="flex justify-between text-herb-700 font-semibold">
                    <span>Discount</span>
                    <span>-₹{cart.pricing.discount}</span>
                  </div>
                )}
                <div className="flex justify-between text-base font-extrabold text-ink-900 pt-2 border-t border-cream-200">
                  <span>Total</span>
                  <span>₹{cart.pricing.total_amount}</span>
                </div>
              </div>
              <button
                type="button"
                disabled={sending}
                onClick={() => void sendMessage('preview order')}
                className="w-full rounded-xl bg-ink-900 hover:bg-saffron-600 text-white font-bold text-sm py-3 transition shadow-soft"
              >
                Preview &amp; Confirm in Chat
              </button>
              <Link
                href="/orders"
                className="block text-center text-xs font-semibold text-ink-500 hover:text-saffron-600"
              >
                View active &amp; past orders →
              </Link>
            </div>
          )}
        </aside>
      </div>
    </AppShell>
  );
}
