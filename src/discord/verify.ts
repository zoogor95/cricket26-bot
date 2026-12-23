const bytes = (hex: string | null, length: number): Uint8Array<ArrayBuffer> | null =>
  hex?.length === length * 2 && /^[0-9a-f]+$/i.test(hex) ? new Uint8Array(hex.match(/../g)!.map(x => parseInt(x, 16))) : null;

/** Whether a request really came from Discord. Reads a copy of the body. */
export async function verify(request: Request, publicKey: string): Promise<boolean> {
  const signature = bytes(request.headers.get("x-signature-ed25519"), 64), time = request.headers.get("x-signature-timestamp"), raw = bytes(publicKey, 32);
  if (!signature || !time || !raw) return false;
  const key = await crypto.subtle.importKey("raw", raw, "Ed25519", false, ["verify"]);
  return crypto.subtle.verify("Ed25519", key, signature, new TextEncoder().encode(time + (await request.clone().text())));
}
