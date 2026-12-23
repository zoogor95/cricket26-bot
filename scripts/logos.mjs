// Draws the starter teams' logos into src/starter/logos/*.svg and packs them as PNGs into src/starter/logos.ts. Run: npm run logos
import { mkdirSync, writeFileSync } from "node:fs";
import sharp from "sharp";

/** Every logo fills a 512 square and keeps its drawing inside the circle that cards crop to. */
const star = (cx, cy, r, r2 = r * 0.42, n = 5, turn = -90) => Array.from({ length: n * 2 }, (_, i) => { const a = ((turn + (i * 180) / n) * Math.PI) / 180, q = i % 2 ? r2 : r; return `${(cx + q * Math.cos(a)).toFixed(1)},${(cy + q * Math.sin(a)).toFixed(1)}`; }).join(" ");
const ball = (x, y, r, c = "#D8232A") => `<g transform="translate(${x} ${y}) rotate(35)"><circle r="${r}" fill="${c}"/><path d="M${-r * 0.16} ${-r * 0.98}Q${r * 0.2} 0 ${-r * 0.16} ${r * 0.98}M${r * 0.16} ${-r * 0.98}Q${r * 0.52} 0 ${r * 0.16} ${r * 0.98}" fill="none" stroke="#fff" stroke-width="${r * 0.09}" stroke-dasharray="${r * 0.16} ${r * 0.1}"/></g>`;
const bat = (x, y, turn, s = 1, blade = "#F3D9A4", grip = "#1B1B1F") => `<g transform="translate(${x} ${y}) rotate(${turn}) scale(${s})"><rect x="-11" y="-200" width="22" height="120" rx="9" fill="${grip}"/><path d="M-32-88Q0-112 32-88V120Q32 146 0 146T-32 120Z" fill="${blade}"/><path d="M0-84V140" stroke="#00000022" stroke-width="8"/></g>`;
const ring = (c, w = 14) => `<circle cx="256" cy="256" r="${244 - w / 2}" fill="none" stroke="${c}" stroke-width="${w}"/>`;
const sword = (turn, curve) => `<g transform="translate(256 256) rotate(${turn})">${curve ? `<path d="M-13 110V-60Q-13-165 46-212Q34-120 15-60V110Z" fill="#EDF2F7"/><path d="M-13 110V-60Q-13-165 46-212Q4-130 2-60V110Z" fill="#B9C6D6"/>` : `<path d="M-15 110V-170L0-205L15-170V110Z" fill="#EDF2F7"/><path d="M0 110V-205L15-170V110Z" fill="#B9C6D6"/>`}<rect x="-46" y="106" width="92" height="20" rx="10" fill="#F2B632"/><rect x="-10" y="124" width="20" height="56" fill="#5A2A12"/><circle cy="186" r="16" fill="#F2B632"/></g>`;

const LOGOS = {
  "karachi-karazies": ["#0E8F5B", `
    ${[...Array(12)].map((_, i) => `<path d="M256 256L${230} 22L${282} 22Z" fill="#0B7048" transform="rotate(${i * 30} 256 256)"/>`).join("")}
    <path d="M118 190L92 92L166 128L196 56L256 112L316 56L346 128L420 92L394 190Z" fill="#111827"/>
    <circle cx="256" cy="272" r="148" fill="#FFD43B"/>
    <circle cx="198" cy="238" r="50" fill="#fff"/><circle cx="318" cy="238" r="38" fill="#fff"/>
    <path d="M198 238m0-6a6 6 0 1 1-8 8a16 16 0 1 1 26-6a27 27 0 1 1-45-12" fill="none" stroke="#111827" stroke-width="9" stroke-linecap="round"/>
    <circle cx="322" cy="242" r="13" fill="#111827"/>
    <path d="M140 176L226 192M288 184L364 160" stroke="#111827" stroke-width="16" stroke-linecap="round"/>
    <path d="M160 306Q256 336 352 300Q340 398 254 398Q176 396 160 306Z" fill="#111827"/><path d="M170 312Q256 338 344 306L338 330Q256 356 178 336Z" fill="#fff"/>
    <path d="M214 392Q216 352 256 354Q296 354 290 390Q254 402 214 392Z" fill="#E5383B"/>`],
  "surrey-knight-riders": ["#4B1F6F", `
    <path d="M250 96Q300 20 398 66Q444 92 440 164Q404 122 346 134Q300 140 262 130Z" fill="#F2B632"/><path d="M262 110Q330 62 418 108Q350 92 300 128Z" fill="#C98A12"/>
    <path d="M256 104Q388 104 388 250V330Q388 380 330 410L256 446L182 410Q124 380 124 330V250Q124 104 256 104Z" fill="#DCE3EC"/>
    <path d="M256 104Q388 104 388 250V330Q388 380 330 410L256 446Z" fill="#AEBACB"/>
    <path d="M124 222H388V286L282 306L272 350H240L230 306L124 286Z" fill="#23103A"/>
    <path d="M246 104H266V222H246Z" fill="#F2B632"/><path d="M124 212H388V230H124Z" fill="#F2B632"/>
    <path d="M150 252L226 262V276L156 266ZM362 252L286 262V276L356 266Z" fill="#F2B632"/>
    <g fill="#23103A"><rect x="176" y="336" width="14" height="48" rx="7"/><rect x="204" y="346" width="14" height="56" rx="7"/><rect x="294" y="346" width="14" height="56" rx="7"/><rect x="322" y="336" width="14" height="48" rx="7"/></g>`],
  "rajasthan-raptors": ["#D61F69", `
    <path d="M64 420Q70 250 176 164Q250 104 340 118L452 170Q466 190 446 210L330 232L424 262Q420 284 396 288L292 284Q250 300 244 352Q238 410 262 470Q150 490 64 420Z" fill="#1E1B3A"/>
    <path d="M176 164Q250 104 340 118L452 170Q466 190 446 210L330 232Q240 236 190 300Q150 360 160 474Q100 460 64 420Q70 250 176 164Z" fill="#2F2A5C"/>
    <path d="M176 164L150 88L214 134L222 62L274 118L306 60L330 118Z" fill="#FFB020"/>
    <path d="M96 268L46 230L116 226ZM76 330L24 312L84 290Z" fill="#FFB020"/>
    <path d="M444 210L432 240L418 216L404 242L390 220L374 244L362 226L344 244L334 232Z" fill="#fff"/>
    <path d="M412 262L402 244L388 260L374 244L360 256Z" fill="#fff"/>
    <path d="M276 168L340 178Q326 208 296 202Q278 194 276 168Z" fill="#FFD43B"/><ellipse cx="311" cy="187" rx="6" ry="15" fill="#1E1B3A"/><circle cx="428" cy="178" r="6" fill="#111"/>
    <path d="M262 156L350 170" stroke="#111027" stroke-width="12" stroke-linecap="round"/>`],
  "coventry-crusaders": ["#58B4E8", `
    <g>${sword(45)}${sword(-45)}</g>
    <g transform="translate(256 262) scale(.78) translate(-256 -262)"><path d="M256 92Q312 126 384 124V262Q384 372 256 430Q128 372 128 262V124Q200 126 256 92Z" fill="#fff" stroke="#0B2A4A" stroke-width="16" stroke-linejoin="round"/>
    <path d="M232 120H280V214H368V262H280V404L256 416L232 404V262H144V214H232Z" fill="#D8232A"/></g>`],
  "seattle-strikers": ["#073B4C", `
    <path d="M40 330Q100 290 160 330T280 330T400 330T520 330V520H0V330Z" fill="#0A6C74"/><path d="M0 390Q60 350 120 390T240 390T360 390T480 390T600 390V520H0Z" fill="#0F9D8A"/>
    ${ball(256, 256, 138, "#E9F7F4").replaceAll("#fff", "#0A6C74")}
    <path d="M318 40L150 278H244L196 474L372 214H274Z" fill="#B6F23C" stroke="#073B4C" stroke-width="18" stroke-linejoin="round"/>`],
  "punjab-stars": ["#E4572E", `
    <circle cx="256" cy="256" r="206" fill="#C23F1B"/>
    <polygon points="${star(256, 262, 200, 88)}" fill="#FFD43B" stroke="#7A1F0A" stroke-width="16" stroke-linejoin="round"/>
    ${star(256, 262, 200, 88).split(" ").map((p, i, a) => (i % 2 ? "" : `<polygon points="256,262 ${p} ${a[(i + 1) % 10]}" fill="#F5A300"/>`)).join("")}
    ${ball(256, 268, 58)}`],
  "bay-area-battalions": ["#3F4A2B", `
    <circle cx="256" cy="256" r="214" fill="#56663A"/>
    <path d="M42 300H470Q452 470 256 470T42 300Z" fill="#2B5F75"/>
    <g fill="none" stroke="#F0562B" stroke-width="12"><path d="M46 214Q100 270 150 118Q256 380 362 118Q412 270 466 214"/></g>
    <g stroke="#F0562B" stroke-width="7">${[186, 212, 238, 274, 300, 326].map(x => `<path d="M${x} ${238 - ((x - 256) / 106) ** 2 * 112}V304"/>`).join("")}</g>
    <g fill="#F0562B"><path d="M132 92H168V400H132ZM344 92H380V400H344Z"/><rect x="38" y="296" width="436" height="22"/></g>
    <g fill="#F7E7B5" stroke="#2A321C" stroke-width="8" stroke-linejoin="round"><path d="M256 318L344 362V402L256 358L168 402V362Z"/><path d="M256 374L344 418V458L256 414L168 458V418Z"/></g>
    <polygon points="${star(256, 128, 46)}" fill="#F7E7B5"/>`],
  "calgary-titans": ["#B3121D", `
    <path d="M10 430L142 214L200 300L256 96L312 300L370 214L502 430V520H10Z" fill="#1D2433"/>
    <path d="M256 96L312 300L370 214L502 430V520H256Z" fill="#11161F"/>
    <path d="M256 96L218 234L244 214L256 244L272 212L294 234ZM142 214L108 270L136 262L150 282L172 258ZM370 214L340 258L362 282L378 262L404 270Z" fill="#F4F8FC"/>
    <path d="M150 318L236 350L226 378Q176 372 150 318ZM362 318L276 350L286 378Q336 372 362 318Z" fill="#FFD43B"/>
    <path d="M176 420H336L318 452L300 430L280 456L256 430L232 456L212 430L194 452Z" fill="#F4F8FC"/>`],
  "houston-hitters": ["#0B2F6B", `
    <path d="M60 408Q150 330 236 262L300 330Q210 392 92 452Z" fill="#F47B20"/><path d="M96 414Q180 344 252 284L282 314Q200 376 112 436Z" fill="#FFD43B"/>
    ${bat(226, 252, -38, 1)}
    <polygon points="${star(346, 190, 112, 58, 9, -100)}" fill="#fff"/>
    ${ball(346, 190, 62)}`],
  "dc-chargers": ["#14213D", `
    <polygon points="${star(108, 176, 30)}" fill="#fff"/><polygon points="${star(76, 262, 28)}" fill="#fff"/><polygon points="${star(92, 346, 26)}" fill="#fff"/>
    <path d="M250 74L286 116Q352 132 392 206L446 298Q454 330 424 344L388 350Q362 340 340 316Q310 306 292 312Q300 380 352 446Q250 480 160 436Q156 300 196 214Q212 150 250 74Z" fill="#fff"/>
    <path d="M250 74L262 116Q214 180 210 270Q208 370 240 456Q196 452 160 436Q120 400 140 372Q120 340 146 306Q132 270 164 240Q156 200 192 176Q196 130 250 74Z" fill="#D8232A"/>
    <path d="M318 190L358 206Q346 228 324 218Z" fill="#14213D"/><circle cx="422" cy="306" r="8" fill="#14213D"/><path d="M388 350Q396 330 430 326" fill="none" stroke="#14213D" stroke-width="7"/>
    <path d="M296 128L392 210L300 300M300 300L424 270" fill="none" stroke="#D8232A" stroke-width="12" stroke-linejoin="round"/>`],
  "mumbai-mahayoddhas": ["#1746A2", `
    <g>${sword(42, true)}<g transform="translate(512 0) scale(-1 1)">${sword(42, true)}</g></g>
    <circle cx="256" cy="262" r="134" fill="#F28C1B" stroke="#7A3206" stroke-width="14"/><circle cx="256" cy="262" r="104" fill="none" stroke="#FFD98A" stroke-width="8"/>
    <polygon points="${star(256, 262, 92, 58, 16)}" fill="#7A3206"/><circle cx="256" cy="262" r="46" fill="#FFD98A"/>
    ${[0, 90, 180, 270].map(a => `<circle cx="256" cy="144" r="13" fill="#FFD98A" transform="rotate(${a + 45} 256 262)"/>`).join("")}
    <circle cx="256" cy="262" r="18" fill="#7A3206"/>`],
};

const dir = new URL("../src/starter/logos/", import.meta.url), packed = {};
mkdirSync(dir, { recursive: true });
for (const [name, [back, art]] of Object.entries(LOGOS)) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" fill="${back}"/>${art}${ring("#ffffff", 8).replace("<circle", '<circle opacity=".25"')}</svg>\n`;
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
