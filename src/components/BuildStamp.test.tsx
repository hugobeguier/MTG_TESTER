import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { BuildStamp, VersionMismatchBanner } from "./BuildStamp";
import { HostGuestBuilds } from "./MpHostPanel";

describe("build stamp markup", () => {
  it("renders a click-through label", () => {
    const html = renderToStaticMarkup(<BuildStamp />);
    expect(html).toContain("build ");
    expect(html).toContain("pointer-events:none");
  });
  it("banner shows the message and a Reload button, or nothing", () => {
    const html = renderToStaticMarkup(<VersionMismatchBanner message="older (yours: a, host: b)" />);
    expect(html).toContain("older (yours: a, host: b)");
    expect(html).toContain("Reload</button>");
    expect(renderToStaticMarkup(<VersionMismatchBanner message={undefined} />)).toBe("");
  });
  it("host panel lists friends and flags an old build in orange", () => {
    const html = renderToStaticMarkup(<HostGuestBuilds hostBuild="def456" guests={[{ seatId: "guest-1", displayName: "Sam", build: "abc123" }, { seatId: "guest-2", displayName: "Ann", build: "def456" }, { seatId: "guest-3", displayName: "Old" }]} />);
    expect(html).toContain("Sam: old version abc123 - ask them to reload");
    expect(html).toContain("#ffa94d");
    expect(html).toContain("Ann: build def456");
    expect(html).toContain("Old: build unknown");
  });
});
