// Draws the starter teams' logos into src/starter/logos/*.svg and packs them as PNGs into src/starter/logos.ts. Run: npm run logos
import { mkdirSync, writeFileSync } from "node:fs";
import sharp from "sharp";

/** One white symbol on one solid colour, kept inside the circle that cards crop to. B in a drawing is the background colour. */
const star = (cx, cy, r, r2) => Array.from({ length: 10 }, (_, i) => { const a = ((i * 36 - 90) * Math.PI) / 180, q = i % 2 ? r2 : r; return `${(cx + q * Math.cos(a)).toFixed(1)},${(cy + q * Math.sin(a)).toFixed(1)}`; }).join(" ");
const sword = `<path d="M-17 78V-70Q-17-150 40-196Q32-110 17-60V178Q17 190 0 190T-17 178Z"/><rect x="-50" y="84" width="100" height="24" rx="12"/>`;

const LOGOS = {
  "karachi-karazies": ["#0E8F5B", `<circle cx="184" cy="196" r="68"/><circle cx="340" cy="196" r="46"/><circle cx="200" cy="206" r="26" fill="B"/><circle cx="330" cy="190" r="16" fill="B"/><path d="M124 302H388Q378 412 256 412T124 302Z"/>`],
  "surrey-knight-riders": ["#5B2A86", `<path d="M256 96Q382 96 382 226V318Q382 352 352 370L256 424L160 370Q130 352 130 318V226Q130 96 256 96Z"/><path d="M120 214H392V260L276 278V372H236V278L120 260Z" fill="B"/>`],
  "rajasthan-raptors": ["#D61F69", `<path d="M150 112Q208 236 146 392Q92 250 150 112ZM264 88Q330 246 258 424Q192 250 264 88ZM378 112Q436 236 374 392Q320 250 378 112Z" transform="rotate(14 256 256)"/>`],
  "coventry-crusaders": ["#2583C5", `<path d="M256 88Q314 126 392 124V256Q392 372 256 432Q120 372 120 256V124Q198 126 256 88Z"/><path d="M234 146H278V226H344V270H278V372H234V270H168V226H234Z" fill="B"/>`],
  "seattle-strikers": ["#0B7A75", `<path d="M300 76L132 284H240L208 436L380 220H270Z" stroke="#fff" stroke-width="12" stroke-linejoin="round"/>`],
  "punjab-stars": ["#C98A00", `<polygon points="${star(256, 272, 172, 76)}" stroke="#fff" stroke-width="18" stroke-linejoin="round"/>`],
  "bay-area-battalions": ["#56663A", `<path d="M256 104L388 180V240L256 164L124 240V180ZM256 208L388 284V344L256 268L124 344V284ZM256 312L388 388V448L256 372L124 448V388Z" transform="translate(0 -20)"/>`],
  "calgary-titans": ["#B3121D", `<path d="M76 384L220 132L300 272L338 212L440 384Z" stroke="#fff" stroke-width="12" stroke-linejoin="round"/>`],
  "houston-hitters": ["#1D4ED8", `<g transform="translate(228 270) rotate(-40)"><rect x="-13" y="-190" width="26" height="96" rx="13"/><path d="M-36-60Q-36-88 0-88T36-60V140Q36 166 0 166T-36 140Z"/></g><circle cx="356" cy="172" r="46"/>`],
  "dc-chargers": ["#1B2740", `<path d="M232 84L282 130Q350 146 386 214L432 296Q440 326 412 338L380 346Q352 340 330 318Q304 310 286 318Q296 376 344 430H150Q138 312 180 222Q198 160 232 84Z"/><circle cx="316" cy="214" r="15" fill="B"/>`],
  "mumbai-mahayoddhas": ["#E0650B", `<g transform="translate(256 256) rotate(42)">${sword}</g><g transform="translate(256 256) scale(-1 1) rotate(42)"><g stroke="B" stroke-width="28">${sword}</g>${sword}</g>`],
};

const dir = new URL("../src/starter/logos/", import.meta.url), packed = {};
mkdirSync(dir, { recursive: true });
for (const [name, [back, art]] of Object.entries(LOGOS)) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" fill="${back}"/><g fill="#fff">${art.replaceAll('"B"', `"${back}"`)}</g></svg>\n`;
  writeFileSync(new URL(`${name}.svg`, dir), svg);
  packed[name] = (await sharp(Buffer.from(svg), { density: 144 }).resize(400, 400).png({ palette: true, colours: 64 }).toBuffer()).toString("base64");
}
writeFileSync(new URL("../src/starter/logos.ts", import.meta.url), `// Made by scripts/logos.mjs. PNGs, in base64.\nexport const LOGOS: Record<string, string> = ${JSON.stringify(packed, null, 1)};\n`);
if (process.argv[2]) {
  const names = Object.keys(packed), mask = r => Buffer.from(`<svg width="${r * 2}" height="${r * 2}"><circle cx="${r}" cy="${r}" r="${r}"/></svg>`);
  const round = (n, r) => sharp(Buffer.from(packed[n], "base64")).resize(r * 2, r * 2).composite([{ input: mask(r), blend: "dest-in" }]).png().toBuffer();
  const layers = await Promise.all(names.flatMap((n, i) => { const left = 20 + (i % 4) * 330, top = 20 + Math.floor(i / 4) * 330; return [round(n, 125).then(input => ({ input, left, top })), round(n, 21).then(input => ({ input, left: left + 258, top: top + 200 }))]; }));
  await sharp({ create: { width: 1330, height: 1000, channels: 4, background: "#0B1424" } }).composite(layers).png().toFile(process.argv[2]);
}
