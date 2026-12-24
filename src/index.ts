import { runCardJobs, type Clock } from "./cards/jobs.ts";
import { noteProblem } from "./discord/announce.ts";
import { dueResults } from "./discord/due.ts";
import { handle } from "./discord/handlers.ts";
import type { Interaction } from "./discord/interaction.ts";
import { syncCommands } from "./discord/register.ts";
import { postRelease } from "./discord/releases.ts";
import { verify } from "./discord/verify.ts";
import { serveImage } from "./images.ts";
import { cryptoRng } from "./rng.ts";
import { followGames, saveScorecards } from "./services/stumps-live.ts";
import { collectScores } from "./services/stumps.ts";
import { panel } from "./panel/routes.ts";

/** Jobs with a run of their own, so their work doesn't count towards another's limits. All run every minute, and are told apart by how wrangler.jsonc writes it. */
const STUMPS_JOBS: Record<string, (env: Env) => Promise<void>> = {
  "0-59 * * * *": env => collectScores(env, cryptoRng, Date.now()),
  "0-58,59 * * * *": env => followGames(env),
  "0-57,58,59 * * * *": env => saveScorecards(env, Date.now()),
};

/** Runs a job whose failure mustn't stop anything else. */
const safely = async <T>(job: () => Promise<T>) => { try { return await job(); } catch (e) { console.error(e); return null; } };

/** Every minute: new commands, news of updates, scores nobody has confirmed, and cards still waiting. One failing doesn't stop the others. */
export async function scheduled(env: Env, clock?: Clock): Promise<void> {
  // Each part is kept small enough that a run stays under 50 database queries.
  await safely(() => syncCommands(env));
  await safely(() => postRelease(env));
  const busy = await safely(() => dueResults(env, Date.now()));
  await safely(async () => { for (const r of await runCardJobs(env, clock, 50_000, busy === false ? 4 : 1)) await noteProblem(env.DB, r.guild, r.channel); });
}

export default {
  async fetch(request, env, ctx): Promise<Response> {
    const { pathname } = new URL(request.url), image = pathname.match(/^\/i\/(\d{1,16})$/);
    if (image && request.method === "GET") return serveImage(env.DB, Number(image[1]));
    if (pathname === "/interactions" && request.method === "POST") {
      if (!(await verify(request, env.DISCORD_PUBLIC_KEY))) return new Response("Bad signature", { status: 401 });
      return handle(await request.json<Interaction>(), env, ctx);
    }
    return (await panel(request, env, ctx)) ?? new Response("Not found", { status: 404 });
  },
  scheduled: (event, env) => { const job = STUMPS_JOBS[event.cron]; return job ? safely(() => job(env)).then(() => {}) : scheduled(env); },
} satisfies ExportedHandler<Env>;
