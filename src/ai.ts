// ARCH-8: the one AI layer. Every model call in the village goes through chat().
// It caps input and output, sets a timeout, checks the reply, and masks errors.

export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export type ChatError =
  | "too_long"
  | "slow_down"
  | "out_of_tokens"
  | "key_refused"
  | "provider_down"
  | "provider_error"
  | "timeout"
  | "unreachable"
  | "bad_reply";

export type ChatResult =
  | { ok: true; text: string; inputTokens: number; outputTokens: number }
  | { ok: false; error: ChatError; retryAfterMs?: number };

export interface ChatRequest {
  baseUrl: string;
  key: string;
  model: string;
  messages: ChatMessage[];
  maxTokens?: number;
}

export const LIMITS = {
  maxInputChars: 24_000,
  maxOutputTokens: 2_048,
  timeoutMs: 90_000,
} as const;

const USER_AGENT = "agentic-market-village/0.1";

type Fetcher = (input: string, init: RequestInit) => Promise<Response>;

function tokenCount(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? Math.floor(value) : 0;
}

// Some models put their private thinking in the reply. Villagers only say the rest.
export function spoken(content: string): string {
  const withoutClosed = content.replace(/<think>[\s\S]*?<\/think>/gi, "");
  const open = withoutClosed.search(/<think>/i);
  return (open === -1 ? withoutClosed : withoutClosed.slice(0, open)).trim();
}

function retryAfterMs(header: string | null, now: number): number | undefined {
  if (!header) return undefined;
  const seconds = Number(header);
  if (Number.isFinite(seconds) && seconds >= 0) return seconds * 1000;
  const date = Date.parse(header);
  return Number.isNaN(date) ? undefined : Math.max(0, date - now);
}

function refusal(response: Response): ChatResult {
  const status = response.status;
  if (status === 429) {
    return { ok: false, error: "slow_down", retryAfterMs: retryAfterMs(response.headers.get("retry-after"), Date.now()) };
  }
  if (status === 402) return { ok: false, error: "out_of_tokens" };
  if (status === 401 || status === 403) return { ok: false, error: "key_refused" };
  if (status >= 500) return { ok: false, error: "provider_down" };
  return { ok: false, error: "provider_error" };
}

export async function chat(request: ChatRequest, fetcher: Fetcher = fetch): Promise<ChatResult> {
  const size = request.messages.reduce((sum, m) => sum + m.content.length, 0);
  if (request.messages.length === 0 || size > LIMITS.maxInputChars) {
    return { ok: false, error: "too_long" };
  }
  const maxTokens = Math.min(Math.max(1, request.maxTokens ?? LIMITS.maxOutputTokens), LIMITS.maxOutputTokens);

  let response: Response;
  try {
    response = await fetcher(request.baseUrl + "/chat/completions", {
      method: "POST",
      headers: {
        authorization: "Bearer " + request.key,
        "content-type": "application/json",
        "user-agent": USER_AGENT,
      },
      body: JSON.stringify({ model: request.model, messages: request.messages, max_tokens: maxTokens }),
      signal: AbortSignal.timeout(LIMITS.timeoutMs),
    });
  } catch (error) {
    const name = error instanceof Error ? error.name : "";
    return { ok: false, error: name === "TimeoutError" || name === "AbortError" ? "timeout" : "unreachable" };
  }
  if (!response.ok) return refusal(response);

  let body: unknown;
  try {
    body = await response.json();
  } catch {
    return { ok: false, error: "bad_reply" };
  }
  const reply = body as { choices?: Array<{ message?: { content?: unknown } }>; usage?: Record<string, unknown> };
  const content = reply?.choices?.[0]?.message?.content;
  if (typeof content !== "string") return { ok: false, error: "bad_reply" };
  const text = spoken(content);
  if (text.length === 0) return { ok: false, error: "bad_reply" };
  return {
    ok: true,
    text,
    inputTokens: tokenCount(reply.usage?.prompt_tokens),
    outputTokens: tokenCount(reply.usage?.completion_tokens),
  };
}
