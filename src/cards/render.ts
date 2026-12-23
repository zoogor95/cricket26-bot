export type Rendered = { ok: true; png: ArrayBuffer } | { ok: false; reason: "rate" | "daily" | "error" };

const TIMEOUT_MS = 20_000;
const isPng = (b: ArrayBuffer) => {
  const h = new Uint8Array(b.slice(0, 4));
  return h[0] === 137 && h[1] === 80 && h[2] === 78 && h[3] === 71;
};
const limit = (message: string): "rate" | "daily" => (/time limit exceeded|today|daily/i.test(message) ? "daily" : "rate");

/** Draws HTML as a PNG with Cloudflare's hosted browser. The picture grows if the page is taller than height. Never throws. */
export async function renderPng(env: Pick<Env, "BROWSER">, html: string, width: number, height: number): Promise<Rendered> {
  const draw = async (): Promise<Rendered> => {
    try {
      const r = await env.BROWSER.quickAction("screenshot", { html, viewport: { width, height }, screenshotOptions: { fullPage: true }, gotoOptions: { waitUntil: "load" } });
      if (r.status === 429) return { ok: false, reason: limit(await r.text()) };
      if (!r.ok) return { ok: false, reason: "error" };
      const png = await r.arrayBuffer();
      return isPng(png) ? { ok: true, png } : { ok: false, reason: "error" };
    } catch (e) {
      const message = String(e);
      return { ok: false, reason: /\b429\b/.test(message) ? limit(message) : "error" };
    }
  };
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<Rendered>(done => { timer = setTimeout(() => done({ ok: false, reason: "error" }), TIMEOUT_MS); });
  try { return await Promise.race([draw(), late]); } finally { clearTimeout(timer!); }
}
