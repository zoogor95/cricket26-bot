/**
 * Draws the trophies, for the bot's cabinet cards and for the control panel, so the two always match.
 * The designs were approved by the organizer. brand/trophies.cjs has the originals, and its previews show how they should look.
 * Everything is plain SVG attributes, because the panel's security rules refuse inline styles.
 */

/** @typedef {"T20" | "T10" | "FORTY" | "TEST" | "IPL" | "WORLD"} TrophyKind */
/** Every trophy there is: one for each match format, and the special editions. @type {Record<TrophyKind, string>} */
export const TROPHIES = { T10: "T10", T20: "T20", FORTY: "40 Over", TEST: "Test", IPL: "IPLxPSL edition", WORLD: "World Cup edition" };

const ENTITIES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const escape = text => String(text).replace(/[&<>"']/g, c => ENTITIES[c]);

const STOPS = [0, 0.3, 0.58, 1];
const METALS = {
  gold: ["#8a5a12", "#ffe9a3", "#e0a12e", "#7a4a0c"],
  silver: ["#5d6b7c", "#ffffff", "#b4c0cd", "#4d5968"],
  blue: ["#0b4a8f", "#a6e6ff", "#2b9be6", "#083866"],
  purple: ["#2c1161", "#b18cff", "#6c38d6", "#220b4d"],
  green: ["#0b4d36", "#a9f5cf", "#1f9d6c", "#07382a"],
  red: ["#5e0d12", "#ff9a8c", "#c4282f", "#46080c"],
  wood: ["#2a1810", "#7a4c33", "#4e2e1e", "#1c0f09"],
  black: ["#0a0f18", "#3d4a5e", "#1c2636", "#070b12"],
};
const BALLS = { ball: ["#ff8f80", "#c4282f", "#4a070b"], globe: ["#c9fbe4", "#1f9d6c", "#06321f"] };
const stops = (colours, at) => colours.map((c, i) => `<stop offset="${at[i]}" stop-color="${c}"/>`).join("");
const gradient = name => (METALS[name] ? `<linearGradient id="${name}">${stops(METALS[name], STOPS)}</linearGradient>` : `<radialGradient id="${name}" cx=".35" cy=".3" r=".8">${stops(BALLS[name], [0, 0.45, 1])}</radialGradient>`);

const g = name => `url(#${name})`;
const star = (x, y, r, f) => `<path fill="${f}" d="M${[...Array(10)].map((_,i)=>{const a=-Math.PI/2+i*Math.PI/5,q=i%2?r*.42:r;return (x+q*Math.cos(a)).toFixed(1)+' '+(y+q*Math.sin(a)).toFixed(1)}).join('L')}z"/>`;
const seam = (x, y, r) => `<circle cx="${x}" cy="${y}" r="${r}" fill="url(#ball)"/><path d="M${x-r*.25} ${y-r*.97}Q${x+r*.25} ${y} ${x-r*.25} ${y+r*.97}M${x+r*.1} ${y-r}Q${x+r*.6} ${y} ${x+r*.1} ${y+r}" fill="none" stroke="#ffe3d6" stroke-width="2" stroke-dasharray="4 3"/>`;
const stem = (m, y = 150) => `<path d="M90 ${y}h20l-3 30q2 22 25 34H68q23-12 25-34z" fill="${g(m)}"/><ellipse cx="100" cy="${y+16}" rx="15" ry="6" fill="${g(m)}"/>`;
const SHAPES = {
  T20: () => `<path d="M52 66C6 60 14 128 72 124M148 66C194 60 186 128 128 124" fill="none" stroke="${g('gold')}" stroke-width="9"/>${stem('gold')}<path d="M44 46H156Q154 132 110 156H90Q46 132 44 46z" fill="${g('gold')}"/><ellipse cx="100" cy="46" rx="56" ry="9" fill="#6b420b"/><ellipse cx="100" cy="44" rx="56" ry="8" fill="none" stroke="#ffe9a3" stroke-width="3"/><g fill="#5b370a"><rect x="82" y="78" width="6" height="42" rx="2"/><rect x="97" y="78" width="6" height="42" rx="2"/><rect x="112" y="78" width="6" height="42" rx="2"/><rect x="81" y="72" width="18" height="4" rx="2"/><rect x="101" y="72" width="18" height="4" rx="2"/></g>`,
  T10: () => `<path d="M66 214Q70 150 40 100L62 112 58 62 82 92 100 34 118 92 142 62 138 112 160 100Q130 150 134 214z" fill="${g('silver')}"/><path d="M112 64L72 140H96L84 204 130 122H104z" fill="${g('blue')}" stroke="#eafaff" stroke-width="2.5" stroke-linejoin="round"/>`,
  FORTY: () => `<path d="M36 82C0 84 14 134 62 132M164 82C200 84 186 134 138 132" fill="none" stroke="${g('gold')}" stroke-width="7"/>${stem('silver',152)}<path d="M26 76H174Q168 146 112 158H88Q32 146 26 76z" fill="${g('silver')}"/><path d="M29 94H171L168 108H32z" fill="${g('gold')}"/><path d="M34 76Q40 40 100 36 160 40 166 76z" fill="${g('silver')}"/><rect x="24" y="71" width="152" height="8" rx="4" fill="${g('gold')}"/>${seam(100,26,13)}`,
  TEST: () => `<rect x="92" y="88" width="16" height="118" fill="${g('wood')}"/><g fill="${g('gold')}"><rect x="87" y="94" width="26" height="9" rx="3"/><rect x="88" y="128" width="24" height="6" rx="3"/><rect x="88" y="162" width="24" height="6" rx="3"/><path d="M82 196h36l10 18H72z"/><path d="M62 54Q60 88 88 96H112Q140 88 138 54L128 72 118 60 100 78 82 60 72 72z"/></g>${seam(100,46,32)}<path d="M40 204Q14 150 44 98M160 204Q186 150 156 98" fill="none" stroke="${g('gold')}" stroke-width="3"/>${[0,1,2,3,4].map(i=>{const y=112+i*20,x=[36,30,28,31,37][i];return `<ellipse cx="${x-6}" cy="${y}" rx="10" ry="4.5" transform="rotate(50 ${x-6} ${y})" fill="${g('gold')}"/><ellipse cx="${206-x}" cy="${y}" rx="10" ry="4.5" transform="rotate(-50 ${206-x} ${y})" fill="${g('gold')}"/>`}).join('')}`,
  IPL: () => `${stem('gold',158)}<path d="M50 84Q-4 70 18 32 30 62 60 66zM150 84Q204 70 182 32 170 62 140 66z" fill="${g('gold')}"/><path d="M46 62H154Q156 134 112 162H88Q44 134 46 62z" fill="${g('purple')}"/><path d="M42 72L36 22 66 46 82 10 100 40 118 10 134 46 164 22 158 72z" fill="${g('gold')}"/>${[['#ff5a4f',54],['#ffcf3f',77],['#46d7ff',100],['#ff8a2b',123],['#ff5fae',146]].map(([c,x])=>`<circle cx="${x}" cy="62" r="5.5" fill="${c}" stroke="#fff6d8" stroke-width="1.5"/>`).join('')}<circle cx="82" cy="10" r="5" fill="#ffe9a3"/><circle cx="118" cy="10" r="5" fill="#ffe9a3"/><circle cx="36" cy="22" r="5" fill="#ffe9a3"/><circle cx="164" cy="22" r="5" fill="#ffe9a3"/>${star(100,108,25,g('gold'))}<path d="M86 160h28l-3 8H89z" fill="${g('gold')}"/>`,
  WORLD: () => `<path d="M100 214Q104 150 158 128 176 96 164 60 196 104 170 146 132 170 132 214zM100 214Q96 150 42 128 24 96 36 60 4 104 30 146 68 170 68 214z" fill="${g('gold')}"/><path d="M84 214Q92 170 100 134 108 170 116 214z" fill="${g('silver')}"/><circle cx="100" cy="78" r="52" fill="url(#globe)"/><g fill="none" stroke="#e9fff5" stroke-opacity=".55" stroke-width="2"><ellipse cx="100" cy="78" rx="22" ry="52"/><path d="M48 78H152M56 50Q100 62 144 50M56 106Q100 94 144 106M100 26V130"/></g><ellipse cx="100" cy="78" rx="72" ry="15" transform="rotate(-20 100 78)" fill="none" stroke="${g('gold')}" stroke-width="6" stroke-dasharray="152 73" stroke-dashoffset="-2"/>${seam(163,48,9)}`,
};
const PLINTHS = { T20: "gold", T10: "silver", FORTY: "silver", TEST: "gold", IPL: "gold", WORLD: "gold" };
const plinth = metal => `<path d="M58 214h84l8 14H50z" fill="${g(metal)}"/><rect x="42" y="228" width="116" height="42" rx="4" fill="${g("black")}"/><rect x="50" y="234" width="100" height="30" rx="2" fill="${g(metal)}"/>`;

/** The season goes under the format or edition. Without one, that has the plate to itself. */
function plate(kind, season, ink) {
  const line = (y, size, text, more = "") => `<text x="100" y="${y}" text-anchor="middle" font-family="'Barlow Condensed',Barlow,sans-serif" font-weight="600" font-size="${size}" fill="${ink}"${more}>${escape(text)}</text>`;
  const name = kind === "WORLD" ? "WORLD CUP" : kind === "IPL" ? "IPLxPSL EDITION" : TROPHIES[kind].toUpperCase(), wide = ' letter-spacing="1"';
  return season == null ? line(254, name.length > 12 ? 13 : 15, name, wide) : line(246, 11, name, wide) + line(260, 14, `SEASON ${season}`);
}

/** The same shade of grey, a little brighter. Done to the colours themselves, because not every browser can filter an SVG. */
const silver = svg => svg.replace(/#[0-9a-f]{6}(?=")/gi, c => {
  const [r, gr, b] = [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16)), v = Math.min(255, Math.round((0.2126 * r + 0.7152 * gr + 0.0722 * b) * 1.08));
  return `#${v.toString(16).padStart(2, "0").repeat(3)}`;
});

let drawn = 0;
/**
 * One trophy as SVG. place 2 is the runner-up's, all in silver. Without a season, the plate names only the format or edition.
 * @param {{ kind: TrophyKind; season: number | null; place: 1 | 2; width?: number }} t
 * @returns {string}
 */
export function trophy({ kind, season, place, width = 200 }) {
  // Gradients are found by id across the whole page, so each trophy needs its own.
  const mark = `t${++drawn}-`, body = SHAPES[kind]() + plinth(PLINTHS[kind]);
  const used = [...new Set([...body.matchAll(/url\(#(\w+)\)/g)].map(m => m[1]))];
  const art = `<defs>${used.map(gradient).join("")}</defs>${body}`, tint = place === 2 ? silver : x => x;
  const name = `${TROPHIES[kind]} trophy${season == null ? "" : `, Season ${season}`}${place === 2 ? ", runner-up" : ""}`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 274" width="${width}" height="${Math.round(width * 1.37)}" role="img" aria-label="${escape(name)}">${
    tint(art).replace(/(url\(#| id=")(\w+)/g, `$1${mark}$2`)}${plate(kind, season, tint('"#1c1204"').slice(1, -1))}</svg>`;
}
