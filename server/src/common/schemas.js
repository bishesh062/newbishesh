/**
 * Mongoose sub-schemas reused by several collections.
 */
import mongoose from 'mongoose';

const { Schema } = mongoose;

/** Nepal-friendly address: province → district → municipality → ward → locality. */
export const addressSchema = new Schema(
  {
    line1: { type: String, trim: true, maxlength: 200 },
    locality: { type: String, trim: true, maxlength: 120 },
    ward: { type: String, trim: true, maxlength: 10 },
    municipality: { type: String, trim: true, maxlength: 120 },
    district: { type: String, trim: true, maxlength: 80 },
    province: { type: String, trim: true, maxlength: 80 },
    country: { type: String, default: 'NP', maxlength: 2 },
    postalCode: { type: String, trim: true, maxlength: 12 },
  },
  { _id: false },
);

/** GeoJSON point. Coordinates are [longitude, latitude] (GeoJSON order). */
export const geoPointSchema = new Schema(
  {
    type: { type: String, enum: ['Point'], default: 'Point' },
    coordinates: {
      type: [Number],
      validate: {
        validator: (v) => Array.isArray(v) && v.length === 2 && Math.abs(v[0]) <= 180 && Math.abs(v[1]) <= 90,
        message: 'Coordinates must be [longitude, latitude]',
      },
    },
  },
  { _id: false },
);

/** Weekly opening hours entry. */
export const openingHoursSchema = new Schema(
  {
    dayOfWeek: { type: Number, min: 0, max: 6, required: true }, // 0 = Sunday
    open: { type: String, match: /^([01]\d|2[0-3]):[0-5]\d$/ },
    close: { type: String, match: /^([01]\d|2[0-3]):[0-5]\d$/ },
    closed: { type: Boolean, default: false },
  },
  { _id: false },
);

/** Where a piece of medical or reference information came from. */
export const sourceSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 200 },
    url: { type: String, trim: true, maxlength: 500 },
    publishedOrReviewedAt: Date,
    accessedAt: Date,
  },
  { _id: false },
);

/** Converts a stored GeoJSON point to { lat, lng } for API responses. */
export function toLatLng(point) {
  if (!point?.coordinates?.length) return null;
  return { lat: point.coordinates[1], lng: point.coordinates[0] };
}
