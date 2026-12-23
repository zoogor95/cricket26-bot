export type Message = { content?: string; embeds?: object[]; components?: object[]; users?: string[] };
export type Attachment = { name: string; type: string; bytes: ArrayBuffer; description: string };
/** status is 0 when Discord couldn't be reached at all. */
export type Sent = { ok: true; id: string } | { ok: false; status: number };

/** Posts to a channel. Only the listed users can be notified, whatever the text says. Never throws. */
export async function postMessage(env: { DISCORD_TOKEN: string }, channel: string, m: Message, options: { nonce?: string; file?: Attachment } = {}): Promise<Sent> {
  const { users = [], ...rest } = m, { nonce, file } = options;
  const payload = JSON.stringify({ ...rest, allowed_mentions: { parse: [], users },
    ...(nonce ? { nonce, enforce_nonce: true } : {}), ...(file ? { attachments: [{ id: 0, filename: file.name, description: file.description }] } : {}) });
  const headers: Record<string, string> = { authorization: `Bot ${env.DISCORD_TOKEN}` };
  let body: BodyInit = payload;
  if (file) {
    const form = new FormData();
    form.set("payload_json", payload);
    form.set("files[0]", new Blob([file.bytes], { type: file.type }), file.name);
    body = form;
  } else headers["content-type"] = "application/json";
  try {
    const r = await fetch(`https://discord.com/api/v10/channels/${channel}/messages`, { method: "POST", headers, body });
    if (!r.ok) return { ok: false, status: r.status };
    return { ok: true, id: (await r.json<{ id: string }>()).id };
  } catch { return { ok: false, status: 0 }; }
}
