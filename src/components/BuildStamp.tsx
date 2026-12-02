// Tiny grey build label ("build abc1234 - 12-02 14:31Z") so host and friends can see which code each page runs. Fixed bottom-right, never blocks clicks.
// `inline` renders it in the flow instead (setup screen). The server and the client bundle share one id (next.config.mjs), so hydration agrees.
import { formatBuildLabel } from "@/lib/buildInfo";

export function BuildStamp({ inline = false }: { inline?: boolean }) {
  const style: React.CSSProperties = inline
    ? { fontSize: 11, opacity: 0.45, fontFamily: "system-ui, sans-serif" }
    : { position: "fixed", right: 6, bottom: 4, zIndex: 9000, fontSize: 11, opacity: 0.4, color: "#9aa", pointerEvents: "none", fontFamily: "system-ui, sans-serif" };
  return <div data-testid="build-stamp" style={style} suppressHydrationWarning>{formatBuildLabel()}</div>;
}

/** Orange-bordered banner for a guest running older code than the host, with a Reload button. Renders nothing when `message` is undefined. */
export function VersionMismatchBanner({ message }: { message: string | undefined }) {
  if (!message) return null;
  return (
    <div role="alert" data-testid="version-banner" style={{ position: "fixed", top: 40, left: "50%", transform: "translateX(-50%)", zIndex: 9999, maxWidth: 560, background: "#7a4a00", color: "#fff", border: "1px solid #e8a33d", padding: "8px 12px", borderRadius: 6, fontSize: 13, fontFamily: "system-ui, sans-serif" }}>
      {message}{" "}
      <button type="button" onClick={() => window.location.reload()}>Reload</button>
    </div>
  );
}
