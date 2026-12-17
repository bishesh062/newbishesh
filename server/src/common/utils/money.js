/**
 * Money is stored as integer minor units (paisa) to avoid floating-point rounding errors,
 * and converted to rupees only at the API boundary.
 */
export const toMinor = (rupees) => Math.round(Number(rupees) * 100);
export const fromMinor = (minor) => (minor == null ? null : Math.round(minor) / 100);
