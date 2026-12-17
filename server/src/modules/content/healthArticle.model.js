/**
 * Health information articles (home care, prevention, first aid, warning signs...).
 *
 * Every version is its own document in a chain (like prescriptions): a published version is never
 * edited in place. Changing an article means drafting a new version, which needs its own
 * clinician review before it can replace the published one. A review is tied to a hash of the
 * exact text it approved, so any later edit cancels the approval.
 */
import mongoose from 'mongoose';

const { Schema } = mongoose;

export const HEALTH_TOPICS = Object.freeze([
  { key: 'home_care', label: 'Care at home', description: 'Supportive care for mild illness, and when home care is not enough.' },
  { key: 'prevention', label: 'Prevention', description: 'Ways to lower the chance of illness and injury.' },
  { key: 'hygiene', label: 'Hygiene', description: 'Hand washing, safe water, food and household hygiene.' },
  { key: 'nutrition', label: 'Nutrition', description: 'Eating well at different ages and stages of life.' },
  { key: 'hydration', label: 'Hydration', description: 'Drinking enough, and recognising when the body is short of fluid.' },
  { key: 'healthy_habits', label: 'Healthy habits', description: 'Sleep, activity, tobacco, alcohol and everyday wellbeing.' },
  { key: 'first_aid', label: 'Basic first aid', description: 'What to do until medical help is available.' },
  { key: 'when_to_seek_care', label: 'When to see a health worker', description: 'Signs that you should see a doctor or visit a health facility.' },
  { key: 'warning_signs', label: 'Urgent warning signs', description: 'Signs that need emergency care now.' },
]);
export const TOPIC_KEYS = HEALTH_TOPICS.map((t) => t.key);
export const TOPIC_LABELS = Object.fromEntries(HEALTH_TOPICS.map((t) => [t.key, t.label]));
/** Topics whose articles must say when to get medical help. */
export const SEEK_CARE_REQUIRED = Object.freeze(['home_care', 'first_aid', 'when_to_seek_care', 'warning_signs', 'hydration']);

export const AUDIENCES = Object.freeze([
  { key: 'general', label: 'Everyone' },
  { key: 'adults', label: 'Adults' },
  { key: 'parents', label: 'Parents and carers of children' },
  { key: 'older_adults', label: 'Older adults' },
  { key: 'pregnancy', label: 'Pregnant women' },
  { key: 'chronic_conditions', label: 'People with long-term conditions' },
]);
export const AUDIENCE_KEYS = AUDIENCES.map((a) => a.key);
export const ARTICLE_STATUSES = Object.freeze(['draft', 'published', 'superseded', 'archived']);

const sectionSchema = new Schema(
  {
    heading: { type: String, trim: true, maxlength: 120 },
    body: { type: String, required: true, maxlength: 4000 },
  },
  { _id: false },
);

const sourceSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 160 },
    url: { type: String, trim: true, maxlength: 500 },
    reference: { type: String, trim: true, maxlength: 300 },
    date: Date, // publication or review date of the source, where available
    dateType: { type: String, enum: ['published', 'reviewed', 'updated'], default: 'published' },
  },
  { _id: false },
);

const reviewSchema = new Schema(
  {
    outcome: { type: String, enum: ['approved', 'changes_requested'], required: true },
    reviewerName: { type: String, required: true, maxlength: 120 },
    reviewerQualification: { type: String, required: true, maxlength: 160 },
    reviewerRegistration: { type: String, required: true, maxlength: 80 },
    reviewedOn: { type: Date, required: true },
    notes: { type: String, maxlength: 2000 },
    contentHash: { type: String, required: true }, // the exact text that was reviewed
    recordedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    recordedAt: { type: Date, required: true },
  },
  { _id: false },
);

const articleSchema = new Schema(
  {
    chainId: { type: Schema.Types.ObjectId, required: true },
    version: { type: Number, required: true, min: 1 },
    status: { type: String, enum: ARTICLE_STATUSES, default: 'draft' },
    slug: { type: String, required: true, lowercase: true, trim: true, maxlength: 80 },
    language: { type: String, enum: ['en', 'ne'], default: 'en' },
    title: { type: String, required: true, trim: true, maxlength: 140 },
    summary: { type: String, required: true, trim: true, maxlength: 400 },
    topic: { type: String, enum: TOPIC_KEYS, required: true },
    tags: { type: [String], default: [] },
    audience: { type: [String], enum: AUDIENCE_KEYS, default: [] },
    sections: { type: [sectionSchema], default: [] },
    warnings: { type: [String], default: [] },
    seekCare: { type: [String], default: [] }, // "Get medical help if..."
    sources: { type: [sourceSchema], default: [] },
    lastVerifiedOn: Date, // when the text was last checked against its sources
    contentHash: { type: String, required: true },
    review: reviewSchema,
    publishChecklist: {
      supportedBySources: Boolean,
      noUnsupportedTreatments: Boolean,
      homeCareDistinguished: Boolean,
      confirmedBy: { type: Schema.Types.ObjectId, ref: 'User' },
      confirmedAt: Date,
    },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User' },
    updatedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    publishedAt: Date,
    publishedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    supersededAt: Date,
    archivedAt: Date,
    archivedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    archiveReason: { type: String, maxlength: 300 },
    isSeedData: { type: Boolean, default: false },
  },
  { timestamps: true },
);

articleSchema.index({ chainId: 1, version: 1 }, { unique: true });
// One published version per address, and one draft per article at a time.
articleSchema.index({ slug: 1 }, { unique: true, partialFilterExpression: { status: 'published' } });
articleSchema.index({ chainId: 1 }, { unique: true, partialFilterExpression: { status: 'draft' }, name: 'one_draft_per_chain' });
articleSchema.index({ status: 1, topic: 1, publishedAt: -1 });

export const HealthArticle = mongoose.model('HealthArticle', articleSchema);
