import mongoose from 'mongoose';
import { evaluate } from './engine.js';
import { extractFindings } from './textMatcher.js';
import { DISCLAIMER, RED_FLAGS, RULES, RULESET_VERSION, SYMPTOMS } from './ruleset.js';
import { SymptomAssessment } from './symptomAssessment.model.js';
import { RulesetReview } from './rulesetReview.model.js';
import { errors } from '../../common/errors.js';
import { paginate } from '../../common/utils/pagination.js';
import { logger } from '../../config/logger.js';

let reviewCache = { at: 0, value: false };

/** Whether an approved clinician review exists for the rule-set version in use (cached for a minute). */
export async function isCurrentVersionReviewed() {
  if (Date.now() - reviewCache.at < 60_000) return reviewCache.value;
  const latest = await RulesetReview.findOne({ version: RULESET_VERSION }).sort({ createdAt: -1 }).lean();
  reviewCache = { at: Date.now(), value: latest?.outcome === 'approved' };
  return reviewCache.value;
}

export async function getCatalog() {
  return {
    version: RULESET_VERSION,
    clinicallyReviewed: await isCurrentVersionReviewed(),
    redFlags: RED_FLAGS.map(({ id, question }) => ({ id, question })),
    symptoms: SYMPTOMS.map(({ id, label, system }) => ({ id, label, system })),
    disclaimer: DISCLAIMER,
  };
}

export function extract(text) {
  return extractFindings(text);
}

export async function assess(input, { userId, save }) {
  // The review status only labels the result. If it cannot be read, the result is labelled
  // "not clinically reviewed" instead of being withheld.
  const clinicallyReviewed = await isCurrentVersionReviewed().catch((err) => {
    logger.warn({ err }, 'Could not read the symptom rule review status; labelling the result as not reviewed');
    return false;
  });
  const result = evaluate(input, { clinicallyReviewed });
  if (input.ageYears == null && result.level !== 'emergency') {
    throw errors.validation([{ path: 'ageYears', message: 'Enter the age of the person with the symptoms.' }]);
  }
  if (!save || !userId) return { ...result, assessmentId: null };
  const { save: _s, subject, ...inputs } = input;
  const doc = await SymptomAssessment.create({
    user: userId,
    subject: subject ?? 'self',
    inputs: { ...inputs, symptoms: result.matchedSymptoms.map((s) => s.id), redFlags: result.redFlags.map((f) => f.id) },
    level: result.level,
    result,
    ruleSetVersion: result.ruleSet.version,
    clinicallyReviewed: result.ruleSet.clinicallyReviewed,
  });
  return { ...result, assessmentId: String(doc._id) };
}

export function serializeAssessment(a) {
  return {
    id: String(a._id),
    subject: a.subject,
    level: a.level,
    inputs: a.inputs,
    result: a.result,
    ruleSetVersion: a.ruleSetVersion,
    clinicallyReviewed: a.clinicallyReviewed,
    createdAt: a.createdAt,
  };
}

export async function listAssessments(userId, { page, limit }) {
  const { items, meta } = await paginate(SymptomAssessment, { user: userId }, { page, limit, sort: { createdAt: -1 } });
  return { items: items.map(serializeAssessment), meta };
}

export async function getAssessment(userId, id) {
  if (!mongoose.isValidObjectId(id)) throw errors.notFound('Assessment');
  const a = await SymptomAssessment.findOne({ _id: id, user: userId }).lean();
  if (!a) throw errors.notFound('Assessment');
  return serializeAssessment(a);
}

export async function deleteAssessment(userId, id) {
  if (!mongoose.isValidObjectId(id)) throw errors.notFound('Assessment');
  const { deletedCount } = await SymptomAssessment.deleteOne({ _id: id, user: userId });
  if (!deletedCount) throw errors.notFound('Assessment');
}

// ----- Administration -----

export async function getRulesForAdmin() {
  const reviews = await RulesetReview.find().sort({ createdAt: -1 }).limit(50).populate('recordedBy', 'name').lean();
  return {
    version: RULESET_VERSION,
    clinicallyReviewed: await isCurrentVersionReviewed(),
    redFlags: RED_FLAGS,
    symptoms: SYMPTOMS,
    rules: RULES,
    reviews: reviews.map((r) => ({
      id: String(r._id),
      version: r.version,
      outcome: r.outcome,
      reviewerName: r.reviewerName,
      reviewerQualification: r.reviewerQualification ?? null,
      reviewerRegistration: r.reviewerRegistration,
      reviewedAt: r.reviewedAt,
      notes: r.notes ?? null,
      recordedBy: r.recordedBy?.name ?? null,
      createdAt: r.createdAt,
    })),
  };
}

export async function recordReview(adminId, input) {
  const review = await RulesetReview.create({ ...input, version: RULESET_VERSION, recordedBy: adminId });
  reviewCache = { at: 0, value: false };
  return review;
}
