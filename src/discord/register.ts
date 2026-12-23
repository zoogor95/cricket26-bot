import { call } from "./api.ts";
import { COMMANDS } from "./commands.ts";

/** Tells Discord about the commands, once for every change to them. */
export async function syncCommands(env: Env): Promise<void> {
  if (!env.DISCORD_APP_ID || !env.DISCORD_TOKEN) return;
  const body = JSON.stringify(COMMANDS), digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(env.DISCORD_APP_ID + body)));
  const hash = [...digest].map(b => b.toString(16).padStart(2, "0")).join("");
  if ((await env.DB.prepare("SELECT value FROM meta WHERE key = 'commands'").first<string>("value")) === hash) return;
  const r = await call("PUT", `/applications/${env.DISCORD_APP_ID}/commands`, COMMANDS, env.DISCORD_TOKEN);
  if (r?.ok) await env.DB.prepare("INSERT OR REPLACE INTO meta (key, value) VALUES ('commands', ?)").bind(hash).run();
  else console.error("Discord refused the command list", r?.status);
}
