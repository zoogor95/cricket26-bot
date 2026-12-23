// Renders the trophies as 3D models (path traced in Chrome with WebGL). Usage: node render.cjs <folder with node_modules/playwright-core> <out folder> [kinds] [samples] [scale]
const { chromium } = require(process.argv[2] + '/node_modules/playwright-core'), fs = require('fs'), path = require('path');
const out = process.argv[3], kinds = (process.argv[4] || 'T20,T10,FORTY,TEST,IPL,WORLD').split(','), samples = +(process.argv[5] || 200), scale = +(process.argv[6] || 4), places = (process.argv[7] || '1,2').split(',').map(Number);
(async () => {
  const b = await chromium.launch({ channel: 'chrome', args: ['--use-angle=metal', '--ignore-gpu-blocklist', '--enable-gpu'] }), p = await b.newPage();
  p.on('console', m => console.log(m.text())); p.on('pageerror', e => console.log('ERR', e.message));
  await p.setContent('<body></body>'); await p.addScriptTag({ path: path.join(__dirname, 'scene.js') });
  for (const k of kinds) for (const place of places) {
    const t = Date.now(), url = await p.evaluate(([k, s, n, place]) => window.renderTrophy(k, s, n, place), [k, scale, samples, place]);
    fs.writeFileSync(path.join(out, `${k.toLowerCase()}-${place}.png`), Buffer.from(url.split(',')[1], 'base64')); console.log(k, place, ((Date.now() - t) / 1000).toFixed(1) + 's');
  }
  await b.close();
})();
