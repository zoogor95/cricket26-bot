/** Builds an element. Text always goes in as text, so nothing a person typed can become part of the page's code. */
export function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v == null || v === false) continue;
    if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "class") el.className = v;
    else if (k === "value" || k === "checked" || k === "disabled" || k === "selected") el[k] = v;
    else el.setAttribute(k, v === true ? "" : v);
  }
  el.append(...kids.flat(Infinity).filter(x => x != null && x !== false && x !== ""));
  return el;
}
export const $ = id => document.getElementById(id);
const put = (el, ...kids) => el.replaceChildren(...kids.flat(Infinity).filter(Boolean));
export { put };

let hide;
export function toast(text, bad = false) { const t = $("toast"); t.className = bad ? "bad" : ""; t.textContent = text; clearTimeout(hide); hide = setTimeout(() => { t.textContent = ""; }, bad ? 9000 : 4000); }

export class Refused extends Error { constructor(message, status) { super(message); this.status = status; } }
export async function ask(path, init) {
  let r;
  try { r = await fetch(path, init); } catch { throw new Refused("I couldn't reach the server. Check your connection and try again.", 0); }
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Refused(body.error ?? "Something went wrong. Try again.", r.status);
  return body;
}

export function crest(t, size = "") {
  const words = (t.name ?? "").split(" "), short = t.id === null ? t.seed ?? t.name.replace("Seed ", "") : words.length > 1 ? words.slice(0, 3).map(w => [...w][0]).join("") : [...t.name].slice(0, 3).join("");
  return h("span", { class: `crest ${size}`, "aria-hidden": "true" }, t.image ? h("img", { src: `/i/${t.image}`, alt: "", loading: "lazy" }) : String(short).toUpperCase());
}
/** A button that can't be pressed twice while it works. Shows what went wrong. */
export function button(label, run, props = {}) {
  const b = h("button", { type: "button", ...props, onclick: async () => {
    if (b.disabled) return;
    b.disabled = true;
    try { await run(b); } catch (e) {
      // Inside a pop-up the message goes there, because the pop-up would cover it anywhere else.
      const inside = b.closest("dialog")?.querySelector(".err");
      if (inside) inside.textContent = e.message; else toast(e.message, true);
      if (!(e instanceof Refused)) console.error(e);
    }
    if (b.isConnected) b.disabled = false;
  } }, label);
  if (props.disabled) b.disabled = true;
  return b;
}
export const select = (props, options, value) => h("select", props, options.map(o => h("option", { value: o.value, selected: String(o.value) === String(value ?? "") }, o.label)));
export const field = (label, control, note) => h("label", {}, label, control, note && h("span", { class: "small" }, note));
export const check = (label, props) => h("label", { class: "ck" }, h("input", { type: "checkbox", ...props }), label);

/** Opens a pop-up form. save gets the form's values. It may throw a message to show inside the pop-up, or return false to keep it open. */
export function dialog(title, body, { save, label = "Save", danger = false, extra } = {}) {
  const box = $("box"), error = h("p", { class: "err", role: "alert" }), close = () => box.close();
  const go = save && h("button", { class: danger ? "bad" : "go" }, label);
  const form = h("form", { method: "dialog", onsubmit: async e => {
    e.preventDefault();
    if (!save || go.disabled) return;
    go.disabled = true; error.textContent = "";
    try { if (await save(Object.fromEntries(new FormData(form)), form) !== false) close(); } catch (x) { error.textContent = x.message; if (!(x instanceof Refused)) console.error(x); }
    go.disabled = false;
  } }, h("h3", { id: "box-title" }, title), body, error, h("div", { class: "row apart" }, h("div", { class: "row" }, go, h("button", { type: "button", onclick: close }, save ? "Cancel" : "Close")), extra?.(close)));
  box.setAttribute("aria-labelledby", "box-title");
  put(box, form);
  if (!box.open) box.showModal();
  return { form, close, error };
}
export const sure = (title, text, label, run) => dialog(title, h("p", {}, text), { save: run, label, danger: true });

export async function copy(text) {
  try { await navigator.clipboard.writeText(text); toast("Copied."); }
  catch { dialog("Copy this", h("textarea", { rows: 10, readonly: true, onfocus: e => e.target.select(), value: text })); }
}

/** Shrinks a picture in the browser, so a photo from a phone fits the bot's 1 MB limit. */
export async function shrink(file, longest) {
  if (file.size > 8 * 1024 * 1024) throw new Refused("Use an image of up to 8 MB.");
  let bitmap;
  try { bitmap = await createImageBitmap(file); } catch { throw new Refused("That file isn't an image this browser can open. Use a PNG, JPG or WebP."); }
  for (let size = longest; size > 100; size = Math.round(size * 0.7)) {
    const scale = Math.min(1, size / Math.max(bitmap.width, bitmap.height)), c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(bitmap.width * scale)); c.height = Math.max(1, Math.round(bitmap.height * scale));
    c.getContext("2d").drawImage(bitmap, 0, 0, c.width, c.height);
    const out = await new Promise(done => c.toBlob(done, "image/webp", 0.9));
    if (out && out.size < 1_000_000) return out;
  }
  throw new Refused("I couldn't make that image small enough. Try another.");
}
export function pickFile(accept) {
  return new Promise(done => { const i = h("input", { type: "file", accept }); i.onchange = () => done(i.files[0] ?? null); i.oncancel = () => done(null); i.click(); });
}
export const when = at => new Date(at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
export const conditionsText = c => `${c.pitch} pitch, ${c.age}, ${c.cracks === "None" ? "no" : c.cracks.toLowerCase()} cracks, ${c.hardness.toLowerCase()}`;
