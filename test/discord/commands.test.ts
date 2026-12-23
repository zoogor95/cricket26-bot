import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import exportsFile from "../fixtures/page-exports.json";
import { COMMANDS } from "../../src/discord/commands.ts";
import { HANDLERS } from "../../src/discord/handlers.ts";
import worker from "../../src/index.ts";
import { syncCommands } from "../../src/discord/register.ts";
import { load } from "../../src/services/store.ts";
import { submit } from "../../src/services/results.ts";
import { db, newGuild, rows } from "../helpers.ts";
import { win } from "../play.ts";
import { boss, buttons, client, discord, manager, sent, server, testEnv } from "./bot.ts";

beforeEach(() => discord());
afterEach(() => { vi.unstubAllGlobals(); });
const PNG = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);

describe("the web address Discord calls", () => {
  const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, "0")).join("");
  async function signed(body: string, change = "") {
    const keys = (await crypto.subtle.generateKey("Ed25519", true, ["sign", "verify"])) as CryptoKeyPair, time = "1790000000";
    const signature = hex(await crypto.subtle.sign("Ed25519", keys.privateKey, new TextEncoder().encode(time + body)));
    const env = { ...testEnv, DISCORD_PUBLIC_KEY: hex((await crypto.subtle.exportKey("raw", keys.publicKey)) as ArrayBuffer) } as unknown as Env;
    const request = (headers: Record<string, string>) => worker.fetch(new Request("https://bot.test/interactions", { method: "POST", body: body + change, headers }) as any, env, { waitUntil() {} } as any);
    return { signature, time, request };
  }
  test("a PING is answered", async () => {
    const s = await signed('{"type":1}'), r = await s.request({ "x-signature-ed25519": s.signature, "x-signature-timestamp": s.time });
    expect([r.status, await r.json()]).toEqual([200, { type: 1 }]);
  });
  test("bad signatures get 401", async () => {
    const s = await signed('{"type":1}'), changed = await signed('{"type":1}', " ");
    expect((await changed.request({ "x-signature-ed25519": changed.signature, "x-signature-timestamp": changed.time })).status).toBe(401);
    expect((await s.request({ "x-signature-ed25519": s.signature, "x-signature-timestamp": "1790000001" })).status).toBe(401);
    expect((await s.request({ "x-signature-ed25519": "zz", "x-signature-timestamp": s.time })).status).toBe(401);
    expect((await s.request({})).status).toBe(401);
  });
});

describe("the command list", () => {
  const leaves = COMMANDS.flatMap(c => (c.options?.[0]?.type === 1 ? c.options.map(o => ({ name: `${c.name} ${o.name}`, options: o.options ?? [] })) : [{ name: c.name, options: c.options ?? [] }]));
  test("every command has an answer and every answer a command", () => expect(leaves.map(l => l.name).sort()).toEqual(Object.keys(HANDLERS).sort()));
  test("it fits Discord's rules", () => {
    const size = (o: any): number => o.name.length + (o.description?.length ?? 0) + (typeof o.value === "string" ? o.value.length : 0) + [...(o.options ?? []), ...(o.choices ?? [])].reduce((n: number, x: any) => n + size(x), 0);
    for (const c of COMMANDS) { expect(size(c)).toBeLessThanOrEqual(8000); expect(c.options?.length ?? 0).toBeLessThanOrEqual(25); }
    const check = (o: any) => { expect(o.name).toMatch(/^[a-z0-9_-]{1,32}$/); expect(o.description.length).toBeGreaterThan(0); expect(o.description.length).toBeLessThanOrEqual(100); expect(o.choices?.length ?? 0).toBeLessThanOrEqual(25); (o.options ?? []).forEach(check); };
    COMMANDS.forEach(check);
    for (const l of leaves) { const firstOptional = l.options.findIndex(o => !o.required); if (firstOptional >= 0) expect(l.options.slice(firstOptional).every(o => !o.required)).toBe(true); }
  });
  test("it is sent to Discord once, until it changes", async () => {
    await syncCommands(testEnv); await syncCommands(testEnv);
    expect(sent.map(s => [s.method, s.path])).toEqual([["PUT", "/applications/app/commands"]]);
    expect(sent[0]!.body).toHaveLength(COMMANDS.length);
  });
  test("a failed attempt is tried again", async () => {
    await db.prepare("DELETE FROM meta").run();
    discord(() => 401); await syncCommands(testEnv);
    discord(); await syncCommands(testEnv);
    expect(sent).toHaveLength(1);
  });
});

describe("who can do what", () => {
  test("organizer commands refuse everyone else, privately", async () => {
    const x = await server(), organizerOnly = Object.entries(HANDLERS).filter(([, h]) => h.who === "organizer").map(([n]) => n);
    expect(organizerOnly).toEqual(expect.arrayContaining(["tournament create", "team add", "fixtures generate", "draw next", "table settle", "result void", "result walkover", "conditions reroll", "conditions lock"]));
    for (const name of organizerOnly) {
      const r = await x.run({ id: "p1" }, name);
      expect(r.text).toMatch(/organizer/);
      expect(r.response.data.flags).toBe(64);
    }
    expect((await x.run({ id: "p1", permissions: "0" }, "setup")).text).toMatch(/Manage Server/);
  });
  test("a server manager counts as an organizer", async () => expect((await (await server()).run(manager, "draw reset")).text).not.toMatch(/organizer/i));
  test("nothing works in direct messages", async () => expect((await client(undefined).run(boss, "table show")).text).toMatch(/server/));
  test("before setup, people are told what to do", async () => expect((await client(newGuild()).run(manager, "tournament create", { name: "A", format: "T20", structure: "RR" })).text).toMatch(/\/setup/));
  test("buttons check the role again", async () => {
    const x = await server();
    expect((await x.click({ id: "p1" }, `do:cancel:${x.tid}`)).text).toMatch(/organizer/);
    expect((await x.state()).status).toBe("active");
  });
});

test("a tournament from setup to the draw", async () => {
  const guild = newGuild(), c = client(guild);
  expect((await c.run(manager, "setup", { channel: "cup", organizer_role: "R" })).posts).toHaveLength(1);
  await c.run(boss, "tournament create", { name: "Winter @everyone", format: "T20", structure: "RR" });
  await c.run(boss, "team add", { names: "PS, CC, MM, KK" });
  const teams = await c.pick(boss, "team assign", "team");
  expect(teams.map(t => t.name)).toEqual(["Karachi Karazies", "Coventry Crusaders", "Punjab Stars", "Mumbai Mahayoddhas"]);
  for (const [i, t] of teams.entries()) await c.run(boss, "team assign", { team: t.value, player: { user: `u${i}` } });
  const preview = await c.run(boss, "fixtures generate");
  expect(preview.text).toMatch(/6 matches over 3 rounds/);
  const [go] = buttons(preview.edits[0]!.body), made = await c.click(boss, go!);
  expect(made.cards.length).toBeGreaterThanOrEqual(2);
  expect(made.cards[0]!.path).toBe("/channels/cup/messages");
  for (let i = 0; i < 4; i++) {
    const d = await c.run(boss, "draw next");
    expect(d.cards[0]!.body.content).toMatch(/<@u\d>/);
    expect(d.cards[0]!.body.allowed_mentions).toMatchObject({ parse: [], users: [expect.stringMatching(/^u\d$/)] });
  }
  expect((await c.run(boss, "draw next")).text).toMatch(/All seeds have been drawn/);
  for (const s of sent) if (s.body?.content !== undefined || s.body?.embeds) expect(s.body.allowed_mentions?.parse).toEqual([]);
});

test("cancelling a preview changes nothing", async () => {
  const x = await server(), r = await x.click(boss, "x");
  expect(r.response).toMatchObject({ type: 7, data: { components: [] } });
});

test("pickers offer at most 25 choices and match what is typed", async () => {
  const x = await server({ teams: 16 });
  expect(await x.pick(boss, "result walkover", "match")).toHaveLength(25);
  const some = await x.pick(boss, "result walkover", "match", { match: "team 16" });
  expect(some.length).toBeGreaterThan(0);
  expect(some.every(c => /Team 16/.test(c.name) && c.name.length <= 100)).toBe(true);
  expect((await x.pick(boss, "conditions generate", "venue", { venue: "lord" })).map(c => c.name)).toEqual(["Lord's"]);
  const m = some[0]!.value;
  expect((await x.pick(boss, "result walkover", "winner", { match: m })).map(c => c.value)).toEqual(["home", "away"]);
});
test("participants are offered only their own matches", async () => {
  const x = await server({ teams: 6 }), mine = await x.pick({ id: "p1" }, "result submit", "match");
  expect(mine).toHaveLength(5);
  expect(mine.every(c => /Team 1\b/.test(c.name))).toBe(true);
});
test("typing instead of picking is explained", async () => expect((await (await server()).run(boss, "result void", { match: "the final" })).text).toMatch(/Pick .* from the list/));
test("with several tournaments running, one has to be chosen", async () => {
  const x = await server();
  await x.run(boss, "tournament create", { name: "Second", format: "TEST", structure: "KO" });
  expect((await x.run(boss, "table show")).text).toMatch(/Choose/);
  const [a] = await x.pick(boss, "table show", "tournament", { tournament: "cup" });
  expect((await x.run(boss, "table show", { tournament: a!.value })).cards).toHaveLength(1);
});

test("anyone can ask for cards, which go where they asked", async () => {
  const x = await server(), fan = { id: "fan" };
  for (const [name, options] of [["table show"], ["fixtures view", { round: 1 }], ["tournament show"], ["cabinet team", { team: String(x.teams[0]!.id) }]] as [string, any?][]) {
    const r = await x.run(fan, name, options);
    expect(r.cards.map(p => p.path)).toEqual(["/channels/here/messages"]);
  }
  expect((await x.run(fan, "bracket")).text).toMatch(/no knockout/i);
  for (const name of ["ranking", "cabinet all", "matches mine", "result history", "help"]) expect((await x.run(fan, name)).text + (sent.at(-1)?.body?.embeds ? "card" : "")).not.toBe("");
});

describe("a player's cabinet", () => {
  test("anyone can ask for theirs, or for someone else's", async () => {
    const x = await server(), title = (r: Awaited<ReturnType<typeof x.run>>) => JSON.stringify(r.cards[0]!.body);
    expect(title(await x.run({ id: "p1" }, "cabinet player"))).toContain("Team 1");
    expect(title(await x.run({ id: "fan" }, "cabinet player", { player: { user: "p2" } }))).toContain("Team 2");
  });
  test("owners known only by name are matched to the names people go by", async () => {
    const x = await server(), owners: [number, string][] = [[0, "Bewda Sammy"], [1, "Loki"], [2, "Loki 007"], [3, "AK"]];
    for (const [i, name] of owners) await db.prepare("UPDATE teams SET owner_id = NULL, owner_name = ? WHERE id = ?").bind(name, x.teams[i]!.id).run();
    const found = async (name: string) => { const r = await x.run({ id: "someone", name }, "cabinet player"); return r.cards.length ? /Team \d/.exec(JSON.stringify(r.cards[0]!.body))![0] : r.text; };
    expect([await found("Bewda Sammy(CC)FC"), await found("bewdasammy"), await found("Loki"), await found("Loki 007"), await found("AK (BAB)")]).toEqual(["Team 1", "Team 1", "Team 2", "Team 3", "Team 4"]);
    expect(await found("Akshay")).toMatch(/don't know which team you have/);
  });
  test("a team linked to someone else is never given by name", async () => {
    const x = await server();
    await db.prepare("UPDATE teams SET owner_name = 'Loki' WHERE id = ?").bind(x.teams[0]!.id).run();
    expect((await x.run({ id: "other", name: "Loki" }, "cabinet player")).text).toMatch(/don't know which team/);
  });
});

test("looking things up needs no role, and only setup is hidden from anyone", () => {
  const open = ["help", "fixtures view", "table show", "bracket", "tournament show", "matches mine", "result history", "cabinet player", "cabinet team", "cabinet all", "stats", "ranking"];
  for (const name of open) expect([name, HANDLERS[name]!.who]).toEqual([name, "all"]);
  expect(COMMANDS.filter(c => c.default_member_permissions).map(c => c.name)).toEqual(["setup"]);
});

describe("conditions", () => {
  test("a one-off game needs no tournament, and can be drawn again", async () => {
    const c = client(newGuild()), r = await c.run({ id: "fan" }, "conditions generate", { region: "England", no_small: true });
    expect(r.cards).toHaveLength(1);
    const [again] = buttons(r.cards[0]!.body);
    expect((await c.click({ id: "fan" }, again!)).cards).toHaveLength(1);
    expect((await c.run({ id: "fan" }, "conditions generate", { region: "Atlantis" })).text).toMatch(/No grounds/);
  });
  test("lock, then redrawing is refused", async () => {
    const x = await server();
    await x.run(boss, "conditions lock", { on: true });
    const ask = await x.run(boss, "conditions reroll-all");
    expect((await x.click(boss, buttons(ask.edits[0]!.body)[0]!)).text).toMatch(/locked/);
  });
  test("the lists can be changed without touching fixtures", async () => {
    const x = await server(), before = (await x.state()).matches;
    await x.run(boss, "conditions add", { kind: "venue", value: "Backyard", region: "Home", small: true });
    expect((await x.state()).options.venues.at(-1)).toEqual({ n: "Backyard", c: "Home", small: true });
    await x.run(boss, "conditions add", { kind: "venue", value: "backyard", region: "Home", small: false });
    expect((await x.state()).options.venues.filter(v => /backyard/i.test(v.n))).toEqual([{ n: "Backyard", c: "Home" }]);
    await x.run(boss, "conditions remove", { kind: "venue", value: "Backyard" });
    await x.run(boss, "conditions remove", { kind: "age", value: "Day 1" });
    expect((await x.run(boss, "conditions remove", { kind: "age", value: "Day 2" })).text).toMatch(/last/);
    expect((await x.state()).matches).toEqual(before);
    expect((await rows("SELECT what FROM history WHERE guild = ? AND what LIKE 'option%'", x.guild)).length).toBe(4);
  });
});

describe("settings", () => {
  test("choosing five-team playoffs sets the number of teams, and the other way round", async () => {
    const x = await server({ teams: 8, structure: "RR_PLAYOFFS", draw: false });
    for (const [key, value, playoffs, playoffTeams] of [["playoffs", "five", "five", 5], ["playoffTeams", "4", "semis", 4], ["playoffTeams", "5", "five", 5], ["playoffs", "ipl", "ipl", 4], ["playoffTeams", "5", "five", 5], ["playoffTeams", "8", "semis", 8]] as const) {
      const asked = await x.click(boss, `set:${x.tid}:${key}`, [value]);
      await x.click(boss, buttons(asked.response.data)[0]!);
      expect((await x.state()).settings).toMatchObject({ playoffs, playoffTeams });
    }
  });
  test("the special formats can be chosen from the menus", async () => {
    const x = await server({ teams: 8, structure: "TWO_RR", draw: false });
    for (const [key, value] of [["playoffs", "ipl"], ["finalGames", "3"], ["carry", "between"], ["secondDouble", "true"], ["secondTeams", "5"]] as const) {
      const asked = await x.click(boss, `set:${x.tid}:${key}`, [value]);
      await x.click(boss, buttons(asked.response.data)[0]!);
    }
    await x.click(boss, `set:${x.tid}:leagueSuperOver`, ["true"]);
    expect((await x.state()).settings).toMatchObject({ playoffs: "ipl", finalGames: 3, carry: "between", secondDouble: true, secondTeams: 5, leagueSuperOver: true });
    const text = JSON.stringify((await x.run(boss, "tournament settings")).edits[0]!.body);
    for (const words of ["Qualifiers and Eliminator (IPL)", "Best of 3", "Only those between teams that got through", "Super Over decides"]) expect(text).toContain(words);
    const m = (await x.state()).matches[0]!;
    await x.run(boss, "draw next");
    for (let i = 0; i < 7; i++) await x.run(boss, "draw next");
    expect(JSON.stringify((await x.run(boss, "result submit", { match: String(m.id) })).response)).toContain("Super Over winner");
  });
  test("pick a setting, pick a value", async () => {
    const x = await server(), panel = await x.run(boss, "tournament settings"), [menu] = buttons(panel.edits[0]!.body);
    const keys = panel.edits[0]!.body.components[0].components[0].options.map((o: any) => o.value);
    expect(keys).toContain("double");
    expect(keys).not.toContain("groupCount");
    const step = await x.click(boss, menu!, ["broadcastResults"]);
    expect(step.response.type).toBe(7);
    const done = await x.click(boss, `set:${x.tid}:broadcastResults`, ["true"]);
    expect(JSON.stringify(done.response.data.embeds)).toContain("Broadcast");
    expect((await x.state()).settings.broadcastResults).toBe(true);
  });
  test("a setting that shapes the fixtures offers to remake them", async () => {
    const x = await server(), before = (await x.state()).matches.length, r = await x.click(boss, `set:${x.tid}:double`, ["true"]);
    expect((await x.state()).settings.double).toBe(false);
    expect(r.response.data.content).toMatch(/empties the draw/);
    const yes = buttons(r.response.data).find(b => b.startsWith("remake:"))!;
    expect((await x.click({ id: "p1" }, yes)).text).toMatch(/organizer/);
    await x.click(boss, yes);
    const s = await x.state();
    expect([s.settings.double, s.matches.length, s.seeds.every(q => q.team === null)]).toEqual([true, before * 2, true]);
  });
  test("matches per team limits the league, and takes the place of meeting once or twice", async () => {
    const x = await server({ teams: 6 }), list = async () => (await x.run(boss, "tournament settings")).edits[0]!.body.embeds[0].description as string;
    expect(await list()).toContain("**Matches per team:** Everyone plays everyone");
    expect((await x.click(boss, `remake:${x.tid}:double:true`)).text).toBeDefined();
    await x.click(boss, `remake:${x.tid}:leagueGames:3`);
    const s = await x.state();
    expect([s.settings.leagueGames, s.settings.double, s.matches.length, s.seeds.every(q => q.team === null)]).toEqual([3, false, 9, true]);
    expect(await list()).toContain("**Matches per team:** 3");
    expect(await list()).not.toContain("Teams meet");
    expect(JSON.stringify((await x.run(boss, "fixtures generate")).edits[0]?.body ?? (await x.run(boss, "fixtures generate")).text)).toContain("6 seeds, 9 matches over 3 rounds, drawn at random with 3 for each team.");
    await x.click(boss, `remake:${x.tid}:leagueGames:null`);
    expect((await x.state()).matches).toHaveLength(15);
  });
  test("once a score is in, it is refused and explained", async () => {
    const x = await server(), m = (await x.state()).matches[0]!;
    await submit(db, m.id, win("home"), x.org, x.rng);
    expect((await x.click(boss, `set:${x.tid}:double`, ["true"])).text).toMatch(/locked because a score/);
    expect((await x.click(boss, `remake:${x.tid}:double:true`)).text).toMatch(/result has been entered/);
    expect((await x.state()).settings.double).toBe(false);
  });
  test("regions take several values, and a changed filter offers a redraw", async () => {
    const x = await server(), r = await x.click(boss, `set:${x.tid}:regions`, ["England", "India"]);
    expect((await x.state()).settings.regions).toEqual(["England", "India"]);
    expect(buttons(r.response.data)).toContain(`do:rerollall:${x.tid}`);
    await x.click(boss, `set:${x.tid}:regions`, ["*"]);
    expect((await x.state()).settings.regions).toEqual([]);
  });
  test("points use a form", async () => {
    const x = await server();
    expect((await x.click(boss, `set:${x.tid}`, ["points"])).response.type).toBe(9);
    await x.fill(boss, `points:${x.tid}`, { win: "3", tie: "1", draw: "0", noResult: "1", loss: "0" });
    expect((await x.state()).settings.points.win).toBe(3);
    expect((await x.fill(boss, `points:${x.tid}`, { win: "lots", tie: "1", draw: "0", noResult: "1", loss: "0" })).text).toMatch(/whole numbers/);
  });
  test("the season uses a form, and can be cleared, also once it is over", async () => {
    const x = await server({ teams: 2, structure: "KO" }), m = (await x.state()).matches[0]!;
    await submit(db, m.id, win("home"), x.org, x.rng);
    expect((await x.run(boss, "tournament settings", { tournament: String(x.tid) })).edits[0]!.body.embeds[0].description).toContain("**Season:** Not set");
    const form = (await x.click(boss, `set:${x.tid}`, ["season"])).response;
    expect([form.type, form.data.components[0].component.required]).toEqual([9, false]);
    await x.fill(boss, `season:${x.tid}`, { season: "6" });
    await x.click(boss, `set:${x.tid}:trophy`, ["IPL"]);
    expect((await x.state()).settings).toMatchObject({ season: 6, trophy: "IPL" });
    expect((await x.fill(boss, `season:${x.tid}`, { season: "six" })).text).toMatch(/1 to 99/);
    expect((await x.fill({ id: "fan" }, `season:${x.tid}`, { season: "7" })).text).toMatch(/organizer/);
    await x.fill(boss, `season:${x.tid}`, { season: "" });
    expect((await x.state()).settings.season).toBeNull();
  });
  test("creating a tournament takes its trophy and season", async () => {
    const x = await server(), { edits } = await x.run(boss, "tournament create", { name: "Big League", format: "T20", structure: "RR", trophy: "IPL", season: 4 });
    expect(edits[0]!.body.content).toMatch(/^Created/);
    expect(JSON.parse((await rows("SELECT settings FROM tournaments WHERE guild = ? AND name = 'Big League'", x.guild))[0].settings)).toMatchObject({ trophy: "IPL", season: 4 });
  });
  test("made-up values are refused", async () => {
    const x = await server();
    for (const [key, value] of [["double", "maybe"], ["conditionsLocked", "7"], ["playoffTeams", "true"], ["nonsense", "true"]]) expect((await x.click(boss, `set:${x.tid}:${key}`, [value!])).text).not.toBe("");
    expect((await x.state()).settings).toMatchObject({ double: false, conditionsLocked: false, playoffTeams: 4 });
  });
});

describe("images", () => {
  const url = "https://cdn.discordapp.com/ephemeral-attachments/1/logo.png";
  test("a logo is copied from Discord", async () => {
    const x = await server(), team = String(x.teams[0]!.id);
    discord(() => null, { [url]: PNG });
    await x.run(boss, "team image", { team, image: { file: { url, size: 8 } } });
    expect((await x.state()).entries[0]!.image).toBeGreaterThan(0);
    await x.run(boss, "team image", { team });
    expect((await x.state()).entries[0]!.image).toBeNull();
  });
  test("big files are refused before downloading, and other sites never fetched", async () => {
    const x = await server(), team = String(x.teams[0]!.id);
    expect((await x.run(boss, "team image", { team, image: { file: { url, size: 5e6 } } })).text).toMatch(/1 MB/);
    await x.run(boss, "team image", { team, image: { file: { url: "https://evil.test/a.png", size: 8 } } });
    expect(sent.some(s => s.path.includes("evil"))).toBe(false);
    expect((await x.state()).entries[0]!.image).toBeNull();
  });
});

test("the page's tournament comes in from a file", async () => {
  const x = await server(), url = "https://cdn.discordapp.com/ephemeral-attachments/1/message.txt", text = JSON.stringify(exportsFile.five.data);
  discord(() => null, { [url]: text });
  const r = await x.run(boss, "tournament import", { file: { file: { url, size: text.length } } });
  expect(r.text).toMatch(/team assign/);
  const id = (await rows("SELECT max(id) AS id FROM tournaments WHERE guild = ?", x.guild))[0].id;
  expect((await load(db, x.guild, id)).matches.filter(m => m.result)).toHaveLength(5);
});

test("setup says how to let the bot call the organizers", async () => {
  const x = await server();
  expect((await x.run(manager, "setup", { channel: "cup", organizer_role: "R" })).text).toMatch(/Allow anyone to @mention this role/);
});
