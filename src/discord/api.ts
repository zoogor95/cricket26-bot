const API = "https://discord.com/api/v10";
/** users and roles are the only ones a message can notify, whatever its text says. */
export type Message = { content?: string; embeds?: object[]; components?: object[]; users?: string[]; roles?: string[]; everyone?: boolean };
export type Attachment = { name: string; type: string; bytes: ArrayBuffer; description: string };
/** status is 0 when Discord couldn't be reached at all. */
export type Sent = { ok: true; id: string } | { ok: false; status: number };
type Token = { DISCORD_TOKEN: string };

/** Turns a message into what Discord expects, with nobody notified unless listed. */
export const wire = ({ users = [], roles = [], everyone, ...rest }: Message, extra: object = {}) => ({ ...rest, ...extra, allowed_mentions: { parse: everyone ? ["everyone"] : [], users, ...(roles.length ? { roles } : {}) } });

export async function call(method: string, path: string, body: unknown, token?: string): Promise<Response | null> {
  try {
    return await fetch(API + path, { method, headers: { "content-type": "application/json", ...(token ? { authorization: `Bot ${token}` } : {}) }, body: JSON.stringify(body) });
  } catch { return null; }
}

/** Posts to a channel. Never throws. */
export async function postMessage(env: Token, channel: string, m: Message, options: { nonce?: string; file?: Attachment } = {}): Promise<Sent> {
  const { nonce, file } = options;
  const payload = JSON.stringify(wire(m, { ...(nonce ? { nonce, enforce_nonce: true } : {}), ...(file ? { attachments: [{ id: 0, filename: file.name, description: file.description }] } : {}) }));
  const headers: Record<string, string> = { authorization: `Bot ${env.DISCORD_TOKEN}` };
  let body: BodyInit = payload;
  if (file) {
    const form = new FormData();
    form.set("payload_json", payload);
    form.set("files[0]", new Blob([file.bytes], { type: file.type }), file.name);
    body = form;
  } else headers["content-type"] = "application/json";
  try {
    const r = await fetch(`${API}/channels/${channel}/messages`, { method: "POST", headers, body });
    if (!r.ok) return { ok: false, status: r.status };
    return { ok: true, id: (await r.json<{ id: string }>()).id };
  } catch { return { ok: false, status: 0 }; }
}

/** Downloads a file someone attached. Only Discord's own file servers are ever contacted. */
export async function download(file: { url: string; size: number }, limit: number): Promise<ArrayBuffer | null> {
  let url: URL;
  try { url = new URL(file.url); } catch { return null; }
  if (url.protocol !== "https:" || !["cdn.discordapp.com", "media.discordapp.net"].includes(url.hostname) || file.size > limit) return null;
  try {
    const r = await fetch(file.url), b = r.ok ? await r.arrayBuffer() : null;
    return b && b.byteLength <= limit ? b : null;
  } catch { return null; }
}
