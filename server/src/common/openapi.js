/**
 * Builds the OpenAPI 3.1 description of the API from the routers themselves, so it cannot drift
 * from the code:
 *  - paths and methods come from the Express routers (Express 5 keeps each mount path as rawPath);
 *  - request bodies, path and query parameters come from the Zod schemas given to validate();
 *  - sign-in, roles, organisation permissions and file uploads come from metadata that
 *    requireRole(), orgAccess() and uploadSingle() attach to their middleware.
 * Response bodies are described generically (every success is { data }, every error the standard
 * error object): see docs/api-documentation.md for the conventions.
 */
import { z } from 'zod';
import { authenticate, bestEffortAuth, optionalAuth } from './middleware/auth.js';

const METHODS = ['get', 'post', 'put', 'patch', 'delete'];

/** Express path → OpenAPI path: /doctors/:id/slots → /doctors/{id}/slots */
const toOpenApiPath = (path) => path.replace(/:([A-Za-z0-9_]+)/g, '{$1}');

const joinPath = (prefix, path) => {
  const joined = `${prefix}/${path ?? ''}`.replace(/\/+/g, '/');
  return joined.length > 1 ? joined.replace(/\/$/, '') : joined;
};

/** Middleware in a route's chain, flattened (uploadSingle returns an array). */
const handlesOf = (stack) => stack.map((layer) => layer.handle).flat(Infinity);

/**
 * Walks a router and returns every route with its full path and the middleware that runs before
 * its handler (middleware registered with router.use() before the route, plus the route's own).
 */
export function listRoutes(router, prefix = '', inherited = []) {
  const routes = [];
  let applied = [...inherited];
  for (const layer of router.stack) {
    if (layer.route) {
      const path = joinPath(prefix, layer.route.path);
      const own = handlesOf(layer.route.stack);
      for (const method of METHODS) {
        if (!layer.route.methods[method]) continue;
        const scoped = applied.filter((m) => path === m.prefix || path.startsWith(`${m.prefix}/`) || m.prefix === '/' || m.prefix === '');
        routes.push({ method, path, middleware: [...scoped.map((m) => m.fn), ...own] });
      }
    } else if (layer.handle?.stack) {
      const mount = layer.slash ? prefix : joinPath(prefix, layer.rawPath);
      const scoped = applied.filter((m) => mount === m.prefix || mount.startsWith(`${m.prefix}/`) || m.prefix === '/' || m.prefix === '');
      routes.push(...listRoutes(layer.handle, mount, scoped.map((m) => ({ ...m, prefix: mount }))));
    } else {
      // router.use([path,] fn): applies to every later route under that path.
      applied = [...applied, { prefix: layer.slash ? prefix : joinPath(prefix, layer.rawPath), fn: layer.handle }];
    }
  }
  return routes;
}

const jsonSchema = (schema) => {
  const out = z.toJSONSchema(schema, { io: 'input', unrepresentable: 'any' });
  delete out.$schema;
  return out;
};

function parametersFrom(schema, location, path) {
  const params = [];
  const declared = location === 'path' ? [...path.matchAll(/\{([^}]+)\}/g)].map((m) => m[1]) : [];
  const json = schema ? jsonSchema(schema) : { properties: {}, required: [] };
  for (const [name, prop] of Object.entries(json.properties ?? {})) {
    params.push({ name, in: location, required: location === 'path' || (json.required ?? []).includes(name), schema: prop, ...(prop.description ? { description: prop.description } : {}) });
  }
  for (const name of declared) {
    if (!params.some((p) => p.name === name)) params.push({ name, in: 'path', required: true, schema: { type: 'string' } });
  }
  return params;
}

function describeAccess(middleware) {
  const notes = [];
  let security;
  if (middleware.includes(authenticate)) security = [{ bearerAuth: [] }];
  else if (middleware.some((m) => m === optionalAuth || m === bestEffortAuth)) security = [{ bearerAuth: [] }, {}];
  const roles = middleware.filter((m) => m.openapi?.roles).flatMap((m) => m.openapi.roles);
  if (roles.length) notes.push(`Role: ${[...new Set(roles)].join(' or ')}.`);
  const org = middleware.find((m) => m.openapi && 'orgPermission' in m.openapi);
  if (org) {
    notes.push(`Active member of the organization${org.openapi.orgTypes ? ` (${org.openapi.orgTypes.join(' or ')})` : ''}${org.openapi.orgPermission ? ` with permission \`${org.openapi.orgPermission}\`` : ''}.`);
  }
  if (security?.length === 1) notes.unshift('Requires sign-in.');
  if (security?.length === 2) notes.unshift('Sign-in optional.');
  if (!security) notes.unshift('Public.');
  return { security: security ?? [], notes, roles: [...new Set(roles)] };
}

export function buildOpenApiDocument(apiRouter, { title, version, serverUrl = '/api' }) {
  const paths = {};
  for (const route of listRoutes(apiRouter)) {
    const path = toOpenApiPath(route.path);
    const schemas = Object.assign({}, ...route.middleware.filter((m) => m.openapi?.schemas).map((m) => m.openapi.schemas));
    const upload = route.middleware.find((m) => m.openapi?.upload)?.openapi.upload;
    const access = describeAccess(route.middleware);
    const tag = path.split('/')[1] || 'api';
    const operation = {
      tags: [tag],
      summary: `${route.method.toUpperCase()} ${path}`,
      description: access.notes.join(' '),
      security: access.security,
      parameters: [...parametersFrom(schemas.params, 'path', path), ...parametersFrom(schemas.query, 'query', path)],
      responses: {
        200: { description: 'Success: `{ "data": … }` (201 for created resources, 204 with no body for deletions).' },
        400: { $ref: '#/components/responses/ValidationError' },
        ...(access.security.length ? { 401: { $ref: '#/components/responses/Unauthenticated' }, 403: { $ref: '#/components/responses/Forbidden' } } : {}),
        404: { $ref: '#/components/responses/NotFound' },
      },
      ...(access.roles.length ? { 'x-roles': access.roles } : {}),
    };
    if (upload) {
      operation.requestBody = {
        required: true,
        content: { 'multipart/form-data': { schema: { type: 'object', required: [upload.field], properties: { [upload.field]: { type: 'string', format: 'binary', description: `${upload.kinds.join(' or ')}; type checked from the file content` } } } } },
      };
    } else if (schemas.body && ['post', 'put', 'patch'].includes(route.method)) {
      operation.requestBody = { required: true, content: { 'application/json': { schema: jsonSchema(schemas.body) } } };
    }
    if (!operation.parameters.length) delete operation.parameters;
    paths[path] ??= {};
    paths[path][route.method] = operation;
  }

  return {
    openapi: '3.1.0',
    info: {
      title,
      version,
      description: 'Generated from the server routes and validation schemas. Conventions (sign-in, errors, pagination, rate limits): docs/api-documentation.md.',
    },
    servers: [{ url: serverUrl }],
    paths,
    components: {
      securitySchemes: { bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT', description: 'Access token from POST /auth/login or POST /auth/refresh.' } },
      schemas: {
        Error: {
          type: 'object',
          required: ['error'],
          properties: {
            error: {
              type: 'object',
              required: ['code', 'message'],
              properties: {
                code: { type: 'string', examples: ['VALIDATION_ERROR', 'NOT_FOUND', 'ROLE_REQUIRED'] },
                message: { type: 'string' },
                details: { type: 'array', items: { type: 'object', properties: { path: { type: 'string' }, message: { type: 'string' } } } },
                requestId: { type: 'string' },
              },
            },
          },
        },
      },
      responses: Object.fromEntries(
        [
          ['ValidationError', 'Invalid input (`VALIDATION_ERROR`, with `details` per field).'],
          ['Unauthenticated', 'Not signed in, or the access token expired (`TOKEN_EXPIRED`: refresh and retry).'],
          ['Forbidden', 'Signed in but not allowed (for example `ROLE_REQUIRED`, `CONSENT_REQUIRED`, `NOT_A_MEMBER`).'],
          ['NotFound', 'Not found, or not visible to you.'],
        ].map(([name, description]) => [name, { description, content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } } }]),
      ),
    },
  };
}
