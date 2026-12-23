/**
 * Request validation with Zod.
 *
 *   router.post('/', validate({ body: createSchema }), controller.create)
 *
 * Parsed (and transformed / defaulted) values replace req.body, req.query and req.params, so
 * controllers only ever see clean data. Unknown body fields are stripped.
 */
import { errors } from '../errors.js';

export function formatZodIssues(issues, prefix) {
  return issues.map((issue) => ({
    path: [prefix, ...issue.path].filter((p) => p !== undefined && p !== '').join('.'),
    message: issue.message,
  }));
}

export function validate(schemas) {
  // Async, so a schema may check a value against the database (e.g. an active specialisation).
  const middleware = async (req, res, next) => {
    const issues = [];
    for (const key of ['params', 'query', 'body']) {
      const schema = schemas[key];
      if (!schema) continue;
      const result = await schema.safeParseAsync(req[key] ?? {});
      if (!result.success) {
        issues.push(...formatZodIssues(result.error.issues, key === 'body' ? undefined : key));
        continue;
      }
      if (key === 'query') {
        // Express 5 exposes req.query through a getter, so shadow it with an own property.
        Object.defineProperty(req, 'query', { value: result.data, writable: true, configurable: true, enumerable: true });
      } else {
        req[key] = result.data;
      }
    }
    if (issues.length) return next(errors.validation(issues));
    return next();
  };
  // Read by the OpenAPI generator (common/openapi.js): the schemas document the request.
  middleware.openapi = { schemas };
  return middleware;
}
