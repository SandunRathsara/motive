# Motive AI proxy

The one Cloudflare Worker of decision record AI-1 (`docs/TECH_STACK.md` §6): a signed proxy for food recognition (FR-1) and the AI Coach. It stores no content. Its Durable Object keeps used nonces, the period's billed cost and the kill switch, and nothing else. The DTOs, limits and error codes live in `lib/contracts/ai-proxy`.

| Route | Request | Answer |
|---|---|---|
| `GET /v1/check` | no body | `enrolled`, or the reason the proxy can't be used |
| `POST /v1/recognition` | photo, sentence, clarification, add item, describe | recognized items with their FDC records |
| `POST /v1/coaching` | a Coaching Context, up to 6 turns and a question | a validated answer |
| `POST /v1/admin` | `{"action":"status"\|"disable"\|"enable"}`, signed with the admin key | switch state and spend |

Checks run in this order: kill switch, timestamp, declared length, signature, nonce. Only then is the body read, under a hard limit, and compared with its signed hash. The admin route skips the kill switch, because it is what turns it off.

| | dev | production |
|---|---|---|
| Used by | harness, verification variant | the iPhone app |
| Cap (enforced in code) | $25 per `SPEND_PERIOD` label | $10 per calendar month, UTC |
| Pinned keys | several | exactly one, or every request is rejected |
| `x-motive-provider: openai \| anthropic` | chooses the provider | ignored |
| `x-motive-usage` response header | tokens and cost of the request and a hash of its route's prompts and schemas, on errors too | never sent |

## Commands

ESLint and Zod come from the repository root, so install there first.

```sh
npm install            # repository root
cd worker && npm install
npm run verify         # typecheck, lint, tests in the Workers runtime
npm run deploy:dev
npm run deploy:production
```

## Set up an environment

Do dev first, then repeat everything with `--env production`.

1. **Sign in:** `npx wrangler login`. Check the plan: the free plan allows 10 ms of CPU per request, and hashing and parsing a 2 MB photo may need more. If photo requests fail with Cloudflare error 1102, move to Workers Paid.
2. **Deploy:** `npm run deploy:dev`. Without secrets the Worker rejects every request.
3. **Set the secrets** with `npx wrangler secret put <NAME> --env dev`. Paste each value at the prompt, never on the command line.

   | Secret | Value |
   |---|---|
   | `ADMIN_KEY` | output of `openssl rand -base64 48`; a different one per environment, kept in your password manager |
   | `ENROLLED_PUBLIC_KEYS` | for now, the throwaway key of the log test |
   | `ANTHROPIC_API_KEY`, `OPENAI_API_KEY` | for now, the word `dummy` |
   | `FDC_API_KEY` | from https://fdc.nal.usda.gov/api-key-signup |

4. **Run the synthetic log test** below. No real key or data goes in before it passes.
5. **Set the real provider keys.** Use a separate key per environment and set a spend limit in the provider's console too. Production needs only `ANTHROPIC_API_KEY`.
6. **Pin the real public keys** (next section), then run Check connection in the app.

## Pin a device key

`ENROLLED_PUBLIC_KEYS` is authoritative; the Durable Object holds no key. Each entry is the base64 SPKI public key that Settings → AI proxy → Share public key gives. Compare the fingerprint, which is the SHA-256 of the decoded key:

```sh
printf %s '<public key>' | openssl base64 -d -A | openssl dgst -sha256
```

- **Production:** exactly one key. `wrangler secret put` replaces the value, so pinning a new phone unpins the old one.
- **Dev:** all keys in one value, separated by commas: the verification variant's key and the harness key.

A reinstall or delete-all creates a new key, so pin again. The change is live a few seconds after the command, with no code deploy.

## Synthetic log test

Run it on each environment before its first real request, and again after any change to `wrangler.jsonc`, to the Worker's dashboard settings or to the error handling. It uses a throwaway key, dummy provider keys, a fake body marker and a fake header marker. The dummy keys force a real upstream error.

1. `npm run log-test -- keygen`, then pin the printed key as the only `ENROLLED_PUBLIC_KEYS` entry.
2. In a second terminal, start `npx wrangler tail --env dev`.
3. `npm run log-test -- https://<worker host>`. Every line must read `ok`.
4. Search for both markers on every surface:

   | Surface | Pass |
   |---|---|
   | Live tail (the second terminal) | no body marker, and empty `logs` and `exceptions`. The header marker may show: a live tail prints request headers while someone watches it, and stores nothing. |
   | Worker → Observability → Logs, Traces and Issues | off, no events |
   | Worker → Settings: Tail Workers, Logpush, OpenTelemetry destinations | none |
   | Account → Analytics & Logs → Logpush | no job covers Workers |
   | Worker → Metrics | numbers only |
   | Anthropic and OpenAI consoles, request logs | no request stored under your real keys |

5. Stop the tail and never run one while real data flows. Record the date, version and result in the AI-1 amendment.
6. Delete `log-test.private` and replace the throwaway key.

Real requests carry only a timestamp, nonce, hash and signature in their own headers.

## Kill switch

It needs no deploy and applies from the next request. A request already waiting for the provider finishes that call but starts no other.

```sh
read -rs MOTIVE_ADMIN_KEY && export MOTIVE_ADMIN_KEY
npm run admin -- https://<worker host> disable   # or: status, enable
unset MOTIVE_ADMIN_KEY
```

If the admin key is lost, set a new `ADMIN_KEY` secret.

## Spend cap

Before each provider call the Worker reserves its worst-case cost: request bytes as tokens, the largest image, and 600 output tokens. A reservation that would cross the cap is refused with `capReached`. The real usage then replaces the reservation. When the usage is unknown, for example after a timeout or a server error, the reservation stands, so spend can read high but not low.

Check the refusal once per environment:

```sh
npx wrangler deploy --env dev --var CAP_USD:0.001
# Check connection must now answer "Cap reached".
npm run deploy:dev
npm run admin -- https://<worker host> status    # capUsd is back to normal
```

`CAP_USD` can only lower the cap. The dev budget never resets by itself; when the benchmark is done and the verification variant still needs quota, a new `SPEND_PERIOD` label in `wrangler.jsonc` is a deliberate new budget.

## Models and prices

Checked against the providers' documentation on 23 December 2026.

| | Model | Input / output per million tokens |
|---|---|---|
| Production and dev default | `claude-sonnet-5-5` | $2 / $10 |
| Benchmark comparison, dev only | `gpt-6.1-terra` | $1 / $5 |

The owner chose Anthropic; the FR-1 benchmark and the coaching bake-off remain as a later check. Why this model:

- It takes images and returns structured output.
- AI-1 allows 600 output tokens, and thinking counts toward them. Claude Sonnet 5.6 and Opus 5.6 can't turn thinking off, so a long meal could be cut off. Sonnet 5.5 can.
- Estimated cost is about $0.018 per photo capture, under FR-1's $0.025. At $4 / $20, Opus 5.6 would be about $0.035. A coaching question is about $0.02.
- Claude Haiku 5.5 is far cheaper ($0.10 / $0.50 for prompts up to 100,000 tokens). Try it if the benchmark shows it is accurate enough.

These costs are estimates from token counts, not measurements. `x-motive-usage` on dev gives the real ones.

**To change the model or provider,** edit `model` and `pricing` in `src/providers/<provider>.ts`, or `PROVIDER` in `wrangler.jsonc`. Prices are pinned in code, so a provider price change needs an edit too, or the cap drifts. A new provider or new retention terms also need an AI-1 amendment and a new consent terms version in the app (DATA-5).

### Retention

- **Anthropic:** API inputs and outputs are deleted within 30 days. Content flagged for a usage-policy violation can be kept for up to 2 years and its classification scores for up to 7. Longer if the law requires it. https://privacy.claude.com/en/articles/7996866
- **Anthropic structured output:** the JSON schema is cached for up to 24 hours. It holds no health data; the food match schema holds FDC IDs.
- **OpenAI:** abuse-monitoring logs for up to 30 days, longer if the law requires it. `store: false` keeps no response. https://developers.openai.com/api/docs/guides/your-data
- **USDA FoodData Central** receives normalized food names only, and a brand when one is named.
- **Cloudflare** can restore the Durable Object to any point in the last 30 days. It holds only nonces, spend and the switch.
