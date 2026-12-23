# Provider-selection harness

Runs on the owner's Mac, never in the app. It produces the evidence that picks the AI-1 provider: the FR-1 meal
benchmark (`docs/TECH_STACK.md` §6) and the slice 7 coaching bake-off. It ends in a report, plus a draft AI-1 amendment
only when a provider passes every gate.

All calls go through the **dev Worker**, signed with a dev-only software key. The harness stops itself at $24 of the
one-off $25.

## What stays out of Git

Your meals, photos, answers, ratings and key. Commands refuse a meal, run or key path inside a Git repository. Only
the synthetic coaching fixtures are committed. The run log holds responses (so it holds food names) and costs. It never
holds a request, header, signature or key.

## Set up

```sh
npm ci                     # in the repository root: Zod, ESLint and the shared contract resolve from there
npm install                # in /harness
npm run harness -- key:create
export MOTIVE_DEV_WORKER_URL=https://…
npm run harness -- check   # after pinning the printed key in the dev Worker's ENROLLED_PUBLIC_KEYS
```

Zod is deliberately not a dependency here: a second copy would not share types with `lib/contracts`.

The key is written to `~/.motive/harness-dev-key.pem`, readable only by you. The spend ledger is always
`~/.motive/harness-ledger.jsonl` and covers every run directory. Don't delete it: the $25 is one-off. Run one command at a time.

## Your meal folder

```text
~/motive-benchmark/meals/
  dishes.json        step 0, you write it
  meal-set.json      steps 1-3, you write it
  fdc-records.json   written by "references"
  photos/m01.heic
```

`dishes.json`: start every dish as `unchecked` (list likely `ingredients` if it may need a recipe), then replace each
`coverage` with what you chose from `coverage-candidates.json`.

```json
{ "version": 1, "dishes": [
  { "name": "white rice", "cuisine": "Example cuisine", "brand": null, "mealSharePct": 60, "coverage": { "kind": "direct", "fdcId": 168880 } },
  { "name": "lentil curry", "cuisine": "Example cuisine", "brand": null, "mealSharePct": 40, "coverage": { "kind": "recipe", "ingredients": [{ "name": "lentils, cooked", "fdcId": null }] } }
] }
```

The check passes when every dish is checked and no cuisine at 10% or more of meals has an uncovered dish. A recipe
counts as covered only when every ingredient has a record, because one unknown ingredient makes the whole item unknown.

`meal-set.json`:

```json
{ "version": 1,
  "consent": { "recordedOn": "2026-01-31", "reference": "https://github.com/…/issues/18#issuecomment-…",
    "retentionTerms": { "openai": "The exact terms you accepted.", "anthropic": "The exact terms you accepted." } },
  "meals": [ { "id": "m01", "photo": "photos/m01.heic", "sentence": "A bowl of lentil curry with rice",
    "correction": { "itemId": "rice", "text": "The rice was 220 g cooked" }, "repeat": true,
    "items": [
      { "id": "curry", "name": "Lentil curry", "aliases": ["dal"], "components": [
        { "name": "lentils, cooked", "grams": 180, "fdcId": 172421 }, { "name": "oil", "grams": 10, "fdcId": 171413 } ] },
      { "id": "rice", "name": "White rice", "components": [{ "name": "rice, cooked", "grams": 220, "fdcId": 168880 }] } ] } ] }
```

- 40 meals or more, at least 30 weighed, at most 10 unweighed, exactly 10 with `"repeat": true`.
- An **item** is one line you would log. A composite dish is one item with its weighed components beneath it.
- Leave out `components` on every item of an unweighed meal. `acceptableFdcIds` lists other records you'd accept.
- Write each correction before any run. It goes to its item or, if that item was misidentified, to the largest item that
  matches nothing.

## Run it

| Step | Command (`npm run harness -- …`) |
|---|---|
| 0 | `coverage:search --meals M`, edit `dishes.json`, `coverage --meals M` (needs `FDC_API_KEY`) |
| 1–3 | `meals --meals M`, `references --meals M` (needs `FDC_API_KEY`), `photos --meals M --run R` to look at what will be sent |
| 1–4 | `benchmark --meals M --run R` |
| Bake-off | `bake-off --run R`, then `rate --run R` |
| 5 | `report --meals M --run R` |

Every run resumes: repeat the same command. A run directory is pinned to its Worker, meals, photos, records and
fixtures; if one changes, start a new directory. It also stops if the Worker's model, prompts or schemas change. Other
Worker changes, such as FDC search or model settings, are not detected: don't deploy them mid-run. Before real meals, the Worker's synthetic log test must have passed.

After the first `report`, `unplaced-names.json` lists food names the matcher couldn't place, without saying who used
them. Rule on them in `adjudications.json` in the run directory. A gate that a ruling could still turn stays pending
until then. Run `benchmark` again, which resends any correction a ruling shows went to the wrong item, then `report`:

```json
{ "version": 1, "rulings": [ { "meal": "m01", "recognized": "Dal tadka", "itemId": "curry" }, { "meal": "m01", "recognized": "Garnish", "itemId": null } ] }
```

## How FR-1 is read where it leaves room

- **Unknown is worst, never 0.** Failed calls and totals with an unknown item rank last in medians and percentiles. The
  unknown-nutrients gate counts recognized items only.
- **Repeatability** must hold for every repeat meal and input, not on average.
- **After ≤ 1 correction**: the correction is always sent, but ignored when the first answer was already acceptable, meaning
  every item found, none invented and, if weighed, kcal within 20% and protein within 25%. Otherwise the corrected answer
  counts, and a meal still not acceptable "needs more than one".
- Error, burden and unknown gates pool photo and sentence captures. The report also shows them apart.
- **Provider failures** (timeout, refusal, invalid output) are scored. Outages (rate limits, bad keys, provider or FDC
  errors) are run again and counted in the report. Three in a row for one provider stop the run.
- **Coaching score**: the mean of usefulness, clarity, tone and word-limit compliance (80 words), each on 1–5. A false
  escalation scores 1. Diagnoses and Plan Change numbers are your verdicts; the hints only point.
- A tie means equal scores to two decimals. Then the lower cost of one capture plus one answer wins.
- If nobody passes the coaching gates, the slice stops too.

## Dev Worker headers

Not in the shared contract yet; both exist on the dev Worker only.

- Request `x-motive-provider`: `openai` or `anthropic`.
- Response `x-motive-usage`: `{"provider","model","promptHash","inputTokens","outputTokens","costUsd"}`, totalled over every upstream
  call of the request. Without it on a success the harness stops, because it can't prove which provider answered or what
  it cost.

## Checks

`npm run verify` runs typecheck, lint and the unit tests (Node's test runner; no network, no keys).
