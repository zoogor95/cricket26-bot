import type { Clock } from "../cards/jobs.ts";
import { RuleError, type Rng } from "../core/model.ts";
import type { Actor } from "../services/store.ts";
import type { Message } from "./api.ts";
import type { Topic } from "./channels.ts";

export type File = { url: string; size: number; filename?: string };
type Member = { user: { id: string; username: string; global_name?: string | null }; nick?: string | null; roles: string[]; permissions?: string };
type RawOption = { name: string; type: number; value?: string | number | boolean; focused?: boolean; options?: RawOption[] };
export type Interaction = {
  type: number; id: string; token: string; application_id: string; guild_id?: string; channel_id?: string; member?: Member; message?: { content?: string };
  data?: { name?: string; options?: RawOption[]; custom_id?: string; values?: string[]; components?: any[]; resolved?: { users?: Record<string, Member["user"]>; members?: Record<string, { nick?: string | null }>; attachments?: Record<string, File> } };
};
export type Guild = { id: string; organizer_role: string | null; channel: string | null; post_problem: string | null; /** Channels of their own, by topic. */ channels: Partial<Record<Topic, string>> };
export type Deps = { rng: Rng; clock?: Clock };
/** Everything a handler needs. here is the channel the person is in. */
export type Call = { env: Env; db: D1Database; actor: Actor; guild: Guild; here: string; rng: Rng; now: number; opts: Opts };
export type Reply = Message;

const MANAGE_SERVER = 0x20n, ADMINISTRATOR = 0x8n;
export const isManager = (m: Pick<Member, "permissions">) => (BigInt(m.permissions ?? "0") & (MANAGE_SERVER | ADMINISTRATOR)) !== 0n;
export const isOrganizer = (m: Pick<Member, "permissions" | "roles">, g: Pick<Guild, "organizer_role">): boolean => isManager(m) || (!!g.organizer_role && m.roles.includes(g.organizer_role));
const nameOf = (u: Member["user"], nick?: string | null) => (nick ?? u.global_name ?? u.username).slice(0, 80);
export const actorOf = (m: Member, g: Guild): Actor => ({ id: m.user.id, name: nameOf(m.user, m.nick), organizer: isOrganizer(m, g), guild: g.id });

/** A command's options, by name. */
export class Opts {
  readonly name: string;
  readonly focused: string | null;
  private readonly all: Map<string, RawOption>;
  constructor(private readonly i: Interaction) {
    const sub = i.data?.options?.[0]?.type === 1 ? i.data.options[0] : null, list = (sub ? sub.options : i.data?.options) ?? [];
    this.name = [i.data?.name, sub?.name].filter(Boolean).join(" ");
    this.all = new Map(list.map(o => [o.name, o]));
    this.focused = list.find(o => o.focused)?.name ?? null;
  }
  text(n: string): string | undefined { const v = this.all.get(n)?.value; return v === undefined ? undefined : String(v); }
  need(n: string): string { const v = this.text(n); if (!v) throw new RuleError(`Fill in "${n}".`); return v; }
  whole(n: string): number | undefined { const v = this.text(n); return v === undefined ? undefined : Number(v); }
  yes(n: string): boolean | undefined { const v = this.all.get(n)?.value; return typeof v === "boolean" ? v : undefined; }
  /** An id chosen from a picker. */
  id(n: string): number { const v = this.need(n); if (!/^\d{1,15}$/.test(v)) throw new RuleError(`Pick the ${n} from the list that appears as you type.`); return Number(v); }
  file(n: string): File | undefined { const v = this.text(n); return v ? this.i.data?.resolved?.attachments?.[v] : undefined; }
  /** Every name someone goes by here: in this server, on their profile, and their username. */
  names(n: string): string[] {
    const v = this.text(n), u = v ? this.i.data?.resolved?.users?.[v] : this.i.member?.user, nick = v ? this.i.data?.resolved?.members?.[v]?.nick : this.i.member?.nick;
    return [nick, u?.global_name, u?.username].filter((x): x is string => !!x);
  }
  user(n: string): { id: string; name: string } | null {
    const v = this.text(n), u = v && this.i.data?.resolved?.users?.[v];
    return u ? { id: u.id, name: nameOf(u, this.i.data!.resolved!.members?.[u.id]?.nick) } : null;
  }
}

/** A submitted form's fields, by name. */
export function formFields(i: Interaction): { text: (n: string) => string; file: File | undefined } {
  const all = new Map<string, any>((i.data?.components ?? []).map(c => c.component ?? c.components?.[0]).filter(Boolean).map((c: any) => [c.custom_id, c]));
  const id = all.get("file")?.values?.[0];
  return { text: n => String(all.get(n)?.value ?? all.get(n)?.values?.[0] ?? "").trim(), file: id ? i.data?.resolved?.attachments?.[id] : undefined };
}

export const say = (t: string) => t.replace(/[\\*_`~|>#[\]()<:@-]/g, "\\$&");
export const button = (label: string, custom_id: string, style: 1 | 2 | 3 | 4 = 2) => ({ type: 2, style, label, custom_id });
export const row = (...components: object[]) => ({ type: 1, components });
export const menu = (custom_id: string, options: { label: string; value: string; default?: boolean }[], more: object = {}) => ({ type: 3, custom_id, options: options.slice(0, 25).map(o => ({ ...o, label: o.label.slice(0, 100) })), ...more });
const label = (text: string, component: object, description?: string) => ({ type: 18, label: text.slice(0, 45), component, ...(description ? { description: description.slice(0, 100) } : {}) });
export const field = { menu: (t: string, c: ReturnType<typeof menu>, d?: string) => label(t, c, d), upload: (t: string, custom_id: string, d?: string) => label(t, { type: 19, custom_id, required: false, min_values: 0, max_values: 1, file_types: ["image"] }, d),
  text: (t: string, custom_id: string, d?: string, value?: string, max_length = 60, required = true) => label(t, { type: 4, custom_id, style: 1, required, max_length, ...(value ? { value } : {}) }, d) };
export const form = (custom_id: string, title: string, components: object[]) => ({ type: 9, data: { custom_id, title: title.length > 45 ? `${title.slice(0, 44)}…` : title, components } });
/** Asks before doing something. action is what do:... runs on yes. */
export const ask = (content: string, yes: string, action: string, danger = true): Reply => ({ content, components: [row(button(yes, `do:${action}`, danger ? 4 : 3), button("Cancel", "x"))] });
