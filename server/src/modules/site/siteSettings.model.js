/**
 * Site-wide settings edited by administrators (a single document with _id "site"). Only values
 * an operator decides belong here: nothing is filled in until an administrator sets it.
 */
import mongoose from 'mongoose';

const { Schema } = mongoose;

const siteSettingsSchema = new Schema(
  {
    _id: { type: String, default: 'site' },
    contactEmail: { type: String, trim: true, lowercase: true, maxlength: 254 },
    contactNote: { type: String, trim: true, maxlength: 500 },
    updatedBy: { type: Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true, collection: 'sitesettings' },
);

export const SiteSettings = mongoose.models.SiteSettings ?? mongoose.model('SiteSettings', siteSettingsSchema);
