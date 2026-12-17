/**
 * Defence-in-depth against NoSQL operator injection: removes any object key that starts with
 * "$" from the JSON body (e.g. {"email": {"$ne": null}}). Validation schemas are the primary
 * protection; this catches anything a schema might miss. Express 5's default "simple" query
 * parser never produces nested objects, so query strings are already safe.
 */
function strip(value, depth = 0) {
  if (depth > 20) return undefined;
  if (Array.isArray(value)) return value.map((v) => strip(v, depth + 1));
  if (value && typeof value === 'object' && !(value instanceof Date) && !Buffer.isBuffer(value)) {
    const out = {};
    for (const [key, v] of Object.entries(value)) {
      if (key.startsWith('$') || key === '__proto__' || key === 'constructor' || key === 'prototype') continue;
      out[key] = strip(v, depth + 1);
    }
    return out;
  }
  return value;
}

export function sanitizeBody(req, res, next) {
  if (req.body && typeof req.body === 'object') req.body = strip(req.body);
  next();
}
