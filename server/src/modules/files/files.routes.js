import { Router } from 'express';
import { z } from 'zod';
import { optionalAuth } from '../../common/middleware/auth.js';
import { validate } from '../../common/middleware/validate.js';
import { objectId } from '../../common/validation.js';
import { authorizeFileAccess, openFileStream } from './files.service.js';
import { recordAudit } from '../audit/audit.service.js';

export const filesRouter = Router();

/**
 * Streams a file after an authorisation check. Private files are sent with
 * Cache-Control: private, no-store so shared computers and proxies do not keep copies.
 */
filesRouter.get('/:fileId', optionalAuth, validate({ params: z.object({ fileId: objectId }) }), async (req, res) => {
  const { file, audit } = await authorizeFileAccess(req.auth, req.params.fileId, req);
  if (audit) {
    await recordAudit(req, {
      action: audit.action,
      resourceType: 'file',
      resourceId: file._id,
      subjectPatient: audit.subjectPatient,
      organization: file.organization,
      metadata: { purpose: file.purpose },
    });
  }
  const isPublic = file.purpose === 'public_image';
  res.setHeader('Content-Type', file.mimeType);
  res.setHeader('Content-Length', file.size);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', isPublic ? 'public, max-age=86400' : 'private, no-store');
  const disposition = req.query.download === '1' || file.mimeType === 'application/pdf' ? 'attachment' : 'inline';
  res.setHeader('Content-Disposition', `${disposition}; filename="${encodeURIComponent(file.originalName)}"`);
  const stream = openFileStream(file);
  stream.on('error', () => {
    if (!res.headersSent) res.status(404).json({ error: { code: 'NOT_FOUND', message: 'File content not found' } });
    else res.destroy();
  });
  stream.pipe(res);
});
