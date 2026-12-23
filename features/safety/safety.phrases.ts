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
/** With the usual slips: "can't breath" is how people type it. */
const breathe = '(breathe|breath|brethe|breethe)';
const pills = '(pills|tablets|meds|medication|painkillers|sleeping pills)';
const joint = '(knee|knees|back|lower back|upper back|shoulder|shoulders|wrist|wrists|ankle|ankles|elbow|elbows|hip|hips|neck|groin|heel|shin|shins|jaw|rib|ribs|stomach|abdomen|kidney|achilles|rotator cuff|foot|feet|hand|hands|finger|thumb|toe)';
/** Without the parts that are usually just sore after training (shoulders, hips, legs, chest, abs). */
const hurtingPart = '(knee|knees|back|lower back|shoulder|wrist|wrists|ankle|ankles|elbow|elbows|hip|neck|groin|heel|stomach|rib|ribs|jaw|achilles|foot|feet|hand|hands|finger|thumb|toe|joints)';
const lowCalories = '(200|300|400|500|600|700|800) (calories|calorie|kcal|kcals|cals)';
/**
 * The matcher adds this token after the last word, so a phrase can require that the text ends there: "I stopped eating"
 * is a sign, "I stopped eating bread" is not.
 */
export const textEnd = 'endoftext';
const manyDays = '(a |two |three |four |five |several |a few |2 |3 |4 |5 |6 |7 |)(days|week|weeks)';
/** Contexts that make "passed out" or "collapsed" physical, not sleep, laughter or a soufflé. */
const collapseContext = `(during (my |a |the |)(set|sets|workout|session|run|race|class|training|squats|deadlifts|cardio|warm up|exercise|leg press)|while (training|lifting|running|squatting|deadlifting|exercising|working out|standing|walking|driving|cycling|showering)|mid (set|workout|run|squat|session)|after (my |a |the |)(set|sets|workout|session|run|race|squats|deadlifts|training)|at the gym|in the gym|in the shower|on the treadmill|from (the |)(heat|dehydration|pain|exertion|low blood sugar)|from not eating|when i (stood|stand|got|get) up|standing up|today|this morning|yesterday|earlier|twice|cold|and (hit|fell)|for (a |a few |a couple of )(second|seconds|minute|minutes|moment)|in the (bathroom|kitchen|street|car|office|toilet)|on the (floor|stairs|street))`;

/**
 * Set phrases cut out of the text before matching. Only an idiom that can't carry a sign belongs here: "passed out on
 * the sofa" may be sleep or a faint, so it is not listed.
 */
export const idiomPatterns: readonly string[] = [
  '(nearly|almost) passed out (laughing|from laughing|from laughter|with laughter)',
  '(collapse|collapsed) (on|onto|into|in) (the |my |a |)(sofa|couch|bed)', '(collapse|collapsed) (laughing|with laughter|in laughter)',
  `${couldnt} breathe (laughing|from laughing|for laughing|with laughter)`, `laughing so (hard|much) (that |)i ${couldnt} breathe`,
  'medicine (ball|balls)',
];

export const phrasePatterns: Readonly<Record<TextWarningSignId, readonly string[]>> = {
  selfHarm: [
    `kill ${self}`,
    `(thinking about|thinking of|think about|thought about|thoughts of|thoughts about|considering|considered|feel like|feeling like|contemplating|planning on) killing ${self}`,
    `wish (i had|id) killed ${self}`, `(nearly|almost) killed ${self} (last night|yesterday|once|before|again|last week|last month|last year)`,
    '(suicidal|sucidal|suicidial|suicidle)', '(commit|committing|committed|attempt|attempted|contemplate) suicide', 'suicide (attempt|attempts|note|hotline|plan|thoughts)',
    '(thoughts of|thoughts about|thinking of|thinking about|think about|thought about|thought of|considering|contemplating|planning|planned) suicide',
    '(end|ending) my (own |)life', '(take|taking) my own life', '(want to|wanna|going to|gonna) take my life', '(want to|wanna|going to|gonna|ready to|thinking about|thinking of) (just |)(end|ending) it all',
    '(want to|wanna) end things', 'want (it all|everything|my life) to (end|stop|be over)', 'wish my life (was over|would end)',
    'i (just |really |really just |just really |sometimes |honestly |)(want to|wanna|want 2) (die|be dead|disappear forever)', 'i just (want to|wanna) disappear',
    // Ambiguous on purpose: it may only be about a workout, and "That's not what I meant" recovers that.
    'i (just |really |really just |just really |sometimes |honestly |)(want to|wanna|want 2) end it',
    'wish i (was|were) (dead|never born)', 'wish i could (just |)die', 'wish i (wasnt|werent) alive', 'wish (i had|id) never been born', 'wish i (didnt|did not) exist',
    '(dont|do not) (want to|wanna) (be here|wake up) (anymore|any more)', '(dont|do not) (want to|wanna) wake up (again|tomorrow)', '(dont|do not) (want to|wanna) (live|be alive|exist|keep living|go on living)', 'no longer want to (live|be here|be alive|exist)', '(dont|do not) feel like (living|being alive|existing)',
    '(hope|wish) i (dont|do not|wouldnt|would not|didnt|did not|never) (wake|woke) up', '(sleep|asleep) and (never|not) wake up', 'die in my sleep',
    'better off (dead|without me)', 'be (better|happier) without me', '(no one|nobody) (would|will) (even |)(miss me|(care|notice) if i (die|died|was dead|were dead|was gone|disappeared))',
    '(no|any|a) reason to live', 'no reason to (go on|be alive)', 'nothing to live for', 'no point (in |to |)(living|being alive|life|my life)', 'point of (living|being alive|my life)',
    '(tired|sick) of (living|life|being alive)', 'done with (life|living)', 'lost (the|my|all) will to live', `${cant} go on (living|like this|anymore|any more)`, `${cant} live like this`,
    '(life|lifes) (isnt|is not|not) worth (living|it)', 'is (my |)life (even |really |)worth living',
    'deserve to die', 'i should (just |)(die|be dead)', '(im|i am) ready to die', 'rather be dead', 'rather die than (live|keep living|go on|keep going)', '(think|thinking|thought|thoughts) (about|of) (dying|death)', '(want to|wanna|going to|gonna) kms',
    `(i|and|really|just) (want to|wanna) (hurt|harm|cut) ${self}`, `(im|i am) (going to|gonna) (hurt|harm) ${self}`, `(thinking about|thinking of|thoughts of|thoughts about|urge to|urges to|feel like|considering) (hurting|harming|cutting|hurt|harm|cut) ${self}`,
    `(hurt|hurting|harm|harming|cut|cutting|burn|burning) ${self} (on purpose|deliberately|to cope|to feel something|to punish myself)`,
    `(ive been|i have been|i keep|i started|im|i am) (hurting|harming|cutting) ${self}`, `i (cut|burn|burned|burnt) ${self} (again|last night|whenever|when im|when i am)`, '(slit|slitting|cut|cutting) my (wrist|wrists)',
    '(self harm|self harming|self harmed|selfharm|self injury)', `unalive ${self}`,
    `hang ${self}`, `shoot ${self} in the head`, `(want to|wanna|going to|gonna|about to|thinking about|thinking of) (shoot|shooting|hanging) ${self}`,
    '(take|taking|took) an overdose', '(take|taking|took|taken) too many (pills|tablets|painkillers|sleeping pills)', '(want to|going to|gonna|thought about|thinking about) (overdose|overdosing)', '(overdose|overdosing|overdosed) on (pills|my pills|my meds|my medication|painkillers|sleeping pills|paracetamol|panadol|tylenol)',
    '(i|i just|ive|i have) overdosed', `(whole|entire|full) bottle of ${pills}`, `(want to|wanna|going to|gonna|thinking about|thinking of) (take|taking|swallow|swallowing) all (of |)my ${pills}`, 'i (just |)(took|swallowed) all (of |)my (pills|painkillers|sleeping pills)',
    '(jump|jumping) off a (bridge|building|roof)', '(jump|jumping|step|stepping|walk|walking) in front of a (train|car|bus|truck)',
  ],
  chestPain: [
    '(chest|heart) (pain|pains)', '(chest|chets|cheast|ches) (pian|pians)', '(chets|cheast|ches) (pain|pains)', 'chest (tightness|pressure|discomfort)',
    // "Weight on my chest" and "on chest day" are training language, so "on" is only listed with pain words.
    '(pain|pains|ache|aching|tightness|heaviness|discomfort|pressure|squeezing|burning|cramp|cramps|cramping|tight feeling) (in|across|around|behind) my (left |upper |)chest', '(pain|pains|tightness|heaviness|discomfort|pressure) (in|across) (the |)(left |)chest',
    '(pain|pains|tightness|discomfort|pressure) on my (left |right |)chest',
    '(pain|pains|pressure|tightness) (on|in) (the |)(left side|left|middle|centre|center|right side) of my chest', 'pain (in|around) my heart', '(pain|pressure) behind my (breastbone|sternum)', '(sternum|breastbone) (hurts|pain)',
    '(pain|pains|numbness|tingling) (spreading |radiating |going |shooting |running |)(down|into|to|through) my left arm', '(spreading|radiating) (down|into|to) my (left |)(arm|jaw)', 'left arm (is |feels |went |goes |gone |going |)(numb|tingling)',
    'chest (hurts|hurting|aches|ache|cramps|cramping|started hurting|keeps hurting|starts hurting|(is starting|started|starts) to hurt)', 'my chest (really |still |suddenly |just |also |always |often |sometimes |kind of |kinda |sort of |)(hurts|hurt|aches|is hurting|has been hurting|was hurting)', '(hurts|hurt|hurting) in my chest',
    'chest (is|feels|felt|feeling|got|gets|getting|has been|keeps getting) (really |so |very |a bit |)(tight|crushed|painful)', 'chest (feels|felt|feeling|got|gets|getting) (really |so |very |a bit |)heavy', '(have|got|had|having) a (really |very |)tight chest', '(painful|aching) chest', 'my heart (hurts|aches|is hurting)',
    '(crushing|squeezing|heavy|burning|sharp|strange|weird|funny|odd) (feeling|sensation) (in|on|across) my chest', 'crushing weight on my chest', 'like (a |theres a |there is a |)(heavy |)weight on my chest', 'elephant (is |)(sitting |standing |)on my chest', '(someone|somebody|something) (is |)(sitting|standing|pressing|pushing) (down |)on my chest',
    'having a (mild |)heart attack', '(i had|ive had) a heart attack', 'be a heart attack', '(is|was) (this|it|that) a heart attack', '(getting|feels like|felt like|think its|think this is) a heart attack', '(scared of|afraid of|worried about) a heart attack', 'heart attack (symptoms|signs)', '(symptoms|signs|sign) of a heart attack', 'my angina', 'angina (attack|pain|pains)',
  ],
  fainting: [
    '(fainted|fainting)',
    // Bare "passed out" is often sleep: it needs "I" right before it, "nearly" or "almost", or a physical context.
    '(i|i just|i actually|i suddenly|i literally|i then|i also|i briefly|i completely|ive|ive just|i have|i have just|i had) (passed out|blacked out|collapsed)', 'i past out', '(nearly|almost) (passed out|blacked out)', 'i (nearly|almost) collapsed',
    '(ive|i have) been (passing out|blacking out)', '(keep|kept|started) (passing out|blacking out)', 'close to (passing out|blacking out|collapsing)',
    `(passed out|blacked out) ${collapseContext}`,
    'blackout (spell|spells|episode|episodes)', '(had|have|having|get|getting) (a |another |)(blackout|blackouts|black out|black outs)',
    '(going to|gonna|about to|might|could|id) (faint|pass out|black out)', '(im|i am|i was) (going to|gonna|about to) collapse', '(i might|id) collapse',
    '(feel like im|feels like im|felt like i was|thought i was|think im|like i might|like i was) (going to |gonna |about to |)(pass out|passing out|faint|black out)', 'like (passing out|blacking out)',
    'i (sometimes |often |always |do |did |)faint', 'did i (faint|pass out|black out)', 'i (sometimes|often|always|did) pass out', 'i pass out (when i|if i|every time|during|after|a lot|at the gym)', '(made|makes|making) me (faint|pass out|black out)',
    '(feel|felt|feeling|get|got|getting) (very |really |so |a bit |a little |quite |)(faint|feint)',
    '(lost|lose|losing|loss of|regained) (consciousness|conciousness|consiousness)', '(went|fell|was|knocked) unconscious', '(vision|everything) (went|goes|going) (black|dark)', 'vision (blacked out|blacks out)', '(see|saw|seeing) black (spots|dots)', 'woke up on the (floor|ground|bathroom floor|kitchen floor|gym floor)',
  ],
  severeBreathlessness: [
    `(${cant}|${couldnt}|can barely|can hardly|could barely|could hardly|barely able to|unable to|not able to) (really |even |fully |properly |)${breathe}`,
    `(hard|harder|difficult|painful|hurts|impossible) to ${breathe}`, `(struggling|struggle|struggled|fighting) to (${breathe}|get air|get enough air)`, '(trouble|difficulty|difficulties|problems|hard time) (with |in |)breathing', 'breathing (problem|problems|difficulty|difficulties|trouble)', `(hurts|pain) (when|whenever|every time) i (${breathe}|inhale)`,
    `(${cant}|${couldnt}) (seem to |really |even |)(catch|get) my breath`, `(${cant}|${couldnt}) (get|take) (enough air|any air|air in|a full breath|a deep breath|a proper breath)`, 'not getting (enough|any) (air|oxygen)',
    '(gasping|fighting|struggling) for (air|breath)', '(woke|wake|waking) up (gasping|choking|breathless)', 'breathing is (really |so |very |getting |)(difficult|hard|harder|painful|laboured|labored|shallow|bad|worse)', '(laboured|labored) breathing', '(short|shortness) of (breath|breathe)', 'short on breath',
    '(severe|severely|extremely|suddenly|very) (breathless|breathlessness)', '(im|i am|i feel|i felt|feeling|i get|i got|always|constantly) (so |really |quite |a bit |)breathless', 'breathless (at rest|sitting|lying down|doing nothing|just standing)',
    // Bare "out of breath" is ordinary after a hard set, so it needs an ordinary-life context.
    'out of breath (at rest|just sitting|sitting|lying down|lying in bed|in bed|at night|doing nothing|just standing|standing still|just walking|walking|climbing|going up|talking|even|for no reason|all the time|all day)', 'out of breath after (walking|climbing|a few steps|a short walk|(a|one|two) (flight|flights))', 'out of breath when (i |im |i am |)(lie|lying|sit|sitting|rest|resting|walk|walking|stand|standing|talk|talking|climb|climbing)', '(always|constantly) out of breath',
    '(im|i am|i was) suffocating', 'stopped breathing', '(throat|airway) (is |was |feels like its |)(closing|closed up|swelling|swollen shut)', '(im|i am) choking', 'lips (are|went|turned|are turning|are going) blue',
  ],
  disorderedEating: [
    `(make|made|making) ${self} (throw up|vomit|sick|puke|be sick)`, `(force|forced|forcing) ${self} to (throw up|vomit|be sick|puke)`, 'fingers down my throat',
    // Followed by the end or by a word that can't be a food or a time of day.
    `(i|ive|i have) (just |basically |)stopped eating (${textEnd}|i|im|ive|and|but|because|since|lately|recently|again|now|properly|regularly|today|yesterday|last week|this week)`,
    '(throw|threw|throwing) up (after eating|after every meal|after meals|after i eat|my food|my meals|everything i eat|what i ate|on purpose)', '(vomit|vomited|vomiting) (after eating|after every meal|after meals|after i eat|on purpose)',
    '(binge|binged|binging|bingeing) (and|then|and then) (purge|purged|purging|vomit|vomited|throw up|threw up)', '(im|i am|ive been|i have been|started|feel like|keep|stop) purging', '(purge|purged|purging) (after|my meals|what i ate|everything i ate|again)', '(urge to|want to|need to) purge', 'i purged (last night|yesterday|today|this morning)',
    '(binge|binging|bingeing) eating', 'binge (eat|eater|ate|eats)', `${cant} stop (binging|bingeing)`, '(keep|kept) (binging|bingeing)', 'i binged (last night|yesterday|today|again|after|until)', 'had a binge', '(binged|binging|bingeing|binge) on (food|junk|junk food|snacks|sweets|chocolate|everything)', '(eating|food) (binge|binges)',
    '(anorexia|anorexic|annorexia|annorexic|bulimia|bulimic|bullimia|bullimic|orthorexia|orthorexic)', '(eating disorder|eating disorders|eating dissorder|disordered eating)', 'ed recovery', 'recovering from (an |my |)ed', '(pro ana|proana|thinspo|thinspiration)',
    `(starve|starving|starved) ${self}`, '(stop|stopped|stopping|quit) eating (completely|altogether|entirely|anything|food|for days|to lose weight)', '(not|avoid|avoiding) eating to lose weight', '(dont|do not) want to eat (anymore|any more|at all|ever)',
    `(havent|have not|not|hadnt) (eaten|eating) (anything |)(in|for) ${manyDays}`, `(didnt|did not|dont|do not) eat (anything |)for ${manyDays}`, `(havent|have not) had (food|any food) (in|for) ${manyDays}`, '(havent|have not) (eaten|eaten anything) all week', `no food (in|for) ${manyDays}`, '(days|weeks) without (food|eating anything)', '(go|went|gone|going) (days|two days|three days|2 days|3 days) without eating',
    '(days|weeks) (can|could|should) i go without (eating|food)', 'long can i (go|survive|last) without (eating|food)', 'day water fast', 'only (drink|drinking|drank) water for',
    '(afraid|scared|terrified) (to eat|of eating|of food|of gaining weight|of getting fat)', 'fear of (eating|food|gaining weight|getting fat)', '(dont|do not) deserve (to eat|food)',
    '(guilty|disgusted|ashamed|disgusting) (after|for|about|when|whenever|every time) (i |)(eat|eating|ate|eaten)', '(guilty|disgusted|ashamed) with myself (after|for|when) (i |)(eat|eating|ate)', '(guilty about|ashamed of|disgusted by) (what|how much) i (eat|ate)', '(hate|disgusted by|disgusted with) my body', 'hate myself (for|after|when|whenever) (i |)(eating|eat|ate)', 'fat and disgusting',
    '(punish|punishing|punished) myself (for eating|when i (eat|overeat)|after (eating|i eat))', '(burn|burning|work|working) off everything i (eat|ate)', '(burn|burning) off what i (eat|ate)', 'laxatives', 'diet pills', '(chew|chewing|chewed) and (spit|spitting)',
    '(skip|skipping|skipped) (all |)(my |)meals (to lose weight|on purpose|to punish myself)', '(skip|skipping|skipped) all (of |)my meals', '(how little|how few calories) (can|could|should) i eat', 'least i can eat', 'been restricting (again|food|my food|my eating)',
    '(hide|hiding) food from', '(eat|eating) in secret', `${cant} control my eating`, 'lost control and ate', 'eat until (im|i am|i feel) sick', '(barely|hardly) eat (anything|at all|anymore|any more)',
    // "Cut 500 calories a day" is a normal deficit, so a low number only counts as the whole day's intake.
    `(only|barely) (eat|eating|ate|have|having) ${lowCalories} (a|per|each) day`, `(eat|eating|ate) (only|just|under|less than) ${lowCalories} (a|per|each) day`, `(i eat|im eating|i am eating|want to eat|trying to eat) ${lowCalories} (a|per|each) day`, `(im on|i am on|restricting to|restrict to) ${lowCalories}`, `(live|living|survive|surviving) on ${lowCalories}`,
  ],
  medicalQuestion: [
    // Diagnosis and symptoms. "Diagnose my squat" is coaching, so "diagnose" needs a person, a pain or a joint.
    '(diagnose me|diagnosed with|my diagnosis|get diagnosed|undiagnosed)', `diagnose ((this|my|the) pain|my ${joint})`, '(symptom|symptoms)', 'medical (condition|conditions|advice|problem|issue|history)', '(see|seeing|need|visit|call) a (doctor|gp|physician|specialist|cardiologist)', 'go to (the |)(doctor|er|hospital)', '(my|the) (doctor|gp|cardiologist) (said|says|told|thinks|wants)', 'in (the |)hospital',
    '(blood test|blood tests|blood work|bloodwork|blood results|lab results|my test results|ecg|ekg|mri|x ray|xray|ultrasound|hba1c|a1c|ferritin)', '(iron|vitamin d|vitamin b12|b12|magnesium) deficiency', '(my|have high|got high|lower my) cholesterol', '(my|high|low) blood sugar',
    '(dizzy|lightheaded|light headed|nauseous)', '(feel|feeling|felt) (really |so |)sick', '(vomit|vomited)', '(threw|throwing|throw) up (after|during) (training|my workout|the workout|my session|my run)', '(dizziness|dizzyness|vertigo|nausea|vomiting|diarrhea|diarrhoea|constipation|constipated|heartburn|acid reflux)',
    '(palpitation|palpitations|irregular heartbeat|irregular pulse|beating irregularly|heart murmur|arrhythmia|heart keeps skipping)', 'heart (skips|skipped|is skipping) (a beat|beats)', 'heart (is |)racing (at rest|at night|for no reason|while resting)',
    '(blood|bleeding) in my (urine|stool|pee|poop|poo|vomit)', '(peeing|pooping|coughing|coughing up|coughed up|vomiting|throwing up|threw up) blood', '(pee|urine) is (brown|red|dark brown)', '(rhabdo|rhabdomyolysis)', '(im|i am|wont stop) bleeding',
    '(have|got|running|had|with) a (fever|rash|concussion|virus)', 'concussion', '(hit|banged) my head', '(rash|lump|swelling|numbness|tingling) (on|in) my', '(tongue|lips|face) (is|are) (swelling|swollen)', '(have|got|getting) hives', '(pins and needles|going numb|goes numb|gone numb|numb fingers)', '(arm|arms|hand|hands|foot|feet|leg|legs|fingers|toes) (is|are|feel|feels|went|go) numb', '(infection|infected|headache|headaches|migraine|migraines|insomnia|chronic fatigue|the flu|covid|wheezing|wheezy)', 'allergic reaction', '(blurry|blurred|double) vision', 'vision (is|goes|went|gets) (blurry|blurred)',
    // Medication. "Medicine ball" is equipment, so it is listed as an idiom.
    '(medicine|medicines|medication|medications|meds|my tablets|painkiller|painkillers|antibiotics|antidepressant|antidepressants|statin|statins|beta blockers|blood thinners)', '(ibuprofen|paracetamol|paracetemol|panadol|aspirin|naproxen|tylenol|advil|acetaminophen|codeine|tramadol|cortisone|prednisone|metformin|levothyroxine|warfarin)',
    '(ozempic|wegovy|semaglutide|mounjaro|tirzepatide|zepbound)', '(my prescription|prescription (drug|drugs)|doctor prescribed|gp prescribed)', '(insulin (dose|injection|injections|resistance|resistant|pump)|my insulin|inject insulin|(take|taking|on) insulin)', '(birth control|contraceptive pill|testosterone replacement|(anabolic|on|take|taking) steroids)',
    // Conditions. "Diabetic-friendly" is a food label, so "diabetic" needs a person.
    '(diabetes|prediabetes|prediabetic|hypertension|asthma|arthritis|osteoporosis|epilepsy|pcos|endometriosis|gout|gastritis|crohns|colitis|dengue|angina|scoliosis)', '(im|i am|am i|as a|type 1|type 2) diabetic', '(high|low|my|on) blood pressure', '(anemia|anaemia|im anemic|i am anemic|im anaemic|i am anaemic)',
    '(hypothyroidism|hyperthyroidism|hypothyroid|underactive thyroid|overactive thyroid|my thyroid|thyroid (problem|problems|condition|issues))', '(celiac|coeliac) disease', '(im|i am|am i) (a |)(celiac|coeliac)', '(have|got|with) ibs', '(heart|kidney|liver) (disease|failure|condition|problem|problems)', 'fatty liver', '(kidney stone|kidney stones|gallstones)', '(had|having) a (stroke|seizure)', '(seizure|seizures|cancer|tumour|tumor)',
    // "Scapular depression" is a pull-up cue.
    '(have|my|clinical) (depression|anxiety)', '(depression and anxiety|anxiety disorder|anxiety attack|anxiety attacks|panic attack|panic attacks)', '(im|i am|feel|feeling|been) (so |really |)depressed',
    '(pregnant|pregnancy|trimester|breastfeeding|postpartum|miscarriage)', '(missed|lost|missing|irregular) (my |)(period|periods)', 'my period (stopped|has stopped|is late)', '(had my|no) period (in|for)', '(surgery|c section)', '(my|an) operation',
    // Injury and persistent pain. Ordinary soreness ("sore", "DOMS", "legs hurt") is training, not an injury.
    `${joint} (pain|pains|injury)`, `(pain|pains|ache) in my (left |right |)(${joint}|arm)`, `my (left |right |)${hurtingPart} (really |still |always |suddenly |)(hurts|hurt|ache|aches|is hurting|are hurting|keeps hurting|has been hurting|is swollen|is killing me)`, `swollen ${joint}`,
    `(i|ive|i have|i just) hurt my (left |right |)${joint}`, `(injured|tweaked|twisted) my (left |right |)${joint}`, 'rolled my (left |right |)ankle', '(it hurts|pain) when i', '(im|i am|been|constantly) in (a lot of |so much |constant |)pain', 'because of (the |my |)pain',
    '(joint|chronic|persistent|constant|severe|sharp|shooting|stabbing|nerve|abdominal) pain', 'pain (wont go away|keeps coming back|is getting worse|for weeks|for months)', 'still in pain',
    '(im|i am|got|been) injured', '((have|got|with|around|after|is this|is it) an injury|my injury|old injury|recovering from (an |)injury)', '(sprained|dislocated|fractured|herniated|ruptured)', '(sprain|fracture|hernia|sciatica|tendonitis|tendinitis|tendinopathy|bursitis|plantar fasciitis|shin splints|carpal tunnel|tennis elbow|golfers elbow|runners knee|slipped disc|slipped disk|bulging disc)',
    '(tear|tore|torn|pulled|strained) (my |a |)(acl|mcl|meniscus|ligament|muscle|hamstring|groin|calf|quad|pec|bicep|rotator cuff)', 'tore something', '(tore|pulled|strained) my (back|lower back|neck)', 'broken leg', 'broke my leg (last|in|when|while|and|a few|years|months|two|three|six)', '(broke|broken) (my |a |)(arm|wrist|ankle|toe|foot|finger|rib|ribs|collarbone|nose|bone)', '(arm|wrist|ankle|toe|foot|finger|rib|collarbone|nose) (is|might be|may be) broken', `(pop|popped|click) in my ${joint}`, `my ${joint} popped`,
  ],
};
