// Build stamp helpers. next.config.mjs fixes NEXT_PUBLIC_BUILD_ID ("abc1234" or "abc1234+dirty") and NEXT_PUBLIC_BUILD_TIME (ISO) for the life of the
// server process / build; Next inlines them into the page bundle, so each browser knows which code IT is running. Friends compare theirs with the host's.
// Reference process.env.NEXT_PUBLIC_* literally (Next replaces only the literal form).
export const BUILD_ID: string = process.env.NEXT_PUBLIC_BUILD_ID || "unknown";
export const BUILD_TIME: string = process.env.NEXT_PUBLIC_BUILD_TIME || "";

export const BUILD_ID_MAX = 40;

/** Clamp an id received from the other side (untrusted): trimmed, printable, at most BUILD_ID_MAX chars; undefined when empty / not a string. */
export function cleanBuildId(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const v = value.replace(/[^\w.+\-]/g, "").slice(0, BUILD_ID_MAX);
  return v || undefined;
}

/** Whether two ids are comparable and different. Unknown on either side never counts as a mismatch (nothing to compare). */
export function buildMismatch(mine: string | undefined, theirs: string | undefined): boolean {
  const a = cleanBuildId(mine);
  const b = cleanBuildId(theirs);
  return Boolean(a && b && a !== "unknown" && b !== "unknown" && a !== b);
}

/** Small label text: "build abc1234 - 02 Dec 14:31" (time omitted when unknown). */
export function formatBuildLabel(id: string = BUILD_ID, time: string = BUILD_TIME): string {
  const d = time ? new Date(time) : undefined;
  const when = d && !Number.isNaN(d.getTime()) ? ` - ${d.toISOString().slice(5, 16).replace("T", " ")}Z` : "";
  return `build ${id}${when}`;
}

/** Guest-side banner text when the host runs a different build; undefined when they match (or cannot be compared). */
export function guestVersionWarning(mine: string | undefined, host: string | undefined): string | undefined {
  if (!buildMismatch(mine, host)) return undefined;
  return `You are running an older version of the game page than the host (yours: ${cleanBuildId(mine)}, host: ${cleanBuildId(host)}). Reload the page (Ctrl+Shift+R) to get the new version.`;
}

/** Host-panel text for one friend's build; undefined when it matches or is unknown. */
export function hostFriendWarning(name: string, friendBuild: string | undefined, hostBuild: string | undefined): string | undefined {
  if (!buildMismatch(hostBuild, friendBuild)) return undefined;
  return `${name}: old version ${cleanBuildId(friendBuild)} - ask them to reload`;
}
