# Learning roadmap

Built from the real dependencies between concepts in this project: each stage uses only ideas from
the stages above it. The server comes before React because plain functions, requests and queries can
be tested from a terminal, which is closest to C++ and Python work.

| Stage | Concepts | Project files used | You build |
|---|---|---|---|
| 1. JavaScript fundamentals | values, types, coercion, `const`/`let`, functions, arrays, objects, destructuring, spread | `server/src/common/utils/money.js`, `client/src/utils/format.js`, `server/src/common/permissions.js`, `server/src/common/utils/pagination.js`, `client/src/utils/validation.js` | small helper functions with tests |
| 2. How JavaScript runs | scope, closures, hoisting, modules, `this`, prototypes and classes, errors, call stack, event loop, promises, `async`/`await` | `server/src/common/errors.js`, `server/src/common/middleware/rateLimit.js`, `server/src/modules/maps/throttle.js`, `server/src/modules/maps/ttlCache.js`, `client/src/services/api.js` | a cache and a retry helper |
| 3. Node.js | runtime, npm workspaces, ES modules, `fs`, environment variables, process signals | `package.json`, `server/package.json`, `server/src/server.js`, `server/src/config/env.js`, `server/src/config/models.js` | a command-line script |
| 4. HTTP and Express | methods, status codes, routing, middleware order, validation, errors, CORS | `server/src/app.js`, `server/src/routes.js`, `server/src/common/middleware/`, `server/src/modules/emergency/` | CRUD endpoints |
| 5. MongoDB and Mongoose | documents, BSON, schemas, indexes, embed vs reference, `populate`, aggregation | `server/src/config/db.js`, `server/src/modules/users/user.model.js`, `server/src/modules/expenses/` | a model with queries and an index |
| 6. HTML, CSS and the DOM | semantics, forms, accessibility, box model, flexbox, grid, events, bubbling, Tailwind | `client/index.html`, `client/src/styles/index.css`, `client/src/components/ui/` | a page with no framework |
| 7. React | components, JSX, props, state, effects, refs, context, custom hooks, forms, routing, TanStack Query | `client/src/main.jsx`, `client/src/App.jsx`, `client/src/hooks/`, `client/src/routes/`, `client/src/pages/patient/PatientExpensesPage.jsx` | counter, then form, then data page |
| 8. Full-stack authentication | hashing, JWT, cookies, sessions, token rotation, roles, CSRF, XSS | `server/src/modules/auth/`, `client/src/context/AuthContext.jsx`, `client/src/services/api.js`, `client/src/routes/guards.jsx` | a small login system from scratch |
| 9. Hard features | race conditions, atomic updates, job queue, uploads, caching, third-party services | `appointments/`, `inventory/`, `orders/`, `jobs/`, `files/`, `maps/` in `server/src/modules/` | a complete new feature |
| 10. Engineering and release | unit, integration and browser tests, Git, CI, Docker, logging, scaling, deployment | `server/tests/`, `e2e/`, `.github/workflows/ci.yml`, `Dockerfile`, `docker-compose.yml`, `deploy/` | final assessment without AI help |

Software-engineering principles and security are taught inside each stage, where the code shows them.
