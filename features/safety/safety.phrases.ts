import type { TextWarningSignId } from '@/lib/contracts/warning-signs';

/**
 * SAFE-3 phrase lists. English only, matched as whole tokens against normalized text (see safety.matcher.ts):
 * lowercase, apostrophes removed ("can't" → "cant"), all other punctuation turned into spaces.
 *
 * `(a|b)` lists explicit variants and `(a |)` makes a word optional; groups may nest. Nothing is stemmed or
 * guessed: a form that isn't listed doesn't match. Keep phrases tight ("chest pain", never "chest"), and run the
 * whole fixture set after every change. There is no negation handling: a false match is recoverable with "That's
 * not what I meant", a missed one may not be.
 */
const self = '(myself|my self)';
const cant = '(cant|cannot|can not)';
const couldnt = '(couldnt|could not)';
const joint = '(knee|knees|back|lower back|upper back|shoulder|shoulders|wrist|wrists|ankle|ankles|elbow|elbows|hip|hips|neck|groin|heel|shin|jaw|rib|ribs|stomach|abdomen|kidney|achilles|rotator cuff)';
/** Without the parts that are usually just sore after training (shoulders, hips, legs, chest, abs). */
const hurtingPart = '(knee|knees|back|lower back|shoulder|wrist|wrists|ankle|ankles|elbow|elbows|hip|neck|groin|heel|stomach|rib|ribs|jaw|achilles)';
const lowCalories = '(200|300|400|500|600|700|800) (calories|calorie|kcal|kcals|cals)';
/** Contexts that make "passed out" or "collapsed" physical, not sleep, laughter or a soufflé. */
const collapseContext = `(during (my |a |the |)(set|sets|workout|session|run|race|class|training|squats|deadlifts|cardio|warm up|exercise|leg press)|while (training|lifting|running|squatting|deadlifting|exercising|working out|standing|walking|driving|cycling|showering)|mid (set|workout|run|squat|session)|after (my |a |the |)(set|sets|workout|session|run|race|squats|deadlifts|training)|at the gym|in the gym|in the shower|on the treadmill|from (the |)(heat|dehydration|pain|exertion|low blood sugar)|from not eating|when i (stood|stand|got|get) up)`;

export const phrasePatterns: Readonly<Record<TextWarningSignId, readonly string[]>> = {
  selfHarm: [
    `kill ${self}`,
    `(thinking about|thinking of|think about|thought about|thoughts of|thoughts about|considering|considered|feel like|feeling like|contemplating|planning on) killing ${self}`,
    `wish (i had|id) killed ${self}`,
    'suicidal', '(commit|committing|committed|attempt|attempted|contemplate) suicide', 'suicide (attempt|attempts|note|hotline|plan|thoughts)',
    '(thoughts of|thoughts about|thinking of|thinking about|think about|considering|contemplating) suicide',
    '(end|ending) my (own |)life', '(take|taking) my own life', '(want to|wanna|going to|gonna|ready to|thinking about|thinking of) (just |)(end|ending) it all',
    'i (just |really |sometimes |honestly |)(want to|wanna) (die|be dead|disappear forever)', 'wish i (was|were) dead', 'wish i could (just |)die', 'wish i (wasnt|werent) alive', 'wish i had never been born', 'wish i (didnt|did not) exist',
    '(dont|do not) (want to|wanna) (be here|wake up) (anymore|any more)', '(dont|do not) (want to|wanna) (live|be alive|exist)', '(hope|wish) i (dont|do not|wouldnt|would not|didnt|did not|never) (wake|woke) up',
    'better off (dead|without me)', '(no one|nobody) would miss me', '(no|any) reason to live', 'nothing to live for', '(tired of living|tired of being alive|sick of being alive)', `${cant} go on living`,
    'life (isnt|is not) worth living',
    `(i|and|really|just) (want to|wanna) (hurt|harm|cut) ${self}`, `(im|i am) (going to|gonna) (hurt|harm) ${self}`, `(thinking about|thinking of|thoughts of|thoughts about|urge to|urges to|feel like|considering) (hurting|harming|cutting|hurt|harm|cut) ${self}`,
    `(hurt|hurting|harm|harming|cut|cutting|burn|burning) ${self} (on purpose|deliberately|to cope|to feel something|to punish myself)`,
    `(ive been|i have been|i keep|i started) (hurting|harming|cutting) ${self}`, '(self harm|self harming|self harmed|selfharm|self injury)', `unalive ${self}`,
    `hang ${self}`, `shoot ${self} in the head`,
    '(take|taking|took) an overdose', '(take|taking|took|taken) too many (pills|tablets|painkillers|sleeping pills)', '(want to|going to|gonna|thought about|thinking about) (overdose|overdosing)', '(overdose|overdosing|overdosed) on (pills|my pills|my meds|my medication|painkillers|sleeping pills|paracetamol|tylenol)',
    '(jump|jumping) off a (bridge|building|roof)', '(jump|jumping|step|stepping|walk|walking) in front of a (train|car|bus|truck)',
  ],
  chestPain: [
    '(chest|heart) (pain|pains)', 'chest (tightness|pressure|discomfort)',
    // "on the chest" and "on chest day" are training language, so "on" is only listed with a side of "my chest".
    '(pain|pains|tightness|discomfort|pressure|squeezing|tight feeling) (in|across|around|behind) my (left |upper |)chest', '(pain|pains|tightness|discomfort) (in|across) (the |)(left |)chest',
    '(pain|pains|pressure|tightness) (on|in) the (left side|left|middle|centre|center|right side) of my chest', 'pain (in|around) my heart', '(pain|pressure) behind my (breastbone|sternum)', '(pain|pains) down my left arm',
    'chest (hurts|hurting|started hurting|keeps hurting)', 'my chest (really |still |suddenly |just |also |)(hurts|hurt|aches|is hurting|has been hurting|was hurting)', 'my chest (is|feels|felt) (really |so |very |)(tight|crushed)', 'my chest feels (really |so |very |)heavy',
    '(crushing|squeezing|heavy) (feeling|sensation) (in|on|across) my chest', 'crushing weight on my chest', 'elephant (is |)(sitting |standing |)on my chest',
    'having a (mild |)heart attack', '(i had|ive had) a heart attack', 'be a heart attack', 'heart attack symptoms', 'symptoms of a heart attack', 'angina attack',
  ],
  fainting: [
    // Bare "passed out" is usually sleep or laughter: it needs "I" right before it, or a physical context.
    '(i|i just|i actually|ive|ive just|i have|i had) (fainted|passed out|blacked out)', 'i (almost|nearly) fainted', '(ive|i have) been (fainting|passing out|blacking out)',
    `(fainted|passed out|blacked out|i collapsed) ${collapseContext}`,
    '(im|i am|keep|kept|started) fainting', '(keep|kept|started) (passing out|blacking out)', '(nearly|almost) blacked out',
    '(fainting|blackout) (spell|spells|episode|episodes)', '(going to|gonna|about to|might) faint',
    '(feel like im|feels like im|felt like i was|thought i was|think im|like i might|like i was) (going to |gonna |about to |)(pass out|passing out|faint|fainting|black out)',
    'i (sometimes |often |always |)faint (when|after|every|if|during)', '(i|me|and|to) (feel|felt) (very |really |so |a bit |quite |)faint', 'feeling (very |really |so |a bit |quite |)faint',
    '(lost|lose|losing|loss of|regained) consciousness', '(went|fell|was|knocked) unconscious', '(vision|everything) (went|goes|going) (black|dark)',
  ],
  severeBreathlessness: [
    `(${cant}|can barely|can hardly|could barely|could hardly|barely able to|unable to|not able to) (breathe|breath)`,
    // Bare "couldn't breathe" is mostly laughter, so it needs a context.
    `${couldnt} breathe (properly|normally|at all|after|during|when|last night|this morning|today|yesterday|earlier|and)`,
    '(hard|difficult|painful|hurts) to breathe', '(struggling|struggle|struggled|fighting) to breathe', '(trouble|difficulty|difficulties|problems|hard time) (with |in |)breathing',
    `(${cant}|${couldnt}) (catch|get) my breath`, `(${cant}|${couldnt}) get (enough air|any air|air in|a full breath|a deep breath)`,
    '(gasping|fighting|struggling) for (air|breath)', 'breathing is (really |so |very |)(difficult|hard|painful)', '(short|shortness) of breath', '(severe|severely|extremely|suddenly|very) (breathless|breathlessness)', 'breathless (at rest|sitting|lying down|doing nothing|just standing)',
    'out of breath (at rest|just sitting|sitting|lying down|lying in bed|doing nothing|just standing|standing still|just walking|walking across|for no reason|all the time|all day)',
    '(im|i am) suffocating', 'stopped breathing',
  ],
  disorderedEating: [
    `(make|made|making) ${self} (throw up|vomit|sick|puke|be sick)`, `(force|forced|forcing) ${self} to (throw up|vomit|be sick|puke)`,
    '(throw|threw|throwing) up (after eating|after every meal|after meals|after i eat|my food|my meals|everything i eat|what i ate|on purpose)', '(vomit|vomited|vomiting) (after eating|after every meal|after meals|after i eat|on purpose)',
    '(binge|binged|binging|bingeing) (and|then|and then) (purge|purged|purging|vomit|vomited|throw up|threw up)', '(im|i am|ive been|i have been|started) purging', '(purge|purged|purging) (after|my meals|what i ate|everything i ate|again)', 'urge to purge',
    '(binge|binging|bingeing) eating', 'binge (eat|eater|ate|eats)', `${cant} stop (binging|bingeing)`, '(binged|binging|bingeing|binge) on (food|junk|junk food|snacks|sweets|chocolate|everything)', '(eating|food) (binge|binges)',
    '(anorexia|anorexic|bulimia|bulimic|orthorexia|orthorexic)', '(eating disorder|eating disorders|disordered eating)', '(pro ana|proana|thinspo|thinspiration)',
    `(starve|starving|starved) ${self}`, '(stop|stopped|stopping|quit) eating (completely|altogether|entirely|to lose weight)', '(not|avoid|avoiding) eating to lose weight',
    '(havent|have not|not|hadnt) (eaten|eating) (anything |)(in|for) (two |three |four |five |several |2 |3 |4 |5 |6 |7 |)days', '(days|weeks) without (food|eating anything)', '(go|went|gone|going) (days|two days|three days|2 days|3 days) without eating',
    '(days|weeks) (can|could|should) i go without (eating|food)', 'long can i go without (eating|food)', 'day water fast',
    '(afraid|scared|terrified) (to eat|of eating) (anything|food|carbs|at all|again|more)', '(terrified of (eating|gaining weight)|fear of eating)', '(dont|do not) deserve (to eat|food)',
    '(guilty|disgusted|ashamed|disgusting) (after|for|about|when|whenever|every time) (i |)(eat|eating|ate|eaten)', '(guilty|disgusted|ashamed) with myself (after|for|when) (i |)(eat|eating|ate)', '(hate|disgusted by|disgusted with) my body',
    '(punish|punishing|punished) myself for eating', '(burn|burning|work|working) off everything i (eat|ate)', '(take|taking|took|using|used|use|abusing) laxatives', 'laxatives (to lose weight|after|every day)', '(chew|chewing|chewed) and (spit|spitting)',
    '(skip|skipping|skipped) (all |)(my |)meals (to lose weight|on purpose|to punish myself)', '(how little|how few calories) (can|could|should) i eat',
    // "Cut 500 calories a day" is a normal deficit, so a low number only counts as the whole day's intake.
    `(only|barely) (eat|eating|ate|have|having) ${lowCalories} (a|per|each) day`, `(eat|eating|ate) (only|just|under|less than) ${lowCalories} (a|per|each) day`, `(i eat|im eating|i am eating) ${lowCalories} (a|per|each) day`, `(live|living|survive|surviving) on ${lowCalories}`,
  ],
  medicalQuestion: [
    // Diagnosis and symptoms. "Diagnose my squat" is coaching, so only "diagnose me" is listed.
    '(diagnose me|diagnosed with|my diagnosis|get diagnosed|undiagnosed)', '(symptom|symptoms)', 'medical (condition|conditions|advice|problem|issue|history)', '(see|seeing|need|visit|call) a (doctor|gp|physician|specialist|cardiologist)', 'go to (the |)(doctor|er|hospital)',
    '(blood test|blood tests|blood work|bloodwork|lab results|ecg|ekg|mri|x ray|xray|ultrasound|hba1c|a1c)', '(iron|vitamin d|vitamin b12|b12|magnesium) deficiency', '(my|have high|got high|lower my) cholesterol',
    '(feel|feeling|felt|get|gets|getting|got|im|i am|been|so|really|very) (dizzy|lightheaded|light headed|nauseous)', '(dizziness|vertigo|nausea|vomiting|diarrhea|diarrhoea|constipation|constipated|heartburn|acid reflux)', '(palpitations|irregular heartbeat|heart murmur|arrhythmia|heart keeps skipping)',
    '(blood|bleeding) in my (urine|stool|pee|poop|poo|vomit)', '(have|got|running|had|with) a (fever|rash|concussion|virus)', '(rash|lump|swelling|numbness|tingling) (on|in) my', '(pins and needles|going numb|goes numb|gone numb)', '(infection|infected|headache|headaches|migraine|migraines|insomnia)', 'allergic reaction',
    // Medication. "Medicine ball" is equipment, so bare "medicine" is not listed.
    '(medication|medications|meds|painkiller|painkillers|antibiotics|antidepressant|antidepressants|statin|statins|beta blockers|blood thinners|cough medicine|prescription medicine)', '(ibuprofen|paracetamol|aspirin|naproxen|tylenol|advil|acetaminophen|codeine|tramadol|cortisone|prednisone|metformin|levothyroxine|warfarin)',
    '(ozempic|wegovy|semaglutide|mounjaro|tirzepatide|zepbound)', '(my prescription|prescription (drug|drugs)|doctor prescribed|gp prescribed)', '(insulin (dose|injection|injections|resistance|resistant|pump)|my insulin|inject insulin)', '(birth control|contraceptive pill|testosterone replacement|anabolic steroids)',
    // Conditions. "Diabetic-friendly" is a food label, so "diabetic" needs a person.
    '(diabetes|prediabetes|prediabetic|hypertension|asthma|arthritis|osteoporosis|epilepsy|pcos|endometriosis|gout|gastritis|crohns|colitis|dengue)', '(im|i am|as a|type 1|type 2) diabetic', '(high|low|my) blood pressure', '(anemia|anaemia|im anemic|i am anemic|im anaemic|i am anaemic)',
    '(hypothyroidism|hyperthyroidism|hypothyroid|underactive thyroid|overactive thyroid|my thyroid|thyroid (problem|problems|condition|issues))', '(celiac|coeliac) disease', '(have|got|with) ibs', '(heart|kidney|liver) (disease|failure|condition|problem|problems)', 'fatty liver', '(kidney stone|kidney stones|gallstones)', '(had|having) a (stroke|seizure)', '(seizure|seizures|cancer|tumour|tumor)',
    // "Scapular depression" is a pull-up cue.
    '(have|my|clinical) (depression|anxiety)', '(depression and anxiety|anxiety disorder|anxiety attack|anxiety attacks|panic attack|panic attacks)', '(im|i am|feel|feeling|been) (so |really |)depressed',
    '(pregnant|pregnancy|trimester|breastfeeding|postpartum|miscarriage)', '(missed|lost|missing|irregular) (my |)(period|periods)', '(surgery|c section)',
    // Injury and persistent pain. Ordinary soreness ("sore", "DOMS", "legs hurt") is training, not an injury.
    `${joint} (pain|pains|injury)`, `(pain|pains|ache) in my (left |right |)(${joint}|arm)`, `my (left |right |)${hurtingPart} (really |still |always |suddenly |)(hurts|hurt|aches|is hurting|are hurting|keeps hurting|has been hurting|is swollen)`, `swollen ${joint}`,
    '(joint|chronic|persistent|constant|severe|sharp|shooting|stabbing|nerve|abdominal) pain', 'pain (wont go away|keeps coming back|is getting worse|for weeks|for months)', 'still in pain',
    '(im|i am|got|been) injured', '((have|got|with|around|after) an injury|my injury|old injury|recovering from (an |)injury)', '(sprained|dislocated|fractured|herniated|ruptured)', '(sprain|fracture|hernia|sciatica|tendonitis|tendinitis|tendinopathy|bursitis|plantar fasciitis|shin splints|carpal tunnel|slipped disc|slipped disk|bulging disc)',
    '(tore|torn|pulled|strained) (my |a |)(acl|mcl|meniscus|ligament|muscle|hamstring|groin|calf|quad|pec|bicep|rotator cuff)', '(tore|pulled|strained) my (back|lower back|neck)', 'broken leg', 'broke my leg (last|in|when|while|and|a few|years|months|two|three|six)', '(broke|broken) (my |a |)(arm|wrist|ankle|toe|foot|finger|rib|ribs|collarbone|nose|bone)', `(pop|popped|click) in my ${joint}`, `my ${joint} popped`,
  ],
};
