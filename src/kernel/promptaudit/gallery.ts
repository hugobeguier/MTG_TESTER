// Prompt audit: gallery.html, one self-contained static page (inline CSS + a tiny filter script, no external scripts): every distinct prompt as a mock dialog, grouped by card.
import type { PromptRecord } from "./model";
import { SEV_ORDER, type Sev } from "./model";
import type { PromptBook } from "./book";

export const esc = (s: string): string => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export interface GalleryOptions {
  title: string;
  header: string[];
  imageOf?: (card: string) => string | undefined;
  /** cap on real-markup samples shown */
  maxHtml?: number;
}

const CSS = `
:root{--bg:#f6f6f4;--fg:#1b1b1b;--mut:#666;--card:#fff;--line:#d9d9d4;--acc:#2d5bd8;--err:#c4262e;--warn:#b86e00;--info:#2b7a78;--chip:#eceae4}
@media (prefers-color-scheme:dark){:root{--bg:#15161a;--fg:#e8e8e6;--mut:#9a9aa0;--card:#1f2127;--line:#33353d;--acc:#7da2ff;--err:#ff6b72;--warn:#f0a63a;--info:#58c4c0;--chip:#2c2f38}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--fg);font:14px/1.45 system-ui,Segoe UI,sans-serif}
header.top{position:sticky;top:0;z-index:5;background:var(--bg);border-bottom:1px solid var(--line);padding:10px 16px}
header.top h1{margin:0 0 4px;font-size:18px}header.top p{margin:0;color:var(--mut);font-size:12px}
.bar{display:flex;gap:12px;align-items:center;margin-top:8px;flex-wrap:wrap}
input[type=search]{padding:6px 10px;min-width:260px;border:1px solid var(--line);border-radius:6px;background:var(--card);color:var(--fg)}
main{padding:12px 16px;max-width:1200px;margin:auto}
section.card{background:var(--card);border:1px solid var(--line);border-radius:10px;margin:14px 0;padding:10px 14px}
section.card>h2{display:flex;gap:10px;align-items:center;margin:0 0 8px;font-size:16px}
section.card>h2 img{height:56px;border-radius:4px}section.card>h2 small{color:var(--mut);font-weight:400}
.dialog{border:1px solid var(--line);border-radius:8px;padding:10px 12px;margin:10px 0;background:color-mix(in srgb,var(--card) 92%,var(--acc) 8%)}
.dialog .eyebrow{font-size:11px;text-transform:uppercase;letter-spacing:.06em;color:var(--mut)}
.dialog h3{margin:2px 0 2px;font-size:15px}.dialog .ins{margin:0 0 6px}.dialog .ins.empty{color:var(--err);font-style:italic}
.chips{display:flex;flex-wrap:wrap;gap:5px;margin:6px 0}.chip{background:var(--chip);border-radius:12px;padding:2px 9px;font-size:12px}
.chip.subj{border:1px dashed var(--acc)}.chip.more{color:var(--mut)}
.btns{display:flex;gap:8px;margin:8px 0;flex-wrap:wrap}.btns span{border:1px solid var(--line);border-radius:6px;padding:4px 12px;background:var(--card);font-size:13px}
.meta{color:var(--mut);font-size:12px}.meta b{color:var(--fg);font-weight:600}
.badges{display:flex;flex-direction:column;gap:3px;margin-top:6px}
.badge{font-size:12px;border-left:4px solid var(--info);padding:2px 8px;background:var(--chip);border-radius:0 6px 6px 0}
.badge.error{border-color:var(--err)}.badge.warn{border-color:var(--warn)}.badge b{text-transform:uppercase;font-size:10px;margin-right:6px}
.badge.error b{color:var(--err)}.badge.warn b{color:var(--warn)}.badge.info b{color:var(--info)}
dl.extra{display:grid;grid-template-columns:max-content 1fr;gap:1px 10px;margin:6px 0;font-size:12px}dl.extra dt{color:var(--mut)}dl.extra dd{margin:0}
details.real{margin-top:6px}details.real summary{cursor:pointer;color:var(--acc);font-size:12px}
.real .frame{border:1px dashed var(--line);padding:8px;margin-top:6px;overflow:auto;max-height:420px;font-size:12px}.real .frame button{margin:2px}.real .frame img{max-width:80px}
.hidden{display:none}
`;

const JS = `
(function(){var q=document.getElementById('q'),only=document.getElementById('only'),cards=[].slice.call(document.querySelectorAll('section.card'));
function apply(){var t=q.value.toLowerCase().trim(),w=only.checked;cards.forEach(function(c){var ok=(!t||c.getAttribute('data-name').indexOf(t)>=0||(c.getAttribute('data-text')||'').indexOf(t)>=0)&&(!w||c.getAttribute('data-bad')==='1');c.classList.toggle('hidden',!ok)})}
q.addEventListener('input',apply);only.addEventListener('change',apply);})();
`;

function badge(f: { severity: Sev; code: string; why: string }): string {
  return `<div class="badge ${f.severity}"><b>${f.severity}</b>${esc(f.code)}: ${esc(f.why)}</div>`;
}

/** the markup without script tags and image preloads, with lazy images (a closed <details> would otherwise still fetch every card) */
function realMarkup(html: string): string {
  return html.replace(/<script[\s\S]*?<\/script>/g, "").replace(/<link[^>]*>/g, "").replace(/<img /g, '<img loading="lazy" referrerpolicy="no-referrer" ');
}

function promptHtml(r: PromptRecord, withHtml: boolean): string {
  const opts = r.layout === "yes_no" ? "" : r.options.slice(0, 12).map((o) => `<span class="chip" title="${esc(o.id)}">${esc(o.label)}</span>`).join("");
  const rest = r.optionCount - Math.min(12, r.options.length);
  const subj = r.subjects.map((s) => `<span class="chip subj">${esc(s.name)} <small>(${esc(s.zone)}, ${esc(s.owner)})</small></span>`).join("");
  const more = r.moreLabels?.length ? `<div class="meta">other labels seen: ${r.moreLabels.map(esc).join(", ")}</div>` : "";
  const extra = Object.entries(r.extra).map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join("");
  const range = r.min !== undefined ? ` | choose <b>${r.min === r.max ? r.min : `${r.min}-${r.max}`}</b>${r.repeatable ? " (repeatable)" : ""}${r.numeric ? " (number)" : ""}` : "";
  const sorted = [...r.findings].sort((a, b) => SEV_ORDER[a.severity] - SEV_ORDER[b.severity]);
  return `<div class="dialog"><div class="eyebrow">${esc(r.card)} - ${esc(r.layoutLabel ?? r.surface)} (${esc(r.surface)}/${esc(r.kind)})</div>
<h3>${esc(r.title) || "<em>(no title)</em>"}</h3>
<p class="ins${r.instruction ? "" : " empty"}">${r.instruction ? esc(r.instruction) : "(no instruction text)"}</p>
${subj ? `<div class="chips" title="subject cards">${subj}</div>` : ""}
${opts ? `<div class="chips">${opts}${rest > 0 ? `<span class="chip more">+${rest} more (${r.optionCount} options)</span>` : ""}</div>` : ""}${more}
${r.buttons.length ? `<div class="btns">${r.buttons.map((b) => `<span>${esc(b)}</span>`).join("")}</div>` : ""}
${extra ? `<dl class="extra">${extra}</dl>` : ""}
<div class="meta">layout <b>${esc(r.layout ?? "-")}</b>${r.board ? " (clickable on the board)" : ""}${range}${r.cancellable ? " | <b>cancellable</b>" : ""}${r.yesLabel || r.noLabel ? ` | custom labels: ${esc(r.yesLabel ?? "")} / ${esc(r.noLabel ?? "")}` : ""} | seen <b>${r.count}x</b>, first in ${esc(r.first.unit)} seed ${r.first.seed} turn ${r.first.turn}</div>
${sorted.length ? `<div class="badges">${sorted.map(badge).join("")}</div>` : ""}
${withHtml && r.html ? `<details class="real"><summary>Real dialog markup (KernelDecisionDialog via react-dom/server; the app's CSS is not loaded, so layout is unstyled)</summary><div class="frame">${realMarkup(r.html)}</div></details>` : ""}
</div>`;
}

export function renderGallery(book: PromptBook, o: GalleryOptions): string {
  let htmlLeft = o.maxHtml ?? 60;
  const sections = book.byCard().map(({ card, prompts }) => {
    const bad = prompts.some((p) => p.findings.some((f) => f.severity !== "info"));
    const img = o.imageOf?.(card);
    const text = prompts.map((p) => `${p.title} ${p.instruction}`).join(" ").toLowerCase();
    const counts = (["error", "warn", "info"] as Sev[]).map((s) => [s, prompts.reduce((n, p) => n + p.findings.filter((f) => f.severity === s).length, 0)] as const).filter(([, n]) => n);
    const body = prompts.sort((a, b) => b.count - a.count).map((p) => { const w = !!p.html && htmlLeft > 0; if (w) htmlLeft--; return promptHtml(p, w); }).join("\n");
    return `<section class="card" data-name="${esc(card.toLowerCase())}" data-text="${esc(text.slice(0, 2000))}" data-bad="${bad ? 1 : 0}"><h2>${img ? `<img loading="lazy" referrerpolicy="no-referrer" src="${esc(img)}" alt="">` : ""}${esc(card)} <small>${prompts.length} prompt${prompts.length === 1 ? "" : "s"}${counts.length ? " | " + counts.map(([s, n]) => `${n} ${s}`).join(", ") : ""}</small></h2>${body}</section>`;
  }).join("\n");
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(o.title)}</title><style>${CSS}</style></head><body>
<header class="top"><h1>${esc(o.title)}</h1><p>${o.header.map(esc).join(" | ")}</p><div class="bar"><input id="q" type="search" placeholder="Filter by card name or prompt text"><label><input id="only" type="checkbox"> only cards with warnings / errors</label><span class="meta">${book.byCard().length} cards, ${book.list().length} distinct prompts</span></div></header>
<main>${sections || "<p>No prompts were recorded.</p>"}</main><script>${JS}</script></body></html>`;
}
