/**
 * Upload handling: size limit, one file per request, and content sniffing. The file's real type
 * is detected from its bytes ("magic numbers"), not trusted from the browser-supplied name or
 * MIME type, so a script renamed to report.pdf is rejected.
 */
import multer from 'multer';
import { fileTypeFromBuffer } from 'file-type';
import { env } from '../../config/env.js';
import { errors } from '../../common/errors.js';

const KINDS = {
  pdf: ['application/pdf'],
  image: ['image/jpeg', 'image/png', 'image/webp'],
};

const memoryUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: env.MAX_UPLOAD_MB * 1024 * 1024, files: 1, fields: 20 },
});

/** Accepts a single file in `field`; `kinds` limits the allowed content types. */
export function uploadSingle(field = 'file', { kinds = ['pdf', 'image'] } = {}) {
  const allowed = new Set(kinds.flatMap((k) => KINDS[k]));
  const parse = memoryUpload.single(field);
  parse.openapi = { upload: { field, kinds } };
  return [
    parse,
    async (req, res, next) => {
      if (!req.file) return next(errors.validation([{ path: field, message: 'Choose a file to upload' }]));
      const detected = await fileTypeFromBuffer(req.file.buffer);
      if (!detected || !allowed.has(detected.mime)) {
        const readable = kinds.map((k) => (k === 'image' ? 'JPG, PNG or WebP image' : 'PDF')).join(' or ');
        return next(errors.validation([{ path: field, message: `Unsupported file type. Upload a ${readable}.` }]));
      }
      req.file.detectedMime = detected.mime;
      req.file.detectedExt = detected.ext;
      return next();
    },
  ];
}
