# iOS simulator smoke verification

## Phase 1 final gate — 23 December 2026

Commit `d4c7e61` passed every gate on both machines, following `docs/TEST_PLAN.md`.
- Linux: typecheck, lint (one known warning), architecture, Jest (**228 suites / 2,660 tests**), Worker (139 tests) and harness (44 tests). Jest also passed in random order with the clock on 1 January 2027 in Los Angeles time.
- Mac (M1 Pro, two iPhone 17e simulators, iOS 27.2, content size `large`): clean prebuild and Release arm64 build of both variants with the ad-hoc signing command below, reusing DerivedData (3 min 6 s owner, 4 min 27 s verification). Maestro **23/23**: 11 owner flows and 12 verification flows, 85 to 239 s each.
- 21 flows passed first time. `smoke` and `settings-delete` were blocked at `launchApp` ("did not stop in time") because the verification app was still open on that simulator; its app ID starts with the owner's, which is the likely cause. **Close the verification app before running owner flows on the same simulator** (`xcrun simctl terminate "$SIMULATOR_UDID" dev.motive.app.verification`). Both flows passed once it was closed.
- 28 app bugs were found on the way, by Jest tests on the real record and by reading the source, and fixed with tests. None came from a failing flow.
- No flow covers an Apple Health that never answers; the 15-second limit rests on Jest.
- A crashed Maestro driver can hang without an error, so run long passes with a time limit per flow.
- Device-only checks are listed in `docs/TEST_PLAN.md`.

## Round 2 gate — 23 December 2026

All 23 flows passed on their first attempt on `3ba2010`, and before that on `0c1ffaa` (two iPhone 17e simulators, iOS 27.2, text size `large`). Results and findings are in [TEST_PLAN.md](../docs/TEST_PLAN.md), "Round 2".

- **Start flows after the builds finish.** On a busy Mac, centred scrolls ran past their 20 s default and one tap was stretched to 545 ms.
- **Check a tap's length before calling a failure flaky.** React Native treats a press over 500 ms as a long press, and skips `onPress` if the control also has `onLongPress`. That is how `smoke` found the tab bar bug.

## Selector rules found by reading the source — 23 December 2026

- A control behind a pinned bar still counts as fully visible, so `scrollUntilVisible` can stop there and the tap lands on the bar. `centerElement: true` does **not** clear it: in Maestro 2.12, `direction: DOWN` accepts any element whose centre is below about 30% of the screen, even one only 10% visible, so it can stop earlier than a plain scroll. Before tapping near a pinned bar, follow the scroll with an explicit `swipe` that starts above the bar (see `verification/food-photo.yaml` and `subflows/reveal-food-draft.yaml`). Unless the target ends the page, keep it short and give it a `duration` (`verification/plan-change-lifecycle.yaml` uses 25% of the screen over 1500 ms): the default 400 ms can fling the target off the top.
- React Native puts a `Text`'s `testID` on its container view and its words on a child element. Don't combine `id:` and `text:` for a plain `Text`; assert them separately. A `Pressable` or an `accessible` view carries both.
- `hideKeyboard` drags from the middle of the screen, so it fails when that point isn't in a scroll view that closes the keyboard (the Coach composer sits there). Swipe the scroll view itself.
- **Scenario loaded.** shows at the top of the scenario list, screens above the nutrition rows. After tapping one of those, wait for the row itself with `selected: true`, then scroll up to the notice. Those rows are far down Settings, so give the scroll more than its default 20 s.

## Chat workout logger

The session screen is now a chat, and the `train-*` flows and their subflows were rewritten for it. Selectors: `primary-tile` is the dock's one primary action (its label is the VoiceOver text, for example "Log 20 kilograms for 7 reps"), `tile-<key>` the smaller choices, `current-prompt` the question, `session-thread` the conversation, `finish-session` the header's Finish. On a finished session the dock is `tile-add-set` and Done (`primary-tile`); the exercises to add to are `tile-<template exercise id>`, with `tile-more` leading to the rest when they don't all fit. `next-set-chip` and `set-chip-*` are gone. A second tap within 400 ms of an answer is ignored on purpose, so assert the new set count between two taps on `primary-tile`.

## Slice 10 nutrition flows

`verification/nutrition-kcal-decrease.yaml` and `verification/nutrition-mark-day.yaml` need the verification variant (`dev.motive.app.verification`) and its scenario loader in Settings. `npm run test:e2e` runs only the top-level owner flows; run these with `maestro test .maestro/verification`. They tap the scenario titles from `features/nutrition/nutrition.fixtures.ts`, slice 6's `plan-change-why`, `plan-change-apply` and `revert-1` ids, and Fuel's **Previous day**.

## Slice 8 safety flow

`verification/safety.yaml` needs the verification build (`dev.motive.app.verification`). It sits in a subfolder so `npm run test:e2e` against the owner app skips it; run it with `maestro test .maestro/verification/safety.yaml`. It covers the fixture runner, and the seeded weight card through dismiss, relaunch, clear and raise again. The Call buttons, VoiceOver and the 200% text size need a real iPhone.

## Slice 9 food capture — 23 December 2026

- New flows, on the **verification** variant only: `verification/food-describe` (4 taps and one sentence), `verification/food-photo` (6 taps), `verification/food-discard-undo`, `verification/food-consent-declined`, `verification/food-nothing-recognized`. `maestro test .maestro` doesn't enter subfolders, so run them with `maestro test .maestro/verification` against the verification app.
- They need a verification build **without** `VERIFICATION_WORKER_URL`, so the fixture adapter answers. With a Worker URL that build uses the real Worker.
- `verification/food-photo` adds `verification/media/meal.png` (synthetic, no metadata) to the simulator's library and picks the first "Photo, …" cell of the system picker. That label is iOS's.
- Changed owner flows: the food card pushes the targets, the plan chip and the training card down Today, so `subflows/onboard`, `onboarding-plan`, `settings-delete`, `settings-kcal`, `settings-profile`, `smoke`, `train-session` and `train-resume-chip` now scroll to them. The UX-1 segment of `train-resume-chip` resumes from the docked **Set** control, still 2 taps. `smoke` expects the real Fuel screen.
- Device-only: camera, EXIF taken time and stripping, airplane mode, AX3 with the keyboard open, VoiceOver.

## Session UX fix — 14 November 2026

Release arm64 owner build (clean owner prebuild, `/tmp/motive-sim-dd`, untagged) on iPhone 17e / iOS 27.2, content size `large`. `package.json` unchanged. Typecheck, lint, Jest (**131 suites / 1,138 tests**), architecture and Maestro (**9/9**) passed. Changes: the docked exercise header sits outside the scrolling sets; the next set is a primary **Log set** button (first session: **Enter weight**, opening numeric entry); per-set **Details** replaces Edit; the final prescribed set expands the next unfinished exercise, and undoing that log returns to it; the back label reads **Back** instead of **(tabs)**; the set sheet avoids the keyboard.
- Simulator-found bugs fixed with tests: the sets list did not shrink, so the rest bar hid the Log set button; after undo and re-log the panel did not follow the next set, because an unchanged view emits no layout event (each block's y is now kept and focus changes re-report it); the numeric keyboard covered the set sheet. `.expo/types/router.d.ts` was stale (9 typed-route errors on clean `main`) and was regenerated by a short `expo start`.
- Device-only: VoiceOver reading of the Back button and the Log set / Enter weight buttons, AX3 on the docked panel with the keyboard open.

## Slice 5 training logging — 9 November 2026

Release-configuration arm64 simulator build of the slice 5 tree (owner `1.0.0+13`, untagged; `dev.motive.app`) passed on iPhone 17e / iOS 27.2, content size `large`. The worktree had no `ios/`, so a clean owner prebuild (`APP_VARIANT` and `EXPO_PUBLIC_APP_VARIANT` both `owner`) restored it; the README's arm64-only `xcodebuild` command and `/tmp/motive-sim-dd` then succeeded. `package.json`, the lockfile and `app.config.ts` stayed unchanged. No Expo MCP logging tool was available; there were no native build errors to inspect.

- **Final `npm run verify`: all five gates passed** — typecheck, lint, Jest (**125 suites / 1,122 tests**), architecture and Maestro (**9/9**, **7m 42s**). Per-flow: `settings-kcal` 50s, `train-offline` 53s, `train-resume-chip` 54s, `onboarding-plan` 31s, `settings-export` 35s, `settings-delete` 57s, `health-signals` 1m 24s, `train-session` 1m 1s, `smoke` 36s. The slice 4 flows and `smoke` (updated by H for the real Train screen) needed no further change.
- **App bug found by the flows, fixed with a test (TDD):** after the first set was logged, the rest bar appeared, the docked exercise panel shrank, and the next chip sat below its visible area. A tap where the chip should be landed on the rest bar, so one-tap logging of consecutive sets failed. `ActiveSession` now follows the next chip: `ExerciseCard.onFocusLayout` reports the focus block's y (body + block offsets) and the docked `ScrollView` scrolls to it, with a component test in `ActiveSession.test.tsx`. Unit tests could not see this because Jest has no layout. Also added `lib/query/client.test.ts` (queries and mutations run offline; it fails without `networkMode: 'always'`), the JS-level half of the airplane-mode approximation.
- `train-session` (b): start from Today's quick-add **Set** → first-session chip says "Load not set" → eight load-stepper taps (20 kg) → log → **Undo** within the 5 s window (toast gone, "0 of 14 sets") → log three squat sets → **Finish session** → summary (`session-summary`, Volume, "3 working sets", counts toward target, Done) → Done returns to Today with **Start Full Body**.
- `train-resume-chip` (a, UX-1): setup finishes session 1 so Back Squat has a Recommended Set, starts session 2, logs one set and relaunches, so Today offers **Resume Full Body**. The asserted segment uses **2 taps** (Resume, then the chip; the limit is 3): the chip's label must contain "recommended", the set count goes to "2 of 14 sets", and the keyboard (`inputView`, `dictation`) is absent before, during and after. A fresh install's first-ever chip needs a load, so UX-1 applies from the second session; the unit test in `app.training.test.tsx` covers the same path against a faked service.
- `train-offline` (c, airplane mode): **approximated, not tested in airplane mode.** The simulator cannot toggle airplane mode (no `simctl` or Maestro control; disabling the host network would affect the whole machine). The flow runs the loop through a different entry (Train tab → Start) with undo, finish, Done and a relaunch that re-reads the finished session ("3 sets · 360 kg", "1 of 4 sessions") from local SQLite. The evidence that it needs no network: (1) `grep` finds no `fetch`/`XMLHttpRequest`/`WebSocket`/URL in `app`, `features`, `components`, `lib` or `store`; (2) Query's global client uses `networkMode: 'always'`, covered by the new test; (3) `nettop -P -p Motive -L 1` sampled in a loop during a full run of the flow reported **no sockets for the Motive process** (14 samples over 68 s). The probe was validated with a positive control, since `curl` traffic shows up in the same command. Limits: samples every ~5 s can miss a short exchange, and traffic made by system daemons on the app's behalf would not appear under its name. Not repeatable from `npm run verify`; the probe is ad hoc.
- Harness details: the id selector (`id:`) reaches the testIDs (`today-training-action`, `quick-add-set`, `next-set-chip`, `set-chip-<chipKey>`, `undo-button`, `finish-session`, `session-summary`, `active-session`, `tab-train`) and can be combined with `text:`, which matches the accessibility label (for example "20 kilograms, 6 reps", "Resume Full Body"). `next-set-chip` moves to the next unlogged chip after each log. Tap it after asserting the new set count, since a chip in `saving` is disabled. The toast lasts 5 s, so tap `undo-button` straight after the log, with no assertion between. An open keyboard shows up in the hierarchy as `inputView`/`dictation`, which is how "no keyboard" is asserted. Recent-session rows carry a date ("Full Body, Mon 9 Nov, …"), so the flows match them with a regex. Shared steps live in `subflows/log-three-squat-sets.yaml` and `subflows/finish-session.yaml`.
- Maestro: the slice 4 copy under `$TMPDIR/opencode/slice4-maestro/maestro/` had lost its `lib/` directory. The retained zip matched the published SHA-256 for 2.12.0 (`a6044a84…ec5e`, from the release's `checksums_sha256.txt`) and was extracted into `$TMPDIR/opencode/slice5-maestro/x/`; passing commands prepended `…/slice5-maestro/x/maestro/bin` to PATH. Nothing global was installed. Logs: `$TMPDIR/opencode/slice5-i-prebuild.log`, `slice5-i-build.log`, `slice5-i-build2.log` (rebuild after the fix), `slice5-verify.log` and `slice5-nettop.log`.
- Device-only / not covered by these flows: real airplane mode on a tagged device, rest-timer behaviour while backgrounded or locked, VoiceOver (set chip labels, undo-toast announcements, rest-bar semantics), Reduce Motion, Dynamic Type AX3 on the session, set sheet and summary screens, direct entry and its numeric keyboard (long-press on a stepper), the set sheet's edit/delete paths, Program editor flows, Health workout linking and Other Activity, edit-after-save, Plan Version appends from program saves, UX-7/UX-1 timing on the real iPhone, and kill-mid-commit (DATA-2). Content size was left at `large`; no device installation, release, tag or build-number change was part of this run.

- **Review-fix rerun (ticket J, 9 November 2026):** after the review refactors (view models split by screen, shared stepper and hook plumbing, route handlers, a failed set editable before retry, first-session "next time" copy), the same Release arm64 command and `/tmp/motive-sim-dd` rebuilt successfully from a copy of ticket I's generated `ios/` (its Pod xcconfigs still point at the I worktree path, which only costs a Pod rebuild). The built `main.jsbundle` contained the new copy. `npm run verify` passed all five gates: typecheck, lint, Jest (**131 suites / 1,133 tests**), architecture and Maestro (**9/9**, **7m 16s**). No flow needed a change. Logs: `$TMPDIR/opencode/slice5-j-build.log`, `slice5-j-verify.log`.

## Slice 4 onboarding and Plan v1 — 8 November 2026

Release-configuration arm64 simulator build of owner **1.0.0+12** (`dev.motive.app`, untagged) passed on iPhone 17e / iOS 27.2, content size `large`. The incomplete generated project had no workspace; a clean owner prebuild restored it and installed Pods. Both `APP_VARIANT` and `EXPO_PUBLIC_APP_VARIANT` were explicitly `owner` for prebuild, Xcode and verification. The README's arm64-only Xcode command and `/tmp/motive-sim-dd` succeeded; tracked package/config diffs remained empty. No app implementation fix was needed.

- **Final `npm run verify`: all five gates passed** — typecheck, lint, Jest (**78 suites / 686 tests**), architecture and Maestro (**6/6**, **4m 22s**). Per-flow: `settings-kcal` 49s, `onboarding-plan` 31s, `settings-export` 32s, `settings-delete` 51s, `health-signals` 1m 5s, `smoke` 35s. Jest emitted the existing Watchman recrawl warning but passed.
- **Review-fix rerun:** the existing workspace rebuilt successfully on the first attempt with the same Release arm64 command, owner identity and simulator. Full `npm run verify` passed all five gates: typecheck, lint, Jest (**79 suites / 693 tests**), architecture and Maestro (**6/6**, **4m 20s**). Per-flow: `settings-kcal` 48s, `onboarding-plan` 30s, `settings-export` 32s, `settings-delete` 51s, `health-signals` 1m 5s, `smoke` 34s. No prebuild, dependency/configuration change, physical-device install, release or tag was needed. Logs: `$TMPDIR/opencode/slice4-review-build.log` and `slice4-review-verify.log`.
- Every top-level flow starts with `clearState: true`, then runs `subflows/onboard.yaml`: typed age/height/weight, picked sex/activity, Fat Loss with its default rate, a weekly session target and Start. It never taps **Use Apple Health**. Nested subflows are not independently discovered by `maestro test .maestro`.
- `onboarding-plan`: starting plan preview → Today with **starting estimate** and **Plan v1**; relaunch retains the committed plan without onboarding.
- `settings-kcal`: Settings → kcal target; 1,200 kcal is refused with the **1,755 kcal** floor, **BMR at your reference weight** reason and **Nothing was saved**; a corrected 2,400 kcal save → Today with **Plan v2 · changed today**, the new target and no starting-estimate label. Reaching v2 also checks that the refusal appended no version.
- `settings-delete`: retains both confirmation steps and out-of-scope-data disclosures, now expects onboarding instead of the removed Today placeholder, then completes onboarding again at **Plan v1**. Recovery, incomplete deletion and stale Settings are rejected.
- `smoke`, `settings-export` and `health-signals` retain their navigation/export/signal checks after setup. Smoke now checks the real Today targets instead of obsolete placeholder copy; the other three tabs remain placeholders. Settings flows scroll to the original controls below the new Plan rows.
- iOS harness details: choose activity before opening the numeric keyboard (obscured radios can remain in the hierarchy, and `hideKeyboard` failed); target the second label match for labelled inputs. Today's kcal accessibility value includes **starting estimate**, so assertions match the combined value. Settings' native back button was labelled **(tabs)** until the 14 November 2026 session UX fix; it now reads **Back** and flows tap it by `id: "BackButton"` (Maestro reports its text as empty).
- Maestro was absent from PATH and the old `/tmp/motive-sim-evidence` copy was gone. Downloaded the official **2.12.0** release ZIP, verified its published SHA-256, and extracted it only under `$TMPDIR/opencode/slice4-maestro/`; passing commands prepended `$TMPDIR/opencode/slice4-maestro/maestro/bin` to PATH. No global tooling or repo dependency changed. Logs: `$TMPDIR/opencode/slice4-prebuild.log`, `slice4-build.log`, `slice4-e2e-first.log`, `slice4-kcal-final.log` and `slice4-verify.log`; full-suite Maestro artifacts are under `~/.maestro/tests/`.
- Device-only / not covered by these flows: Health prefill and its permission sheet/provenance/slow-or-empty fallback, VoiceOver focus and announcements, the slice-4 AX3 checklist, airplane-mode tagged-device onboarding, and kill-mid-flow/before-versus-after-Start behavior. Relaunch after a completed setup is not kill-mid-flow evidence. No device installation, release or build tag is part of this simulator run.

## Slice 3 Health Signals — 8 November 2026

Release-configuration arm64 simulator build of owner `1.0.0+9` (uncommitted, untagged), including `modules/motive-healthkit`, passed on the same iPhone 17e (iOS 27.2), content size `large`. Clean owner prebuild and `xcodebuild -derivedDataPath /tmp/motive-sim-dd` succeeded; `git diff -- package.json` remained empty. Generated HealthKit configuration has the read-purpose string and entitlement, without a write-purpose string or background delivery.

- `npm run test:e2e`: `settings-export`, `settings-delete`, `health-signals` and `smoke` passed (4/4, 1m 38s). `npm run verify` passed all five gates: typecheck, lint, Jest (63 suites, 486 tests), architecture, and the same four Maestro flows (4/4, 1m 37s).
- `health-signals`: six navigation/confirmation actions, each destination asserted: Today avatar → Settings → Health Signals (S10; all five rows, calm not-connected/unknown copy, Connect visible but never tapped) → Weight detail (S11) → delete-history sheet with the Apple Health/re-import disclosure → confirmed empty history → S10. Zero-valued signals and “denied” copy are rejected; zero coverage counts are allowed. The workout row's source label is **Health workouts**. iOS does not expose the Modal's `delete-signal-history-sheet` testID, so the flow asserts the sheet title, disclosure and confirm control instead. No app source fix was needed.
- Screenshot inspection: `/tmp/motive-sim-evidence/s10-large.png` and `s11-large.png` show readable wrapping, no truncated app text, no unknown values rendered as zero, and no “denied” copy. S10 at `accessibility-extra-extra-extra-large` remains scrollable to recent workouts; Connect wraps to three lines and takes substantial vertical space but is reachable. The ad-hoc check uses partial row visibility because an enlarged row can exceed the viewport. `s10-accessibility-extra-extra-extra-large*.png` records the check; content size was reset to `large`. This is not the full accessibility checklist.
- Host tooling: Maestro disappeared from PATH during the first run (which also hit an `xcrun` spawn error). Passing runs used an isolated copy of the same Maestro 2.12.0 at `/tmp/motive-sim-evidence/maestro-2.12.0/maestro/bin`, prepended to PATH; this did not change repo dependencies or install a global tool. Build, first-run, final E2E and verify logs are under `/tmp/motive-sim-evidence/health-signals-*.log`.
- Review-fix rerun: the same Release arm64 command and DerivedData path passed, including a fresh `SwiftCompile` of `MotiveHealthKitModule.swift`; the existing generated project needed no prebuild. Reinstalled owner `1.0.0+9`, content size `large`. `npm run verify` passed all five gates: typecheck, lint, Jest (63 suites, **508 tests**), architecture and Maestro (4/4, 1m 36s; `health-signals` 48s). `git diff -- package.json` remained empty.
- Rerun harness corrections: the initial hook assertion raced Query's observer notification, so it now uses the existing `waitFor` helper; the initial Maestro Sleep assertion expected the old bare unknown copy, so the flow now asserts daily coverage on Sleep, HRV and resting HR. No app implementation was changed by this rerun. Fresh `/tmp/motive-sim-evidence/review-s10-*.png` and `review-s11-*.png` show daily coverage (`0 of 1 nights` for Sleep, `0 of 1 days` for HRV/resting HR), baseline coverage on S10, and rendered “Not connected to Apple Health” status copy on S10/S11, without truncated app text or zero-valued unknown signals. Dynamic Type was not repeated in this rerun; the earlier enlarged-text evidence remains above. Rerun logs are `health-signals-review-build.log`, `health-signals-review-verify-final.log` and `health-signals-review-capture.log` in the same evidence directory.
- Not covered: issue #21's real-device checklist/tagged iPhone build, Connect/the HealthKit permission sheet, real samples/backfill/deletions/source provenance, VoiceOver or Reduce Motion. The simulator delete flow confirms an already-empty cache; populated-cache purging is covered by the fake-adapter integration tests, not native sample evidence.

## Slice 2 data control — 8 November 2026

Release-configuration simulator build of the slice 2 tree (identity still `1.0.0+8`; not a release, untagged) on the same iPhone 17e (iOS 27.2), content size `large`, built with `-derivedDataPath /tmp/motive-sim-dd`. `maestro test .maestro`: `settings-export`, `settings-delete` and `smoke` passed (3/3, 47 s).

- `settings-export`: Today avatar → Settings → Export data → plaintext warning → share sheet showing `motive-export-2026-11-08` (JSON, 491 bytes) → dismissed → "Export finished." → Settings. The iOS 27.2 sheet has no Close button; the flow taps the uncovered top of its `PopoverDismissRegion`. `export-staging/` was empty afterwards; it held the file only while the sheet was open.
- `settings-delete`: two-step sheet (disclosures, then "Delete everything") → Today placeholder with the Today tab selected, no Recovery, no Settings.
- Ad-hoc (outside `.maestro/`, the delete flow without `clearState`): a seeded `gate_metric` row was gone after delete-all, the record reopened at `user_version=1`, and Application Support held only `Motive` (no `Motive.erase-intent` or `Motive.erasing`).
- Not covered here: verification-variant interruption (force-quit mid-export or after database deletion), Recovery's erase on a corrupt record, Dynamic Type 200%, VoiceOver and the real-device checklist.

## Re-run — 8 November 2026

After the tab-bar Dynamic Type fix (`fcccc01`): Release simulator build of owner `1.0.0+8` on the same iPhone 17e (iOS 27.2), content size `large`. `npm run verify` passed all five gates; `smoke` passed in 24 s. Built with `-derivedDataPath /tmp/motive-sim-dd`, so the app is at `/tmp/motive-sim-dd/Build/Products/Release-iphonesimulator/Motive.app`.

## Result — 3 November 2026

**Release simulator build and all five `npm run verify` gates passed.** Xcode 27.2 (27B52), iOS 27.2, iPhone 17e `3F737D26-4544-4954-9165-EB1DFEA8A8AA`, 390×844 pt (1170×2532 at 3×). Owner bundle `dev.motive.app`, build `1.0.0+1`, standalone embedded JS; Metro is not needed. This is **simulator evidence, not the issue #19 real-iPhone checklist**. No build tag was created or pushed.

Maestro 2.12.0 and CocoaPods 1.17.0 were already installed. The initial universal simulator build exhausted disk space. Rebuilding only arm64 succeeded after removing this run's generated Motive DerivedData. No dependency change was needed. No Expo MCP logging tool was available; local Expo/Xcode output was inspected.

Two runtime fixes were required: render `ShellTabBar` through a JSX callback rather than passing the component as the navigator's render function, and inspect a disposable database/WAL copy before opening the original (SQLite otherwise removes empty sidecars when closing a newer-schema record). The direct component callback caused `Invalid hook call` when React Compiler injected its memo-cache hook. React Compiler remains **enabled**; the rebuilt compiled Release shell passes smoke. See TECH_STACK's bootstrap simulator amendment for schema preservation.

## Exact working sequence

Run from the repository root; keep only this simulator booted for the unqualified npm Maestro command:

```sh
export DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer
export PATH="/opt/homebrew/lib/ruby/gems/4.0.0/bin:$PATH"
export APP_VARIANT=owner
export EXPO_PUBLIC_APP_VARIANT=owner
export MAESTRO_CLI_NO_ANALYTICS=1
export MAESTRO_CLI_ANALYSIS_NOTIFICATION_DISABLED=true
export SIMULATOR_UDID=3F737D26-4544-4954-9165-EB1DFEA8A8AA
npx expo prebuild --platform ios --clean
```

After prebuild, `git diff -- package.json` should be empty: the `ios`/`android` scripts already use `expo run:*`, so prebuild no longer rewrites them. `ios/` is ignored/generated.

If the simulator is shut down, boot it first:

```sh
xcrun simctl boot "$SIMULATOR_UDID"
xcrun simctl bootstatus "$SIMULATOR_UDID" -b
```

Then build/install/test (allow 30 minutes for the build):

```sh
xcodebuild -workspace ios/Motive.xcworkspace -scheme Motive \
  -configuration Release -sdk iphonesimulator \
  -destination "platform=iOS Simulator,id=$SIMULATOR_UDID" \
  -derivedDataPath /tmp/motive-sim-dd \
  ONLY_ACTIVE_ARCH=YES ARCHS=arm64 CODE_SIGN_IDENTITY=-
APP_PATH="/tmp/motive-sim-dd/Build/Products/Release-iphonesimulator/Motive.app"
xcrun simctl install "$SIMULATOR_UDID" "$APP_PATH"
xcrun simctl ui "$SIMULATOR_UDID" content_size large
npm run test:e2e
npm run verify
```

From slice 7 the build is ad-hoc signed (`CODE_SIGN_IDENTITY=-`) instead of `CODE_SIGNING_ALLOWED=NO`: the proxy key lives in the Keychain, which an unsigned app is expected to be refused. Without it, **AI proxy** shows no key and delete-all stops at "Deletion not finished", because it can't verify the key is gone.

Release embeds the bundle through Xcode's bundle phase. If Maestro reports a missing `testmanagerd` unix socket after a host sleep, shutdown/boot the simulator and wait for `bootstatus -b`; increasing driver timeout alone did not repair the stale socket.

`smoke.yaml` launches with `clearState`, completes typed onboarding, taps Today → Train → Fuel → Coach → Today by accessible label, verifies Today targets, Train's templates, Fuel's empty day and Coach's explanations section, checks selected tab state, and rejects Recovery. The initial Today selector uses selected state because the native hierarchy contains duplicate header nodes; an index selector can tap the header instead of the tab.

## Simulator recovery evidence

Artifacts are local to `/tmp/motive-sim-evidence/`; destructive ad-hoc flows stay there, **outside `.maestro/`**. `scenarios.py` operates only on the simulator owner sandbox. Stop the app with `xcrun simctl terminate` before editing the database. Its container is obtained with `xcrun simctl get_app_container booted dev.motive.app data`; the record lives in `Library/Application Support/Motive/`.

- Fresh: `user_version=1`, `gate_metric` exists, no snapshot, backup-exclusion xattr present (`com.apple.metadata:com_apple_backup_excludeItem: com.apple.MobileBackup`).
- Newer schema: version 99 shows the newer-build Recovery copy; original database, WAL and SHM SHA-256 hashes all remain unchanged. JSON manifests and `newer.txt` record the hashes.
- Corrupt record: Retry stays in Recovery; plaintext warning precedes the native share sheet; erase stays disabled for empty/`ERAS`, enables for `ERASE`, and produces a fresh v1 record with no `Motive.erasing`.
- Snapshot: restoring after corruption recovers the `sim-snapshot` Gate Metric, with a data-loss warning. A forced migration-2 failure was **not** injected; that remains verification-variant/device work.
- Unclean exit: foreground termination adds exactly one `unclean_exit` with NULL duration and build `1.0.0+1`; clean background/termination adds none. The harness clears the sentinel between these independent scenarios to exclude its inspection termination.
- AX3: screenshot inspection shows wrapping labels and scrollable content, without truncated controls; Recovery controls are reachable by scrolling. Hierarchies expose tab labels/selected state and Recovery labels. Content size is reset to `large` afterwards. `simctl ui` does not expose Reduce Motion; no live Reduce Motion verification is claimed.
- Rough warm relaunch: Maestro `launchApp` plus Today assertion measured 6.089 s, including automation/settling overhead. This is not a UX-7 measurement or evidence of <1 s on the real iPhone.

`secure_delete` is connection-local: system sqlite3's value is not proof of the app connection's setting. Real-device runtime evidence, Data Protection, Finder-backup inspection, tagged EAS installs of both variants, downgrade/forced-migration failure, VoiceOver, Reduce Motion and real UX-7 timing remain required.

## Verification-variant flows

`.maestro/verification/` holds flows for `dev.motive.app.verification`. `maestro test .maestro` doesn't descend into it, so run it on its own against a build made with `APP_VARIANT` and `EXPO_PUBLIC_APP_VARIANT` both `verification`:

```sh
maestro test .maestro/verification
```

- `coach-chat.yaml`: consent, a cited answer ("chest day"), What the coach can see, an invalid answer, and revoking.
- `coach-warning-sign.yaml`: "chest pain" without consent shows the Escalation Card, then a new thread.
- `coach-why.yaml`: Why? → Ask the coach on slice 6's "Frequency Change down" scenario.
- `plan-change-lifecycle.yaml`: a fixture's card, Why?, Apply, the chip, the Plan screen, Revert and Not now.
- `nutrition-kcal-decrease.yaml`, `nutrition-mark-day.yaml`: see "Slice 10 nutrition flows".
- `safety.yaml`: see "Slice 8 safety flow".
- `food-*.yaml`: see "Slice 9 food capture".

The scripted coach replaces the network only in this variant. It answers every question from the request's own figures; these phrases pick another outcome: `scripted timeout`, `scripted cap`, `scripted invalid`, `scripted escalation`, `scripted insufficient`.
