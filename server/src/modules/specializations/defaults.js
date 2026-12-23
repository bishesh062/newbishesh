/**
 * First list of medical specialisations, stored in MongoDB the first time it is needed. After that
 * administrators manage the list in the app (Admin → Specialisations); editing this file does not
 * change a database that already has the list.
 */
export const DEFAULT_SPECIALIZATIONS = Object.freeze([
  'General Practice',
  'Family Medicine',
  'Internal Medicine',
  'Pediatrics',
  'Obstetrics and Gynecology',
  'General Surgery',
  'Orthopedics',
  'Cardiology',
  'Dermatology',
  'Psychiatry',
  'Neurology',
  'ENT (Otorhinolaryngology)',
  'Ophthalmology',
  'Dentistry',
  'Pulmonology',
  'Gastroenterology',
  'Nephrology',
  'Urology',
  'Endocrinology',
  'Oncology',
  'Radiology',
  'Anesthesiology',
  'Emergency Medicine',
  'Other',
]);
