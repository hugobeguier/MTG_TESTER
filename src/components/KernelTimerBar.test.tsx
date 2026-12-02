// The decision clock markup: the HUD bar and the board badge (react-dom/server renders the first frame, no timers run).
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { BoardSeatClock, KernelTimerBar, kernelTimerUi } from "./KernelTimerBar";

const wire = (remainingMs: number) => ({ seat: "p2", remainingMs, totalMs: 180_000, warning: remainingMs <= 30_000 });

describe("BoardSeatClock", () => {
  it("shows the seat name and mm:ss, no warning above 30 s", () => {
    const html = renderToStaticMarkup(<BoardSeatClock wire={wire(161_000)} seatName="Ann" />);
    expect(html).toContain("Ann");
    expect(html).toContain("2:41");
    expect(html).toContain('data-warning="0"');
    expect(html).not.toContain("board-seat-clock-warning");
    expect(html).not.toContain("kernel-timer-rope");
  });
  it("warns with the burning rope in the last 30 s", () => {
    const html = renderToStaticMarkup(<BoardSeatClock wire={wire(12_000)} seatName="Ann" />);
    expect(html).toContain("0:12");
    expect(html).toContain("board-seat-clock-warning");
    expect(html).toContain("kernel-timer-rope");
  });
  it("renders nothing without a clock", () => {
    expect(renderToStaticMarkup(<BoardSeatClock wire={undefined} seatName="Ann" />)).toBe("");
    expect(renderToStaticMarkup(<KernelTimerBar wire={undefined} seatName="Ann" />)).toBe("");
    expect(kernelTimerUi(undefined, "Ann", 1)).toBeNull();
  });
  it("kernelTimerUi gives the HUD bar plus the board clock for the waited-for seat", () => {
    const ui = kernelTimerUi(wire(90_000), "Ann", 3)!;
    expect(ui.board?.seatId).toBe("p2");
    expect(renderToStaticMarkup(<>{ui.bar}</>)).toContain("Ann: 1:30");
    expect(renderToStaticMarkup(<>{ui.board!.node}</>)).toContain("1:30");
  });
});
