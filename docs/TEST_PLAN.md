# Phase 1 automated test run: plan

Written 23 December 2026. Started the same day; see the run record at the end.

## Goal

Every gate in `npm run verify` passes on `main`, the verification-variant Maestro flows pass too, and every finding is fixed, in the shortest wall-clock time. All work happens on `main`; there are no long-lived branches.

Starting point: `main` holds all Phase 1 code (`f23222a`). None of it has been tested. Only two app type checks ran, and the last few commits were not type-checked.

## Machines

| | Nemeton | WolfDen |
|---|---|---|
| What it is | The old Linux laptop (i7-8550U, 4 cores / 8 threads, 15 GB) | MacBook M1 Pro, 16 GB, macOS |
| Runs | Everything that needs only Node: architecture, type checks, lint, Jest, Worker and harness tests | Only what needs macOS: iOS simulator builds and Maestro flows |
| Limit | One heavy command at a time, Jest at 3 workers, `nice`d | Had only 5 GB free when checked: close heavy apps before the start |

The orchestrator sits on Nemeton. WolfDen is linked in T3 and reachable; agents there are started with `delegate_task` and WolfDen's environment id.

## What there is to run, lightest first

| # | Gate | Command | Size | Machine | First run (guess) |
|---|---|---|---|---|---|
| 1 | Architecture | `npm run architecture` | One Node script | Nemeton | seconds |
| 2 | App type check | `npm run typecheck` | 1 `tsc` process | Nemeton | 2–4 min |
| 3 | App lint | `npm run lint` | 1 ESLint process | Nemeton | 2–4 min |
| 4 | Harness | `npm --prefix harness run verify` | 6 test files | Nemeton | 1 min |
| 5 | Worker | `npm --prefix worker run verify` | 6 test files, Vitest | Nemeton | 2 min |
| 6 | Jest, logic | `npx jest features lib store scripts --maxWorkers=3` | 147 suites | Nemeton | 5–8 min |
| 7 | Jest, screens | `npx jest components app --maxWorkers=3` | 71 suites | Nemeton | 5–8 min |
| 8 | Simulator builds | Owner and verification variants (`.maestro/README.md`) | Full native compile | WolfDen | 20–40 min |
| 9 | Maestro, owner | `maestro test .maestro` | 11 flows | WolfDen | 8–10 min |
| 10 | Maestro, verification | `maestro test .maestro/verification` | 12 flows | WolfDen | 8–10 min |

Times are guesses; none of this has run on Nemeton before. Gates 1–7 and 9 together are exactly `npm run verify`. Gate 10 is extra and needs the verification build.

## Shape of the run

Two tracks start at the same minute.

- **Track N (Nemeton)** climbs gates 1 to 7 in order. A gate must be green before the next one starts, because each one's failures hide behind the previous one's.
- **Track W (WolfDen)** starts gate 8 at once. The native compile is the longest single step, only WolfDen can do it, and it does not depend on JavaScript fixes: a later JS fix needs only an incremental rebuild that re-bundles. Waiting for Track N to go green first would add its whole duration to the total.

Each machine has **one runner lane** and several **fixers**.

- **Runner lane:** the only place full gates, builds and full Maestro passes run. It works in the machine's main checkout, pulls `main` before each run, and writes each run's output to a log named with the commit. One command at a time.
- **Fixers:** sub-agents, each in its own worktree, each given one cluster of failures and the log lines for it. They run only targeted checks: single test files with `--maxWorkers=1` on Nemeton; a single flow on their own simulator on WolfDen.
- **Caps:** Nemeton runs the lane plus at most 2 fixers that are executing checks. Extra clusters go to fixers on WolfDen (at most 3 while a build is running). WolfDen has 2 simulators, one per variant, so at most 2 flow fixers.
- **Small fixes** (a type error, a lint error, a wrong import) the orchestrator makes itself, with no fixer.

### Getting fixes into `main`

`origin/main` is the single source of truth, because the two machines share nothing else.

1. A fixer commits in its worktree.
2. `git fetch origin && git rebase origin/main`, then repeat its targeted check.
3. `git push origin HEAD:main`. If the push is refused, go back to step 2, up to 3 times, then report.
4. Runner lanes `git pull --ff-only` before every run.

No force pushes, no `--no-verify`.

### Rules for every fix

- Decide from `docs/REQUIREMENT.md` whether the test or the code is wrong. Never skip, delete or loosen a test to make it pass.
- No two fixers touch the same files. Clusters are cut by feature folder.
- An app bug found by a Maestro flow also gets a Jest test where Jest can see it, as in earlier slices.
- Migrations v5–v11 have never shipped to a device, so a wrong one is corrected in place.
- No dependency changes unless a gate cannot pass without one; `docs/TECH_STACK.md` is updated in the same commit.
- A native build error goes to the Expo MCP logging tool first if it is available, otherwise to the local Xcode output (`AGENTS.md`).
- A question the documents do not settle goes on the owner's list at the end; the fixer takes the more cautious reading and carries on.

## Steps

### Step 0: preflight (both machines at once, about 5 minutes)

- **Push `main` to `origin`.** WolfDen cannot get the code any other way. `main` is 132 commits ahead of `origin/main` and has not been pushed.
- **Nemeton:** `npm ci` in `worker/` and `harness/` (neither has `node_modules`). Check the root install against its lockfile with `npm ls`; reinstall only if it is out of step.
- **WolfDen:** pull `main`, `npm ci` in the root. Confirm Xcode, the iPhone 17e / iOS 27.2 simulator from `.maestro/README.md`, CocoaPods and Maestro 2.12.0. Earlier runs used a private Maestro copy under a temp folder that is probably gone; fetch it again as that README describes and verify its checksum. Create a second simulator of the same model for the verification app.
- **Stop and ask the owner** if WolfDen lacks Xcode or the simulator runtime, since those are large downloads only they can approve.

### Track N on Nemeton

| Step | Run | Then |
|---|---|---|
| N1 | Gates 1–3: architecture, type check, lint | Fix inline until all three are green. These report everything in one pass. |
| N2 | Gates 4–5: harness, then Worker | Fix inline or with one fixer each. |
| N3 | Gate 6: Jest logic suites, with `--json --outputFile` | Cluster failures by feature folder. One fixer per cluster. Re-run only the files that failed, then the whole of gate 6 once. |
| N4 | Gate 7: Jest screen suites | Same loop. |
| N5 | `npm test` once, whole | Catches suites that only fail together. |

After N1, every push from Track W is also checked on Nemeton with `npx jest --findRelatedTests <changed files>` plus the type check, so WolfDen's fixes cannot break what Nemeton already passed.

### Track W on WolfDen

| Step | Run | Then |
|---|---|---|
| W1 | Clean owner prebuild and Release arm64 build with the ad-hoc signing command in `.maestro/README.md` (never run with that signing before). Install on simulator A. | This is also the first native compile of the Phase 1 packages. Fix build errors before anything else. |
| W2 | `smoke.yaml` alone | The cheapest proof that the app launches and onboards. Nothing else is worth running until it passes. |
| W3 | Verification build, with no `VERIFICATION_WORKER_URL`, in the same checkout and DerivedData so compiled pods should be reused. Install on simulator B. | Runs while W4 uses simulator A. |
| W4 | Gate 9 on simulator A: the other 10 owner flows | See the fix loop below. |
| W5 | Gate 10 on simulator B: 12 verification flows, cheapest first: safety, nutrition, plan change, coach, food | `food-photo` depends on an iOS photo picker label and is the likeliest to need adjusting. |

**Fix loop for flows.** Most of these flows were written or rewritten without a simulator, so expect many first-run failures. Each one is either a wrong flow or a wrong app.

- A wrong flow (selector, wording, scroll) is a YAML fix. The fixer re-runs that one flow on its simulator against the installed app; no rebuild.
- A wrong app is a code fix with a Jest test. Code fixes are batched: the runner lane pulls, rebuilds incrementally, reinstalls both apps, and re-runs the flows that failed. One rebuild per batch, not per fix.

### Final gate

When both tracks are green, freeze `main` at one commit and prove that commit:

- **Nemeton:** gates 1–7 from a clean pull.
- **WolfDen:** clean prebuild and build of both variants from the same commit, then gates 9 and 10 in full.

Together these cover `npm run verify` plus the verification flows. If either side fails, fix it and repeat the final gate for **both** sides on the new commit: a pass counts only when both machines passed the same commit.

### Wrap-up

- Add a dated entry to `.maestro/README.md` (suite and test counts, flow counts and times, bugs found, what is device-only), following the earlier entries, and remove its "not run" notes for what now has run.
- Fill in the run record below.
- Report to the owner: what passed, what was fixed, open questions, and the device-only list.

## Not covered by this run

These need the owner, a real iPhone or paid accounts:

- Real-device checks: HealthKit, camera and photo metadata, airplane mode, VoiceOver, large text, the Call buttons on safety cards. The owner's step-by-step list is [MANUAL_TESTS.md](MANUAL_TESTS.md).
- The deployed Worker: Cloudflare setup, provider and food database keys, `npm --prefix worker run log-test`.
- The 40-meal benchmark (`harness/README.md`), which spends API credit.
- EAS builds and release tags.

## Expected duration

A guess, not a promise: about 25 minutes of machine time for a clean pass of Track N, about an hour for a clean first pass of Track W. Fixing is the unknown and will dominate, because this code has never run. Plan for 2 to 4 hours in total, with Track W setting the finish time.

## Run record

**Passed on 23 December 2026**, 13:13 to 15:14, on commit `d4c7e61`. Only documentation changed after that commit.

| Gate | Machine | Result |
|---|---|---|
| Typecheck, lint, architecture | Nemeton | Pass (one known lint warning) |
| Harness | Nemeton | 44 tests pass |
| Worker | Nemeton | 139 tests pass |
| Jest, whole suite | Nemeton | 2,660 tests in 228 suites pass |
| Owner and verification builds | WolfDen | Pass, clean prebuild with DerivedData reused |
| Owner Maestro flows | WolfDen | 11 of 11 pass, two after a test setup mistake was corrected |
| Verification Maestro flows | WolfDen | 12 of 12 pass |

Details of the simulator run are in `.maestro/README.md`.

**Fixed:** 28 app bugs, each with a test: coach and Plan data (5), screens (5), food and nutrition (9), training, safety and storage (8), and an Apple Health that never answers (1). Several tests and flows that were wrong or depended on timing were fixed too. No flow needed an app change.

**Known limit:** finding a cited meal that was moved reads the whole food history, which could be slow on a very large record.

**Seen once, not reproduced:** a Today navigation test in `app.screens` failed in one run and passed in every later one. Jest also sometimes warns that a worker process didn't exit; TanStack Form's devtools timer causes it in at least two suites.

# Round 2: after the owner's answers

The owner answered the open questions of the first run on 23 December 2026. This round proves the changes that followed.

## What changed

| Decision | Behaviour now |
|---|---|
| An unreadable workout must not block the coach | The coach answers. That day and week count as unknown, never as zero. |
| The app says what it leaves out | One line in Train, the session summary, exercise history and Health Signals. The coach is told how many workouts and sets couldn't be read. |
| An unreadable unfinished workout is treated as if it didn't exist | Start works. The next start closes the old one as not completed and keeps its row. |
| An unreadable entry must not hold up the training review | The review runs. A damaged entry can stop a proposal it could have changed, and never causes one. |
| Undoing a logged set stops its rest timer | Done, on the active workout only. |
| An unreadable Plan Version shows no target | Confirmed, nothing changed. |
| Saving or undoing never loses data that can't be read | Confirming a meal keeps its unreadable parts. Undoing a deleted workout brings back its unreadable sets. |
| Damaged data must not hide or fake a safety card | An open card stays, without figures if they aren't known. Damaged weekly reviews are never paired wrongly. |
| Recommended weights ignore what can't be read | A workout with an unreadable set isn't judged for that exercise. The last readable one still counts. |
| A slow press on a tab works (found by this round) | Holding a tab for more than half a second used to do nothing. It now selects the tab on release. |

The data sent to the coach changed, so the app asks for AI Coach consent again.

## Automated checks

**Passed on 23 December 2026: every gate on both machines, on commit `3ba2010`.** All 23 flows passed on their first attempt.

Order matters: each step only runs when the one before it passes.

| Step | Machine | Run | State |
|---|---|---|---|
| 1 | Nemeton | Typecheck, lint, architecture, Jest, Worker and harness | Passed: 2,790 Jest, 142 Worker and 44 harness tests. Two Jest tests first hit their 5 s limit on a busy laptop and passed when their file was rerun. Lint has one known warning. |
| 2 | WolfDen | Build both variants from the final commit. `ios/` is set up for the verification variant, so run a clean owner prebuild first. The build output and scripts of the first run were deleted. | Passed: Release builds took 3 min 4 s (owner) and 1 min 2 s (verification) |
| 3 | WolfDen | The flows closest to the changes: `train-session` (now also checks that the rest stops after Undo), `train-resume-chip`, `health-signals`, `coach-chat`, `coach-why`, `coach-warning-sign`, `plan-change-lifecycle` | Passed |
| 4 | WolfDen | The other 16 flows, on two simulators. Close the verification app before owner flows on the same simulator. | Passed |
| 5 | Both | If anything was fixed, repeat steps 1 to 4 on the new commit | Done three times, see below |

- **Pass:** all 23 flows and every Nemeton gate on one commit.
- **Time:** about 45 minutes on WolfDen, builds included.
- **Jest only:** no flow damages a record, so everything about unreadable data rests on the Jest tests, which damage a real one.

### What the round found

- **Onboarding scrolls ran out of time (`989e1aa`).** A flow problem on a busy Mac. Five scrolls now wait up to 60 s (`7b99926`).
- **A slow press on a tab did nothing (`7b99926`).** `smoke` failed when one simulated tap lasted 545 ms. The tab buttons had an unused long-press handler, and React Native then drops any press over 500 ms. The handler is gone (`0c1ffaa`), with a Jest test. A separate check held a tab for 3 s: it was selected at normal and at the largest text size.
- **Today broke at the largest accessibility text size (`0c1ffaa`).** The title read "Toda / y", and "+ Food" spilled past its button. The title now shrinks to fit, the date grows to 2.5× at most, and the pinned quick-adds follow the 1.5× rule (`3ba2010`). Screenshots at the default size, AX2, AX3 and AX5 were checked; no flow covers large text.

## Manual checks

The automated checks have passed, so the owner can work through [MANUAL_TESTS.md](MANUAL_TESTS.md) on a real iPhone: happy paths only, 32 short cases, with a 10-minute core. 22 of them need no Worker.
