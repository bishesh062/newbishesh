/**
 * Danger-sign questions, bundled with the app so emergency guidance appears instantly, without
 * waiting for the network. Kept identical to the server rule set (a test checks this).
 */
export const RED_FLAGS = [
  {
    "id": "unresponsive",
    "question": "Is the person unconscious, unresponsive, or very hard to wake?",
    "advice": "Check they are breathing. If they are breathing, place them on their side. Get emergency help now."
  },
  {
    "id": "severe_breathing",
    "question": "Severe difficulty breathing, gasping, choking, or blue or grey lips?",
    "advice": "Help the person sit upright and loosen tight clothing. Get emergency help now."
  },
  {
    "id": "chest_pain",
    "question": "Chest pain, pressure or tightness (especially with sweating, nausea, or pain spreading to the arm, jaw or back)?",
    "advice": "Stop all activity and sit down. Get emergency help now. Do not drive yourself."
  },
  {
    "id": "stroke_signs",
    "question": "Sudden face drooping, weakness or numbness of an arm or leg (especially on one side), slurred speech, or sudden confusion?",
    "advice": "Note the time the symptoms started — doctors will need it. Get emergency help now."
  },
  {
    "id": "severe_bleeding",
    "question": "Severe bleeding that does not stop with firm pressure?",
    "advice": "Press firmly on the wound with a clean cloth and keep pressing. Get emergency help now."
  },
  {
    "id": "seizure",
    "question": "A seizure (fit) happening now, lasting more than 5 minutes, or a first-ever seizure?",
    "advice": "Move hard objects away and do not put anything in the mouth. Place the person on their side once the jerking stops. Get emergency help now."
  },
  {
    "id": "self_harm",
    "question": "Thoughts of suicide, or of seriously harming yourself or someone else?",
    "advice": "You deserve support right now. If you are in immediate danger, contact emergency services or go to the nearest hospital. Stay with someone you trust and remove anything you could use to harm yourself."
  },
  {
    "id": "poisoning",
    "question": "Possible poisoning, overdose, pesticide exposure, or a snake bite?",
    "advice": "Keep the person still and calm. Take the container or the name of the substance with you. For a snake bite, keep the bitten limb still and do not cut or suck the wound. Get emergency help now."
  },
  {
    "id": "anaphylaxis",
    "question": "Swelling of the face, lips, tongue or throat, or a severe allergic reaction?",
    "advice": "If the person has a prescribed adrenaline auto-injector, help them use it. Get emergency help now."
  },
  {
    "id": "major_injury",
    "question": "A serious injury: road accident, fall from a height, deep wound, severe burn, or a head injury with vomiting, drowsiness or confusion?",
    "advice": "Do not move someone who may have a neck or back injury unless they are in danger. Get emergency help now."
  },
  {
    "id": "pregnancy_danger",
    "question": "Pregnant, or recently gave birth, with heavy bleeding, severe abdominal pain, fits, severe headache with blurred vision, or the baby moving much less?",
    "advice": "Go to a hospital with a maternity service now."
  },
  {
    "id": "meningitis_signs",
    "question": "Fever with a stiff neck, a rash that does not fade when pressed, or unusual drowsiness?",
    "advice": "Get emergency help now."
  },
  {
    "id": "severe_dehydration",
    "question": "Signs of severe dehydration: no urine for 8 hours or more, very dry mouth, sunken eyes, or unable to keep any fluids down?",
    "advice": "Keep giving small, frequent sips of safe fluids or oral rehydration solution (ORS) on the way. Go to a hospital now."
  },
  {
    "id": "gi_bleeding",
    "question": "Vomiting blood, or passing black, tarry stools?",
    "advice": "Get emergency help now."
  },
  {
    "id": "thunderclap_headache",
    "question": "A sudden, severe headache — the worst you have ever had?",
    "advice": "Get emergency help now."
  }
];
