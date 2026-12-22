// STACK-4: the only module that reads provider keys.

export const PROVIDERS: Readonly<Record<string, readonly string[]>> = {
  dahl: ["DAHL_API_KEY"],
  cloudflare: ["CLOUDFLARE_API_TOKEN", "CLOUDFLARE_ACCOUNT_ID"],
  groq: ["GROQ_API_KEY"],
  gemini: ["GEMINI_API_KEY"],
  openrouter: ["OPENROUTER_API_KEY"],
  sambanova: ["SAMBANOVA_API_KEY"],
  nvidia: ["NVIDIA_API_KEY"],
  cohere: ["COHERE_API_KEY"],
};

type Bindings = Readonly<Record<string, unknown>>;

function filled(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

export function providersReady(env: Bindings): string[] {
  return Object.entries(PROVIDERS)
    .filter(([, names]) => names.every((name) => filled(env[name])))
    .map(([provider]) => provider);
}

export function mask(secret: string): string {
  return secret.length < 12 ? "****" : "****" + secret.slice(-4);
}

// OpenAI-compatible base addresses, one per provider we call.
export const PROVIDER_BASE_URLS: Readonly<Record<string, string>> = {
  dahl: "https://inference.dahl.global/v1",
};

// A brain is one model a villager can think with.
export interface Brain {
  id: string;
  provider: string;
  model: string;
  family: string;
}

export const BRAINS: readonly Brain[] = [
  { id: "minimax", provider: "dahl", model: "MiniMaxAI/MiniMax-M2.7", family: "MiniMax" },
  { id: "deepseek", provider: "dahl", model: "deepseek-ai/DeepSeek-V4-Flash-0731", family: "DeepSeek" },
  { id: "glm", provider: "dahl", model: "zai-org/GLM-5.3-Flash", family: "GLM" },
];

export function providerKey(env: Bindings, provider: string): string | null {
  const names = PROVIDERS[provider];
  if (!names || names.length !== 1) return null;
  const value = env[names[0]];
  return filled(value) ? value.trim() : null;
}

export function brainsReady(env: Bindings): Brain[] {
  return BRAINS.filter((brain) => providerKey(env, brain.provider) !== null);
}
