import { conditionsText } from "./ui.js";

/** Draws the whole tournament as one picture, on this computer or phone. */
export async function picture(t) {
  await Promise.all(['500 20px Barlow', '600 20px Barlow', '600 20px "Barlow Condensed"'].map(f => document.fonts.load(f)));
  const images = new Map(), ids = new Set([t.image, ...t.entries.map(e => e.image)].filter(Boolean));
  await Promise.all([...ids].map(async id => { const i = new Image(); i.src = `/i/${id}`; try { await i.decode(); images.set(id, i); } catch { /* drawn with initials instead */ } }));

  const games = t.matches.filter(m => m.away && m.counts), league = games.filter(m => ["league", "group", "second", "playin"].includes(m.stage)), knockouts = games.filter(m => m.stage === "knockout" || m.stage === "third");
  const cols = games.length > 60 ? 4 : games.length > 24 ? 3 : 2, L = 60, G = 30, CW = 720, W = 2 * L + cols * CW + (cols - 1) * G, MH = 216;
  const groups = t.table?.groups ?? [], tableCols = Math.min(cols, Math.max(1, groups.length)), TW = (W - 2 * L - (tableCols - 1) * G) / tableCols, tableRows = [];
  for (let i = 0; i < groups.length; i += tableCols) tableRows.push(groups.slice(i, i + tableCols));
  const height = r => 84 + Math.max(...r.map(g => g.rows.length)) * 58, block = n => (n ? 80 + Math.ceil(n / cols) * (MH + 20) : 0);
  const H = 330 + (groups.length ? 80 + tableRows.reduce((n, r) => n + height(r) + 24, 0) : 0) + block(league.length) + block(knockouts.length) + (games.length ? 0 : 80 + Math.ceil(t.entries.length / cols) * 70) + 40;
  // Phones refuse pictures of more than about 16 million dots.
  const scale = Math.min(1, Math.sqrt(16e6 / (W * H))), canvas = document.createElement("canvas"), x = canvas.getContext("2d");
  canvas.width = Math.floor(W * scale); canvas.height = Math.floor(H * scale);
  x.scale(scale, scale);
  const font = (size, weight = 500, tall = false) => { x.font = `${weight} ${size}px ${tall ? '"Barlow Condensed","Arial Narrow"' : "Barlow,Arial"},sans-serif`; };
  const text = (s, a, b, color = "#F2F6FB", align = "left", most = 9999) => {
    s = String(s); x.fillStyle = color; x.textAlign = align;
    if (x.measureText(s).width > most) { const q = [...s]; while (q.length && x.measureText(q.join("") + "…").width > most) q.pop(); s = q.join("") + "…"; }
    x.fillText(s, a, b);
  };
  const box = (a, b, w, hh, color, r = 16) => { x.fillStyle = color; x.beginPath(); x.roundRect(a, b, w, hh, r); x.fill(); };
  const cover = (img, a, b, w, hh) => { const k = Math.max(w / img.width, hh / img.height), sw = w / k, sh = hh / k; x.drawImage(img, (img.width - sw) / 2, (img.height - sh) / 2, sw, sh, a, b, w, hh); };
  const logo = (q, a, b, size) => {
    x.save(); x.beginPath(); x.arc(a + size / 2, b + size / 2, size / 2, 0, 7); x.clip(); x.fillStyle = "#33455E"; x.fillRect(a, b, size, size);
    const img = images.get(q.image);
    if (img) cover(img, a, b, size, size); else { font(size * 0.45, 600, true); text(q.id === null ? q.name.replace("Seed ", "") : [...q.name].slice(0, 2).join("").toUpperCase(), a + size / 2, b + size * 0.66, "#fff", "center"); }
    x.restore();
  };
  const full = q => q.name + (q.player ? ` (${q.player})` : "");

  x.fillStyle = "#0B1524"; x.fillRect(0, 0, W, H); x.fillStyle = "#132135"; x.fillRect(0, 0, W, 260);
  const banner = images.get(t.image);
  if (banner) { x.save(); x.globalAlpha = 0.35; cover(banner, 0, 0, W, 260); x.restore(); }
  x.fillStyle = "#C6F24E"; x.fillRect(0, 260, W, 6);
  font(84, 600, true); text(t.name, L, 116, "#F2F6FB", "left", W - 2 * L);
  font(30); text(`${[t.formatName, t.edition, t.structureName].filter(Boolean).join(" · ")} · ${t.past ? `${t.past.dates} · ` : ""}${games.filter(m => m.result && !m.result.uncounted).length} of ${games.length} matches played`, L, 168, "#D5DFEA", "left", W - 2 * L);
  font(30, 600); text(t.winner ? `Champions: ${full(t.winner.champion)}` : `As of ${new Date().toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}`, L, 216, "#C6F24E", "left", W - 2 * L);
  let y = 300;
  const title = s => { font(46, 600, true); text(s, L, y + 44); y += 80; };

  if (!games.length) { title("Teams"); t.entries.forEach((e, i) => { const a = L + (i % cols) * (CW + G), b = y + Math.floor(i / cols) * 70; logo({ ...e, id: e.team }, a, b, 50); font(28, 600); text(full(e), a + 66, b + 35, "#F2F6FB", "left", CW - 70); }); }
  if (groups.length) {
    title(groups.length > 1 ? "Tables" : "Table");
    for (const row of tableRows) {
      row.forEach((g, k) => {
        const a = L + k * (TW + G), heads = [["P", "played"], ["W", "won"], ["L", "lost"], [t.format === "TEST" ? "D" : "T", t.format === "TEST" ? "drawn" : "tied"], ["NR", "noResult"], ["Pts", "points"], [t.table.rateName, "rate"]];
        box(a, y, TW, height(row), "#132135"); font(30, 600, true); if (g.title) text(g.title, a + 24, y + 46);
        const at = i => a + TW - 24 - (i === 6 ? 0 : 104 + (5 - i) * 44);
        font(21); heads.forEach(([n], i) => text(n, at(i), y + 46, "#A9BACD", "right"));
        g.rows.forEach((r, i) => {
          const b = y + 66 + i * 58, on = i < g.through; x.fillStyle = i === g.through && i ? "#C6F24E" : "#2A3D57"; x.fillRect(a + 24, b, TW - 48, 2);
          logo(r.team, a + 24, b + 10, 40); font(26, 600); text(r.team.name, a + 76, b + 39, on ? "#C6F24E" : r.withdrawn ? "#7F92A8" : "#F2F6FB", "left", at(0) - a - 76 - 24);
          font(24); heads.forEach(([, key], j) => text(r[key], at(j), b + 39, "#F2F6FB", "right"));
        });
      });
      y += height(row) + 24;
    }
  }
  const card = (m, a, b) => {
    box(a, b, CW, MH, m.result ? "#182A22" : "#132135"); font(21); text(m.label, a + 24, b + 36, "#A9BACD"); text(m.result ? "Played" : "To play", a + CW - 24, b + 36, "#A9BACD", "right");
    [["home", m.home], ["away", m.away]].forEach(([s, q], i) => {
      const yy = b + 50 + i * 46, color = m.winner === s ? "#C6F24E" : "#F2F6FB", score = m.result?.[s] ?? ""; logo(q, a + 24, yy, 36); font(26, 600);
      const w = score ? x.measureText(score).width + 20 : 0; text(full(q), a + 74, yy + 27, color, "left", CW - 98 - w); if (score) text(score, a + CW - 24, yy + 27, color, "right");
    });
    font(21, 600); text(m.result ? m.result.text : "Not played yet", a + 24, b + 164, m.result ? "#C6F24E" : "#FAC775", "left", CW - 48);
    font(20); if (m.conditions) text(`${m.conditions.venue} · ${conditionsText(m.conditions)}`, a + 24, b + 194, "#A9BACD", "left", CW - 48);
  };
  for (const [name, list] of [[t.structure === "GROUPS_KO" ? "Group matches" : "Matches", league], ["Knockouts", knockouts]]) if (list.length) {
    title(name); list.forEach((m, i) => card(m, L + (i % cols) * (CW + G), y + Math.floor(i / cols) * (MH + 20))); y += Math.ceil(list.length / cols) * (MH + 20);
  }
  return new Promise((done, fail) => canvas.toBlob(b => (b ? done(b) : fail(new Error("This browser couldn't make the picture."))), "image/png"));
}
