// Prompt audit: automatic quality checks on ONE prompt as shown to a human. Pure (no engine, no fs). Each finding: severity, code (stable, for grouping), why.
// Aim: few false positives. error = a player would be confused or misled; warn = probably unclear; info = worth a look.
import type { PromptFinding, PromptShape } from "./model";

export interface CheckEnv {
  /** printed oracle text of a card (for "the prompt is just the oracle text") */
  oracleOf?: (card: string) => string | undefined;
  /** is this string a real card name? (words like "AEther Flash" must not look like leaked camelCase ids) */
  isCardName?: (s: string) => boolean;
}

// ------------------------------------------------------------------ leaks of internal ids / labels into user-visible text
interface LeakRule { code: string; re: RegExp; what: string; sev: "error" | "warn" }
export const LEAK_RULES: LeakRule[] = [
  { code: "leak_object_id", re: /#\d+/, what: "an internal object id (#123)", sev: "error" },
  { code: "leak_double_underscore", re: /(?:^|[^\w])__\w*/, what: "an internal label starting with __", sev: "error" },
  { code: "leak_granted_ability", re: /\bga:/i, what: "a granted-ability id (ga:...)", sev: "error" },
  { code: "leak_trigger_id", re: /\btrigger_\w+/i, what: "an internal trigger id (trigger_...)", sev: "error" },
  { code: "leak_ability_prefix", re: /\bability:\w*/i, what: "an internal ability id (ability:...)", sev: "error" },
  { code: "leak_undefined", re: /\bundefined\b/, what: "the word 'undefined'", sev: "error" },
  { code: "leak_null", re: /\bnull\b/, what: "the word 'null'", sev: "error" },
  { code: "leak_nan", re: /\bNaN\b/, what: "NaN", sev: "error" },
  { code: "leak_object_object", re: /\[object\b/, what: "[object ...]", sev: "error" },
  { code: "leak_template", re: /\$\{|\{\{|\}\}|%[sd]\b|\$\d+|\$[a-z_]+\b/i, what: "an unfilled template ($x, ${..}, {{..}})", sev: "error" },
  { code: "leak_raw_ability_id", re: /(?<![\w{#:.-])(?:a|ab|tr|trg|m|s)\d{1,3}(?![\w}])/, what: "a raw ability id (a1, ab2 ...)", sev: "warn" },
  { code: "leak_seat_id", re: /\bp[1-9]\b/, what: "a raw seat id (p1, p2)", sev: "warn" },
  { code: "leak_snake_case", re: /\b[a-z]{2,}(?:_[a-z]{2,})+\b/, what: "a snake_case internal id", sev: "warn" },
  { code: "leak_camel_case", re: /\b[a-z]{2,}[A-Z][a-z]+(?:[A-Z][a-z]+)*\b/, what: "a camelCase internal id", sev: "warn" }
];

/** every piece of text of the prompt a player reads, with where it appears */
export function visibleTexts(p: PromptShape): Array<{ where: string; text: string }> {
  const out: Array<{ where: string; text: string }> = [];
  const add = (where: string, text: string | undefined): void => { if (text) out.push({ where, text }); };
  add("title", p.title);
  add("instruction", p.instruction);
  add("source card", p.card === "(none)" ? "" : p.card);
  add("yes button", p.yesLabel);
  add("no button", p.noLabel);
  p.options.forEach((o, i) => { add(`option ${i + 1} label`, o.label); add(`option ${i + 1} text`, o.text); });
  for (const s of p.subjects) { add("subject owner", s.owner); }
  for (const [k, v] of Object.entries(p.extra)) add(k, v);
  return out;
}

export function leakFindings(p: PromptShape, env: CheckEnv = {}): PromptFinding[] {
  const out = new Map<string, PromptFinding>();
  for (const { where, text } of visibleTexts(p)) {
    // card names are allowed to contain anything ("AEther Vial"): blank them out before looking for camelCase and friends
    let t = text;
    if (env.isCardName) t = t.split(/(?<=[.,;:!?)])\s+|\s+(?=\()/).map((part) => (env.isCardName!(part.trim()) ? "" : part)).join(" ");
    if (p.card !== "(none)") t = t.split(p.card).join("");
    // the player's own typed text, mana symbols and keyword-ish words never count
    t = t.replace(/\{[^}]*\}/g, "");
    for (const r of LEAK_RULES) {
      const m = r.re.exec(t);
      if (!m) continue;
      if (r.code === "leak_camel_case" && (/^(?:iPad|eBay)$/.test(m[0]) || isKnownWord(m[0]))) continue;
      if (r.code === "leak_snake_case" && where === "title" && p.kind === m[0]) { /* the title IS the raw kind id */ }
      if (!out.has(r.code + where)) out.set(r.code + where, { severity: r.sev, code: r.code, why: `${where} shows ${r.what}: "${excerpt(text, m.index)}"` });
    }
  }
  return [...out.values()];
}
const isKnownWord = (w: string): boolean => /^(?:mathML|jQuery|PlayStation)$/.test(w);
const excerpt = (s: string, at: number): string => { const a = Math.max(0, at - 18); return (a > 0 ? "..." : "") + s.slice(a, at + 40) + (at + 40 < s.length ? "..." : ""); };

// ------------------------------------------------------------------ the checks
const ABOUT_CARDS = /\b(?:these|those|the|that) (?:cards?|permanents?|creatures?|spells?|lands?)\b|\bthe exiled\b|\bit\b.*\bcast\b/i;
const BARE_ID = /^(?:#\d+|[a-z]{0,3}\d{1,4}|__\w+|\w+:#?\d+(?::\w+)?|[a-z]+(?:_[a-z0-9]+)+)$/;
const BASIC = /^(?:Plains|Island|Swamp|Mountain|Forest|Wastes|Snow-Covered \w+)$/;
const clipText = (s: string, n: number): string => { const t = s.replace(/\s+/g, " ").trim(); return t.length > n ? t.slice(0, n - 3) + "..." : t; };
const normText = (s: string): string => s.toLowerCase().replace(/\s+/g, " ").replace(/[.!"']/g, "").trim();

export function checkPrompt(p: PromptShape & { html?: string }, env: CheckEnv = {}): PromptFinding[] {
  const f: PromptFinding[] = [];
  const add = (severity: PromptFinding["severity"], code: string, why: string): void => { f.push({ severity, code, why }); };
  const isDecision = p.surface === "decision";
  const yesNo = p.layout === "yes_no";

  f.push(...leakFindings(p, env));

  // sloppy generated wording
  for (const [where, t] of [["title", p.title], ["instruction", p.instruction]] as const) {
    const dangling = /\b(?:exile|destroy|sacrifice|return|tap|untap|choose|target|cast|copy|counter) targets?\s*[?.!:,]/i.exec(t) ?? /\btargets?\s*[?]$/i.exec(t);
    if (dangling) add("warn", "dangling_target", `the ${where} says "${dangling[0].trim()}" with nothing after "target" (the generated sentence lost its noun): "${clipText(t, 90)}"`);
    const an = /\ba (?=(?:enchantment|artifact|instant|aura|angel|elf|elemental|eldrazi|equipment|object|opponent|ability|effect|activated|untapped|attacking|other|island|ally|assassin|archer|advisor)\b)\w+/i.exec(t);
    if (an) add("warn", "grammar_a_an", `the ${where} has "${an[0]}" (should be "an ..."): "${clipText(t, 90)}"`);
    if (/[^.]\.\.(?!\.)/.test(t)) add("info", "double_period", `the ${where} has a doubled full stop: "${clipText(t.slice(Math.max(0, t.search(/[^.]\.\.(?!\.)/) - 30)), 90)}"`);
  }

  if (isDecision) {
    if (!p.title.trim()) add("error", "no_title", "the dialog has no title");
    if (!p.instruction.trim()) add(p.layout === "pick" || yesNo || p.layout === "number" ? "warn" : "info", "no_instruction", `no instruction text under the title "${p.title}" (the player is not told what to do)`);
    if (p.title.trim() && p.title.trim() === p.instruction.trim()) add("info", "title_is_instruction", "title and instruction are the same text (repeated)");
    if (p.instruction.length > 400) add("info", "long_instruction", `the instruction is ${p.instruction.length} characters long`);
    if (p.sourceMissing) add("warn", "source_card_missing", `the title names ${p.card} but the decision carries no source card, so the dialog shows no card header / art`);
    if (p.card === "(none)" && ["choose_yes_no", "choose_option", "choose_cards", "choose_targets", "pay_unless", "choose_modes", "choose_number", "choose_color"].includes(p.kind)) add("info", "no_source_card", "the prompt does not say which card asks the question");

    // yes / no
    if (yesNo) {
      const text = `${p.title} ${p.instruction}`;
      if (!p.subjects.length && ABOUT_CARDS.test(text)) add("warn", "yes_no_subjects_missing", `the question talks about specific cards ("${(ABOUT_CARDS.exec(text) ?? [""])[0]}") but shows none (no subjects)`);
      else if (!p.subjects.length && /\btarget\b/i.test(p.instruction)) add("warn", "yes_no_target_not_shown", `the question is about "target ..." but does not show which object / player was chosen as the target ("${clipText(p.instruction, 70)}")`);
      if (/\bthis replacement\b/i.test(p.instruction)) add("warn", "vague_replacement", `"${clipText(p.instruction, 60)}": the player is not told what the replacement does`);
      if (!p.yesLabel && !p.noLabel && p.kind === "choose_yes_no" && p.instruction.trim().length < 25) add("warn", "yes_no_vague", `a bare Yes / No on a very short question ("${p.instruction.trim() || p.title}"): the player may not know what Yes does`);
    }

    // picks
    const pickish = p.layout === "pick" && !p.numeric;
    if (pickish && p.optionCount === 0) add((p.min ?? 0) > 0 ? "error" : "warn", "pick_no_options", `a pick prompt with no options (${(p.min ?? 0) > 0 ? "at least " + p.min + " required" : "dialog says 'Nothing to choose from'"})`);
    if (pickish && p.optionCount > 0) {
      const bare = p.options.filter((o) => (o.label === o.id && /[#:_\d]/.test(o.id) && !/^[WUBRGC]$/.test(o.id)) || (BARE_ID.test(o.label) && !/^[WUBRGC]$/.test(o.label)));
      if (bare.length) add("error", "option_bare_id", `${bare.length} option label(s) are bare ids: ${bare.slice(0, 3).map((o) => `"${o.label}"`).join(", ")}`);
      // identical labels for different objects the player cannot tell apart (list dialog only: the board shows each permanent where it sits)
      if (!p.board) {
        const byLabel = new Map<string, typeof p.options>();
        for (const o of p.options) byLabel.set(o.label, [...(byLabel.get(o.label) ?? []), o]);
        for (const [label, list] of byLabel) {
          if (list.length < 2 || BASIC.test(label) || /^[WUBRGC]$/.test(label)) continue;
          if (list.every((o) => o.id === list[0].id)) continue;
          const zones = new Set(list.map((o) => o.zone ?? ""));
          if (!list.every((o) => o.seat) && zones.size <= 1) { add("info", "ambiguous_labels", `${list.length} different options are all labelled "${label}" with no owner / zone to tell them apart`); break; }
        }
      }
    }
    if (p.kind === "choose_cards" && p.optionCount > 0 && p.options.every((o) => !o.hasCard)) add("warn", "cards_hidden", "a choose-cards prompt whose options show no card (the player only sees labels)");
    if (p.kind === "choose_targets" && p.optionCount > 0 && p.options.every((o) => !o.hasCard && !o.seat) && !p.board) add("info", "targets_no_card", "target options show no card info");
    if ((p.layout === "order") && p.optionCount > 1 && p.options.every((o) => !o.hasCard && !o.text)) add("info", "order_no_detail", "an ordering prompt with only bare labels (no card, no ability text)");

    // numbers
    if (p.numeric || p.layout === "number") {
      if (!Number.isFinite(p.min) || !Number.isFinite(p.max) || (p.max ?? 0) < (p.min ?? 0)) add("warn", "number_no_range", `a numeric prompt without a usable range (min ${String(p.min)}, max ${String(p.max)})`);
      else if ((p.max ?? 0) > 999) add("info", "number_huge_range", `a numeric prompt with a huge range (max ${p.max})`);
    }

    // cancel must be reachable
    if (p.cancellable) {
      const visible = p.layout === "place" ? false : p.buttons.includes("Cancel") || p.boardCancel === true;
      const html = p.html;
      if (html !== undefined ? !/>\s*Cancel\s*</.test(html) && !p.boardCancel : !visible) add("warn", "cancel_invisible", "the decision is cancellable but the dialog shows no Cancel button");
    }

    // oracle text repeated as the prompt
    const oracle = p.card !== "(none)" ? env.oracleOf?.(p.card) : undefined;
    if (oracle) {
      const lines = oracle.split("\n").map(normText).filter((l) => l.length > 30);
      const whole = normText(oracle);
      for (const [where, t] of [["title", p.title], ["instruction", p.instruction]] as const) {
        const n = normText(t);
        if (n.length > 30 && (n === whole || lines.includes(n))) { add("warn", "oracle_text_as_prompt", `the ${where} is the card's printed rules text, not a question`); break; }
      }
    }
  }
  return dedupeFindings(f);
}

export function dedupeFindings(fs: PromptFinding[]): PromptFinding[] {
  const seen = new Set<string>();
  return fs.filter((x) => { const k = x.code + x.why; if (seen.has(k)) return false; seen.add(k); return true; });
}

/** the highest severity of a list (error > warn > info) */
export function worst(fs: readonly PromptFinding[]): PromptFinding["severity"] | undefined { return fs.some((x) => x.severity === "error") ? "error" : fs.some((x) => x.severity === "warn") ? "warn" : fs.length ? "info" : undefined; }
