import { cryptoRng } from "../rng.ts";
import { RuleError } from "../core/model.ts";
import type { Settings } from "../core/settings.ts";
import { sideName } from "../services/progress.ts";
import { confirm } from "../services/results.ts";
import { load } from "../services/store.ts";
import { announce, callOrganizers, guildOf } from "./announce.ts";
import { button, row, say } from "./interaction.ts";

/** Deals with the oldest score the opponent hasn't answered in time. One per run, since the free plan limits database work. Says whether there was one. */
export async function dueResults(env: Env, now: number): Promise<boolean> {
  const db = env.DB;
  const { results } = await db.prepare(`SELECT x.id, x.match_id, x.at, t.id AS tid, t.guild, t.settings FROM submissions x JOIN tournaments t ON t.id = x.tournament_id
    WHERE x.status = 'pending' AND t.status = 'active' AND x.at + (t.settings->>'unconfirmedHours') * 3600000 <= ?1
      AND NOT EXISTS (SELECT 1 FROM notices n WHERE n.submission_id = x.id) ORDER BY x.at LIMIT 1`).bind(now).all<{ id: number; match_id: number; tid: number; guild: string; settings: string }>();
  for (const x of results) {
    // Claimed first, so two runs can't both act on it.
    if (!(await db.prepare("INSERT OR IGNORE INTO notices (submission_id, kind) VALUES (?, 'due') RETURNING 1").bind(x.id).first())) continue;
    const settings: Settings = JSON.parse(x.settings), guild = await guildOf(db, x.guild);
    let why = "";
    if (settings.autoConfirm) {
      try {
        const { events } = await confirm(db, x.id, { id: "bot", name: `Automatic, after ${settings.unconfirmedHours} hours`, organizer: true, guild: x.guild }, cryptoRng);
        await announce(env, guild, x.tid, events);
        continue;
      } catch (e) {
        if (!(e instanceof RuleError)) throw e;
        why = ` I couldn't confirm it automatically: ${e.message}`;
      }
    }
    const s = await load(db, x.guild, x.tid), m = s.matches.find(q => q.id === x.match_id);
    if (m) await callOrganizers(env, guild, { content: `The score for ${say(sideName(s, m, "home"))} v ${say(sideName(s, m, "away"))} has waited ${settings.unconfirmedHours} hour${settings.unconfirmedHours === 1 ? "" : "s"} to be confirmed.${why}`,
      components: [row(button("Accept the score", `ok:${x.id}`, 3), button("Throw it out", `rej:${x.id}`, 4))] });
  }
  return results.length > 0;
}
