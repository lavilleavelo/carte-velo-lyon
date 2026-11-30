/**
 * Glyph server for the styles that do not bring their own. It serves both
 * font families used by the map layers: Noto Sans (labels, arrows) and Open
 * Sans (parking, counters, pumps…, and MapLibre's default font, used by the
 * one-way arrows of the positron style). OpenFreeMap only has Noto Sans.
 */
export const GLYPHS_URL = 'https://openmaptiles.geo.data.gouv.fr/fonts/{fontstack}/{range}.pbf';
