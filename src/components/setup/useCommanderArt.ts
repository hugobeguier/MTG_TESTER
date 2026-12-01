"use client";
// Commander art for the deck picker's tiles: the saved-deck library carries only names, so while the picker is open the missing commanders are looked up
// once (POST /api/cards/art, same card catalog the built decks use) and kept in a module cache.
import { useEffect, useState } from "react";

const cache = new Map<string, string | null>();

export function useCommanderArt(commanders: string[], enabled: boolean): Record<string, string | undefined> {
  const [, bump] = useState(0);
  const key = commanders.join("\n");
  useEffect(() => {
    if (!enabled) return;
    const missing = [...new Set(commanders.filter((name) => name && !cache.has(name)))];
    if (missing.length === 0) return;
    let live = true;
    fetch("/api/cards/art", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ names: missing }) })
      .then((response): Promise<Record<string, string>> | Record<string, string> => (response.ok ? (response.json() as Promise<Record<string, string>>) : {}))
      .catch((): Record<string, string> => ({}))
      .then((found) => {
        for (const name of missing) cache.set(name, found[name] ?? null);
        if (live) bump((n) => n + 1);
      });
    return () => {
      live = false;
    };
  }, [key, enabled]); // eslint-disable-line react-hooks/exhaustive-deps
  const out: Record<string, string | undefined> = {};
  for (const name of commanders) out[name] = cache.get(name) ?? undefined;
  return out;
}
