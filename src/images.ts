import { starterLogo } from "./starter/teams.ts";

/** Serves a stored logo or banner. The hosted browser reads its colours, which needs the allow-origin header. */
export async function serveImage(db: D1Database, id: number): Promise<Response> {
  const row = starterLogo(id) ?? await db.prepare("SELECT type, bytes FROM images WHERE id = ?").bind(id).first<{ type: string; bytes: ArrayBuffer }>();
  if (!row) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(row.bytes), { headers: {
    "content-type": row.type, "cache-control": "public, max-age=31536000, immutable", "access-control-allow-origin": "*",
    "x-content-type-options": "nosniff", "content-security-policy": "default-src 'none'",
  } });
}
