// Draws the bot's icon, a helmet with watchful eyes: node brand/make.cjs
const sharp = require("sharp"), fs = require("fs"), path = require("path");
const N = "#0b1220", L = "#c6f24e", W = "#f4f7ee";
const helmet = `<path d="M222 500a290 290 0 0 1 580 0z" fill="${L}"/><rect x="162" y="470" width="700" height="70" rx="35" fill="${L}"/>
<circle cx="412" cy="616" r="42" fill="${W}"/><circle cx="612" cy="616" r="42" fill="${W}"/>
<path d="M256 530v110q0 150 150 150h212q150 0 150-150V530M262 704H762" fill="none" stroke="${L}" stroke-width="42"/>`;
const svg = corner => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" width="1024" height="1024"><rect width="1024" height="1024" rx="${corner}" fill="${N}"/>${helmet}</svg>\n`;
fs.writeFileSync(path.join(__dirname, "../public/icon.svg"), svg(224));
sharp(Buffer.from(svg(0))).png().toFile(path.join(__dirname, "night-watchman.png"));
