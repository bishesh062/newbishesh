/**
 * Site information pages (About, How it works, Contact, Privacy, Terms), edited by administrators.
 * Each page has the published text and, while someone is editing, a draft. Every published
 * version is also kept in SitePageRevision. Pages that need legal review (Privacy, Terms) record
 * which version a lawyer reviewed; publishing new text makes that review out of date.
 */
import mongoose from 'mongoose';

const { Schema } = mongoose;

export const SITE_PAGE_SLUGS = Object.freeze(['about', 'how-it-works', 'contact', 'privacy', 'terms']);

const contentSchema = new Schema(
  {
    title: { type: String, required: true, trim: true, maxlength: 120 },
    intro: { type: String, trim: true, maxlength: 400 },
    body: { type: String, required: true, maxlength: 20_000 },
  },
  { _id: false },
);

const sitePageSchema = new Schema(
  {
    slug: { type: String, enum: SITE_PAGE_SLUGS, required: true, unique: true },
    published: {
      type: new Schema(
        {
          title: { type: String, required: true, maxlength: 120 },
          intro: { type: String, maxlength: 400 },
          body: { type: String, required: true, maxlength: 20_000 },
          version: { type: Number, required: true, min: 1 },
          publishedAt: { type: Date, required: true },
          publishedBy: { type: Schema.Types.ObjectId, ref: 'User' },
        },
        { _id: false },
      ),
      required: true,
    },
    draft: { type: contentSchema, default: null },
    draftUpdatedAt: Date,
    draftUpdatedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    legalReviewRequired: { type: Boolean, default: false },
    legalReview: {
      type: new Schema(
        {
          version: { type: Number, required: true },
          reviewerName: { type: String, required: true, maxlength: 120 },
          reviewedOn: { type: Date, required: true },
          notes: { type: String, maxlength: 1000 },
          recordedBy: { type: Schema.Types.ObjectId, ref: 'User' },
          recordedAt: { type: Date, required: true },
        },
        { _id: false },
      ),
      default: null,
    },
  },
  { timestamps: true },
);

export const SitePage = mongoose.models.SitePage ?? mongoose.model('SitePage', sitePageSchema);

const revisionSchema = new Schema(
  {
    slug: { type: String, enum: SITE_PAGE_SLUGS, required: true },
    version: { type: Number, required: true },
    title: { type: String, required: true },
    intro: String,
    body: { type: String, required: true },
    publishedAt: { type: Date, required: true },
    publishedBy: { type: Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true },
);
revisionSchema.index({ slug: 1, version: -1 }, { unique: true });

export const SitePageRevision = mongoose.models.SitePageRevision ?? mongoose.model('SitePageRevision', revisionSchema);
