# Free LLM API tiers for the village simulation

All pages below were read on 22 December 2026. Free tiers change often, so re-check before building. Nothing was signed up for, so anything only visible after login is marked "unverified".

One turn is assumed to be 1,500 input tokens plus 300 output tokens (1,800 total).

## Big changes since older guides

- GitHub Models was shut down on 30 July 2026. It is gone.
- Mistral's free mode no longer allows API calls. Requests fail with HTTP 402 until you pay.
- Hugging Face gives free accounts no monthly inference credits now.
- Cerebras has no lasting free tier. It is a $5 trial that needs a payment method and ends after 30 days.
- Groq's free plan is much smaller than older blog posts say (100 requests per day per model, not 1,000 or 14,400).

## Comparison table

| Provider | Free tier now? | Card needed? | Limits | Good free models for JSON and tools | OpenAI-compatible base URL | Can code read remaining quota? | Turns per day (1,800 tokens) |
|---|---|---|---|---|---|---|---|
| Groq | Yes | No (card only to upgrade) | Per model: 10 RPM, 100 RPD, 8K TPM, 200K TPD | `openai/gpt-oss-120b`, `qwen/qwen3.8-27b`, `openai/gpt-oss-20b` | `https://api.groq.com/openai/v1` | Yes, `x-ratelimit-*` headers (requests per day, tokens per minute) | About 100 per model |
| Google Gemini API | Yes | No | Numbers are only shown inside AI Studio after login: unverified. Daily quota resets at midnight Pacific time | `gemini-3.8-flash`, `gemini-3.6-flash`, `gemini-3.5-flash-lite` | `https://generativelanguage.googleapis.com/v1beta/openai/` | Unverified. Limits are viewed in AI Studio | Unverified. Third-party range is 20 to 1,500 requests per day depending on model |
| OpenRouter `:free` | Yes | No | 20 RPM, 50 requests per day across all free models. 1,000 per day after buying 10 credits once | `z-ai/glm-5.3:free`, `nvidia/nemotron-3.5-super-vl:free`, `google/gemma-4-31b-it:free` | `https://openrouter.ai/api/v1` | Yes, `GET /api/v1/key` returns daily free requests used, limit and remaining | 50 (1,000 after a $10 top-up) |
| Cloudflare Workers AI | Yes | No | 10,000 neurons per day, resets 00:00 UTC, then requests fail | `@cf/mistralai/mistral-small-3.1-24b-instruct`, `@cf/meta/llama-4-scout-17b-16e-instruct`, `@cf/openai/gpt-oss-120b` | `https://api.cloudflare.com/client/v4/accounts/{account_id}/ai/v1` | Unverified by API. Usage shows in the dashboard | About 145 to 165, depending on model |
| SambaNova Cloud | Yes | No (adding a card moves you to the paid tier) | 20 RPM, 20 requests per day, 200K tokens per day | `gpt-oss-120b`, `gemma-4-31B-it` (other listed models: unverified on free tier) | `https://api.sambanova.ai/v1` (from memory, unverified) | Yes, `x-ratelimit-remaining-requests-day` and related headers | 20 |
| Cohere trial key | Yes | No | 20 RPM for chat, 1,000 API calls per month | `command-a`, `command-r-plus`, `command-r7b` | `https://api.cohere.ai/compatibility/v1` | No headers documented | About 33 (1,000 per month) |
| NVIDIA NIM (build.nvidia.com) | Yes, for prototyping | Unverified | Not published. Users report about 40 RPM. Staff say credits were replaced by per-model rate limits shown in the site header | Nemotron and other hosted open models (exact list unverified) | `https://integrate.api.nvidia.com/v1` | Unverified | Unverified. No daily cap published |
| Z.ai (Zhipu) | Yes, Flash models priced at $0 | Unverified | Unverified | `GLM-4.7-Flash`, `GLM-4.5-Flash` | `https://api.z.ai/api/paas/v4/` | Unverified | Unverified |
| Cerebras | Trial only | Yes | $5 credit, expires 30 days after grant. `gpt-oss-120b`: 5 RPM, 30K uncached TPM, 1M tokens per day | `gpt-oss-120b`, `qwen-3.8-27b`, `inkling-2-small` | `https://api.cerebras.ai/v1` (from memory, unverified) | Headers not documented on the limits page | Up to about 555 by token cap, until the $5 runs out |
| Hugging Face Inference Providers | No | Credits must be bought | Free users: no monthly credits. PRO ($) gets $2 per month | none free | `https://router.huggingface.co/v1` | Usage API is Enterprise only | 0 |
| Mistral La Plateforme | No | Prepaid credits needed | Free mode: keys can be created but calls return HTTP 402 | none free | `https://api.mistral.ai/v1` | n/a | 0 |
| GitHub Models | No, retired 30 July 2026 | n/a | n/a | n/a | n/a | n/a | 0 |
| Together AI | No usable free tier | Yes, first purchase at least $15 | Without a purchase, inference returns 402. One model (Ternary Bonsai 27B) is priced free but still needs a paid account: unverified | none usable | `https://api.together.xyz/v1` (from memory, unverified) | Balance not exposed by API | 0 |
| Fireworks | No free credits found | Prepaid credits | 10 RPM with no payment method or no credits. Whether any call works at $0 balance: unverified | none found | `https://api.fireworks.ai/inference/v1` (from memory, unverified) | `firectl quota list` | 0 (unverified) |
| DeepInfra | No free tier found | Card or prepay | 200 concurrent requests per model | none free | `https://api.deepinfra.com/v1/openai` (from memory, unverified) | Unverified | 0 |
| Ollama Cloud | No free cloud usage | Unverified | $0 plan is pay per token. Local models are free | none free in cloud | `https://ollama.com/api` | Yes, `/api/usage` and `/api/balance` | 0 |
| AgentRouter | Free credits exist but do not use | No | See red flags below | Claude, GPT, DeepSeek, GLM through unknown upstreams | `https://agentrouter.org/v1` | Unverified | Not suitable |

## Notes per provider

### Groq
- Free plan confirmed. The limits page has a "Free Plan Limits" tab with 10 RPM, 100 RPD, 8K TPM and 200K TPD for each chat model. The Developer tab is much higher (1K RPM, 500K RPD).
- The 8K tokens per minute cap means about 4 turns per minute per model.
- Limits are per organisation, not per key. Several agents on one account share them.
- Headers: `x-ratelimit-remaining-requests` (per day), `x-ratelimit-remaining-tokens` (per minute), `x-ratelimit-reset-*`, and `retry-after` on a 429.
- Llama 3.3 70B and Llama 3.1 8B are now listed as enterprise only.
- Card: the billing FAQ says a payment method is needed only to upgrade.
- Nigeria support and training-data terms: unverified.
- Sources: https://console.groq.com/docs/rate-limits , https://console.groq.com/docs/models , https://console.groq.com/docs/billing-faqs

### Google Gemini API (AI Studio)
- Free tier confirmed for `gemini-3.8-flash`, `gemini-3.6-flash`, `gemini-4-hydrogen`, `gemini-helium`, `gemini-3.5-flash-lite`, `gemini-3.1-flash-lite`, `gemini-3-flash-preview`, `gemini-2.5-flash-lite`. The Pro and larger Gemini 4 models have no free tier.
- Free tier prompts are used to improve Google products. Do not send private data.
- Free tier RPM, TPM and RPD for text models are not in the public docs. They are shown at https://aistudio.google.com/rate-limit after login: unverified.
- Limits are per project, not per key. Daily quota resets at midnight Pacific time. "Some projects need verification."
- Nigeria is on the list of available regions.
- OpenAI-compatible endpoint supports tool calling and structured output.
- Sources: https://aistudio.google.com/docs/pricing.md.txt , https://aistudio.google.com/docs/rate-limits , https://aistudio.google.com/docs/available-regions , https://aistudio.google.com/docs/openai

### OpenRouter
- 15 free models on 22 December 2026 (from the public models API). All 15 list tool support. These also list structured outputs: `z-ai/glm-5.3:free`, `nvidia/nemotron-3.5-super-vl:free`, `prime-intellect/intellect-4:free`, `particle-ai/particle-1:free`, `liquid/lfm-3-1.7b:free`.
- The 50 per day cap is shared across all free models on the account, so four agents on one key share 50 requests.
- A one-time purchase of 10 credits raises the cap to 1,000 per day. That is the cheapest big upgrade found.
- `GET https://openrouter.ai/api/v1/key` returns `free_model_daily_requests` with used, limit and remaining. Good fit for the "agent dies when quota runs out" rule.
- Free endpoints can be slow or drop out, and some upstream providers may log prompts. Which free models train on data: unverified.
- Sources: https://openrouter.ai/docs/api-reference/limits , https://openrouter.ai/api/v1/models , https://openrouter.ai/docs/guides/privacy/data-collection

### Cloudflare Workers AI
- 10,000 neurons per day free. No card. When used up, calls fail until 00:00 UTC.
- Neurons per million tokens (input / output): Llama 4 Scout 24,545 / 77,273. Mistral Small 3.1 31,876 / 50,488. gpt-oss-120b 31,818 / 68,182. Llama 3.3 70B fast 26,668 / 204,805.
- Per turn: Llama 4 Scout about 60 neurons (166 turns per day), Mistral Small 3.1 about 63 (158), gpt-oss-120b about 68 (146), Llama 3.3 70B about 101 (98).
- The 10,000 neurons are shared by every model on the account.
- Function calling is model-specific. Support on the three models above: unverified. Plan to ask for JSON in the prompt and validate it.
- Needs a Cloudflare account ID in the URL plus an API token.
- Sources: https://developers.cloudflare.com/workers-ai/platform/pricing/ , https://developers.cloudflare.com/workers-ai/configuration/open-ai-compatibility/ , https://developers.cloudflare.com/workers-ai/features/function-calling/

### SambaNova Cloud
- Free tier applies when no payment method is linked: 20 RPM, 20 requests per day, 200K tokens per day for `gpt-oss-120b` and `gemma-4-31B-it`.
- Best quota headers of any provider: both per-minute and per-day remaining counts on every response.
- All listed models are marked preview, for evaluation only.
- Only 20 turns per day, so the agent dies early each day.
- Sources: https://docs.sambanova.ai/docs/en/models/rate-limits , https://docs.sambanova.ai/docs/en/models/sambacloud-models

### Cohere
- Trial keys are free, 20 requests per minute for chat, 1,000 API calls per month in total.
- The pricing page says trial keys "are not permitted to be used for production or commercial purposes". A private experiment is fine. A paid product is not.
- Compatibility API supports tools and strict structured outputs.
- No remaining-quota headers documented, so count calls yourself.
- Sources: https://docs.cohere.com/docs/rate-limits , https://cohere.com/pricing , https://docs.cohere.com/docs/compatibility-api

### NVIDIA NIM
- Official docs say Developer Program members get free endpoint access "for prototyping, research, development and testing purposes only".
- No official numbers. Forum posts report 40 RPM, and a staff reply says the old 1,000-credit system was replaced by per-model rate limits that are not published.
- Card requirement, daily caps and Nigeria support: unverified.
- Sources: https://docs.api.nvidia.com/nim/docs/product , https://docs.api.nvidia.com/nim/reference/llm-apis , forum search results on https://forums.developer.nvidia.com (pages blocked direct reading)

### Z.ai
- Pricing page lists GLM-4.7-Flash, GLM-4.5-Flash and GLM-4.6V-Flash at $0.
- OpenAI SDK compatible. Limits, card rules and region rules: unverified. A third-party list says 1 concurrent request.
- GLM is also reachable free through OpenRouter (`z-ai/glm-5.3:free`), which is easier to meter.
- Sources: https://docs.z.ai/guides/overview/pricing , https://docs.z.ai/guides/overview/quick-start

### Cerebras
- Their own FAQ: "Is there a permanently free tier? No." New accounts get $5 only after adding a verified payment method. It expires after 30 days. Without a payment method the API stays inactive.
- Could be used as a true one-time "lifespan" for an agent if the owner is fine adding a card.
- Requests reserve about 16K output tokens unless `max_completion_tokens` is set, so always set it.
- Sources: https://inference-docs.cerebras.ai/support/rate-limits , https://www.cerebras.ai/pricing

### Hugging Face Inference Providers
- Pricing page table: Free Users, Monthly Credits "None". Free users must buy credits. PRO gets $2 per month.
- Routing is now powered by OpenRouter.
- Sources: https://huggingface.co/docs/inference-providers/pricing , https://huggingface.co/docs/inference-providers/index

### Mistral
- Official tier page: free mode has an allowance for Vibe and Studio "but no API usage". API calls fail with HTTP 402 (code 2314) until pay-as-you-go credits or a paid plan.
- Some third-party lists still describe the old free Experiment tier. Those are out of date.
- Free Mistral models are still reachable through Cloudflare Workers AI.
- Source: https://docs.mistral.ai/deployment/laplateforme/tier/

### GitHub Models
- "As of July 30, 2026, GitHub Models has been fully retired."
- Source: https://docs.github.com/en/github-models/about-github-models

### Together AI, Fireworks, DeepInfra, Ollama Cloud
- Together: without a first purchase of at least $15, inference returns 402. Sources: https://docs.together.ai/docs/billing-credits , https://docs.together.ai/docs/administration/billing , https://www.together.ai/pricing
- Fireworks: prepaid credits. No signup credit mentioned on the pricing or limits pages. Sources: https://fireworks.ai/pricing , https://docs.fireworks.ai/guides/quotas_usage/rate-limits
- DeepInfra: "add a card or pre-pay". Sources: https://deepinfra.com/pricing , https://docs.deepinfra.com/account/rate-limits
- Ollama Cloud: the $0 plan has no included cloud credits. Running models on your own machine is free and unlimited. Source: https://ollama.com/pricing

### Others seen on third-party lists (all unverified)
- From https://github.com/open-free-llm-api/awesome-freellm-apis (dated 22 December 2026): LLM7.io, Kilo Gateway (200 requests per hour), OVHcloud AI Endpoints (2 RPM anonymous), ModelScope, OpenCode Zen, Chutes, SiliconFlow, Aion Labs.
- From https://pricepertoken.com/free-ai-api (November 2026): DeepSeek 5M free tokens, Novita one free model.
- None of these were checked against official pages. Treat them as leads only.

## AgentRouter: do not use for this project

What it is: a Chinese-run API reseller gateway built on the open source "new-api" style panel. The site's own description reads (translated) "internal large model API gateway management console", and the page is set to hide from search engines. No company name, no legal entity, no terms or privacy page were found. Contact is a 163.com email, QQ groups, Discord and X.

Red flags, taken from the site's own public announcements at https://agentrouter.org/api/status :
- It does not say where its Claude and GPT access comes from. Announcements mention "upstream" accounts being banned and "looking for a new upstream".
- A May 2026 notice says Claude models were widely disabled after the service was reported.
- Only listed coding clients are allowed (Claude Code, Codex, Cursor and others). A 7 December 2026 notice says non-coding users or unsupported clients are moved to a "probation" group with doubled cost.
- A June 2026 notice bans "automated volume" use, bulk registration and sharing accounts. A multi-agent simulation is exactly that.
- Their own words (translated): the site's goal is "not to provide a stable model calling service".
- Popular models are rationed in daily batches and return "402 Budget pool quota has been exhausted".
- Every prompt passes through an unknown operator. Sign-in is through GitHub or LinuxDO OAuth.
- A security scanner (Gridinsoft) flags the domain, and most praise online comes with referral links.

Verdict: likely reselling access in ways the model makers do not allow, unstable, and its rules forbid this use. Free credit amounts ($100 to $200 claimed by third parties, $25 check-in in an old notice) are unverified.

Other sources: https://github.com/diegosouzapw/OmniRoute/issues/1572 , search results for agentrouter.org reviews.

## Recommended starting four

Four different model families, all without a card, all OpenAI-compatible:

| Agent | Provider | Model | Family | Turns per day | How to read remaining quota |
|---|---|---|---|---|---|
| 1 | Google Gemini API | `gemini-3.8-flash` (or `gemini-3.5-flash-lite` for a bigger quota) | Gemini | Unverified. Read the real number in AI Studio after getting the key | Count calls yourself against the AI Studio limit |
| 2 | Groq | `openai/gpt-oss-120b` | OpenAI open weights | About 100 | `x-ratelimit-remaining-requests` header |
| 3 | Cloudflare Workers AI | `@cf/mistralai/mistral-small-3.1-24b-instruct` | Mistral | About 158 | Count neurons yourself: about 63 per turn out of 10,000 |
| 4 | OpenRouter | `z-ai/glm-5.3:free` | GLM (Zhipu) | 50 (1,000 after a one-time $10 top-up) | `GET /api/v1/key` |

Backups: Cohere `command-a` (about 33 turns per day, Cohere family) and SambaNova `gemma-4-31B-it` (20 turns per day, Gemma family).

How the numbers were worked out:
- Groq: 100 requests per day is hit before 200K tokens per day (which would allow 111 turns).
- Cloudflare: 1,500 x 31,876 / 1,000,000 + 300 x 50,488 / 1,000,000 = about 63 neurons per turn. 10,000 / 63 = about 158.
- OpenRouter: 50 requests per day flat.
- SambaNova: 20 requests per day flat. Cohere: 1,000 per month / 30.

Things to design around:
- Most quotas reset daily, so "death" by quota is really a daily sleep unless the simulation rule makes it final. Only one-time credits (Cerebras $5) give a true end.
- Quotas are per account or project. Two agents on the same provider key share one quota and will die together.
- Keep turns small. If a turn grows to 4,000 tokens, Groq drops to about 50 turns per day and its 8K per minute cap allows only 2 turns per minute.
- Free tiers on Gemini (and possibly some OpenRouter free models) use prompts for training. Keep real personal data out of the simulation.
- Provider terms on automated multi-agent use were not read in full for any provider: unverified.

## Not verified

- Gemini free tier numbers for text models (login needed).
- NVIDIA NIM limits, card rule and model list.
- Z.ai free model limits.
- Nigeria availability for every provider except Gemini.
- Training-data terms for Groq, SambaNova, Cloudflare, NVIDIA, Cohere.
- Function calling on the specific Cloudflare models.
- Base URLs marked "from memory".
- Whether Fireworks or Together allow any calls at zero balance.
