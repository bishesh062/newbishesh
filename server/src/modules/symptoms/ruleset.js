/**
 * Symptom assessment rule set.
 *
 * STATUS: DRAFT — NOT CLINICALLY REVIEWED.
 * This rule set was written from general, widely published first-aid and triage guidance
 * (danger signs that need emergency care, when to see a doctor). It has not been reviewed by a
 * licensed clinician. It must be reviewed and signed off (recorded through the admin
 * "Symptom rules" page) before the platform is used with real patients. Until a review is
 * recorded for this exact version, every result says that the rules are unreviewed.
 *
 * The engine only ranks urgency and suggests what kind of care to seek. It never names a
 * disease, never recommends a medicine, and always tells the person to seek emergency care
 * when a danger sign is present.
 *
 * Synonyms include romanised and Devanagari Nepali terms; these also need review by
 * Nepali-speaking clinicians.
 *
 * Any change to the rules must bump `version` so earlier reviews no longer apply.
 */

export const RULESET_VERSION = '2026.12-draft.1';

/** Urgency levels, most urgent first. */
export const LEVELS = Object.freeze(['emergency', 'urgent', 'soon', 'self_care']);

/**
 * Danger signs. Asked first, as yes/no questions, before anything else. Any "yes" (or a
 * matching phrase in free text) gives an emergency result immediately.
 */
export const RED_FLAGS = [
  {
    id: 'unresponsive',
    question: 'Is the person unconscious, unresponsive, or very hard to wake?',
    advice: 'Check they are breathing. If they are breathing, place them on their side. Get emergency help now.',
    keywords: ['unconscious', 'unresponsive', 'not waking up', 'wont wake up', "won't wake up", 'passed out', 'behos*', 'बेहोस*'],
  },
  {
    id: 'severe_breathing',
    question: 'Severe difficulty breathing, gasping, choking, or blue or grey lips?',
    advice: 'Help the person sit upright and loosen tight clothing. Get emergency help now.',
    keywords: ["can't breathe", 'cant breathe', 'cannot breathe', 'unable to breathe', 'struggling to breathe', 'gasping', 'choking', 'blue lips', 'lips turning blue'],
  },
  {
    id: 'chest_pain',
    question: 'Chest pain, pressure or tightness (especially with sweating, nausea, or pain spreading to the arm, jaw or back)?',
    advice: 'Stop all activity and sit down. Get emergency help now. Do not drive yourself.',
    keywords: ['chest pain', 'chest pressure', 'chest tightness', 'tight chest', 'heart attack', 'chhati* dukh*', 'chati* dukh*', 'chhaati* dukh*', 'chhati* kas*', 'छाती* दुख*', 'छाती* कस*'],
  },
  {
    id: 'stroke_signs',
    question: 'Sudden face drooping, weakness or numbness of an arm or leg (especially on one side), slurred speech, or sudden confusion?',
    advice: 'Note the time the symptoms started — doctors will need it. Get emergency help now.',
    keywords: ['face drooping', 'facial droop', 'slurred speech', 'cannot speak', "can't speak", 'one side weak', 'weakness on one side', 'numbness on one side', 'paralysis', 'paralysed', 'paralyzed', 'stroke'],
  },
  {
    id: 'severe_bleeding',
    question: 'Severe bleeding that does not stop with firm pressure?',
    advice: 'Press firmly on the wound with a clean cloth and keep pressing. Get emergency help now.',
    keywords: ['heavy bleeding', 'severe bleeding', 'bleeding wont stop', "bleeding won't stop", 'bleeding will not stop', 'losing a lot of blood'],
  },
  {
    id: 'seizure',
    question: 'A seizure (fit) happening now, lasting more than 5 minutes, or a first-ever seizure?',
    advice: 'Move hard objects away and do not put anything in the mouth. Place the person on their side once the jerking stops. Get emergency help now.',
    keywords: ['seizure', 'seizures', 'convulsion', 'convulsions', 'fitting', 'having a fit'],
  },
  {
    id: 'self_harm',
    question: 'Thoughts of suicide, or of seriously harming yourself or someone else?',
    advice: 'You deserve support right now. If you are in immediate danger, contact emergency services or go to the nearest hospital. Stay with someone you trust and remove anything you could use to harm yourself.',
    keywords: ['suicide', 'suicidal', 'kill myself', 'end my life', 'want to die', 'harm myself', 'hurt myself', 'self harm', 'atmahatya', 'आत्महत्या'],
  },
  {
    id: 'poisoning',
    question: 'Possible poisoning, overdose, pesticide exposure, or a snake bite?',
    advice: 'Keep the person still and calm. Take the container or the name of the substance with you. For a snake bite, keep the bitten limb still and do not cut or suck the wound. Get emergency help now.',
    keywords: ['poison', 'poisoned', 'poisoning', 'overdose', 'pesticide', 'insecticide', 'snake bite', 'snakebite', 'bitten by a snake', 'snake bit', 'bish', 'विष', 'sarp* tok*', 'सर्प* टोक*'],
  },
  {
    id: 'anaphylaxis',
    question: 'Swelling of the face, lips, tongue or throat, or a severe allergic reaction?',
    advice: 'If the person has a prescribed adrenaline auto-injector, help them use it. Get emergency help now.',
    keywords: ['swollen lips', 'swollen tongue', 'tongue swelling', 'throat swelling', 'throat closing', 'anaphylaxis', 'severe allergic reaction'],
  },
  {
    id: 'major_injury',
    question: 'A serious injury: road accident, fall from a height, deep wound, severe burn, or a head injury with vomiting, drowsiness or confusion?',
    advice: 'Do not move someone who may have a neck or back injury unless they are in danger. Get emergency help now.',
    keywords: ['road accident', 'car accident', 'bike accident', 'hit by a', 'fell from', 'fall from height', 'severe burn', 'head injury', 'deep cut', 'deep wound', 'stabbed', 'gunshot'],
  },
  {
    id: 'pregnancy_danger',
    question: 'Pregnant, or recently gave birth, with heavy bleeding, severe abdominal pain, fits, severe headache with blurred vision, or the baby moving much less?',
    advice: 'Go to a hospital with a maternity service now.',
    keywords: ['bleeding during pregnancy', 'pregnant and bleeding', 'baby not moving', 'baby stopped moving', 'water broke', 'waters broke'],
  },
  {
    id: 'meningitis_signs',
    question: 'Fever with a stiff neck, a rash that does not fade when pressed, or unusual drowsiness?',
    advice: 'Get emergency help now.',
    keywords: ['rash that does not fade', "rash that doesn't fade", 'non blanching rash'],
  },
  {
    id: 'severe_dehydration',
    question: 'Signs of severe dehydration: no urine for 8 hours or more, very dry mouth, sunken eyes, or unable to keep any fluids down?',
    advice: 'Keep giving small, frequent sips of safe fluids or oral rehydration solution (ORS) on the way. Go to a hospital now.',
    keywords: ['no urine', 'not peeing', 'sunken eyes', 'cannot keep fluids down', "can't keep fluids down", 'cant keep water down'],
  },
  {
    id: 'gi_bleeding',
    question: 'Vomiting blood, or passing black, tarry stools?',
    advice: 'Get emergency help now.',
    keywords: ['vomiting blood', 'blood in vomit', 'vomited blood', 'black stool', 'black stools', 'tarry stool', 'ragat* banta', 'ragat* baanta', 'रगत* बान्ता'],
  },
  {
    id: 'thunderclap_headache',
    question: 'A sudden, severe headache — the worst you have ever had?',
    advice: 'Get emergency help now.',
    keywords: ['worst headache', 'thunderclap', 'sudden severe headache'],
  },
];

/**
 * Symptoms people can select (or that are recognised in free text). `system` is used to
 * suggest the kind of doctor to see.
 */
export const SYMPTOMS = [
  { id: 'fever', label: 'Fever', system: 'general', synonyms: ['fever', 'feverish', 'high temperature', 'temperature', 'jwaro', 'jworo', 'ज्वरो'] },
  { id: 'cough', label: 'Cough', system: 'respiratory', synonyms: ['cough', 'coughing', 'khoki', 'खोकी'] },
  { id: 'sore_throat', label: 'Sore throat', system: 'ent', synonyms: ['sore throat', 'throat pain', 'painful throat', 'ghanti* dukh*', 'ghaanti* dukh*', 'घाँटी* दुख*'] },
  { id: 'runny_nose', label: 'Runny or blocked nose, sneezing', system: 'ent', synonyms: ['runny nose', 'blocked nose', 'stuffy nose', 'sneezing', 'common cold', 'rugha', 'रुघा'] },
  { id: 'shortness_of_breath', label: 'Shortness of breath', system: 'respiratory', synonyms: ['shortness of breath', 'short of breath', 'breathless', 'breathlessness', 'difficulty breathing', 'hard to breathe', 'sas* fer* garo', 'sas* pher* garo', 'sas* fer* gaaro', 'sas* pher* gaaro', 'saas* fer* garo', 'saas* pher* garo', 'सास* फेर* गाह्रो', 'सास* फेर* गार्हो'] },
  { id: 'wheezing', label: 'Wheezing', system: 'respiratory', synonyms: ['wheezing', 'wheeze', 'whistling breath'] },
  { id: 'chest_pain', label: 'Chest pain or tightness', system: 'cardio', synonyms: [] },
  { id: 'palpitations', label: 'Fast or irregular heartbeat', system: 'cardio', synonyms: ['palpitations', 'heart racing', 'racing heart', 'fast heartbeat', 'irregular heartbeat', 'pounding heart'] },
  { id: 'headache', label: 'Headache', system: 'neuro', synonyms: ['headache', 'head ache', 'head pain', 'tauko* dukh*', 'टाउको* दुख*'] },
  { id: 'dizziness', label: 'Dizziness or light-headedness', system: 'neuro', synonyms: ['dizzy', 'dizziness', 'lightheaded', 'light headed', 'vertigo', 'ringata', 'रिंगटा'] },
  { id: 'numbness', label: 'Numbness or tingling', system: 'neuro', synonyms: ['numbness', 'numb', 'tingling', 'pins and needles'] },
  { id: 'confusion', label: 'Confusion or unusual drowsiness', system: 'neuro', synonyms: ['confused', 'confusion', 'disoriented', 'very drowsy'] },
  { id: 'stiff_neck', label: 'Stiff neck', system: 'neuro', synonyms: ['stiff neck', 'neck stiffness'] },
  { id: 'abdominal_pain', label: 'Stomach (abdominal) pain', system: 'gi', synonyms: ['stomach pain', 'stomach ache', 'stomachache', 'abdominal pain', 'belly pain', 'tummy pain', 'pet* dukh*', 'पेट* दुख*'] },
  { id: 'nausea', label: 'Nausea', system: 'gi', synonyms: ['nausea', 'nauseous', 'feel sick', 'feeling sick', 'waak waak', 'वाक वाक'] },
  { id: 'vomiting', label: 'Vomiting', system: 'gi', synonyms: ['vomiting', 'vomit', 'vomited', 'throwing up', 'banta', 'baanta', 'बान्ता'] },
  { id: 'diarrhoea', label: 'Diarrhoea (loose or watery stools)', system: 'gi', synonyms: ['diarrhoea', 'diarrhea', 'loose stool', 'loose stools', 'loose motion', 'loose motions', 'watery stool', 'watery stools', 'pakhala', 'disa pakhala', 'पखाला'] },
  { id: 'constipation', label: 'Constipation', system: 'gi', synonyms: ['constipation', 'constipated', 'cannot pass stool'] },
  { id: 'blood_in_stool', label: 'Blood in stool', system: 'gi', synonyms: ['blood in stool', 'bloody stool', 'bloody stools', 'rectal bleeding', 'blood in poo'] },
  { id: 'jaundice', label: 'Yellow eyes or skin', system: 'gi', synonyms: ['yellow eyes', 'yellow skin', 'jaundice', 'pahelo rog', 'पहेंलो रोग'] },
  { id: 'dehydration_signs', label: 'Very thirsty, dry mouth, or passing little urine', system: 'general', synonyms: ['very thirsty', 'dry mouth', 'little urine', 'dark urine', 'not urinating much'] },
  { id: 'burning_urination', label: 'Pain or burning when passing urine', system: 'urology', synonyms: ['burning urine', 'burning urination', 'pain when urinating', 'painful urination', 'burning when peeing', 'pisab* pol*', 'पिसाब* पोल*'] },
  { id: 'frequent_urination', label: 'Passing urine much more often', system: 'urology', synonyms: ['frequent urination', 'urinating often', 'peeing a lot', 'bar bar pisab'] },
  { id: 'back_pain', label: 'Back pain', system: 'musculoskeletal', synonyms: ['back pain', 'backache', 'lower back pain', 'kammar* dukh*', 'dhaad* dukh*', 'dhad* dukh*', 'ढाड* दुख*', 'कम्मर* दुख*'] },
  { id: 'joint_pain', label: 'Joint pain or swelling', system: 'musculoskeletal', synonyms: ['joint pain', 'knee pain', 'swollen joint', 'joints hurt', 'jorni* dukh*', 'जोर्नी* दुख*'] },
  { id: 'minor_injury', label: 'Minor injury (sprain, bruise, small cut)', system: 'musculoskeletal', synonyms: ['sprain', 'sprained', 'twisted ankle', 'bruise', 'small cut', 'minor cut'] },
  { id: 'rash', label: 'Skin rash', system: 'skin', synonyms: ['rash', 'skin rash', 'hives', 'red spots'] },
  { id: 'itching', label: 'Itching', system: 'skin', synonyms: ['itching', 'itchy', 'itch', 'chilaune', 'चिलाउने'] },
  { id: 'skin_infection', label: 'Painful red skin, boil or pus', system: 'skin', synonyms: ['boil', 'pus', 'infected wound', 'wound infection', 'abscess'] },
  { id: 'eye_problem', label: 'Red, painful or sticky eye', system: 'eye', synonyms: ['red eye', 'red eyes', 'eye pain', 'pink eye', 'sticky eye', 'ankha* dukh*', 'aankha* dukh*', 'आँखा* दुख*'] },
  { id: 'vision_change', label: 'Blurred or reduced vision', system: 'eye', synonyms: ['blurred vision', 'blurry vision', 'vision loss', 'cannot see properly', 'double vision'] },
  { id: 'ear_pain', label: 'Ear pain or discharge', system: 'ent', synonyms: ['ear pain', 'earache', 'ear ache', 'ear discharge', 'kan* dukh*', 'kaan* dukh*', 'कान* दुख*'] },
  { id: 'toothache', label: 'Toothache', system: 'dental', synonyms: ['toothache', 'tooth pain', 'tooth ache', 'daat* dukh*', 'daant* dukh*', 'दाँत* दुख*'] },
  { id: 'fatigue', label: 'Tiredness or weakness', system: 'general', synonyms: ['tired', 'tiredness', 'fatigue', 'exhausted', 'weakness', 'thakai', 'थकाइ'] },
  { id: 'weight_loss', label: 'Unexplained weight loss', system: 'general', synonyms: ['weight loss', 'losing weight', 'lost weight'] },
  { id: 'night_sweats', label: 'Night sweats', system: 'general', synonyms: ['night sweats', 'sweating at night'] },
  { id: 'leg_swelling', label: 'Swollen legs or ankles', system: 'cardio', synonyms: ['leg swelling', 'swollen legs', 'swollen ankles', 'swollen feet'] },
  { id: 'anxiety', label: 'Anxiety or panic', system: 'mental', synonyms: ['anxiety', 'anxious', 'panic', 'panic attack', 'worried all the time'] },
  { id: 'low_mood', label: 'Low mood or loss of interest', system: 'mental', synonyms: ['depressed', 'depression', 'low mood', 'sad all the time', 'hopeless', 'no interest'] },
  { id: 'sleep_problems', label: 'Trouble sleeping', system: 'mental', synonyms: ['insomnia', "can't sleep", 'cannot sleep', 'cant sleep', 'trouble sleeping'] },
  { id: 'vaginal_bleeding', label: 'Unusual vaginal bleeding', system: 'women', synonyms: ['vaginal bleeding', 'bleeding between periods', 'heavy periods', 'bleeding after menopause'] },
];

/** Suggested specialisations per body system (names match the doctor directory). */
export const SYSTEM_SPECIALIZATIONS = {
  general: ['General Practice', 'Internal Medicine'],
  respiratory: ['General Practice', 'Pulmonology'],
  ent: ['General Practice', 'ENT (Otorhinolaryngology)'],
  cardio: ['Internal Medicine', 'Cardiology'],
  neuro: ['General Practice', 'Neurology'],
  gi: ['General Practice', 'Gastroenterology'],
  urology: ['General Practice', 'Urology'],
  musculoskeletal: ['General Practice', 'Orthopedics'],
  skin: ['General Practice', 'Dermatology'],
  eye: ['Ophthalmology'],
  dental: ['Dentistry'],
  mental: ['General Practice', 'Psychiatry'],
  women: ['Obstetrics and Gynecology'],
};

/**
 * Rules. `when` conditions (all must hold):
 *   all: every listed symptom present      any: at least one present
 *   minDays / maxDays: symptom duration     minAgeMonths / maxAgeMonths: age
 *   severity: list of severities            pregnant: true
 * Every matching rule contributes; the most urgent level wins.
 */
export const RULES = [
  // ---- Emergency combinations ----
  { id: 'chest_pain', level: 'emergency', when: { any: ['chest_pain'] }, reason: 'Chest pain or tightness can be a sign of a serious heart or lung problem.' },
  { id: 'fever_stiff_neck', level: 'emergency', when: { all: ['fever', 'stiff_neck'] }, reason: 'Fever together with a stiff neck needs emergency assessment.' },
  { id: 'fever_confusion', level: 'emergency', when: { all: ['fever', 'confusion'] }, reason: 'Fever with confusion or unusual drowsiness needs emergency assessment.' },
  { id: 'infant_fever', level: 'emergency', when: { any: ['fever'], maxAgeMonths: 2 }, reason: 'Any fever in a baby under 3 months old needs to be checked urgently in hospital.' },
  { id: 'severe_breathlessness', level: 'emergency', when: { any: ['shortness_of_breath'], severity: ['severe'] }, reason: 'Severe shortness of breath needs emergency care.' },
  { id: 'pregnancy_pain_bleeding', level: 'emergency', when: { any: ['abdominal_pain', 'vaginal_bleeding', 'vision_change'], pregnant: true }, reason: 'During pregnancy, abdominal pain, bleeding or vision changes need to be checked in hospital straight away.' },

  // ---- Same day ----
  { id: 'breathlessness', level: 'urgent', when: { any: ['shortness_of_breath'] }, reason: 'Shortness of breath should be checked by a doctor today.' },
  { id: 'breathless_wheeze', level: 'urgent', when: { all: ['wheezing'] }, reason: 'New or worsening wheezing should be checked today.' },
  { id: 'confusion', level: 'urgent', when: { any: ['confusion'] }, reason: 'Confusion or unusual drowsiness should be checked by a doctor today.' },
  { id: 'blood_in_stool', level: 'urgent', when: { any: ['blood_in_stool'] }, reason: 'Blood in the stool should be checked by a doctor today.' },
  { id: 'jaundice', level: 'urgent', when: { any: ['jaundice'] }, reason: 'Yellowing of the eyes or skin should be checked by a doctor promptly.' },
  { id: 'dehydration', level: 'urgent', when: { any: ['dehydration_signs'] }, reason: 'Signs of dehydration need prompt attention, especially in children and older adults.' },
  { id: 'vision_change', level: 'urgent', when: { any: ['vision_change'] }, reason: 'A change in vision should be checked by a doctor today.' },
  { id: 'persistent_fever', level: 'urgent', when: { any: ['fever'], minDays: 3 }, reason: 'A fever lasting 3 days or more should be checked by a doctor, who may arrange tests.' },
  { id: 'young_child_fever', level: 'urgent', when: { any: ['fever'], minAgeMonths: 3, maxAgeMonths: 23 }, reason: 'Young children with fever should be seen by a doctor today.' },
  { id: 'older_adult_fever', level: 'urgent', when: { any: ['fever'], minAgeMonths: 65 * 12 }, reason: 'Fever in people aged 65 or over should be checked by a doctor today.' },
  { id: 'child_vomit_diarrhoea', level: 'urgent', when: { all: ['vomiting', 'diarrhoea'], maxAgeMonths: 59 }, reason: 'Young children with vomiting and diarrhoea can become dehydrated quickly.' },
  { id: 'persistent_vomiting', level: 'urgent', when: { any: ['vomiting'], minDays: 2 }, reason: 'Vomiting that lasts more than a day should be checked by a doctor.' },
  { id: 'severe_abdominal_pain', level: 'urgent', when: { any: ['abdominal_pain'], severity: ['severe'] }, reason: 'Severe stomach pain should be checked by a doctor today.' },
  { id: 'abdominal_pain_fever', level: 'urgent', when: { all: ['abdominal_pain', 'fever'] }, reason: 'Stomach pain together with fever should be checked by a doctor today.' },
  { id: 'urinary_fever', level: 'urgent', when: { all: ['burning_urination', 'fever'] }, reason: 'Pain when passing urine together with fever should be checked by a doctor today.' },
  { id: 'palpitations_dizzy', level: 'urgent', when: { all: ['palpitations'], any: ['dizziness', 'shortness_of_breath'] }, reason: 'A fast or irregular heartbeat with dizziness or breathlessness should be checked today.' },
  { id: 'severe_headache', level: 'urgent', when: { any: ['headache'], severity: ['severe'] }, reason: 'A severe headache should be checked by a doctor today.' },
  { id: 'legs_and_breath', level: 'urgent', when: { all: ['leg_swelling', 'shortness_of_breath'] }, reason: 'Swollen legs together with breathlessness should be checked today.' },
  { id: 'pregnancy_headache', level: 'urgent', when: { any: ['headache', 'leg_swelling'], pregnant: true }, reason: 'During pregnancy, headaches or swelling should be checked by a doctor or midwife today.' },

  // ---- Within a few days ----
  { id: 'long_cough', level: 'soon', when: { any: ['cough'], minDays: 14 }, reason: 'A cough lasting two weeks or more should be checked by a doctor, who may arrange a chest examination or tests.' },
  { id: 'weight_loss', level: 'soon', when: { any: ['weight_loss', 'night_sweats'] }, reason: 'Unexplained weight loss or night sweats should be checked by a doctor.' },
  { id: 'urinary', level: 'soon', when: { any: ['burning_urination', 'frequent_urination'] }, reason: 'Urinary symptoms should be checked by a doctor; a simple test may be needed.' },
  { id: 'palpitations', level: 'soon', when: { any: ['palpitations'] }, reason: 'A fast or irregular heartbeat should be checked by a doctor.' },
  { id: 'numbness', level: 'soon', when: { any: ['numbness'] }, reason: 'Ongoing numbness or tingling should be checked by a doctor.' },
  { id: 'leg_swelling', level: 'soon', when: { any: ['leg_swelling'] }, reason: 'Swollen legs or ankles should be checked by a doctor.' },
  { id: 'mental_health', level: 'soon', when: { any: ['low_mood', 'anxiety'] }, reason: 'Mental health matters as much as physical health. A doctor can help, and talking to someone you trust can too.' },
  { id: 'vaginal_bleeding', level: 'soon', when: { any: ['vaginal_bleeding'] }, reason: 'Unusual vaginal bleeding should be checked by a doctor.' },
  { id: 'eye', level: 'soon', when: { any: ['eye_problem'] }, reason: 'A red or painful eye should be checked, especially if it does not improve within a day or two.' },
  { id: 'ear', level: 'soon', when: { any: ['ear_pain'] }, reason: 'Ear pain or discharge should be checked if it lasts more than two or three days.' },
  { id: 'tooth', level: 'soon', when: { any: ['toothache'] }, reason: 'A dentist should check a toothache. Seek care sooner if your face or jaw swells.' },
  { id: 'skin_infection', level: 'soon', when: { any: ['skin_infection'] }, reason: 'A painful, red or pus-filled area of skin should be checked by a doctor.' },
  { id: 'rash_fever', level: 'soon', when: { all: ['rash', 'fever'] }, reason: 'A rash with fever should be checked by a doctor.' },
  { id: 'joint_back', level: 'soon', when: { any: ['joint_pain', 'back_pain'], minDays: 7 }, reason: 'Joint or back pain lasting more than a week should be checked by a doctor.' },
  { id: 'long_fatigue', level: 'soon', when: { any: ['fatigue', 'sleep_problems'], minDays: 14 }, reason: 'Tiredness or sleep problems lasting more than two weeks should be checked by a doctor.' },
  { id: 'long_bowel', level: 'soon', when: { any: ['constipation', 'diarrhoea'], minDays: 7 }, reason: 'Bowel changes lasting more than a week should be checked by a doctor.' },
  { id: 'fever', level: 'soon', when: { any: ['fever'] }, reason: 'If the fever does not settle within 2–3 days, or you feel worse, see a doctor.' },

  // ---- Self-care may be enough ----
  { id: 'cold_symptoms', level: 'self_care', when: { any: ['runny_nose', 'sore_throat', 'cough'], maxDays: 13 }, reason: 'Cold-like symptoms often get better on their own within 1–2 weeks.' },
  { id: 'mild_gut', level: 'self_care', when: { any: ['diarrhoea', 'vomiting', 'nausea'], maxDays: 1, minAgeMonths: 60 }, reason: 'Short episodes of stomach upset in older children and adults often settle within a day or two.' },
  { id: 'minor_injury', level: 'self_care', when: { any: ['minor_injury'] }, reason: 'Minor sprains, bruises and small cuts usually heal with rest and basic first aid.' },
  { id: 'mild_headache', level: 'self_care', when: { any: ['headache'], severity: ['mild', 'moderate'], maxDays: 2 }, reason: 'Short, mild headaches are common and often improve with rest and fluids.' },
];

/** General self-care and safety advice per symptom (never medicine recommendations). */
export const SELF_CARE_TIPS = {
  fever: 'Rest, drink plenty of fluids and wear light clothing.',
  diarrhoea: 'Drink plenty of safe fluids; oral rehydration solution (ORS) helps prevent dehydration.',
  vomiting: 'Take small, frequent sips of safe fluids or ORS.',
  cough: 'Rest and drink warm fluids. Cover coughs and wash your hands often.',
  sore_throat: 'Warm drinks and gargling with warm salt water may soothe the throat.',
  runny_nose: 'Rest and drink fluids. Wash your hands often to avoid spreading infection.',
  minor_injury: 'Rest the injured part, use a cold compress wrapped in cloth, and keep small cuts clean and covered.',
  headache: 'Rest in a quiet place and drink water.',
};

export const GENERAL_WARNING_SIGNS = [
  'Difficulty breathing, or chest pain',
  'Confusion, fainting, or being very hard to wake',
  'Severe pain that is getting worse',
  'Signs of dehydration: very little urine, very dry mouth, sunken eyes',
  'Symptoms that are quickly getting worse',
];

export const MEDICINE_NOTE = 'Ask a pharmacist or doctor before taking any medicine, especially for children, during pregnancy or breastfeeding, or if you have other health conditions.';

export const DISCLAIMER =
  'This tool gives general guidance about how urgently to seek care. It is not a diagnosis and does not replace a doctor. If you are worried, or symptoms get worse, seek medical care. In an emergency, contact emergency services or go to the nearest hospital.';
