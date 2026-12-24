import { STATS, FORMAT_NAMES, STRUCTURE_NAMES, TROPHY_CHOICES } from "../cards/views.ts";

type Option = { type: number; name: string; description: string; required?: boolean; choices?: { name: string; value: string }[]; autocomplete?: boolean; options?: Option[]; min_value?: number; max_value?: number; channel_types?: number[] };
export type Command = { name: string; description: string; options?: Option[]; contexts: number[]; integration_types: number[]; default_member_permissions?: string };

const names = (o: Record<string, string>) => Object.entries(o).map(([value, name]) => ({ name, value }));
const text = (name: string, description: string, more: Partial<Option> = {}): Option => ({ type: 3, name, description, ...more });
const pick = (name: string, description: string, required = true): Option => text(name, description, { autocomplete: true, ...(required ? { required } : {}) });
const whole = (name: string, description: string, min_value: number, max_value: number, required = false): Option => ({ type: 4, name, description, min_value, max_value, ...(required ? { required } : {}) });
const yes = (name: string, description: string, required = false): Option => ({ type: 5, name, description, ...(required ? { required } : {}) });
const file = (name: string, description: string, required = false): Option => ({ type: 11, name, description, ...(required ? { required } : {}) });
const required = { required: true };

const which = pick("tournament", "Only needed when several are running", false), match = pick("match", "Pick from the list, or type a team"), team = pick("team", "Pick from the list");
const override = yes("override", "If you're playing in this match, count it without asking your opponent");
const kind = text("kind", "Which list", { ...required, choices: names({ venue: "Ground", pitch: "Pitch type", age: "Pitch age", cracks: "Cracks", hardness: "Hardness" }) });

const base = { contexts: [0], integration_types: [0] };
const command = (name: string, description: string, options: Option[] = [], more: Partial<Command> = {}): Command => ({ name, description, options, ...base, ...more });
const group = (name: string, description: string, subs: Record<string, [string, ...Option[]]>): Command =>
  command(name, description, Object.entries(subs).map(([n, [d, ...options]]) => ({ type: 1, name: n, description: d, options })));

export const COMMANDS: Command[] = [
  command("setup", "Choose the tournament channel and the organizer role", [
    { type: 7, name: "channel", description: "Where cards are posted", required: true, channel_types: [0, 5] }, { type: 8, name: "organizer_role", description: "Who can run tournaments", required: true }], { default_member_permissions: "32" }),
  command("channels", "Give fixtures, results, tables and the hall of fame their own channels", [["fixtures", "New tournaments, the draw, fixtures and conditions"], ["results", "Scores and scores to confirm"], ["tables", "Standings and brackets"], ["hall_of_fame", "Champions and rankings"], ["updates", "What's new in the bot"]]
    .map(([name, description]) => ({ type: 7, name: name!, description: description!, channel_types: [0, 5] }))),
  command("help", "What you can do with this bot"),
  group("tournament", "Set up and look at tournaments", {
    create: ["Start a tournament", text("name", "Its name", required), text("format", "Match format", { ...required, choices: names(FORMAT_NAMES) }), text("structure", "How it is played", { ...required, choices: names(STRUCTURE_NAMES) }),
      whole("teams", "Number of teams, if you want fixtures before adding them", 2, 16),
      text("trophy", "What the champions win. Leave out for the format's own", { choices: names(TROPHY_CHOICES) }), whole("season", "The number on the trophy", 1, 99), file("image", "A banner, up to 1 MB"), yes("ranked", "False keeps it out of trophies, rankings and ranked stats")],
    show: ["Show a tournament", which],
    settings: ["Change a tournament's rules", which],
    image: ["Set the banner, or leave it out to remove it", file("image", "PNG, JPG, GIF or WebP, up to 1 MB"), which],
    copy: ["Start a new tournament with the same settings", text("name", "The new tournament's name", required), pick("from", "Copy this one")],
    import: ["Bring in a tournament from the tournament page", file("file", "The text from \"Copy everything for the bot\", saved as a file", true)],
    past: ["Add a tournament that is already over, from a text file", file("file", "Its rules, teams and results. The README shows how to write it", true), yes("save", "Leave out to check the file first. True adds it")],
    cancel: ["Cancel a tournament", which],
    archive: ["Hide a finished tournament from the lists", pick("tournament", "Finished or cancelled")],
  }),
  group("team", "Teams and who plays them", {
    add: ["Add teams to a tournament", text("names", "Team names, separated by commas", required), which],
    assign: ["Set a team's owner for every tournament, or leave the player out to clear it", team, { type: 6, name: "player", description: "Who plays this team" }, which],
    image: ["Set a team's logo, or leave it out to remove it", team, file("image", "PNG, JPG, GIF or WebP, up to 1 MB")],
    list: ["Every team, its player and whether their Discord is linked"],
    rename: ["Rename a team everywhere", team, text("name", "The new name", required)],
    merge: ["Join two entries that are really one team", pick("from", "This one disappears"), pick("into", "This one keeps its name")],
    remove: ["Take a team out before it is drawn", team, which],
    withdraw: ["A team leaves during the tournament", team, which],
  }),
  group("fixtures", "Matches to play", {
    generate: ["Make the fixtures with Seed 1, Seed 2...", which],
    view: ["Show the fixtures", whole("round", "Only this round", 1, 40), which],
  }),
  group("draw", "Fill the seeds", {
    next: ["Draw a random team into the next seed", which],
    fill: ["Put a team in a seed by hand", whole("seed", "Seed number", 1, 16, true), team, which],
    reset: ["Empty every seed", which],
  }),
  group("table", "Standings", { show: ["Show the table", which], settle: ["Put level teams in order", text("order", "The level teams, best first, separated by commas", required), which] }),
  command("bracket", "Show the knockouts", [which]),
  group("matches", "Your matches", { mine: ["Your matches and their conditions"] }),
  group("result", "Scores", {
    submit: ["Enter a score", match],
    edit: ["Correct a score", match, override],
    shortened: ["Record a shortened match", match, override],
    walkover: ["Give a match to one team", match, pick("winner", "Who gets the win"), override],
    noresult: ["Record no result", match, pick("through", "Knockouts: who goes through", false), override],
    decide: ["Say who goes through when a knockout has no winner", match, pick("winner", "Who goes through")],
    void: ["Remove a result", match],
    history: ["Every change to a match or tournament", pick("match", "Pick from the list, or type a team", false), which],
  }),
  group("conditions", "Grounds and pitches", {
    generate: ["Draw a ground and conditions for any game", pick("venue", "Use this ground", false), pick("region", "Only grounds here", false), yes("no_small", "Leave out smaller grounds")],
    reroll: ["Redraw one match", match],
    "reroll-all": ["Redraw every match not played yet", which],
    lock: ["Lock or unlock venues and conditions for the whole tournament", yes("on", "True locks them, False unlocks them", true), which],
    set: ["Choose a match's conditions", match, ...["venue", "pitch", "age", "cracks", "hardness"].map(k => pick(k, k === "age" ? "Pitch age" : `${k[0]!.toUpperCase()}${k.slice(1)}`, false))],
    add: ["Add an option, or change a ground's country or size", kind, text("value", "Its name", required), text("region", "Grounds only: country"), yes("small", "Grounds only: a smaller ground")],
    remove: ["Remove an option. Existing fixtures keep it", kind, pick("value", "Pick from the list")],
  }),
  group("cabinet", "Trophies", { team: ["A team's trophies and record", team], player: ["Someone's trophies and record", { type: 6, name: "player", description: "Leave out for your own" }], all: ["Every team by trophies"] }),
  command("stats", "Scores, averages, and how teams do chasing and defending", [text("type", "Which one to post", { ...required, choices: names(STATS) }), pick("tournament", "Only this tournament", false), text("format", "Only this match format", { choices: names(FORMAT_NAMES) }), text("games", "Ranked tournaments only, unless you choose Overall", { choices: names({ ranked: "Ranked", overall: "Overall, with series and friendlies" }) })]),
  command("ranking", "Teams ranked across all tournaments, or in one format", [text("format", "Leave out for every format together", { choices: names(FORMAT_NAMES) })]),
];
