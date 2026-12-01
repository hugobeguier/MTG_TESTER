import { NextRequest, NextResponse } from "next/server";
import { loadCardCatalog, lookupCard } from "@/lib/cardCatalog";
import { cardArt } from "@/lib/deckView";

// POST { names: string[] } -> { [name]: artUrl } for the names the catalog knows and has art for. Used by the setup page's deck picker (commander art tiles).
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as { names?: unknown };
  const names = Array.isArray(body.names) ? body.names.filter((name): name is string => typeof name === "string").slice(0, 400) : [];
  const catalog = loadCardCatalog();
  const out: Record<string, string> = {};
  for (const name of names) {
    const art = cardArt(lookupCard(catalog, name));
    if (art) out[name] = art;
  }
  return NextResponse.json(out);
}
