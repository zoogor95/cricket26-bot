// Adds the server's past tournaments, then the one being played, to a database that has been set up with /setup.
// node scripts/load-all.mjs           rehearses on an empty private copy
// node scripts/load-all.mjs --live    adds them to the live bot. Anything already there is left alone, so it can be run again.
import { build } from "esbuild";
import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { getPlatformProxy, unstable_readConfig } from "wrangler";

const live = process.argv.includes("--live"), dir = mkdtempSync(join(tmpdir(), "night-watchman-")), d1 = unstable_readConfig({ config: "wrangler.jsonc" }).d1_databases[0];
await build({ stdin: { contents: `export * from "./src/services/past.ts"; export { importTournament } from "./src/services/transfer.ts"; export { ranking } from "./src/services/cabinet.ts"; export { addStarterTeams } from "./src/starter/teams.ts"; export { load } from "./src/services/store.ts";`, resolveDir: resolve(".") }, bundle: true, format: "esm", platform: "neutral", outfile: join(dir, "bot.mjs"), logLevel: "error" });
const bot = await import(join(dir, "bot.mjs"));
writeFileSync(join(dir, "wrangler.json"), JSON.stringify({ name: "loader", compatibility_date: "2026-08-01", d1_databases: [{ binding: "DB", database_name: d1.database_name, database_id: d1.database_id, ...(live ? { remote: true } : {}) }] }));
const { env, dispose } = await getPlatformProxy({ configPath: join(dir, "wrangler.json"), persist: { path: join(dir, "state") } }), db = env.DB;
try {
  if (!live) {
    for (const f of readdirSync("migrations").sort()) for (const q of readFileSync(join("migrations", f), "utf8").replace(/--.*$/gm, "").split(/;\s*\n/).filter(x => x.trim())) await db.prepare(q).run();
    await db.prepare("INSERT INTO guilds (id, organizer_role, channel) VALUES ('rehearsal', 'R', 'C')").run();
    await bot.addStarterTeams(db, { id: "import", name: "Organizer", organizer: true, guild: "rehearsal" });
  }
  const { results: guilds } = await db.prepare("SELECT id FROM guilds WHERE channel IS NOT NULL").all();
  if (guilds.length !== 1) throw new Error(`Expected one server that has run /setup, found ${guilds.length}. Nothing was added.`);
  const actor = { id: "import", name: "Organizer", organizer: true, guild: guilds[0].id };
  const here = async name => !!(await db.prepare("SELECT 1 FROM tournaments WHERE guild = ? AND name = ? COLLATE NOCASE AND status != 'cancelled'").bind(actor.guild, name).first());
  const over = t => /^Finished: .*?(\S+)$/m.exec(t)[1], folder = "past-tournaments/ready";
  for (const t of readdirSync(folder).filter(f => f.endsWith(".txt")).map(f => readFileSync(join(folder, f), "utf8")).sort((a, b) => over(a).localeCompare(over(b)))) {
    const name = /^Tournament: (.*)$/m.exec(t)[1].trim();
    if (await here(name)) { console.log("already there:", name); continue; }
    const { warnings } = await bot.checkPast(db, t, actor);
    await bot.addPast(db, t, actor);
    console.log("added:", name, warnings.length ? warnings : "");
  }
  const now = readFileSync("past-tournaments/current.json", "utf8"), { name } = JSON.parse(now);
  if (await here(name)) console.log("already there:", name);
  else {
    const s = await bot.load(db, actor.guild, await bot.importTournament(db, now, {}, actor, Math.random));
    console.log("added:", s.name, s.format, JSON.stringify(s.settings.regions), "locked", s.settings.conditionsLocked, "season", s.settings.season, s.status);
    const team = n => s.entries.find(e => e.team === s.seeds.find(x => x.seed === n)?.team);
    for (const m of s.matches) console.log(" ", m.stage, m.group, "round", m.round, team(m.home)?.name, "v", team(m.away)?.name, "|", team(m.home)?.playerName, "v", team(m.away)?.playerName, "|", Object.values(m.conditions ?? {}).join(", "), m.result ? "PLAYED" : "");
  }
  for (const t of await bot.ranking(db, actor.guild)) console.log(t.name, t.trophies.length, "titles", t.runnerUps.length, "runner-up");
  console.log(await db.prepare("SELECT (SELECT count(*) FROM tournaments) tournaments, (SELECT count(*) FROM trophies) trophies, (SELECT count(*) FROM teams) teams").first());
} finally { await dispose(); }
