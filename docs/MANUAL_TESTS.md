# Manual tests on your iPhone

32 short checks of what Motive does when everything goes right. The automated tests all ran on simulators, so this list favours what only a real iPhone can prove.

- **Time:** roughly an hour for all of it, plus setup. That is a guess of about 2 minutes per check. The [core list](#the-10-minute-core) takes about 10 minutes.
- **Recording a result:** put an `x` in the box, `[x]`, when you see what the line says. If not, leave it empty and write what you saw under it, with the build from **Settings → About**.
- **Marks:** 📱 only a real iPhone can prove this. ☁️ needs the AI Worker.
- **Bold words** are what the screen says.

## Before you start

### What you need

- An iPhone and a Mac, with a USB cable. Developer Mode is on in the iPhone's settings.
- Some data in Apple Health, with a weigh-in from the last 7 days. Sleep, resting heart rate and HRV are a bonus.
- For the ☁️ checks: a deployed Worker, a real meal, and your own yes to sending food and coach data to the AI provider. The app asks you first and shows what is sent.

### Install the app

Use the **owner** build, the one called Motive. Motive Verify is only for test data.

1. On the Mac, with nothing uncommitted, run `just release`. For a build that can use the Worker, run `OWNER_WORKER_URL=https://<your Worker address> just release`.
2. Pick your iPhone, then your free **Personal Team** for signing. Never pick an employer's team.
3. Push the tag with the command it prints at the end.

The free signing lasts 7 days. Run the release again over the same app to renew it: your data stays. Deleting the app deletes the data. Details: [BUILD-1 in TECH_STACK.md](TECH_STACK.md#build-1-native-builds-variants-and-installed-build-identity).

Apple Health has not been confirmed yet on an app signed with a free team. If O-1 or H-1 can't reach Apple Health, that may be why, so note it.

### Set up the Worker (for the ☁️ checks)

Follow [Set up an environment](../worker/README.md#set-up-an-environment) in the Worker guide. Two things to know:

- **The synthetic log test in that guide must pass first.** Until then, don't turn on food recognition or the AI Coach in a build that has a Worker address.
- **You don't type a key into the app.** The app makes its own key. You share its public half and add it to the Worker. Check A-1 walks through it.

Each photo and coach question costs a little API credit.

### What you can do today

| Without the Worker | With the Worker |
|---|---|
| O-1, O-2, T-1, W-1 to W-7, F-5, U-1, P-1 to P-3, H-1, H-2, S-1, S-2, S-4, D-1, D-2 | A-1, F-1 to F-4, U-2, C-1 to C-3, S-3 |

### If Motive already has your data

The first two checks need an empty app, and the last one wipes everything. If you want to keep what is there, skip O-1, O-2 and D-2, and delete your test workout and meals afterwards. Otherwise do D-1 and D-2 first, then start at O-1.

## The 10-minute core

Do these if you have little time: **O-1, O-2, W-1, W-2, W-4, W-7, H-1, D-1**.

If the Worker is ready, add **A-1, F-3 and C-1** (a few minutes more).

## First launch

**O-1 · Fill in About you from Apple Health** 📱

1. Open Motive. You see **About you**.
2. Choose **Female** or **Male**, then type your age and height.
3. Tap **Use Apple Health** and allow everything in Apple's sheet.
4. Choose your **Daily activity**.
5. Tap **Continue**.

You should see: before you continue, your weight filled in, with a line under it that starts with "Trend Weight" and names the source.

- [ ] O-1

**O-2 · Choose a goal and start**

1. Under **Your Goal**, choose your goal and, if shown, a **Rate per week**.
2. Set the **Weekly session target** with **Fewer** and **More**.
3. Tap **Continue** and read **Your starting plan**.
4. Tap **Start**.

You should see: Today, with the same kcal target and protein floor as on the starting plan.

- [ ] O-2

## Today

**T-1 · Look around**

1. On **Today**, find **Your targets** and the **Training** card.
2. Tap **Train**, **Fuel** and **Coach** at the bottom, then **Today** again.
3. Tap the round button at the top right. That is Settings.
4. Go back.

You should see: every screen opens at once, and the text is easy to read on your iPhone.

- [ ] T-1

## A workout

Do these in one go, in the gym or on the sofa. The sets can be made up if you will wipe the app at the end. Stay in airplane mode from W-1 to W-7.

**W-1 · Start a workout in airplane mode** 📱

1. Turn on airplane mode, and check that Wi-Fi is off too.
2. On Today, tap **Start** on the Training card.
3. At "What weight are you starting with?", set a weight with **+**, or tap the number to type it.
4. Tap **Log set**.

You should see: your set in the chat with "Saved", "1 of 14 sets" at the top, and a **Rest** countdown.

- [ ] W-1

**W-2 · Undo a set**

1. Tap the big button with a weight and reps to log set 2.
2. Within 5 seconds, tap **Undo**.
3. After you have checked the result, tap the big button again to log the set again.

You should see: after **Undo**, set 2 is gone, the count is back to "1 of 14 sets", and the rest countdown has stopped.

- [ ] W-2

**W-3 · Change the rest**

1. While the rest counts down, tap **+30 s**.
2. Tap **Skip**.

You should see: 30 seconds added, then the countdown goes away.

- [ ] W-3

**W-4 · Lock the iPhone during a rest** 📱

1. Tap the big button to log set 3.
2. Lock the iPhone and wait until the rest should be over.
3. Unlock it and look at Motive.

You should see: **Rest over**, all three Back Squat sets still there, and the question "Bench Press next?".

- [ ] W-4

**W-5 · Correct a set**

1. In the chat, tap **Back Squat** to unfold its finished sets.
2. Tap your answer for set 1.
3. Change the weight or the reps.
4. Tap **Save changes**.

You should see: set 1 with the new numbers and "Saved".

- [ ] W-5

**W-6 · Go to another exercise**

1. Tap **Bench Press**, set a weight and tap **Log set**.
2. Tap the exercise name at the top.
3. At "Which exercise?", choose a different one.

You should see: "4 of 14 sets", then the name of the exercise you chose at the top.

- [ ] W-6

**W-7 · Finish and read the summary** 📱

1. Tap **Finish** at the top.
2. Read the summary, then tap **Done**.
3. Tap **Train** and look under **Recent sessions**.
4. Turn airplane mode off.

You should see: a summary with **Volume**, "4 working sets", **Sets by muscle group** and **Next time**, then the workout marked "Finished" in Train.

- [ ] W-7

Reference: TRN and UX in [REQUIREMENT.md](REQUIREMENT.md).

## Connect the AI Worker

**A-1 · Add this iPhone's key and check it** 📱 ☁️

1. Open **Settings → AI proxy** and tap **Share public key**. Send it to your Mac.
2. On the Mac, add the key to the Worker as in [Pin a device key](../worker/README.md#pin-a-device-key).
3. Compare the fingerprint on the Mac with **Fingerprint (SHA-256)** on the iPhone.
4. Tap **Check connection**.

You should see: **Enrolled**, and "The proxy accepts this iPhone’s key."

- [ ] A-1

## Food

**F-1 · Describe a meal** ☁️

1. On Today, tap **+ Food**, then **Describe**.
2. Type what you ate, or say it with the keyboard's microphone. For example: two eggs, two slices of toast and a banana.
3. Tap **Send**.
4. The first time, read "Turn on Food recognition?" and tap **Agree and turn on**.

You should see: "Recognizing your meal…", then **Review your meal** with the foods you named.

- [ ] F-1

**F-2 · Fix a portion and confirm** ☁️

1. In the review from F-1, tap **1½** on one food.
2. Tap **Remove** on a food you didn't eat, or leave them all.
3. Check the meal and time. Tap **Change** if they are wrong.
4. Tap **Confirm**.

You should see: the total at the bottom change with the portion, then "Meal saved", and the meal counted in the Food card on Today.

- [ ] F-2

**F-3 · Take a photo of real food** 📱 ☁️

1. Put a real meal in front of you. Tap **+ Food**, then **Take photo**, and allow the camera.
2. Take the photo and accept it.
3. Add a caption if you like, then tap **Send**.
4. Check the foods and portions, then tap **Confirm**.

You should see: the foods on your plate with sensible portions, and the meal counted on Today.

- [ ] F-3

**F-4 · Use a photo from earlier** 📱 ☁️

1. Tap **+ Food**, then **Choose from library**.
2. Pick a food photo you took with this iPhone in the last 24 hours, but not just now.
3. Tap **Send** and wait for the review.
4. Look at the line with the meal and time, then tap **Confirm** or **Discard**.

You should see: the time the photo was taken, not the time now.

- [ ] F-4

**F-5 · Open the call prompt, then cancel** 📱

This shows the real emergency number. **Cancel the prompt. Don't place the call.**

1. Tap **+ Food**, then **Describe**. Type: rice, chest pain. Tap **Send**.
2. If Motive asks to turn on food recognition, tap **Not now**.
3. On the card, tap **Call 1990**.
4. The iPhone asks before it calls. Cancel.
5. Tap **Close** on the card, then **Discard** to remove the test meal.

You should see: a card about urgent care, then the iPhone's own call prompt with 1990.

- [ ] F-5

Reference: FOOD and SAFE in [REQUIREMENT.md](REQUIREMENT.md).

## Fuel

**U-1 · Mark a day**

1. Tap **Fuel**, then the left arrow to go to yesterday.
2. Tap **Mark not fully logged**.
3. Tap **Undo not fully logged**.

You should see: the day say "Not fully logged", then go back to what it said before.

- [ ] U-1

**U-2 · Change a saved meal, delete it and bring it back** ☁️

1. In **Fuel**, open a meal you confirmed today.
2. Change a portion and tap **Done**. Check the day's total.
3. Open the meal again and tap **Delete entry**.
4. Within 5 seconds, tap **Undo**.

You should see: the total follow your change, the meal go away, and the meal come back with the new portion.

- [ ] U-2

## Plan and targets

**P-1 · Change your kcal target**

1. Open **Settings → kcal target**.
2. Type a number 50 higher than the one shown, and tap **Save**.
3. Tap **Done**, then go back to Today.
4. Tap **Plan** next to **Your targets** and look at **History**.

You should see: the new target on Today, a label that ends with "changed today", and **Your edit** in the history with the old and new number.

- [ ] P-1

**P-2 · Change your goal or rate**

1. Open **Settings → Goal & rate preset**.
2. Choose another rate or goal, and tap **Save**, then **Done**.
3. Look at Today, then change it back the same way.

You should see: "Saved.", and a kcal target on Today that fits the new choice. Your protein floor stays the same. This replaces the number you typed in P-1.

- [ ] P-2

**P-3 · Change your training program**

1. Tap **Train**, then **Training Program**.
2. Tap **Back Squat** and add one to **Sets**.
3. Tap **Save**.
4. Do the same again to take the set away.

You should see: back in Train, **Full Body** with "15 sets", then "14 sets" again.

- [ ] P-3

Reference: PLAN and NUT in [REQUIREMENT.md](REQUIREMENT.md).

## Coach

**C-1 · Ask a question** ☁️

1. Tap **Coach**, then **Turn on AI Coach**.
2. Read the sheet and tap **Agree and turn on**.
3. Type a question about your own data, such as: What did I do in my last workout?
4. Tap **Send**.

You should see: "The coach is reading your data…", then an answer that matches what you logged.

- [ ] C-1

**C-2 · Check where the answer comes from** ☁️

1. Tap one of the small source buttons under the answer.
2. Compare what opens with the answer.
3. Go back.

You should see: the workout or the numbers the coach used, and they match.

- [ ] C-2

**C-3 · See what was sent, and find the conversation again** ☁️

1. Tap **AI · uses your data ›** at the top.
2. Read the list, then tap **Show the exact text sent**.
3. Go back and tap **Start a new thread**.
4. Tap **Earlier conversations** and open the one from C-1.

You should see: your question and your data in the list, nothing you didn't expect, and the earlier conversation still readable.

- [ ] C-3

Reference: COACH in [REQUIREMENT.md](REQUIREMENT.md).

## Apple Health

**H-1 · See your real signals** 📱

1. Open **Settings → Health Signals**.
2. If you see **Connect Apple Health**, tap it and allow everything.
3. Pull down to refresh.
4. Compare **Weight**, **Sleep**, **Resting heart rate** and **HRV** with the Health app.

You should see: your real values with their source and age. A signal you have no data for says so, and never shows 0.

- [ ] H-1

**H-2 · Open one signal** 📱

1. In Health Signals, tap **Weight**.
2. Compare the newest entries with the Health app.
3. Go back and look at **Recent Health workouts**.

You should see: the same weigh-ins, days and sources as in the Health app, and your recent workouts if you have any.

- [ ] H-2

Reference: SIG in [REQUIREMENT.md](REQUIREMENT.md).

## Settings

**S-1 · Edit your profile**

1. Open **Settings → Sex, age, height and activity**.
2. Choose another **Daily activity** and tap **Save**, then **Done**.
3. Open it again, change it back and save.

You should see: "Saved." both times, and the same targets on Today as before.

- [ ] S-1

**S-2 · Read the report and the build number**

1. Open **Settings → Phase 1 report**.
2. Look at **Set logging time**, and at **Photo meals** and **Sentence meals** if you logged food.
3. Go back and open **About**, at the end of Settings.

You should see: figures from the sets you logged today, and the same version and build number that the release printed on your Mac.

- [ ] S-2

**S-3 · Turn the coach off and on** ☁️

1. In Settings, tap **AI Coach**, then **Turn off**.
2. Open **Coach**.
3. Tap **Turn on AI Coach** and agree again.

You should see: "AI Coach is off." in Coach, then the question box again.

- [ ] S-3

**S-4 · Log a set with VoiceOver (optional)** 📱

1. Turn on VoiceOver and open Motive.
2. Start a workout, set a weight and log one set by listening only.
3. Turn VoiceOver off. Scroll to the top of the workout and tap **Delete session**.

You should see (and hear): every button say what it does, the set read back with its weight and reps, and the test workout gone at the end.

- [ ] S-4

## Last: your data

**D-1 · Export your data** 📱

1. Open **Settings → Export data** and read **Before you export**.
2. Tap **Continue to share sheet**.
3. Save the file to Files, somewhere only you can open. It isn't encrypted.
4. Back in Motive, tap **Done**.
5. Open the Files app and find the file.

You should see: "Export finished.", and a file whose name starts with `motive-export-` and today's date.

- [ ] D-1

**D-2 · Delete all data** 📱

**This wipes everything in Motive and can't be undone. Do D-1 first.** It also makes a new key, so you must do A-1 again before using the AI.

1. Open **Settings → Delete all data** and read **Before you delete**.
2. Tap **Continue**.
3. Tap **Delete everything**.

You should see: **About you**, like the first time. Fill it in with your real answers and start using Motive for real.

- [ ] D-2

Reference: DATA in [REQUIREMENT.md](REQUIREMENT.md).

## Later, during normal use

These need real days or weeks of data, so don't try to force them. Tick them when they turn up.

- [ ] **Your next Full Body workout:** the big button says **Recommended**, and its weight and reps fit the **Next time** line of your last summary. The new summary compares the volume with last time.
- [ ] **The morning after a fully logged day (after 04:00):** in Fuel, yesterday says **Logged Day**.
- [ ] **A strength workout recorded on an Apple Watch at the same time:** later, in Health Signals, it says it is linked to Full Body. In Train it doesn't count as a second session. 📱
- [ ] **After about two weeks of Health data:** when a signal is clearly off your normal, Today shows one line about it, such as less sleep than usual. Tapping it opens that signal. No line on a normal day is fine. 📱
- [ ] **After two weeks or more of logged food (at least 14 Logged Days and 8 weigh-ins):** tap the kcal number on Today. The estimate is a number instead of **Insufficient**, and **Weekly reviews** has a result.
- [ ] **When a review suggests a change:** Today shows a **Plan Change** card with **Apply**, **Not now** and **Why?**. Read **Why?**, apply it, and check that your target changed. **Revert** undoes it for 7 days.
- [ ] **After three full weeks (Monday to Sunday) of training well under or over your target:** a **Plan Change** card suggests a different weekly target.
