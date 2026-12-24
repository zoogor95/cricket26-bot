const API = "https://api.stumpsapp.com/v2";
export const HOUR = 3_600_000, DAY = 24 * HOUR;
export const isText = (x: unknown) => typeof x === "string";
export const isCount = (x: unknown) => Number.isInteger(x) && (x as number) >= 0;

/** Asks Stumps for something, giving up after a while. Returns the answer unread, or throws with its status. */
export async function askText(env: Env, path: string): Promise<string> {
  const r = await fetch(API + path, { headers: { apiKey: env.STUMPS_KEY! }, signal: AbortSignal.timeout(10_000) });
  if (!r.ok) throw Object.assign(new Error(`Stumps answered ${r.status}`), { status: r.status });
  return r.text();
}
export const ask = async (env: Env, path: string): Promise<unknown> => (JSON.parse(await askText(env, path)) as { data?: unknown } | null)?.data;
export const statusOf = (e: unknown): number | undefined => (e as { status?: number } | null)?.status;
