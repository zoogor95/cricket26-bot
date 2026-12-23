import { afterEach, expect, test, vi } from "vitest";
import { renderPng } from "../../src/cards/render.ts";

const PNG = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3]);
type Call = { name: string; options: any };

function browser(reply: () => Promise<Response>) {
  const calls: Call[] = [];
  const env = { BROWSER: { quickAction: (name: string, options: unknown) => (calls.push({ name, options }), reply()) } };
  return { env: env as unknown as Pick<Env, "BROWSER">, calls };
}
const failure = (status: number, code: number, message: string) => async () =>
  Response.json({ success: false, errors: [{ code, message }] }, { status });

afterEach(() => { vi.useRealTimers(); });

test("returns the picture's bytes", async () => {
  const { env } = browser(async () => new Response(PNG));
  const r = await renderPng(env, "<p>card</p>", 1200, 675);
  expect(r.ok && [...new Uint8Array(r.png)]).toEqual([...PNG]);
});

test("asks for the given page at the given size", async () => {
  const { env, calls } = browser(async () => new Response(PNG));
  await renderPng(env, "<p>card</p>", 1200, 675);
  expect(calls).toHaveLength(1);
  expect(calls[0]!.name).toBe("screenshot");
  expect(calls[0]!.options.html).toBe("<p>card</p>");
  expect(calls[0]!.options.viewport).toMatchObject({ width: 1200, height: 675 });
});

test("too many pictures too quickly is a rate problem", async () => {
  const { env } = browser(failure(429, 2001, "Rate limit exceeded"));
  expect(await renderPng(env, "x", 10, 10)).toEqual({ ok: false, reason: "rate" });
});

test("the daily allowance running out is a daily problem", async () => {
  const { env } = browser(failure(429, 429, "Unable to create new browser: code: 429: message: Browser time limit exceeded for today"));
  expect(await renderPng(env, "x", 10, 10)).toEqual({ ok: false, reason: "daily" });
});

test("the daily limit is recognised when the browser call throws", async () => {
  const { env } = browser(async () => { throw new Error("code: 429: message: Browser time limit exceeded for today"); });
  expect(await renderPng(env, "x", 10, 10)).toEqual({ ok: false, reason: "daily" });
});

test.each([
  ["a server error", async () => new Response("no", { status: 500 })],
  ["a refused request", async () => new Response("no", { status: 400 })],
  ["a thrown error", async () => { throw new Error("connection lost"); }],
  ["a reply that is not a picture", async () => new Response("<html>")],
] as [string, () => Promise<Response>][])("%s is an error", async (_, reply) => {
  expect(await renderPng(browser(reply).env, "x", 10, 10)).toEqual({ ok: false, reason: "error" });
});

test("no answer in 20 seconds is an error", async () => {
  vi.useFakeTimers();
  const { env } = browser(() => new Promise(() => {}));
  let done: unknown;
  void renderPng(env, "x", 10, 10).then(r => { done = r; });
  await vi.advanceTimersByTimeAsync(19_900);
  expect(done).toBeUndefined();
  await vi.advanceTimersByTimeAsync(200);
  expect(done).toEqual({ ok: false, reason: "error" });
});
