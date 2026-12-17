# Maps, places and nearby hospitals

The emergency page lists hospitals near a chosen place. It also offers place search and driving times. All of it is public and needs no login.

The browser never talks to a map provider and never sees an API key. It calls this server's API, and the server calls the provider.

| Endpoint | What it does |
|---|---|
| `GET /api/hospitals/nearby?lat=&lng=&radiusKm=&emergencyOnly=&limit=` | Lists hospitals verified on this platform plus hospitals the map provider knows, nearest first by straight-line distance. `/api/emergency/hospitals/nearby` is the same search. |
| `GET /api/maps/geocode?q=` | Finds a place in Nepal by name, address or landmark. |
| `GET /api/maps/travel-times?from=lat,lng&to=lat,lng;lat,lng` | Returns driving time and road distance to up to 10 places. |
| `GET /api/maps/directions?from=lat,lng&to=lat,lng` | Returns one driving route, with a route line when the provider allows one to be drawn, and a link that opens navigation in the provider's own maps. |
| `GET /api/maps` | Says which provider is configured, for attribution and labels. |

Calls that reach the provider are rate-limited per client: 30 a minute. Places and routes are limited to Nepal plus a small border margin.

## Choosing a provider (`MAPS_PROVIDER`)

### `osm`: OpenStreetMap services (default, no key)

- **Place search:** Nominatim, `NOMINATIM_URL`.
- **Hospitals:** Overpass, `OVERPASS_URL`. The query asks for objects tagged `amenity=hospital` or `healthcare=hospital`.
- **Driving times and routes:** OSRM, `OSRM_URL`.

The default URLs point at public servers run by volunteers. Each has a usage policy. This server keeps to them:

- It sends at most about one request per second to each service.
- It caches results: place searches for 24 hours, hospital searches for 15 minutes, driving times for 10 minutes.
- It identifies itself with `OSM_USER_AGENT`. Set this to your deployment's name and a contact address.
- It never searches as the user types. Nominatim's policy forbids that, so place search runs when the form is submitted.

When too many requests are queued, new ones fail quickly. The page then shows the platform's own hospitals.

When a service fails on its side (a timeout, a network error, an HTTP 5xx or 429 answer), the server stops calling it for 30 seconds. During that time, searches answer "unavailable" at once instead of waiting for another timeout. Each service is paused separately: place search, hospital search and routing. An ordinary answer such as "no route between these points" does not pause anything.

The main public Overpass server is often busy. During development it answered 502 and then timed out (see `docs/CHECKLIST.md`). The OpenStreetMap wiki lists other public Overpass instances, each with its own usage policy, and `OVERPASS_URL` can point at any of them. Production should use its own instance.

**For production, run your own Nominatim, Overpass and OSRM servers, or use a commercial host, and point the three URLs at them.** The public servers are not meant for production traffic.

### `google`: Google Maps Platform (server-side key)

- **Place search and hospitals:** Places API (New), Text Search and Nearby Search.
- **Driving times and routes:** Routes API, `computeRouteMatrix` and `computeRoutes`, traffic-aware.
- **Key:** `GOOGLE_MAPS_SERVER_API_KEY`. Enable only those two APIs. Restrict the key to them and to your server's IP addresses, and set quotas.

Google's terms do not allow its Places results or routes on a non-Google map. Google results are therefore listed but not placed on the page's OpenStreetMap-based map, and no route line is drawn for them.

**Not yet tested against the live Google APIs.** No key was available during development. The requests follow Google's published formats, and the unit tests check how requests are built and how responses are read. A live test with a real key is still needed before relying on it.

### `none`

No map search. The page lists only hospitals verified on this platform. It still offers "Directions" links to Google Maps: those are plain links, need no key, and make no server call.

## What the list shows, and what it never claims

- **Verified hospitals** (green "Verified hospital" badge): checked by the platform team. They show the date of verification and the emergency details the hospital itself provided, with the date those were last confirmed.
- **Map hospitals** ("OpenStreetMap" or "Google Maps" badge): never shown as verified. They show the source, a link to the original entry and, for OpenStreetMap, when it was last edited. An OpenStreetMap `emergency=yes` tag is shown as "Emergency department on the map (not verified)".
- **De-duplication:** a map entry that is really one of the platform's hospitals is dropped, and the verified entry is kept. Two rules decide this:
  - the two points are within 50 m of each other, or
  - they are within 300 m and the names match, ignoring words like "hospital", "pvt" and "ltd".
- **Distances** are straight-line distances and labelled as such. **Driving times** come only from the routing service and carry its note (OSRM has no live traffic). No distance or ETA is invented: if routing fails, no time is shown.
- The page says plainly: being listed does not mean a hospital has free beds, staff or an open emergency department.

## Failure behaviour

Each source fails on its own:

- If the map provider fails or times out (`MAPS_TIMEOUT_MS`), the response still holds the platform's hospitals. `meta.provider.status` is then `unavailable`, `disabled` or `out_of_area`, and the page explains it.
- If the database query fails, the provider's results are still returned (`meta.platform.status`).

The emergency instructions and phone numbers never wait for any of this.

## Privacy

| What leaves the browser | Where it goes | What happens to it |
|---|---|---|
| The chosen point (from the device's location, a place search or a tap on the map) | This server | Used for the search only. It is not stored. Request logs record the path without the query string. |
| That point, rounded to about 100 m | The map provider (hospital search) | Used to search. It is kept in server memory for up to 15 minutes as a cache key. |
| That point, rounded to about 10 m, plus hospital locations | The routing service (driving times and routes) | Used to compute routes. It is kept in server memory for up to 10 minutes. |
| The words typed in place search | The map provider | Used to search. It is cached in server memory for 24 hours. |

The browser asks for location permission only when "Use my location" is pressed, never on page load. If permission is refused, place search and tapping the map still work.

## Tests

- `server/tests/unit/maps.test.js` uses a fake `fetch`. It covers request building and response parsing for each provider, link and phone cleaning, timeouts, the cache, request spacing, and the name and distance matching.
- `server/tests/integration/maps.test.js` runs every endpoint with a fake provider. It covers merging, de-duplication and sorting, a provider failure, an unconfigured provider, out-of-area points, validation, caching, and the rounding applied before data reaches the provider.
- `client/src/components/care/NearbyHospitals.test.jsx` tests the page section with the API replaced by test doubles.

## Map tiles

The map pictures in the browser come from `VITE_MAP_TILE_URL` (set when the web app is built;
the public `tile.openstreetmap.org` by default, which allows light use only). For real traffic use
a tile provider or your own tile server, set `VITE_MAP_TILE_ATTRIBUTION` as its terms require, and
set `MAP_TILE_ORIGIN` on the server to the same origin so the Content Security Policy allows the
tiles. See [deployment.md](deployment.md#maps).
