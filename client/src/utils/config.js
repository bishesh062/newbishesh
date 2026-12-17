/** Build-time configuration (Vite exposes only variables prefixed with VITE_). */
export const APP_NAME = import.meta.env.VITE_APP_NAME ?? 'Sahayog Health';
/** Map tiles. The public OpenStreetMap tile server is for light use only (see docs/deployment.md). */
export const MAP_TILE_URL = import.meta.env.VITE_MAP_TILE_URL || 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
export const MAP_TILE_ATTRIBUTION =
  import.meta.env.VITE_MAP_TILE_ATTRIBUTION ||
  '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';
export const DEFAULT_TIMEZONE = 'Asia/Kathmandu';
export const CURRENCY = 'NPR';
