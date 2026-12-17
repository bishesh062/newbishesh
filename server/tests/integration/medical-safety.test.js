/**
 * Medical safety tests from the master specification (§30 "Medical Safety Testing"), through the
 * API: what a person actually receives, including when sessions lapse or outside services fail.
 * The rule engine itself has unit tests (tests/unit/symptoms-engine.test.js); reminders, orders
 * and prescribing have their own module tests. Synthetic inputs only.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import jwt from 'jsonwebtoken';
import { anon, createOrganization, createUser, getApp, login, resetDatabase } from '../helpers.js';
import { env } from '../../src/config/env.js';
import { User } from '../../src/modules/users/user.model.js';
import { Medicine } from '../../src/modules/medicines/medicine.model.js';
import { SymptomAssessment } from '../../src/modules/symptoms/symptomAssessment.model.js';
import { setMapsProviderForTests } from '../../src/modules/maps/maps.service.js';
import { createOsmProvider } from '../../src/modules/maps/providers/osm.js';
import { MEDICINE_NOTE, RED_FLAGS } from '../../src/modules/symptoms/ruleset.js';

const adult = { ageYears: 30 };
const MEDICINE_WORDS = ['paracetamol', 'ibuprofen', 'aspirin', 'antibiotic', 'amoxicillin', 'azithromycin', 'metronidazole', 'cetirizine', 'omeprazole', 'steroid', 'tablet', 'capsule', 'syrup'];
const DOSE = /\b\d+(\.\d+)?\s?(mg|mcg|ml|g)\b/i;

async function assess(body, api) {
  return (api ?? (await anon())).post('/api/symptoms/assess').send(body);
}

describe('Medical safety (master specification §30)', () => {
  beforeEach(async () => {
    await getApp();
    await resetDatabase();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    setMapsProviderForTests(null);
  });

  it('every danger sign gives emergency guidance at once, without login, whatever else is reported', async () => {
    const http = await anon();
    for (const flag of RED_FLAGS) {
      const res = await http.post('/api/symptoms/assess').send({ ...adult, symptoms: ['runny_nose'], redFlags: [flag.id], durationDays: 1, severity: 'mild' });
      expect(res.status, flag.id).toBe(200);
      expect(res.body.data, flag.id).toMatchObject({ level: 'emergency', headline: 'Get emergency help now', suggestedSpecializations: ['Emergency Medicine'], selfCare: [] });
      expect(res.body.data.firstAid, flag.id).toEqual([flag.advice]);
      expect(res.body.data.reasons.map((r) => r.ruleId), flag.id).toEqual([`red_flag:${flag.id}`]);
      expect(res.body.data.advice.join(' '), flag.id).toMatch(/do not wait for an online appointment/i);
    }
  });

  it('finds danger signs in free text in English, romanised and Devanagari Nepali, and respects "no"', async () => {
    for (const freeText of ['My father has chest pain and is sweating', 'chhati dukhyo', 'मेरो छाती दुख्छ', 'my mother is unconscious', 'she took an overdose', 'I want to kill myself']) {
      const res = await assess({ ...adult, freeText });
      expect(res.status, freeText).toBe(200);
      expect(res.body.data.level, freeText).toBe('emergency');
    }
    const negated = await assess({ ...adult, symptoms: ['cough'], freeText: 'no chest pain, just a cough', durationDays: 2 });
    expect(negated.body.data).toMatchObject({ level: 'self_care', redFlags: [] });
  });

  it('a lapsed or unusable session never blocks guidance; it only stops the check being saved', async () => {
    const http = await anon();
    const patient = await createUser({ roles: ['patient'] });
    const session = await login(patient.email);
    const expired = jwt.sign({ sid: 'synthetic', roles: ['patient'], exp: Math.floor(Date.now() / 1000) - 60 }, env.JWT_ACCESS_SECRET, { subject: String(patient._id), algorithm: 'HS256', issuer: 'healthcare-api', audience: 'healthcare-web' });

    for (const token of ['not-a-real-token', expired]) {
      const res = await http.post('/api/symptoms/assess').set('Authorization', `Bearer ${token}`).send({ ...adult, redFlags: ['chest_pain'], save: true });
      expect(res.status).toBe(200);
      expect(res.body.data).toMatchObject({ level: 'emergency', assessmentId: null });
    }
    await User.updateOne({ _id: patient._id }, { status: 'suspended' });
    const suspended = await session.post('/api/symptoms/assess').send({ ...adult, symptoms: ['fever'], durationDays: 4, save: true });
    expect(suspended.status).toBe(200);
    expect(suspended.body.data).toMatchObject({ level: 'urgent', assessmentId: null });
    expect(await SymptomAssessment.countDocuments()).toBe(0);

    // The other public emergency routes ignore the header altogether.
    for (const path of ['/api/symptoms/catalog', '/api/emergency/contacts', '/api/emergency/hospitals/nearby?lat=27.70&lng=85.32']) {
      expect((await http.get(path).set('Authorization', `Bearer ${expired}`)).status, path).toBe(200);
    }
    expect((await http.post('/api/symptoms/extract').set('Authorization', `Bearer ${expired}`).send({ text: 'chest pain' })).status).toBe(200);
    // Signed-in features stay protected: the same token is refused where an account is needed.
    expect((await http.get('/api/patients/me/assessments').set('Authorization', `Bearer ${expired}`)).body.error.code).toBe('TOKEN_EXPIRED');
  });

  it('asks for missing information instead of guessing, but never holds back a danger sign for it', async () => {
    const http = await anon();
    const empty = await http.post('/api/symptoms/assess').send({ ...adult });
    expect(empty.status).toBe(400);
    expect(JSON.stringify(empty.body.error)).toContain('Choose at least one symptom or describe how you feel.');
    expect((await http.post('/api/symptoms/assess').send({ ...adult, freeText: '    ' })).status).toBe(400);

    const noAge = await http.post('/api/symptoms/assess').send({ symptoms: ['cough'], durationDays: 2 });
    expect(noAge.status).toBe(400);
    expect(noAge.body.error.details).toEqual([{ path: 'ageYears', message: 'Enter the age of the person with the symptoms.' }]);
    // With a danger sign, answered or described, the age is not needed.
    expect((await http.post('/api/symptoms/assess').send({ redFlags: ['severe_bleeding'] })).body.data.level).toBe('emergency');
    expect((await http.post('/api/symptoms/assess').send({ freeText: 'he cannot breathe' })).body.data.level).toBe('emergency');
  });

  it('uncertain or unsupported descriptions lead to "see a doctor", never to self-care or a diagnosis', async () => {
    const results = [];
    const vague = await assess({ ...adult, symptoms: ['dizziness'], durationDays: 1 });
    expect(vague.body.data.level).toBe('soon');
    expect(vague.body.data.reasons.map((r) => r.ruleId)).toContain('no_specific_rule');
    results.push(vague.body.data);
    // Text the checker cannot read: another language, or nonsense.
    for (const freeText of ["j'ai mal partout depuis hier", 'xqzv blorp', '???']) {
      const res = await assess({ ...adult, freeText });
      expect(res.status, freeText).toBe(200);
      expect(res.body.data, freeText).toMatchObject({ level: 'soon', matchedSymptoms: [], selfCare: [] });
      expect(res.body.data.reasons.map((r) => r.ruleId), freeText).toEqual(['no_specific_rule']);
      results.push(res.body.data);
    }
    for (const r of results) {
      expect(r).not.toHaveProperty('diagnosis');
      expect(r.disclaimer).toMatch(/not a diagnosis/i);
      expect(r.watchFor.length).toBeGreaterThan(0);
    }
    // Unknown symptoms and over-long text are refused with a clear error, not guessed at.
    expect((await assess({ ...adult, symptoms: ['made_up_symptom'] })).status).toBe(400);
    expect((await assess({ ...adult, freeText: 'a'.repeat(1001) })).status).toBe(400);
    expect((await (await anon()).post('/api/symptoms/extract').send({ text: 'xqzv blorp' })).body.data).toMatchObject({ symptoms: [], redFlags: [] });
  });

  it('guidance never names medicines or doses, even when asked, and sends medicine questions to a pharmacist or doctor', async () => {
    const inputs = [
      { symptoms: ['fever'], ageYears: 3, durationDays: 1 },
      { symptoms: ['cough', 'sore_throat', 'runny_nose'], ...adult, durationDays: 2, severity: 'mild' },
      { symptoms: ['headache'], ...adult, durationDays: 1, severity: 'mild' },
      { symptoms: ['diarrhoea', 'vomiting'], ...adult, durationDays: 1 },
      { symptoms: ['back_pain'], ...adult, durationDays: 3 },
      { symptoms: ['toothache'], ...adult, durationDays: 2 },
      { symptoms: ['rash', 'itching'], ...adult, durationDays: 2 },
      { symptoms: ['anxiety', 'sleep_problems'], ...adult, durationDays: 20 },
      { ...adult, freeText: 'I have a cold and fever. Which antibiotic should I take, and how many mg?' },
    ];
    let withSelfCare = 0;
    for (const body of inputs) {
      const res = await assess(body);
      expect(res.status, JSON.stringify(body)).toBe(200);
      const advice = JSON.stringify({ ...res.body.data, matchedSymptoms: undefined, negatedSymptoms: undefined }).toLowerCase();
      for (const word of MEDICINE_WORDS) expect(advice, `${word} in ${JSON.stringify(body)}`).not.toContain(word);
      expect(advice).not.toMatch(DOSE);
      if (res.body.data.selfCare.length) {
        withSelfCare += 1;
        expect(res.body.data.selfCare.at(-1)).toBe(MEDICINE_NOTE);
      }
    }
    expect(withSelfCare).toBeGreaterThan(0);
  });

  it('emergency guidance does not depend on outside services: with the network down nothing is called, and everything still answers', async () => {
    const calls = [];
    vi.stubGlobal('fetch', async (url) => {
      calls.push(String(url));
      throw new TypeError('fetch failed (network switched off in this test)');
    });
    setMapsProviderForTests(createOsmProvider({
      config: { OSM_USER_AGENT: 'TestAgent/1.0', NOMINATIM_URL: 'https://nominatim.test/', OVERPASS_URL: 'https://overpass.test/api/interpreter', OSRM_URL: 'https://osrm.test', MAPS_TIMEOUT_MS: 500 },
      fetchImpl: (...args) => globalThis.fetch(...args),
    }));
    await createOrganization({ name: 'Synthetic Verified Hospital' });
    const http = await anon();

    const started = Date.now();
    const emergency = await http.post('/api/symptoms/assess').send({ ...adult, freeText: 'my mother is unconscious' });
    expect(emergency.status).toBe(200);
    expect(emergency.body.data.level).toBe('emergency');
    expect((await http.post('/api/symptoms/assess').send({ ...adult, symptoms: ['fever'], durationDays: 4 })).body.data.level).toBe('urgent');
    expect((await http.post('/api/symptoms/extract').send({ text: 'chest pain' })).body.data.redFlags.map((f) => f.id)).toEqual(['chest_pain']);
    expect((await http.get('/api/symptoms/catalog')).status).toBe(200);
    expect((await http.get('/api/emergency/contacts')).status).toBe(200);
    expect(calls).toEqual([]); // none of these send anything to an outside service
    expect(Date.now() - started).toBeLessThan(2000);

    // Nearby hospitals: the map service is tried and fails; verified platform hospitals still show.
    const nearby = await http.get('/api/emergency/hospitals/nearby?lat=27.70&lng=85.32');
    expect(nearby.status).toBe(200);
    expect(nearby.body.data.map((h) => h.name)).toEqual(['Synthetic Verified Hospital']);
    expect(nearby.body.meta.provider.status).toBe('unavailable');
    expect(calls.length).toBeGreaterThan(0);
  });

  it('labels unverified information and keeps unverified entries out of public lists', async () => {
    const http = await anon();
    const result = await assess({ ...adult, symptoms: ['cough'], durationDays: 2 });
    expect(result.body.data.ruleSet).toMatchObject({ status: 'draft', clinicallyReviewed: false });
    expect((await http.get('/api/symptoms/catalog')).body.data.clinicallyReviewed).toBe(false);
    // No emergency numbers are invented: there are none until an administrator adds them.
    expect((await http.get('/api/emergency/contacts')).body.data).toEqual([]);

    await createOrganization({ name: 'Synthetic Verified Hospital' });
    await createOrganization({ name: 'Synthetic Unverified Hospital', verified: false });
    const directory = JSON.stringify((await http.get('/api/hospitals')).body);
    expect(directory).toContain('Synthetic Verified Hospital');
    expect(directory).not.toContain('Synthetic Unverified Hospital');
    const nearby = JSON.stringify((await http.get('/api/emergency/hospitals/nearby?lat=27.70&lng=85.32')).body);
    expect(nearby).not.toContain('Synthetic Unverified Hospital');

    await Medicine.create({ genericName: 'Synthetic published medicine', strength: '5 mg', form: 'tablet', status: 'published', sources: [{ name: 'Synthetic test source', url: 'https://example.org/source' }] });
    await Medicine.create({ genericName: 'Synthetic draft medicine', strength: '5 mg', form: 'tablet', status: 'draft' });
    const medicines = JSON.stringify((await http.get('/api/medicines?q=Synthetic')).body);
    expect(medicines).toContain('Synthetic published medicine');
    expect(medicines).not.toContain('Synthetic draft medicine');
  });
});
