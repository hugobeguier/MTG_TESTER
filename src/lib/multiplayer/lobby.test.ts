import { describe, expect, it } from "vitest";
import { REMOTE_UNASSIGNED } from "./seatMap";
import type { GuestInfo } from "./protocol";
import { LOBBY_MAX_VIEW_CARDS, buildLobbyMessage, claimSeat, commanderFromList, isLobbyMessage, lobbyBlockers, lobbyFingerprint, parseDeckView, parseHostDecks, parseLobbyIntent, planSetDeck, parseMyDecks, reconcileClaims, releaseSlot, rememberDeck, resolveDeckChoice, type LobbyConfig } from "./lobby";

const g = (seatId: string, connected = true): GuestInfo => ({ seatId, displayName: `Name ${seatId}`, connected });
const legalDeck = { validation: { legal: true, errors: [], warnings: ["w"] } };
const cfg = (seatId: string, over: Partial<LobbyConfig> = {}): LobbyConfig => ({ seatId, name: seatId.toUpperCase(), kind: "agent", mode: "commander", commander: "", deckList: "", status: "empty", message: "", activity: [], ...over });
const open = (seatId: string, over: Partial<LobbyConfig> = {}) => cfg(seatId, { kind: "human", remoteSlot: REMOTE_UNASSIGNED, mode: "decklist", ...over });

describe("parseLobbyIntent", () => {
  it("accepts the three intents", () => {
    expect(parseLobbyIntent("lobby_take_seat", ["b"])).toEqual({ ok: true, intent: { type: "take_seat", seatId: "b" } });
    expect(parseLobbyIntent("lobby_leave_seat", [])).toEqual({ ok: true, intent: { type: "leave_seat" } });
    const r = parseLobbyIntent("lobby_set_deck", [{ source: "new", name: " My deck ", deckList: "1 Sol Ring" }]);
    expect(r).toEqual({ ok: true, intent: { type: "set_deck", deck: { source: "new", name: "My deck", commander: "", deckList: "1 Sol Ring" } } });
  });
  it("rejects junk and oversized payloads", () => {
    expect(parseLobbyIntent("lobby_take_seat", [])).toMatchObject({ ok: false });
    expect(parseLobbyIntent("lobby_take_seat", [42])).toMatchObject({ ok: false });
    expect(parseLobbyIntent("lobby_nope", [])).toMatchObject({ ok: false });
    expect(parseLobbyIntent("lobby_set_deck", [{ source: "new", name: "x", deckList: "a".repeat(20_001) }])).toMatchObject({ ok: false });
    expect(parseLobbyIntent("lobby_set_deck", [{ source: "new", name: "", deckList: "1 a" }])).toMatchObject({ ok: false });
    expect(parseLobbyIntent("lobby_set_deck", ["x"])).toMatchObject({ ok: false });
  });
});

describe("resolveDeckChoice", () => {
  const lib = [{ id: "decks/a.txt", label: "A", commander: "Atraxa", deckList: "Commander: Atraxa\n1 Sol Ring" }];
  it("looks saved decks up and reads the Commander line", () => {
    expect(resolveDeckChoice({ source: "saved", id: "decks/a.txt" }, lib)).toMatchObject({ ok: true, commander: "Atraxa" });
    expect(resolveDeckChoice({ source: "saved", id: "decks/zzz.txt" }, lib)).toMatchObject({ ok: false });
    expect(resolveDeckChoice({ source: "new", name: "n", commander: "", deckList: "Commander: Meren\n1 X" }, lib)).toMatchObject({ commander: "Meren" });
    expect(commanderFromList("1 Sol Ring")).toBe("");
  });
});

describe("seat claims", () => {
  const guests = [g("guest-1"), g("guest-2")];
  it("claims an open seat, refuses taken / non-friend seats and unknown guests", () => {
    const configs = [cfg("a"), open("b"), open("c")];
    const r = claimSeat(configs, guests, "guest-1", "b");
    expect(r.configs[1].remoteSlot).toBe("guest-1");
    expect(claimSeat(r.configs, guests, "guest-2", "b").error).toMatch(/already/);
    expect(claimSeat(configs, guests, "guest-1", "a").error).toBeDefined();
    expect(claimSeat(configs, [g("guest-1", false)], "guest-1", "b").error).toBeDefined();
    expect(claimSeat(r.configs, guests, "guest-1", "b").configs).toBe(r.configs);
  });
  it("moving seats carries the deck over and reopens the old seat", () => {
    const configs = [open("b", { remoteSlot: "guest-1", deck: legalDeck, status: "ready", commander: "X", deckList: "L" }), open("c")];
    const r = claimSeat(configs, guests, "guest-1", "c").configs;
    expect(r[1]).toMatchObject({ remoteSlot: "guest-1", commander: "X", status: "ready" });
    expect(r[0]).toMatchObject({ remoteSlot: REMOTE_UNASSIGNED, status: "empty", deck: undefined });
  });
  it("release and reconcile", () => {
    const configs = [open("b", { remoteSlot: "guest-1", status: "ready", deck: legalDeck }), open("c", { remoteSlot: "guest-9" })];
    expect(releaseSlot(configs, "guest-1")[0].remoteSlot).toBe(REMOTE_UNASSIGNED);
    expect(releaseSlot(configs, "guest-5")).toBe(configs);
    const r = reconcileClaims(configs, [g("guest-1", false)]);
    expect(r[0].remoteSlot).toBe("guest-1"); // disconnected but still in the room: seat held
    expect(r[1].remoteSlot).toBe(REMOTE_UNASSIGNED); // gone from the room: freed
    expect(reconcileClaims(r, [g("guest-1")])).toBe(r);
  });
});

describe("lobbyBlockers", () => {
  it("only passes when every friend seat is taken, connected and has a legal deck", () => {
    const ok = open("b", { remoteSlot: "guest-1", status: "ready", deck: legalDeck });
    expect(lobbyBlockers([cfg("a"), ok], [g("guest-1")])).toEqual([]);
    expect(lobbyBlockers([cfg("a")], [])).toEqual([]);
    expect(lobbyBlockers([ok, open("c")], [g("guest-1")])).toHaveLength(1);
    expect(lobbyBlockers([ok], [g("guest-1", false)])[0].reason).toMatch(/disconnected/);
    expect(lobbyBlockers([{ ...ok, status: "building" }], [g("guest-1")])[0].reason).toMatch(/validating/);
    expect(lobbyBlockers([{ ...ok, deck: undefined, status: "empty" }], [g("guest-1")])[0].reason).toMatch(/no valid deck/);
    expect(lobbyBlockers([{ ...ok, deck: { validation: { legal: false, errors: ["bad"], warnings: [] } } }], [g("guest-1")])).toHaveLength(1);
  });
});

describe("buildLobbyMessage", () => {
  const configs = [cfg("a", { kind: "human" }), open("b", { remoteSlot: "guest-1", status: "error", deck: { validation: { legal: false, errors: ["Unknown card: X."], warnings: [] } }, commander: "Atraxa" }), open("c"), cfg("d")];
  const build = (slot: string) => buildLobbyMessage({ configs, guests: [g("guest-1"), g("guest-2")], slot, hostName: "H", hostDecks: [{ id: "i", label: "L", commander: "C" }], rev: 3 });
  it("shows kinds, and deck errors only to the owner", () => {
    const mine = build("guest-1");
    expect(mine.seats.map((s) => s.kind)).toEqual(["host", "friend", "open", "agent"]);
    expect(mine.yourSeatId).toBe("b");
    expect(mine.seats[1]).toMatchObject({ you: true, takenBy: "Name guest-1", deck: { status: "error", errors: ["Unknown card: X."] } });
    const other = build("guest-2");
    expect(other.yourSeatId).toBeUndefined();
    expect(other.seats[1].deck).toMatchObject({ status: "error", errors: [], commander: "Atraxa" });
    expect(isLobbyMessage(JSON.parse(JSON.stringify(mine)))).toBe(true);
    expect(lobbyFingerprint(mine)).toBe(lobbyFingerprint({ ...mine, rev: 99 }));
  });
});

describe("host decks with art, and guest deck choice", () => {
  const lib = [{ id: "decks/a.txt", label: "A", commander: "Atraxa", deckList: "Commander: Atraxa\n1 Sol Ring" }, { id: "decks/b.txt", label: "B", commander: "Meren", deckList: "Commander: Meren" }];
  it("parseHostDecks keeps http art, drops bad entries and clamps", () => {
    const parsed = parseHostDecks([{ id: "x", label: "L", commander: "C", art: "https://img.example/c.jpg" }, { id: "y", label: "L", commander: "C", art: "javascript:alert(1)" }, { id: "", label: "z" }, null, { id: "w", label: "W".repeat(500), commander: "c".repeat(500) }]);
    expect(parsed.map((d) => d.id)).toEqual(["x", "y", "w"]);
    expect(parsed[0].art).toBe("https://img.example/c.jpg");
    expect(parsed[1].art).toBeUndefined();
    expect(parsed[2].label.length).toBeLessThanOrEqual(180);
    expect(parsed[2].commander.length).toBe(120);
    expect(parseHostDecks("nope")).toEqual([]);
    expect(parseHostDecks(Array.from({ length: 400 }, (_, i) => ({ id: `d${i}`, label: "l", commander: "c" }))).length).toBe(300);
  });
  it("buildLobbyMessage carries art and each seat's saved deck id", () => {
    const configs = [cfg("a", { kind: "human" }), open("b", { remoteSlot: "guest-1" })];
    const msg = buildLobbyMessage({ configs, guests: [g("guest-1")], slot: "guest-1", hostName: "H", hostDecks: [{ id: "decks/a.txt", label: "A", commander: "Atraxa", art: "https://img.example/a.jpg" }], savedIds: { b: "decks/a.txt" }, rev: 1 });
    expect(msg.hostDecks[0].art).toBe("https://img.example/a.jpg");
    expect(msg.seats[1].savedDeckId).toBe("decks/a.txt");
    expect(msg.seats[0].savedDeckId).toBeUndefined();
    expect(isLobbyMessage(JSON.parse(JSON.stringify(msg)))).toBe(true);
  });
  it("a guest's set_deck only ever targets the guest's own seat (guest A cannot change guest B's seat)", () => {
    const configs = [cfg("a", { kind: "human" }), open("b", { remoteSlot: "guest-1" }), open("c", { remoteSlot: "guest-2" })];
    const a = planSetDeck(configs, "guest-1", { source: "saved", id: "decks/b.txt" }, lib);
    expect(a).toMatchObject({ ok: true, seatId: "b", name: "B" });
    const b = planSetDeck(configs, "guest-2", { source: "saved", id: "decks/b.txt" }, lib);
    expect(b).toMatchObject({ ok: true, seatId: "c" });
    // the intent has no seat field: extra fields are ignored/stripped, so a forged seatId cannot redirect it
    const forged = parseLobbyIntent("lobby_set_deck", [{ source: "saved", id: "decks/b.txt", seatId: "c" }]);
    expect(forged.ok && forged.intent.type === "set_deck" && forged.intent.deck).toEqual({ source: "saved", id: "decks/b.txt" });
    expect(planSetDeck(configs, "guest-1", { source: "saved", id: "decks/b.txt" }, lib)).toMatchObject({ seatId: "b" });
  });
  it("a guest without a seat, or asking for a missing deck, is refused", () => {
    const configs = [cfg("a", { kind: "human" }), open("b")];
    expect(planSetDeck(configs, "guest-1", { source: "saved", id: "decks/a.txt" }, lib)).toMatchObject({ ok: false });
    expect(planSetDeck([open("b", { remoteSlot: "guest-1" })], "guest-1", { source: "saved", id: "nope" }, lib)).toMatchObject({ ok: false });
  });
});

describe("my decks", () => {
  it("parses defensively and replaces by name", () => {
    expect(parseMyDecks("not json")).toEqual([]);
    expect(parseMyDecks('[{"name":1}]')).toEqual([]);
    const a = { name: "A", commander: "c", deckList: "l" };
    expect(rememberDeck(rememberDeck([], a), { ...a, name: "a", deckList: "l2" })).toEqual([{ name: "a", commander: "c", deckList: "l2" }]);
  });
});

describe("deck view in the lobby message (read-only deck window for friends)", () => {
  const built = {
    validation: { legal: true, errors: [], warnings: [] },
    commander: "Meren",
    cards: [
      { name: "Meren", count: 1, role: "commander", card: { name: "Meren", typeLine: "Legendary Creature", imageUris: { normal: "https://img.example/meren.jpg" } } },
      { name: "Forest", count: 30, card: { typeLine: "Basic Land", imageUris: { normal: "javascript:alert(1)" } } }
    ]
  } as unknown as LobbyConfig["deck"];
  const configs = [cfg("a", { kind: "human", deck: built, status: "ready", commander: "Meren" }), cfg("b", { deck: built, status: "ready", commander: "Meren", deckList: "x" }), open("c"), cfg("d", { kind: "agent" })];
  const message = buildLobbyMessage({ configs, guests: [g("guest-1")], slot: "guest-1", hostName: "H", hostDecks: [], deckNames: { b: "Meren deck" }, rev: 1 });

  it("gives every built seat a deck view with commander art; unbuilt and open seats have none", () => {
    expect(message.seats[0].deckView).toMatchObject({ commander: "Meren", commanderCard: { art: "https://img.example/meren.jpg" } });
    expect(message.seats[1].deckView?.label).toBe("Meren deck");
    expect(message.seats[0].deckView?.cards.map((c) => [c.name, c.count])).toEqual([["Forest", 30]]);
    expect(message.seats[2].deckView).toBeUndefined();
    expect(message.seats[3].deckView).toBeUndefined();
    expect(isLobbyMessage(JSON.parse(JSON.stringify(message)))).toBe(true);
  });
  it("drops non-http art URLs", () => {
    expect(message.seats[0].deckView?.cards[0].art).toBeUndefined();
  });
  it("parseDeckView validates untrusted input", () => {
    expect(parseDeckView(null)).toBeUndefined();
    expect(parseDeckView({ commander: 5, cards: [] })).toBeUndefined();
    expect(parseDeckView({ commander: "X" })).toBeUndefined();
    const v = parseDeckView({ commander: "X", cards: [{ name: "A", count: 2, art: "https://a/b.jpg" }, { name: "", count: 1 }, { name: "B", count: 0 }, { name: "C", count: 1.5 }, "junk", { name: "D", count: 1, art: "ftp://x" }] });
    expect(v?.cards).toEqual([{ name: "A", count: 2, art: "https://a/b.jpg" }, { name: "D", count: 1 }]);
    const big = parseDeckView({ commander: "X", cards: Array.from({ length: 1000 }, (_, i) => ({ name: `C${i}`, count: 1 })) });
    expect(big?.cards).toHaveLength(LOBBY_MAX_VIEW_CARDS);
  });
});

describe("lobby host build id", () => {
  const input = { configs: [cfg("a", { kind: "human" })], guests: [], slot: "guest-1", hostName: "H", hostDecks: [], rev: 1 };
  it("carries the host build, clamped", () => {
    expect(buildLobbyMessage({ ...input, hostBuild: "def456" }).hostBuild).toBe("def456");
    expect(buildLobbyMessage({ ...input, hostBuild: "x".repeat(99) }).hostBuild?.length).toBe(40);
    expect(typeof buildLobbyMessage(input).hostBuild).toBe("string"); // defaults to this page's own id
    expect(isLobbyMessage(buildLobbyMessage(input))).toBe(true);
  });
});
