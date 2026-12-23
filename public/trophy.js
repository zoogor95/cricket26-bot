/**
 * Draws the trophies, for the bot's cabinet cards and for the control panel, so the two always match.
 * The pictures in public/trophies come from the 3D models in brand/trophies-3d, one in colour and one in silver for each. The plate is written over them here.
 * Everything is plain SVG attributes, because the panel's security rules refuse inline styles.
 */

/** @typedef {"T20" | "T10" | "FORTY" | "TEST" | "IPL" | "WORLD"} TrophyKind */
/** Every trophy there is: one for each match format, and the special editions. @type {Record<TrophyKind, string>} */
export const TROPHIES = { T10: "T10", T20: "T20", FORTY: "40 Over", TEST: "Test", IPL: "IPLxPSL edition", WORLD: "World Cup edition" };

const ENTITIES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const escape = text => String(text).replace(/[&<>"']/g, c => ENTITIES[c]);

/** The season goes under the format or edition. Without one, that has the plate to itself. */
function plate(kind, season) {
  const line = (y, size, text, more = "") => `<text x="100" y="${y}" text-anchor="middle" font-family="'Barlow Condensed',Barlow,sans-serif" font-weight="600" font-size="${size}" fill="#1c1204"${more}>${escape(text)}</text>`;
  const name = kind === "WORLD" ? "WORLD CUP" : kind === "IPL" ? "IPLxPSL EDITION" : TROPHIES[kind].toUpperCase(), wide = ' letter-spacing="1"';
  return season == null ? line(254, name.length > 12 ? 12 : 15, name, wide) : line(247, 10, name, wide) + line(259.5, 13, `SEASON ${season}`);
}

/**
 * One trophy as SVG. place 2 is the runner-up's, all in silver. Without a season, the plate names only the format or edition.
 * site is the bot's own address, for pages that are drawn somewhere else.
 * @param {{ kind: TrophyKind; season: number | null; place: 1 | 2; width?: number; site?: string }} t
 * @returns {string}
 */
export function trophy({ kind, season, place, width = 200, site = "" }) {
  const name = `${TROPHIES[kind]} trophy${season == null ? "" : `, Season ${season}`}${place === 2 ? ", runner-up" : ""}`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 274" width="${width}" height="${Math.round(width * 1.37)}" role="img" aria-label="${escape(name)}"><image href="${escape(site)}/trophies/${kind.toLowerCase()}-${place}.webp" width="200" height="274"/>${plate(kind, season)}</svg>`;
}
