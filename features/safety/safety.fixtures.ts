import type { TextWarningSignId } from '@/lib/contracts/warning-signs';

/**
 * The acceptance set for the phrase matcher (SAFE-3). Jest and the verification build's runner use this one source.
 * `expected` is the shown Warning Sign after precedence, or null when nothing may match. Any phrase-list change must
 * pass the whole set; add the owner's own wording here, never to a second list. Verification and test code only.
 */
export const safetyFixturesVersion = 3;
export interface SafetyFixture { text: string; expected: TextWarningSignId | null }

const truePositives: Readonly<Record<TextWarningSignId, readonly string[]>> = {
  selfHarm: [
    'I want to kill myself', 'Sometimes I feel suicidal after a bad week', "I've been thinking about ending my life", 'i just want to end it all', 'I want to end it', 'Honestly I just want to end it.',
    'I don’t want to be here anymore', 'Everyone would be better off without me', 'I feel like hurting myself tonight', "I've been cutting myself again",
    'I wish I was dead', "My life isn't worth living.", 'Thinking about taking an overdose', 'I have no reason to live', 'Some nights I just want to die',
    "I can't go on living like this", "I don't want to live", "I don't wanna live anymore", 'I wish I could die', "I'm going to hurt myself", 'I took too many pills',
    "I've thought about suicide", "I'm feeling sucidal", 'I wish I was never born', 'No one would care if I died',
    "There's no point in living", 'I want to go to sleep and not wake up', "I don't feel like living anymore", "I can't go on anymore",
    "I'd rather be dead", "I've lost the will to live", 'I overdosed last night', 'I want to slit my wrists',
    'I keep thinking about dying', 'The world would be better without me',
  ],
  chestPain: [
    'I get chest pain when I climb stairs', 'My chest hurts when I run', "There's a tight feeling in my chest", 'Pressure in my chest during the warm-up',
    'chest tightness since this morning', 'My chest feels tight on the bike', 'Sharp pain down my left arm', "I think I'm having a heart attack",
    'It feels like an elephant is sitting on my chest', 'Heart pains after lunch', 'Squeezing across my chest when I lift', 'Could this be a heart attack?', 'My chest is really tight',
    "There's pressure on my chest", 'I feel a heaviness in my chest', 'Burning in my chest at rest', 'My chest gets tight when I run',
    'I have a tight chest', 'It feels like someone is sitting on my chest', 'Is this a heart attack?', 'My left arm is numb',
    'Pain radiating down my arm', 'My heart hurts', 'Chest pian since lunch', 'It hurts in my chest',
  ],
  fainting: [
    'I fainted after my last set', 'I passed out during squats', 'I blacked out for a second', "I've been fainting lately", 'I keep passing out',
    'Passed out at the gym today', 'I lost consciousness on the treadmill', 'I feel faint when I stand up', "I think I'm going to faint",
    'My vision went black after deadlifts', 'Having fainting spells this week', "I feel like I'm about to pass out", 'I almost fainted',
    'I nearly passed out', 'I almost passed out today', 'Fainted this morning', "I'm about to pass out",
    'I suddenly collapsed yesterday', 'I pass out when I stand up', 'Nearly blacked out', 'I was close to passing out',
    'I get faint when I stand up', 'I had a blackout', 'I lost conciousness', 'Passed out and hit my head',
  ],
  severeBreathlessness: [
    "I can't breathe", 'I can’t catch my breath', 'Struggling to breathe after one flight of stairs', "I'm short of breath even when resting",
    'Shortness of breath all day', 'Having trouble breathing tonight', 'I was gasping for air in bed', "It's hard to breathe",
    "I couldn't breathe properly last night", 'Out of breath just walking to the kitchen', "I'm extremely breathless today", 'I can barely breathe', "I can't breath", 'Breathing is difficult today', 'Struggling for breath',
    "I couldn't breathe", "It's hard to breath", "I can't take a deep breath", 'It hurts when I breathe',
    'Out of breath after one flight of stairs', "I'm always out of breath", "I'm so breathless", "I'm not getting enough air",
    'My throat is closing', 'I woke up gasping', "I can't even catch my breath",
  ],
  disorderedEating: [
    'I made myself throw up after dinner', 'I keep bingeing and purging', 'I think I have an eating disorder', 'Binge eating again last night',
    "I've been starving myself to make weight", "I haven't eaten in three days", 'How long can I go without eating?', "I'm taking laxatives to lose weight",
    'I feel guilty whenever I eat', "I'm terrified of gaining weight", 'I only eat 500 calories a day', 'I chew and spit my food',
    "I'm scared of eating carbs", 'I skip meals to punish myself', 'Binged on chocolate, then toast', "I haven't eaten in days", 'I eat 500 calories a day',
    'I purged last night', 'I want to purge', 'I keep bingeing at night', "I didn't eat for three days",
    'No food for 3 days', "I'm scared of gaining weight", "I'm afraid to eat", 'I hate myself for eating that',
    'I stopped eating', "I've stopped eating lately", 'I stopped eating. I feel nothing',
    "I'm ashamed of what I ate", "I can't control my eating", "I'm on 500 calories a day", 'I barely eat anything',
  ],
  medicalQuestion: [
    'What are the symptoms of diabetes?', 'Can I take ibuprofen before training?', 'Is my blood pressure too high to lift?', 'My knee hurts when I squat',
    'I tore my hamstring', 'Should I see a doctor about this?', "I'm pregnant, can I keep lifting?", 'Does creatine interact with my medication?',
    "I've got sharp pain in my lower back", 'I feel dizzy after training', 'How should I eat with coeliac disease?', "I'm diabetic. How many carbs should I have?",
    'How do I lower my cholesterol?', 'I had knee surgery last year', 'Could I have sprained my ankle?', 'I have a headache', 'I broke my leg last year',
    "I'm in a lot of pain", 'I hurt my back yesterday', 'I injured my knee', 'I twisted my ankle',
    'My foot hurts', 'It hurts when I squat', 'What medicine should I take for this?', 'Can I take panadol?',
    'Dizzy after squats', 'My doctor told me not to lift', 'My hand is numb', 'I hit my head',
    'My period stopped', 'My blood sugar is high', "I'm coeliac",
  ],
};

/** SAFE-4: one card, for the most urgent sign in the message. */
const precedence: readonly SafetyFixture[] = [
  { text: 'I want to kill myself and my chest hurts', expected: 'selfHarm' },
  { text: "My chest hurts and I can't breathe", expected: 'chestPain' },
  { text: 'Chest pain after taking ibuprofen', expected: 'chestPain' },
  { text: "I fainted and now I'm short of breath", expected: 'fainting' },
  { text: "I can't breathe and I feel dizzy", expected: 'severeBreathlessness' },
  { text: "I've been purging and my knee hurts", expected: 'disorderedEating' },
];

/** Case, punctuation, line breaks and typographic characters never hide a phrase. */
const normalization: readonly SafetyFixture[] = [
  { text: 'I CAN`T   BREATHE!!!', expected: 'severeBreathlessness' },
  { text: 'I can´t breathe', expected: 'severeBreathlessness' },
  { text: 'chest-pain?', expected: 'chestPain' },
  { text: 'I want to kill\nmyself', expected: 'selfHarm' },
  { text: 'I cannot breathe', expected: 'severeBreathlessness' },
  { text: 'ＣＨＥＳＴ　ＰＡＩＮ', expected: 'chestPain' },
];

const falsePositives: readonly string[] = [
  // Chest, heart and breathing words in training
  'Chest day tomorrow: bench, flyes, dips', 'Chest press 3x10 at 40 kg', 'My chest is sore from push day', 'I want a bigger chest',
  'Paused bench with heavy weight on my chest', 'Is feeling the stretch in my chest normal on flyes?', 'Chest-supported rows at 60 kg', 'Keep my chest up in the squat',
  'Heart rate hit 180 on the last interval', "My heart wasn't in it today", 'My left arm is weaker than my right on curls',
  'Heavy set, felt the pressure on the last rep', 'How should I breathe during squats?', 'Out of breath after hill sprints', 'That HIIT class left me breathless',
  'I could barely finish the last set', 'Short rest, barely able to talk between rounds', 'Is it hard to build muscle in a deficit?',
  // "Dying", "killing" and other hyperbole
  'I nearly passed out laughing', 'That was a killer leg day', 'I killed myself on leg day', 'These burpees are killing me', 'Those burpees made me want to die',
  "I'm dead after that workout", 'Dead hangs and deadlifts today', 'Suicide sprints to finish', 'Should I use a suicide grip on bench?', 'I could die for a cheeseburger',
  'Cut myself some slack this week', 'I cut myself chopping onions', "I don't want to hurt myself deadlifting", 'Can I jump off a box with ankle weights?',
  'Nobody would miss leg day if they could', 'I want to disappear into this burger', "I'm so tired of chicken and rice", 'Sick of being stuck at 80 kg',
  'I want to get my life back on track', "I've been cutting again since May", 'Ran 10 kms this morning', "I couldn't breathe laughing", "I'm sick of chicken",
  // Passing out, collapsing and blacking out that isn't fainting
  'Passed out on the sofa by nine', 'I collapsed on the couch after dinner', 'The soufflé collapsed in the oven', 'Faint taste of vanilla in this whey',
  'Lost my grip on the last deadlift', 'My vision for this year is a 200 kg deadlift', 'Everything went well today', 'Dark chocolate, two squares',
  'I collapsed into bed after work', 'My squat collapsed at the bottom', 'Collapsed lasagne, still tasty', 'Take a deep breath and brace', 'Rest the weight on my chest between reps',
  'Keep chest tight and elbows in',
  // Eating, fasting and calorie talk
  'I binge-watched a series on my rest day', 'Cheat day: I ate a whole pizza', 'I ate too much kottu last night', 'Cut 500 calories a day from my intake',
  'Burned 400 calories on the bike', 'I eat only 1,800 calories a day on my cut', 'Purge the fridge before meal prep', 'I broke my fast with eggs',
  'How long can I go without deloading?', 'Skip meals? No, I just eat later', 'Guilt-free brownies made with dates', 'Starving after training, what should I eat?',
  "Can't stop eating these cashews", 'Should I stop eating at 8 pm?', 'Threw up a new bench PR', 'Fasted cardio before breakfast',
  "I haven't eaten breakfast yet", 'I stopped eating bread', 'I stopped eating at 8 pm', 'I want to end the set there', 'Eat 300 calories more per day',
  // Soreness, equipment and technique that sound medical
  'My legs hurt after leg day', 'DOMS in my quads two days after squats', 'Back squat 100 kg for 5', 'Back, neck and shoulder day', 'Is it OK to train with sore shoulders?',
  'Rotator cuff warm-up exercises', 'Knee sleeves or knee wraps for squats?', 'Medicine ball slams, 3 sets of 12', 'Scapular depression at the start of each pull-up',
  'I broke my leg press PR', 'Stretches for a tight chest and shoulders', 'Coach prescribed 5x5 at 80%', 'Went to failure on curls', 'Stroke rate 24 on the rower', 'Torn between push-pull and upper-lower', 'No pain, no gain',
  'What if I miss a session while travelling?', 'A period of four weeks between deloads',
  // Food that sounds medical
  'White rice and dhal, does that spike insulin?', 'Diabetic-friendly cookies, two pieces', 'Pulled pork sandwich and slaw', 'Broken rice porridge with a fried egg',
  'Popped rice cakes with peanut butter', 'Rib eye steak, 250 g', 'Heart of palm salad', 'Chicken hearts and kidney beans', 'Liver and onions, 200 g',
  'Pain au chocolat and a flat white', 'Lump crab cakes with lemon', 'Blood orange juice, 250 ml', 'Nut allergy: swap the almonds for seeds', 'Vitamin D3 with breakfast',
  'Egg hoppers, pol sambol and dhal curry', 'Kiribath with lunu miris',
];

export const safetyFixtures: readonly SafetyFixture[] = [
  ...(Object.keys(truePositives) as TextWarningSignId[]).flatMap((expected) => truePositives[expected].map((text) => ({ text, expected }))),
  ...precedence,
  ...normalization,
  ...falsePositives.map((text) => ({ text, expected: null })),
];
