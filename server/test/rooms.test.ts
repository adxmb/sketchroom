import { describe, expect, it } from "vitest";
import { RoomManager } from "../src/game/rooms.js";

function setup(opts = {}) {
    const manager = new RoomManager({ makeCode: counterCodes(), ...opts });
    const created = manager.createRoom("compete");
    if (!created.ok) throw new Error("no room");
    return { manager, code: created.code };
}

function counterCodes() {
    let n = 0;
    return () => `ROOM${(n++ % 9) + 1}`;
}

describe("RoomManager", () => {
    it("makes codes from the safe alphabet", () => {
        const manager = new RoomManager();
        for (let i = 0; i < 50; i++) {
            const r = manager.createRoom("compete");
            expect(r.ok && /^[A-HJ-NP-Z2-9]{5}$/.test(r.code)).toBe(true);
        }
    });

    it("makes the first player the host", () => {
        const { manager, code } = setup();
        const a = manager.join(code, { name: "ann", userId: null });
        const b = manager.join(code, { name: "bob", userId: 7 });
        expect(a.ok && b.ok).toBe(true);
        if (!b.ok) return;
        expect(
            b.room.players.map((p) => [p.name, p.isHost, p.isGuest]),
        ).toEqual([
            ["ann", true, true],
            ["bob", false, false],
        ]);
    });

    it("rejects a name in use, with any letter case", () => {
        const { manager, code } = setup();
        manager.join(code, { name: "Ann", userId: null });
        expect(manager.join(code, { name: "aNN", userId: null })).toEqual({
            ok: false,
            error: "name_taken",
        });
    });

    it("frees a name when the player leaves", () => {
        const { manager, code } = setup();
        const a = manager.join(code, { name: "ann", userId: null });
        manager.join(code, { name: "bob", userId: null });
        if (!a.ok) throw new Error();
        manager.leave(code, a.player.id);
        expect(manager.join(code, { name: "ANN", userId: null }).ok).toBe(true);
    });

    it("rejects an unknown room", () => {
        const { manager } = setup();
        expect(manager.join("ZZZZZ", { name: "ann", userId: null })).toEqual({
            ok: false,
            error: "room_not_found",
        });
    });

    it("rejects a player when the room is full", () => {
        const { manager, code } = setup({ maxPlayers: 2 });
        manager.join(code, { name: "ann", userId: null });
        manager.join(code, { name: "bob", userId: null });
        expect(manager.join(code, { name: "cat", userId: null })).toEqual({
            ok: false,
            error: "room_full",
        });
    });

    it("gives the host role to the next player when the host leaves", () => {
        const { manager, code } = setup();
        const a = manager.join(code, { name: "ann", userId: null });
        manager.join(code, { name: "bob", userId: null });
        manager.join(code, { name: "cat", userId: null });
        if (!a.ok) throw new Error();
        const view = manager.leave(code, a.player.id)!;
        expect(view.players.map((p) => [p.name, p.isHost])).toEqual([
            ["bob", true],
            ["cat", false],
        ]);
    });

    it("keeps an empty room for a short time so a player can rejoin", () => {
        let now = 1_000;
        const manager = new RoomManager({
            now: () => now,
            emptyTtlMs: 60_000,
            makeCode: counterCodes(),
        });
        const created = manager.createRoom("compete");
        if (!created.ok) throw new Error();
        const a = manager.join(created.code, { name: "ann", userId: null });
        if (!a.ok) throw new Error();

        expect(manager.leave(created.code, a.player.id)?.players).toEqual([]);
        now += 59_000;
        expect(manager.sweep()).toBe(0);
        const again = manager.join(created.code, { name: "ann", userId: null });
        expect(again.ok && again.room.players[0]?.isHost).toBe(true);

        // Empty again. This time nobody returns
        if (!again.ok) throw new Error();
        manager.leave(created.code, again.player.id);
        now += 61_000;
        expect(manager.sweep()).toBe(1);
        expect(manager.view(created.code)).toBeNull();
        expect(manager.size).toBe(0);
    });

    it("ignores a second leave from the same player", () => {
        const { manager, code } = setup();
        const a = manager.join(code, { name: "ann", userId: null });
        manager.join(code, { name: "bob", userId: null });
        if (!a.ok) throw new Error();
        manager.leave(code, a.player.id);
        expect(manager.leave(code, a.player.id)?.players).toHaveLength(1);
    });

    it("removes a room that nobody joined after the time limit", () => {
        let now = 1_000;
        const manager = new RoomManager({
            now: () => now,
            unusedTtlMs: 600_000,
        });
        const unused = manager.createRoom("compete");
        const used = manager.createRoom("compete");
        if (!unused.ok || !used.ok) throw new Error();
        manager.join(used.code, { name: "ann", userId: null });
        now += 599_000;
        expect(manager.sweep()).toBe(0);
        now += 2_000;
        expect(manager.sweep()).toBe(1);
        expect(manager.view(unused.code)).toBeNull();
        expect(manager.view(used.code)).not.toBeNull();
    });

    it("limits the number of rooms", () => {
        const manager = new RoomManager({
            maxRooms: 2,
            makeCode: counterCodes(),
        });
        expect(manager.createRoom("compete").ok).toBe(true);
        expect(manager.createRoom("collab").ok).toBe(true);
        expect(manager.createRoom("compete")).toEqual({
            ok: false,
            error: "too_many_rooms",
        });
    });
});

describe("games", () => {
    const WORDS = ["apple", "ice cream", "robot", "tiger"];

    /** A room with the given players. `now` is a clock that the test controls */
    function gameSetup(
        names: string[],
        opts: { rounds?: number; minPlayers?: number } = {},
    ) {
        const clock = { now: 1_000 };
        const manager = new RoomManager({
            now: () => clock.now,
            makeCode: counterCodes(),
            drawMs: 60_000,
            revealMs: 5_000,
            rounds: 1,
            ...opts,
        });
        const created = manager.createRoom("compete");
        if (!created.ok) throw new Error();
        const ids = names.map((name) => {
            const r = manager.join(created.code, { name, userId: null });
            if (!r.ok) throw new Error();
            return r.player.id;
        });
        return { manager, code: created.code, ids, clock };
    }

    it("lets only the host start, and only with enough players", () => {
        const { manager, code, ids } = gameSetup(["ann", "bob"]);
        expect(manager.startGame(code, ids[1]!, WORDS)).toEqual({
            ok: false,
            error: "not_host",
        });
        expect(manager.startGame("ZZZZZ", ids[0]!, WORDS)).toEqual({
            ok: false,
            error: "room_not_found",
        });
        expect(manager.startGame(code, ids[0]!, WORDS)).toEqual({ ok: true });
        expect(manager.startGame(code, ids[0]!, WORDS)).toEqual({
            ok: false,
            error: "game_running",
        });

        const alone = gameSetup(["ann"]);
        expect(
            alone.manager.startGame(alone.code, alone.ids[0]!, WORDS),
        ).toEqual({
            ok: false,
            error: "not_enough_players",
        });
    });

    it("shows the secret word only to the drawer", () => {
        const { manager, code, ids } = gameSetup(["ann", "bob", "cat"]);
        manager.startGame(code, ids[0]!, WORDS);
        const forDrawer = manager.view(code, ids[0]!)!.game!;
        const forGuesser = manager.view(code, ids[1]!)!.game!;
        const forNobody = manager.view(code)!.game!;
        expect(forDrawer).toMatchObject({
            phase: "drawing",
            turn: 1,
            totalTurns: 3,
            drawerId: ids[0],
            word: "apple",
        });
        expect(forGuesser.word).toBeNull();
        expect(forNobody.word).toBeNull();
        expect(forGuesser.hint).toBe("_____");
        expect(JSON.stringify(forGuesser)).not.toContain("apple");
    });

    it("counts down the time that is left", () => {
        const { manager, code, ids, clock } = gameSetup(["ann", "bob"]);
        manager.startGame(code, ids[0]!, WORDS);
        expect(manager.view(code)!.game!.msLeft).toBe(60_000);
        clock.now += 20_000;
        expect(manager.view(code)!.game!.msLeft).toBe(40_000);
    });

    it("does nothing on a tick before the timer ends", () => {
        const { manager, code, ids, clock } = gameSetup(["ann", "bob"]);
        manager.startGame(code, ids[0]!, WORDS);
        clock.now += 59_999;
        expect(manager.tick()).toEqual([]);
    });

    it("goes through reveal and turns, then back to the lobby", () => {
        const { manager, code, ids, clock } = gameSetup(["ann", "bob"]);
        manager.startGame(code, ids[0]!, WORDS);

        clock.now += 60_000;
        expect(manager.tick()).toEqual([code]);
        // Reveal: everyone can see the word
        expect(manager.view(code, ids[1]!)!.game).toMatchObject({
            phase: "reveal",
            word: "apple",
            msLeft: 5_000,
        });

        clock.now += 5_000;
        expect(manager.tick()).toEqual([code]);
        expect(manager.view(code, ids[1]!)!.game).toMatchObject({
            phase: "drawing",
            turn: 2,
            drawerId: ids[1],
            word: "ice cream",
            hint: "___ _____",
        });
        expect(manager.view(code, ids[0]!)!.game!.word).toBeNull();

        clock.now += 60_000;
        manager.tick();
        clock.now += 5_000;
        manager.tick();
        expect(manager.view(code)!.game).toBeNull();
        // The host can start again
        expect(manager.startGame(code, ids[0]!, WORDS)).toEqual({ ok: true });
    });

    it("uses the rounds setting", () => {
        const { manager, code, ids } = gameSetup(["ann", "bob"], { rounds: 2 });
        manager.startGame(code, ids[0]!, WORDS);
        expect(manager.view(code)!.game!.totalTurns).toBe(4);
    });

    it("has no more turns than words", () => {
        const { manager, code, ids } = gameSetup(["ann", "bob", "cat"], {
            rounds: 2,
        });
        manager.startGame(code, ids[0]!, ["apple", "robot"]);
        expect(manager.view(code)!.game!.totalTurns).toBe(2);
    });

    it("ends the turn at once when the drawer leaves", () => {
        const { manager, code, ids, clock } = gameSetup(["ann", "bob", "cat"]);
        manager.startGame(code, ids[0]!, WORDS);
        manager.leave(code, ids[0]!);
        expect(manager.view(code, ids[1]!)!.game).toMatchObject({
            phase: "reveal",
            word: "apple",
            msLeft: 5_000,
        });
        clock.now += 5_000;
        manager.tick();
        expect(manager.view(code, ids[1]!)!.game).toMatchObject({
            phase: "drawing",
            drawerId: ids[1],
        });
    });

    it("does not end the turn when a guesser leaves", () => {
        const { manager, code, ids } = gameSetup(["ann", "bob", "cat"]);
        manager.startGame(code, ids[0]!, WORDS);
        manager.leave(code, ids[2]!);
        expect(manager.view(code)!.game).toMatchObject({
            phase: "drawing",
            drawerId: ids[0],
        });
    });

    it("skips the turns of a player who left", () => {
        const { manager, code, ids, clock } = gameSetup(["ann", "bob", "cat"]);
        manager.startGame(code, ids[0]!, WORDS);
        manager.leave(code, ids[1]!);
        clock.now += 60_000;
        manager.tick();
        clock.now += 5_000;
        manager.tick();
        expect(manager.view(code, ids[2]!)!.game).toMatchObject({
            drawerId: ids[2],
            turn: 3,
        });
    });

    it("stops the game when too few players are left", () => {
        const { manager, code, ids } = gameSetup(["ann", "bob"]);
        manager.startGame(code, ids[0]!, WORDS);
        manager.leave(code, ids[1]!);
        expect(manager.view(code)!.game).toBeNull();
    });
});

describe("drawing", () => {
    const dot = (id: number, extra = {}) => ({
        id,
        colour: 1,
        size: 1,
        points: [[10, 10]] as [number, number][],
        ...extra,
    });

    function drawSetup() {
        const clock = { now: 1_000 };
        const manager = new RoomManager({
            now: () => clock.now,
            makeCode: counterCodes(),
            rounds: 1,
        });
        const created = manager.createRoom("compete");
        if (!created.ok) throw new Error();
        const ids = ["ann", "bob", "cat"].map((name) => {
            const r = manager.join(created.code, { name, userId: null });
            if (!r.ok) throw new Error();
            return r.player.id;
        });
        manager.startGame(created.code, ids[0]!, ["apple", "robot", "tiger"]);
        return { manager, code: created.code, ids, clock };
    }

    it("lets the drawer add strokes", () => {
        const { manager, code, ids } = drawSetup();
        const result = manager.draw(code, ids[0]!, dot(0, { done: true }));
        expect(result.ok).toBe(true);
        expect(manager.strokes(code)).toHaveLength(1);
    });

    it("does not let a guesser draw, clear or undo", () => {
        const { manager, code, ids } = drawSetup();
        expect(manager.draw(code, ids[1]!, dot(0))).toEqual({
            ok: false,
            error: "not_drawer",
        });
        manager.draw(code, ids[0]!, dot(0, { done: true }));
        expect(manager.undoStroke(code, ids[1]!)).toBe(false);
        expect(manager.clearCanvas(code, ids[1]!)).toBe(false);
        expect(manager.strokes(code)).toHaveLength(1);
    });

    it("does not let a player draw in the lobby", () => {
        const manager = new RoomManager();
        const created = manager.createRoom("compete");
        if (!created.ok) throw new Error();
        const a = manager.join(created.code, { name: "ann", userId: null });
        if (!a.ok) throw new Error();
        expect(manager.draw(created.code, a.player.id, dot(0))).toEqual({
            ok: false,
            error: "not_drawer",
        });
        expect(manager.strokes(created.code)).toEqual([]);
    });

    it("undoes the last stroke and clears all strokes", () => {
        const { manager, code, ids } = drawSetup();
        manager.draw(code, ids[0]!, dot(0, { done: true }));
        manager.draw(code, ids[0]!, dot(1, { done: true }));
        expect(manager.undoStroke(code, ids[0]!)).toBe(true);
        expect(manager.strokes(code).map((s) => s.id)).toEqual([0]);
        expect(manager.clearCanvas(code, ids[0]!)).toBe(true);
        expect(manager.strokes(code)).toEqual([]);
    });

    it("keeps the drawing in the reveal but does not allow new strokes", () => {
        const { manager, code, ids, clock } = drawSetup();
        manager.draw(code, ids[0]!, dot(0, { done: true }));
        clock.now += 60_000;
        manager.tick();
        expect(manager.view(code)!.game!.phase).toBe("reveal");
        expect(manager.strokes(code)).toHaveLength(1);
        expect(manager.draw(code, ids[0]!, dot(1))).toEqual({
            ok: false,
            error: "not_drawer",
        });
        expect(manager.clearCanvas(code, ids[0]!)).toBe(false);
    });

    it("starts each turn with an empty drawing", () => {
        const { manager, code, ids, clock } = drawSetup();
        manager.draw(code, ids[0]!, dot(0, { done: true }));
        clock.now += 60_000;
        manager.tick();
        clock.now += 5_000;
        manager.tick();
        expect(manager.view(code)!.game!.turn).toBe(2);
        expect(manager.strokes(code)).toEqual([]);
        // The new drawer starts again at id 0
        expect(manager.draw(code, ids[1]!, dot(0)).ok).toBe(true);
    });

    it("reports when the drawing is too big", () => {
        const { manager, code, ids } = drawSetup();
        let result: ReturnType<typeof manager.draw> = {
            ok: true,
            chunk: dot(0),
        };
        for (let id = 0; id < 301 && result.ok; id++)
            result = manager.draw(code, ids[0]!, dot(id, { done: true }));
        expect(result).toEqual({ ok: false, error: "canvas_limit" });
    });
});

describe("guessing and scores", () => {
    const WORDS = ["apple", "robot", "tiger"];

    function playSetup(names: string[], opts: { rounds?: number } = {}) {
        const clock = { now: 1_000 };
        const manager = new RoomManager({
            now: () => clock.now,
            makeCode: counterCodes(),
            drawMs: 60_000,
            revealMs: 5_000,
            rounds: 1,
            ...opts,
        });
        const created = manager.createRoom("compete");
        if (!created.ok) throw new Error();
        const ids = names.map((name) => {
            const r = manager.join(created.code, { name, userId: null });
            if (!r.ok) throw new Error();
            return r.player.id;
        });
        manager.startGame(created.code, ids[0]!, WORDS);
        const scores = () =>
            Object.fromEntries(
                manager
                    .view(created.code)!
                    .players.map((p) => [p.name, p.score]),
            );
        return { manager, code: created.code, ids, clock, scores };
    }

    it("sends chat in the lobby to everyone", () => {
        const manager = new RoomManager();
        const created = manager.createRoom("compete");
        if (!created.ok) throw new Error();
        const a = manager.join(created.code, { name: "ann", userId: null });
        if (!a.ok) throw new Error();
        const out = manager.chat(created.code, a.player.id, "hello")!;
        expect(out.stateChanged).toBe(false);
        expect(out.deliveries).toEqual([
            {
                to: "all",
                message: {
                    kind: "chat",
                    playerId: a.player.id,
                    name: "ann",
                    text: "hello",
                    knowsWord: false,
                },
            },
        ]);
    });

    it("returns null for a player who is not in the room", () => {
        const { manager, code } = playSetup(["ann", "bob"]);
        expect(manager.chat(code, "nobody", "hi")).toBeNull();
        expect(manager.chat("ZZZZZ", "nobody", "hi")).toBeNull();
    });

    it("shows a wrong guess to everyone and gives no points", () => {
        const { manager, code, ids, scores } = playSetup(["ann", "bob", "cat"]);
        const out = manager.chat(code, ids[1]!, "banana")!;
        expect(out.stateChanged).toBe(false);
        expect(out.deliveries).toHaveLength(1);
        expect(out.deliveries[0]).toMatchObject({
            to: "all",
            message: { kind: "chat", text: "banana", knowsWord: false },
        });
        expect(scores()).toEqual({ ann: 0, bob: 0, cat: 0 });
    });

    it("does not send the text of a correct guess", () => {
        const { manager, code, ids } = playSetup(["ann", "bob", "cat"]);
        const out = manager.chat(code, ids[1]!, "  APPLE ")!;
        expect(out.stateChanged).toBe(true);
        expect(out.deliveries).toEqual([
            {
                to: "all",
                message: {
                    kind: "guessed",
                    playerId: ids[1],
                    name: "bob",
                    text: "",
                    knowsWord: false,
                },
            },
        ]);
        expect(JSON.stringify(out)).not.toMatch(/apple/i);
    });

    it("gives more points for a fast guess", () => {
        const { manager, code, ids, clock, scores } = playSetup([
            "ann",
            "bob",
            "cat",
        ]);
        manager.chat(code, ids[1]!, "apple");
        clock.now += 30_000;
        manager.chat(code, ids[2]!, "apple");
        expect(scores()).toEqual({ ann: 300, bob: 500, cat: 300 }); // Ann is the drawer. Her points came at the end of the turn
    });

    it("marks the players who found the word", () => {
        const { manager, code, ids } = playSetup(["ann", "bob", "cat"]);
        manager.chat(code, ids[1]!, "apple");
        const guessed = Object.fromEntries(
            manager.view(code)!.players.map((p) => [p.name, p.guessed]),
        );
        expect(guessed).toEqual({ ann: false, bob: true, cat: false });
    });

    it("keeps the chat of the drawer and of players who found the word between them", () => {
        const { manager, code, ids } = playSetup(["ann", "bob", "cat"]);
        const fromDrawer = manager.chat(code, ids[0]!, "it is red")!;
        expect(fromDrawer.deliveries).toEqual([
            {
                to: [ids[0]],
                message: expect.objectContaining({
                    kind: "chat",
                    text: "it is red",
                    knowsWord: true,
                }),
            },
        ]);
        manager.chat(code, ids[1]!, "apple");
        const fromBob = manager.chat(code, ids[1]!, "easy one")!;
        expect(fromBob.deliveries[0]!.to).toEqual([ids[0], ids[1]]);
        expect(fromBob.deliveries[0]!.message.knowsWord).toBe(true);
    });

    it("does not give points two times to the same player", () => {
        const { manager, code, ids, scores } = playSetup(["ann", "bob", "cat"]);
        manager.chat(code, ids[1]!, "apple");
        manager.chat(code, ids[1]!, "apple");
        expect(scores().bob).toBe(500);
    });

    it("tells a guesser privately when the guess is close", () => {
        const { manager, code, ids } = playSetup(["ann", "bob", "cat"]);
        const out = manager.chat(code, ids[1]!, "apples")!;
        expect(out.deliveries).toHaveLength(2);
        expect(out.deliveries[0]).toMatchObject({
            to: "all",
            message: { kind: "chat", text: "apples" },
        });
        expect(out.deliveries[1]).toMatchObject({
            to: [ids[1]],
            message: { kind: "close", text: "" },
        });
    });

    it("ends the turn when all guessers found the word, and pays the drawer", () => {
        const { manager, code, ids, scores } = playSetup(["ann", "bob", "cat"]);
        manager.chat(code, ids[1]!, "apple");
        expect(manager.view(code)!.game!.phase).toBe("drawing");
        manager.chat(code, ids[2]!, "apple");
        expect(manager.view(code)!.game!.phase).toBe("reveal");
        expect(scores()).toEqual({ ann: 300, bob: 500, cat: 500 });
        // After the turn ends, a guess is only chat
        expect(
            manager.chat(code, ids[2]!, "apple")!.deliveries[0],
        ).toMatchObject({ message: { kind: "chat", knowsWord: false } });
    });

    it("pays the drawer for the share of guessers who found the word", () => {
        const { manager, code, ids, clock, scores } = playSetup([
            "ann",
            "bob",
            "cat",
        ]);
        manager.chat(code, ids[1]!, "apple");
        clock.now += 60_000;
        manager.tick();
        expect(scores().ann).toBe(150);
    });

    it("pays the drawer nothing when nobody found the word", () => {
        const { manager, clock, scores } = playSetup(["ann", "bob"]);
        clock.now += 60_000;
        manager.tick();
        expect(scores()).toEqual({ ann: 0, bob: 0 });
    });

    it("ends the turn when the guessers who are left all found the word", () => {
        const { manager, code, ids, scores } = playSetup(["ann", "bob", "cat"]);
        manager.chat(code, ids[1]!, "apple");
        manager.leave(code, ids[2]!);
        expect(manager.view(code)!.game!.phase).toBe("reveal");
        expect(scores()).toEqual({ ann: 300, bob: 500 });
    });

    it("gives no points to the drawer who leaves, and removes the score of the player", () => {
        const { manager, code, ids } = playSetup(["ann", "bob", "cat"]);
        manager.chat(code, ids[1]!, "apple");
        manager.leave(code, ids[0]!);
        expect(manager.view(code)!.game!.phase).toBe("reveal");
        const names = manager.view(code)!.players.map((p) => p.name);
        expect(names).toEqual(["bob", "cat"]);
    });

    it("clears who found the word when the next turn starts", () => {
        const { manager, code, ids, clock } = playSetup(["ann", "bob"]);
        manager.chat(code, ids[1]!, "apple");
        clock.now += 5_000;
        manager.tick();
        const view = manager.view(code)!;
        expect(view.game!.turn).toBe(2);
        expect(view.players.every((p) => !p.guessed)).toBe(true);
    });

    it("ends the game with ranked results, and keeps them for the end screen", () => {
        const { manager, code, ids, clock } = playSetup(["ann", "bob"]);
        expect(manager.view(code)!.results).toBeNull();
        manager.chat(code, ids[1]!, "apple"); // Bob: 500. Ann gets 300 when the turn ends
        clock.now += 5_000;
        manager.tick(); // The reveal is over. Turn 2: Bob draws
        clock.now += 30_000;
        manager.chat(code, ids[0]!, "robot"); // Ann: 300. Bob gets 300
        clock.now += 5_000;
        manager.tick(); // The last reveal is over. The game ends
        const view = manager.view(code)!;
        expect(view.game).toBeNull();
        expect(view.results).toEqual({
            players: [
                { name: "bob", score: 800, rank: 1, isGuest: true },
                { name: "ann", score: 600, rank: 2, isGuest: true },
            ],
        });
        expect(view.players.map((p) => p.score)).toEqual([0, 0]);
    });

    it("gives each finished game one time, with the account ids", () => {
        const clock = { now: 1_000 };
        const manager = new RoomManager({
            now: () => clock.now,
            makeCode: counterCodes(),
            rounds: 1,
        });
        const created = manager.createRoom("compete");
        if (!created.ok) throw new Error();
        const a = manager.join(created.code, { name: "ann", userId: 7 });
        const b = manager.join(created.code, { name: "bob", userId: null });
        if (!a.ok || !b.ok) throw new Error();
        manager.startGame(created.code, a.player.id, WORDS);
        for (let i = 0; i < 4; i++) {
            clock.now += 60_000;
            manager.tick();
        }
        const finished = manager.takeFinished();
        expect(finished).toEqual([
            {
                code: created.code,
                rounds: 1,
                players: [
                    { userId: 7, name: "ann", score: 0, rank: 1 },
                    { userId: null, name: "bob", score: 0, rank: 1 },
                ],
            },
        ]);
        expect(manager.takeFinished()).toEqual([]);
    });

    it("does not count a game that stopped early", () => {
        const { manager, code, ids } = playSetup(["ann", "bob"]);
        manager.leave(code, ids[1]!);
        expect(manager.view(code)!.game).toBeNull();
        expect(manager.view(code)!.results).toBeNull();
        expect(manager.takeFinished()).toEqual([]);
    });

    it("clears the old results when a new game starts", () => {
        const { manager, code, ids, clock } = playSetup(["ann", "bob"]);
        for (let i = 0; i < 4; i++) {
            clock.now += 60_000;
            manager.tick();
        }
        expect(manager.view(code)!.results).not.toBeNull();
        manager.startGame(code, ids[0]!, WORDS);
        expect(manager.view(code)!.results).toBeNull();
    });
});

describe("reconnecting", () => {
    const WORDS = ["apple", "robot", "tiger"];

    /** Ann, Bob and Cat have an owner each, so they can come back */
    function reconSetup(names = ["ann", "bob", "cat"], owned = true) {
        const clock = { now: 1_000 };
        const manager = new RoomManager({
            now: () => clock.now,
            makeCode: counterCodes(),
            drawMs: 60_000,
            revealMs: 5_000,
            reconnectMs: 30_000,
            rounds: 1,
        });
        const created = manager.createRoom("compete");
        if (!created.ok) throw new Error();
        const ids = names.map((name) => {
            const r = manager.join(created.code, {
                name,
                userId: null,
                owner: owned ? `g:${name}` : null,
            });
            if (!r.ok) throw new Error();
            return r.player.id;
        });
        return { manager, code: created.code, ids, clock };
    }

    const connectedOf = (m: RoomManager, code: string) =>
        Object.fromEntries(
            m.view(code)!.players.map((p) => [p.name, p.connected]),
        );

    it("keeps the seat of a player who has an owner", () => {
        const { manager, code, ids } = reconSetup();
        manager.disconnect(code, ids[1]!);
        expect(connectedOf(manager, code)).toEqual({
            ann: true,
            bob: false,
            cat: true,
        });
    });

    it("removes a player without an owner at once", () => {
        const { manager, code, ids } = reconSetup(["ann", "bob"], false);
        manager.disconnect(code, ids[1]!);
        expect(manager.view(code)!.players.map((p) => p.name)).toEqual(["ann"]);
    });

    it("gives the same seat to the same owner and name", () => {
        const { manager, code, ids } = reconSetup();
        manager.disconnect(code, ids[1]!);
        const back = manager.join(code, {
            name: "BOB",
            userId: null,
            owner: "g:bob",
        });
        expect(back).toMatchObject({ ok: true, resumed: true });
        if (!back.ok) return;
        expect(back.player.id).toBe(ids[1]);
        expect(manager.view(code)!.players).toHaveLength(3);
        expect(connectedOf(manager, code).bob).toBe(true);
    });

    it("takes the seat from an old connection that is not closed yet", () => {
        const { manager, code, ids } = reconSetup();
        const back = manager.join(code, {
            name: "bob",
            userId: null,
            owner: "g:bob",
        });
        expect(back).toMatchObject({ ok: true, resumed: true });
        expect(back.ok && back.player.id).toBe(ids[1]);
        expect(manager.view(code)!.players).toHaveLength(3);
    });

    it("does not give the seat to another owner, or to a player without an owner", () => {
        const { manager, code, ids } = reconSetup();
        manager.disconnect(code, ids[1]!);
        expect(
            manager.join(code, { name: "bob", userId: null, owner: "g:other" }),
        ).toEqual({
            ok: false,
            error: "name_taken",
        });
        expect(
            manager.join(code, { name: "bob", userId: null, owner: null }),
        ).toEqual({
            ok: false,
            error: "name_taken",
        });
    });

    it("removes the player when the time to come back is over", () => {
        const { manager, code, ids, clock } = reconSetup();
        manager.disconnect(code, ids[1]!);
        clock.now += 29_000;
        expect(manager.tick()).toEqual([]);
        expect(manager.view(code)!.players).toHaveLength(3);
        clock.now += 1_000;
        expect(manager.tick()).toEqual([code]);
        expect(manager.view(code)!.players.map((p) => p.name)).toEqual([
            "ann",
            "cat",
        ]);
    });

    it("keeps the host while the host is away, and moves the host after the time ends", () => {
        const { manager, code, ids, clock } = reconSetup();
        manager.disconnect(code, ids[0]!);
        expect(manager.view(code)!.players.find((p) => p.isHost)!.name).toBe(
            "ann",
        );
        clock.now += 30_000;
        manager.tick();
        expect(manager.view(code)!.players.find((p) => p.isHost)!.name).toBe(
            "bob",
        );
    });

    it("keeps the score of a player who comes back", () => {
        const { manager, code, ids } = reconSetup();
        manager.startGame(code, ids[0]!, WORDS);
        manager.chat(code, ids[1]!, "apple");
        manager.disconnect(code, ids[1]!);
        manager.join(code, { name: "bob", userId: null, owner: "g:bob" });
        const bob = manager.view(code)!.players.find((p) => p.name === "bob")!;
        expect(bob).toMatchObject({ guessed: true, connected: true });
        expect(bob.score).toBe(500);
    });

    it("does not wait for a guesser who is away", () => {
        const { manager, code, ids } = reconSetup();
        manager.startGame(code, ids[0]!, WORDS);
        manager.disconnect(code, ids[2]!);
        expect(manager.view(code)!.game!.phase).toBe("drawing");
        manager.chat(code, ids[1]!, "apple");
        expect(manager.view(code)!.game!.phase).toBe("reveal");
    });

    it("ends the turn at once when the last guesser who is not done goes away", () => {
        const { manager, code, ids } = reconSetup();
        manager.startGame(code, ids[0]!, WORDS);
        manager.chat(code, ids[1]!, "apple");
        manager.disconnect(code, ids[2]!);
        expect(manager.view(code)!.game!.phase).toBe("reveal");
    });

    it("ends the turn without points when the drawer does not come back", () => {
        const { manager, code, ids, clock } = reconSetup();
        manager.startGame(code, ids[0]!, WORDS);
        manager.chat(code, ids[1]!, "apple");
        manager.disconnect(code, ids[0]!);
        expect(manager.view(code)!.game!.phase).toBe("drawing");
        clock.now += 30_000;
        manager.tick();
        const view = manager.view(code)!;
        expect(view.game!.phase).toBe("reveal");
        expect(view.players.map((p) => p.name)).toEqual(["bob", "cat"]);
    });

    it("stops the game when too few players are left after the time ends", () => {
        const { manager, code, ids, clock } = reconSetup(["ann", "bob"]);
        manager.startGame(code, ids[0]!, WORDS);
        manager.disconnect(code, ids[1]!);
        clock.now += 30_000;
        manager.tick();
        expect(manager.view(code)!.game).toBeNull();
        expect(manager.takeFinished()).toEqual([]);
    });

    it("keeps a room that only has players who are away, until they are removed", () => {
        const { manager, code, ids, clock } = reconSetup(["ann"]);
        manager.disconnect(code, ids[0]!);
        expect(manager.sweep()).toBe(0);
        clock.now += 30_000;
        manager.tick();
        expect(manager.view(code)!.players).toEqual([]);
    });
});

describe("shared board (collab)", () => {
    const dot = (id: number, extra = {}) => ({
        id,
        colour: 1,
        size: 1,
        points: [[10, 10]] as [number, number][],
        ...extra,
    });

    function collabSetup(names = ["ann", "bob", "cat"]) {
        const manager = new RoomManager({ makeCode: counterCodes() });
        const created = manager.createRoom("collab");
        if (!created.ok) throw new Error();
        const ids = names.map((name) => {
            const r = manager.join(created.code, { name, userId: null });
            if (!r.ok) throw new Error();
            return r.player.id;
        });
        return { manager, code: created.code, ids };
    }

    it("gives each player a different colour, and the lowest free one to a new player", () => {
        const { manager, code, ids } = collabSetup(["ann", "bob", "cat"]);
        expect(manager.view(code)!.players.map((p) => p.colour)).toEqual([
            0, 1, 2,
        ]);
        manager.leave(code, ids[1]!);
        const dan = manager.join(code, { name: "dan", userId: null });
        expect(dan.ok && dan.player.colour).toBe(1);
    });

    it("keeps the colour of a player who comes back", () => {
        const manager = new RoomManager({ makeCode: counterCodes() });
        const created = manager.createRoom("collab");
        if (!created.ok) throw new Error();
        const a = manager.join(created.code, {
            name: "ann",
            userId: null,
            owner: "g:1",
        });
        const b = manager.join(created.code, {
            name: "bob",
            userId: null,
            owner: "g:2",
        });
        if (!a.ok || !b.ok) throw new Error();
        manager.disconnect(created.code, a.player.id);
        const again = manager.join(created.code, {
            name: "ann",
            userId: null,
            owner: "g:1",
        });
        expect(again.ok && again.player.colour).toBe(0);
    });

    it("uses every colour in a room of 8", () => {
        const { manager, code } = collabSetup([
            "p1",
            "p2",
            "p3",
            "p4",
            "p5",
            "p6",
            "p7",
            "p8",
        ]);
        expect(
            new Set(manager.view(code)!.players.map((p) => p.colour)).size,
        ).toBe(8);
    });

    it("lets every player draw at the same time, in the lobby, with no game", () => {
        const { manager, code, ids } = collabSetup();
        expect(manager.boardDraw(code, ids[0]!, dot(0))).toMatchObject({
            ok: true,
        });
        expect(manager.boardDraw(code, ids[1]!, dot(0))).toMatchObject({
            ok: true,
        });
        expect(
            manager.boardDraw(
                code,
                ids[0]!,
                dot(0, { points: [[20, 20]], done: true }),
            ),
        ).toMatchObject({ ok: true });
        expect(manager.board(code)).toHaveLength(2);
        expect(
            manager.board(code).find((s) => s.owner === ids[0])!.points,
        ).toHaveLength(2);
    });

    it("undoes only the own last stroke", () => {
        const { manager, code, ids } = collabSetup();
        manager.boardDraw(code, ids[0]!, dot(0, { done: true }));
        manager.boardDraw(code, ids[1]!, dot(0, { done: true }));
        manager.boardDraw(code, ids[0]!, dot(1, { done: true }));
        expect(manager.boardUndo(code, ids[0]!)).toBe(true);
        expect(manager.board(code).map((s) => [s.owner, s.id])).toEqual([
            [ids[0], 0],
            [ids[1], 0],
        ]);
        // Cat has no strokes. Undo does nothing, and the other strokes stay
        expect(manager.boardUndo(code, ids[2]!)).toBe(true);
        expect(manager.board(code)).toHaveLength(2);
    });

    it("clears only the own strokes", () => {
        const { manager, code, ids } = collabSetup();
        manager.boardDraw(code, ids[0]!, dot(0, { done: true }));
        manager.boardDraw(code, ids[1]!, dot(0, { done: true }));
        manager.boardDraw(code, ids[0]!, dot(1, { done: true }));
        expect(manager.boardClear(code, ids[0]!)).toBe(true);
        expect(manager.board(code).map((s) => s.owner)).toEqual([ids[1]]);
    });

    it("keeps the board for the life of the room, also when the players leave and come back", () => {
        const { manager, code, ids } = collabSetup(["ann", "bob"]);
        manager.boardDraw(code, ids[0]!, dot(0, { done: true }));
        manager.leave(code, ids[0]!);
        manager.leave(code, ids[1]!);
        expect(manager.board(code)).toHaveLength(1);
        const cat = manager.join(code, { name: "cat", userId: null });
        expect(cat.ok).toBe(true);
        expect(manager.board(code)).toHaveLength(1);
    });

    it("removes the board with the room", () => {
        let now = 0;
        const manager = new RoomManager({
            now: () => now,
            emptyTtlMs: 1000,
            makeCode: counterCodes(),
        });
        const created = manager.createRoom("collab");
        if (!created.ok) throw new Error();
        const a = manager.join(created.code, { name: "ann", userId: null });
        if (!a.ok) throw new Error();
        manager.boardDraw(created.code, a.player.id, dot(0, { done: true }));
        manager.leave(created.code, a.player.id);
        now += 2000;
        manager.sweep();
        expect(manager.board(created.code)).toEqual([]);
        expect(manager.view(created.code)).toBeNull();
    });

    it("does not let a stranger draw, and does not draw in a compete room", () => {
        const { manager, code } = collabSetup();
        expect(manager.boardDraw(code, "nobody", dot(0))).toEqual({
            ok: false,
            error: "not_in_room",
        });
        expect(manager.boardUndo(code, "nobody")).toBe(false);
        expect(manager.boardClear(code, "nobody")).toBe(false);

        const created = manager.createRoom("compete");
        if (!created.ok) throw new Error();
        const a = manager.join(created.code, { name: "ann", userId: null });
        if (!a.ok) throw new Error();
        expect(manager.boardDraw(created.code, a.player.id, dot(0))).toEqual({
            ok: false,
            error: "wrong_mode",
        });
        expect(manager.boardUndo(created.code, a.player.id)).toBe(false);
        expect(manager.hasSharedBoard(created.code)).toBe(false);
        expect(manager.hasSharedBoard(code)).toBe(true);
    });

    it("does not start a game in a collab room", () => {
        const { manager, code, ids } = collabSetup(["ann", "bob"]);
        expect(manager.startGame(code, ids[0]!, ["apple", "robot"])).toEqual({
            ok: false,
            error: "wrong_mode",
        });
        expect(manager.view(code)!.game).toBeNull();
    });
});

describe("teams", () => {
    const WORDS = ["apple", "robot", "tiger"];

    /** A teams room. Ann, Bob, Cat and Dan join in this order, so Ann and Cat are in A, and Bob and Dan are in B */
    function teamSetup(
        names = ["ann", "bob", "cat", "dan"],
        opts: { rounds?: number; random?: () => number } = {},
    ) {
        const clock = { now: 1_000 };
        const manager = new RoomManager({
            now: () => clock.now,
            makeCode: counterCodes(),
            drawMs: 60_000,
            revealMs: 5_000,
            rounds: 1,
            ...opts,
        });
        const created = manager.createRoom("teams");
        if (!created.ok) throw new Error();
        const ids = names.map((name) => {
            const r = manager.join(created.code, {
                name,
                userId: null,
                owner: `g:${name}`,
            });
            if (!r.ok) throw new Error();
            return r.player.id;
        });
        const [ann, bob, cat, dan] = ids as [string, string, string, string];
        const view = (id?: string) => manager.view(created.code, id ?? null)!;
        const team = (id: string) =>
            view().players.find((p) => p.id === id)!.team;
        return {
            manager,
            code: created.code,
            clock,
            ids,
            ann,
            bob,
            cat,
            dan,
            view,
            team,
        };
    }

    /** The game runs. Team A draws first, and the word is "apple" */
    function running(names?: string[], opts?: { rounds?: number }) {
        const t = teamSetup(names, opts);
        const result = t.manager.startGame(t.code, t.ann, WORDS);
        expect(result).toEqual({ ok: true });
        return t;
    }

    describe("seats", () => {
        it("puts new players in the smaller team", () => {
            const t = teamSetup(["ann", "bob", "cat", "dan", "eve"]);
            expect(t.view().players.map((p) => p.team)).toEqual([
                "A",
                "B",
                "A",
                "B",
                "A",
            ]);
        });

        it("has no team in the other modes", () => {
            const { manager, code } = setup();
            manager.join(code, { name: "ann", userId: null });
            expect(manager.view(code)!.players[0]!.team).toBeUndefined();
        });

        it("keeps the team of a player who comes back", () => {
            const t = teamSetup();
            t.manager.pickTeam(t.code, t.bob, "A");
            t.manager.disconnect(t.code, t.bob);
            const again = t.manager.join(t.code, {
                name: "bob",
                userId: null,
                owner: "g:bob",
            });
            expect(again.ok && again.player.team).toBe("A");
        });

        it("lets a player pick a team", () => {
            const t = teamSetup();
            expect(t.manager.pickTeam(t.code, t.bob, "A")).toEqual({
                ok: true,
            });
            expect(t.team(t.bob)).toBe("A");
            expect(t.manager.pickTeam(t.code, t.bob, "A")).toEqual({
                ok: true,
            });
            expect(t.team(t.bob)).toBe("A");
        });

        it("does not let a player pick a team in another mode, in a game, or from outside", () => {
            const t = running();
            expect(t.manager.pickTeam(t.code, t.bob, "A")).toEqual({
                ok: false,
                error: "game_running",
            });
            expect(t.manager.pickTeam(t.code, "nobody", "A")).toEqual({
                ok: false,
                error: "not_in_room",
            });
            expect(t.manager.pickTeam("NOPE1", t.bob, "A")).toEqual({
                ok: false,
                error: "room_not_found",
            });
            const c = setup();
            const p = c.manager.join(c.code, { name: "ann", userId: null });
            if (!p.ok) throw new Error();
            expect(c.manager.pickTeam(c.code, p.player.id, "A")).toEqual({
                ok: false,
                error: "wrong_mode",
            });
        });
    });

    describe("shuffle", () => {
        it("puts all players in two teams of the same size", () => {
            const t = teamSetup(["ann", "bob", "cat", "dan", "eve"], {
                random: () => 0.3,
            });
            expect(t.manager.shuffleTeams(t.code, t.ann)).toEqual({ ok: true });
            const teams = t.view().players.map((p) => p.team);
            expect(teams.filter((x) => x === "A")).toHaveLength(3);
            expect(teams.filter((x) => x === "B")).toHaveLength(2);
        });

        it("can move players to other teams", () => {
            // All in A first. After the shuffle both teams have players
            const t = teamSetup(["ann", "bob", "cat", "dan"]);
            for (const id of t.ids) t.manager.pickTeam(t.code, id, "A");
            expect(t.manager.shuffleTeams(t.code, t.ann)).toEqual({ ok: true });
            expect(t.view().players.filter((p) => p.team === "B")).toHaveLength(
                2,
            );
        });

        it("is for the host only, for teams rooms only, and not in a game", () => {
            const t = teamSetup();
            expect(t.manager.shuffleTeams(t.code, t.bob)).toEqual({
                ok: false,
                error: "not_host",
            });
            expect(t.manager.shuffleTeams(t.code, "nobody")).toEqual({
                ok: false,
                error: "not_in_room",
            });
            expect(t.manager.shuffleTeams("NOPE1", t.ann)).toEqual({
                ok: false,
                error: "room_not_found",
            });
            const g = running();
            expect(g.manager.shuffleTeams(g.code, g.ann)).toEqual({
                ok: false,
                error: "game_running",
            });
            const c = setup();
            const p = c.manager.join(c.code, { name: "ann", userId: null });
            if (!p.ok) throw new Error();
            expect(c.manager.shuffleTeams(c.code, p.player.id)).toEqual({
                ok: false,
                error: "wrong_mode",
            });
        });
    });

    describe("start", () => {
        it("needs a player in each team", () => {
            const t = teamSetup(["ann", "bob"]);
            t.manager.pickTeam(t.code, t.bob, "A");
            expect(t.manager.startError(t.code, t.ann)).toBe("team_empty");
            expect(t.manager.startGame(t.code, t.ann, WORDS)).toEqual({
                ok: false,
                error: "team_empty",
            });
            expect(t.view().game).toBeNull();
        });

        it("needs a host", () => {
            const t = teamSetup();
            expect(t.manager.startError(t.code, t.bob)).toBe("not_host");
        });

        it("starts with two players, one in each team", () => {
            const t = teamSetup(["ann", "bob"]);
            expect(t.manager.startGame(t.code, t.ann, WORDS)).toEqual({
                ok: true,
            });
        });

        it("does not start two games", () => {
            const t = running();
            expect(t.manager.startError(t.code, t.ann)).toBe("game_running");
        });

        it("starts with team A, a turn for each team, and no single drawer", () => {
            const t = running();
            expect(t.view().game).toMatchObject({
                phase: "drawing",
                turn: 1,
                totalTurns: 2,
                drawerId: null,
                drawingTeam: "A",
                hint: "_____",
                msLeft: 60_000,
            });
            expect(t.view().teamScores).toEqual({ A: 0, B: 0 });
        });

        it("has more turns with more rounds, but never more than the words", () => {
            expect(
                running(undefined, { rounds: 2 }).view().game!.totalTurns,
            ).toBe(3);
        });

        it("empties the board and says so once", () => {
            const t = teamSetup();
            t.manager.startGame(t.code, t.ann, WORDS);
            expect(t.manager.takeBoardResets()).toEqual([t.code]);
            expect(t.manager.takeBoardResets()).toEqual([]);
        });
    });

    describe("the secret word", () => {
        it("is for the drawing team only", () => {
            const t = running();
            expect(t.view(t.ann).game!.word).toBe("apple");
            expect(t.view(t.cat).game!.word).toBe("apple");
            expect(t.view(t.bob).game!.word).toBeNull();
            expect(t.view(t.dan).game!.word).toBeNull();
            expect(t.view().game!.word).toBeNull();
            expect(JSON.stringify(t.view(t.bob))).not.toContain("apple");
        });

        it("is for everyone in the reveal", () => {
            const t = running();
            t.clock.now += 60_000;
            t.manager.tick();
            expect(t.view(t.bob).game).toMatchObject({
                phase: "reveal",
                word: "apple",
            });
        });

        it("changes teams in the next turn", () => {
            const t = running();
            t.clock.now += 60_000;
            t.manager.tick();
            t.clock.now += 5_000;
            t.manager.tick();
            expect(t.view(t.bob).game).toMatchObject({
                turn: 2,
                drawingTeam: "B",
                word: "robot",
            });
            expect(t.view(t.ann).game!.word).toBeNull();
        });
    });

    describe("the shared board in a game", () => {
        const dot = (id: number) => ({
            id,
            colour: 1,
            size: 1,
            points: [[10, 10]] as [number, number][],
            done: true,
        });

        it("is for the drawing team in the time to draw", () => {
            const t = running();
            expect(t.manager.boardDraw(t.code, t.ann, dot(0))).toMatchObject({
                ok: true,
            });
            expect(t.manager.boardDraw(t.code, t.cat, dot(0))).toMatchObject({
                ok: true,
            });
            expect(t.manager.board(t.code)).toHaveLength(2);
            expect(t.manager.boardDraw(t.code, t.bob, dot(0))).toEqual({
                ok: false,
                error: "not_drawer",
            });
            expect(t.manager.board(t.code)).toHaveLength(2);
        });

        it("does not let the guessing team undo or clear", () => {
            const t = running();
            t.manager.boardDraw(t.code, t.ann, dot(0));
            expect(t.manager.boardUndo(t.code, t.bob)).toBe(false);
            expect(t.manager.boardClear(t.code, t.bob)).toBe(false);
            expect(t.manager.board(t.code)).toHaveLength(1);
            expect(t.manager.boardUndo(t.code, t.ann)).toBe(true);
            expect(t.manager.board(t.code)).toHaveLength(0);
        });

        it("is closed in the lobby and in the reveal", () => {
            const t = teamSetup();
            expect(t.manager.boardDraw(t.code, t.ann, dot(0))).toEqual({
                ok: false,
                error: "not_drawer",
            });
            t.manager.startGame(t.code, t.ann, WORDS);
            t.clock.now += 60_000;
            t.manager.tick();
            expect(t.manager.boardDraw(t.code, t.ann, dot(0))).toEqual({
                ok: false,
                error: "not_drawer",
            });
        });

        it("has an empty board for each turn, and the other team draws in turn 2", () => {
            const t = running();
            t.manager.boardDraw(t.code, t.ann, dot(0));
            t.manager.takeBoardResets();
            t.clock.now += 65_000;
            t.manager.tick();
            t.clock.now += 5_000;
            t.manager.tick();
            expect(t.manager.board(t.code)).toEqual([]);
            expect(t.manager.takeBoardResets()).toEqual([t.code]);
            expect(t.manager.boardDraw(t.code, t.bob, dot(0))).toMatchObject({
                ok: true,
            });
            expect(t.manager.boardDraw(t.code, t.ann, dot(0))).toEqual({
                ok: false,
                error: "not_drawer",
            });
        });

        it("uses the old single drawing rules for no player", () => {
            const t = running();
            expect(t.manager.draw(t.code, t.ann, dot(0))).toEqual({
                ok: false,
                error: "not_drawer",
            });
            expect(t.manager.canUseBoard(t.code, t.ann)).toBe(true);
            expect(t.manager.canUseBoard(t.code, t.bob)).toBe(false);
            expect(t.manager.canUseBoard(t.code, "nobody")).toBe(false);
        });
    });

    describe("chat and guesses", () => {
        it("keeps the talk of the drawing team private", () => {
            const t = running();
            const out = t.manager.chat(t.code, t.ann, "it is apple")!;
            expect(out.stateChanged).toBe(false);
            expect(out.deliveries).toHaveLength(1);
            expect(out.deliveries[0]!.to).toEqual([t.ann, t.cat]);
            expect(out.deliveries[0]!.message).toMatchObject({
                kind: "chat",
                knowsWord: true,
            });
            expect(t.view().teamScores).toEqual({ A: 0, B: 0 });
        });

        it("sends a wrong guess to everyone", () => {
            const t = running();
            const out = t.manager.chat(t.code, t.bob, "banana")!;
            expect(out.deliveries).toEqual([
                {
                    to: "all",
                    message: {
                        kind: "chat",
                        playerId: t.bob,
                        name: "bob",
                        text: "banana",
                        knowsWord: false,
                    },
                },
            ]);
        });

        it("tells a guesser about a close guess, only that guesser", () => {
            const t = running();
            const out = t.manager.chat(t.code, t.bob, "appl")!;
            expect(out.deliveries).toHaveLength(2);
            expect(out.deliveries[1]).toMatchObject({
                to: [t.bob],
                message: { kind: "close", text: "" },
            });
        });

        it("ends the turn at the first right guess, with points for both teams", () => {
            const t = running();
            const out = t.manager.chat(t.code, t.bob, "  APPLE ")!;
            expect(out.stateChanged).toBe(true);
            expect(out.deliveries).toEqual([
                {
                    to: "all",
                    message: {
                        kind: "guessed",
                        playerId: t.bob,
                        name: "bob",
                        text: "",
                        knowsWord: false,
                    },
                },
            ]);
            // The full time was left, so the guessing team gets 500 and the drawing team gets 250
            expect(t.view().teamScores).toEqual({ A: 250, B: 500 });
            expect(t.view().game).toMatchObject({
                phase: "reveal",
                word: "apple",
            });
            expect(t.view().players.find((p) => p.id === t.bob)).toMatchObject({
                guessed: true,
                score: 500,
            });
            expect(t.view().players.find((p) => p.id === t.ann)!.score).toBe(
                250,
            );
        });

        it("gives fewer points for a slow guess", () => {
            const t = running();
            t.clock.now += 30_000;
            t.manager.chat(t.code, t.dan, "apple");
            expect(t.view().teamScores).toEqual({ A: 150, B: 300 });
        });

        it("does not count a second guess after the turn ended", () => {
            const t = running();
            t.manager.chat(t.code, t.bob, "apple");
            const out = t.manager.chat(t.code, t.dan, "apple")!;
            expect(out.deliveries[0]!.message.kind).toBe("chat");
            expect(t.view().teamScores).toEqual({ A: 250, B: 500 });
        });

        it("gives no points when the time ends", () => {
            const t = running();
            t.clock.now += 60_000;
            expect(t.manager.tick()).toEqual([t.code]);
            expect(t.view().game!.phase).toBe("reveal");
            expect(t.view().teamScores).toEqual({ A: 0, B: 0 });
        });

        it("sends all chat to everyone in the lobby and in the reveal", () => {
            const t = teamSetup();
            expect(t.manager.chat(t.code, t.ann, "hi")!.deliveries[0]!.to).toBe(
                "all",
            );
            t.manager.startGame(t.code, t.ann, WORDS);
            t.manager.chat(t.code, t.bob, "apple");
            expect(
                t.manager.chat(t.code, t.ann, "well done")!.deliveries[0],
            ).toMatchObject({
                to: "all",
                message: { knowsWord: false },
            });
        });
    });

    describe("the whole game", () => {
        it("plays two turns and ranks the teams", () => {
            const t = running();
            // Turn 1: B guesses at once. A: 250, B: 500
            t.manager.chat(t.code, t.bob, "apple");
            t.clock.now += 5_000;
            t.manager.tick();
            expect(t.view().game).toMatchObject({
                turn: 2,
                drawingTeam: "B",
                phase: "drawing",
            });
            // Turn 2: A guesses at half time. A: +300, B: +150
            t.clock.now += 30_000;
            t.manager.chat(t.code, t.cat, "robot");
            expect(t.view().teamScores).toEqual({ A: 550, B: 650 });
            t.clock.now += 5_000;
            t.manager.tick();
            const view = t.view();
            expect(view.game).toBeNull();
            expect(view.results!.teams).toEqual([
                { team: "A", score: 550, rank: 2, players: ["ann", "cat"] },
                { team: "B", score: 650, rank: 1, players: ["bob", "dan"] },
            ]);
            expect(view.results!.players).toEqual([
                { name: "bob", score: 650, rank: 1, isGuest: true },
                { name: "dan", score: 650, rank: 1, isGuest: true },
                { name: "ann", score: 550, rank: 2, isGuest: true },
                { name: "cat", score: 550, rank: 2, isGuest: true },
            ]);
            expect(view.teamScores).toBeUndefined();
        });

        it("gives both teams rank 1 for a draw", () => {
            const t = running();
            t.clock.now += 60_000;
            t.manager.tick();
            t.clock.now += 5_000;
            t.manager.tick();
            t.clock.now += 60_000;
            t.manager.tick();
            t.clock.now += 5_000;
            t.manager.tick();
            expect(
                t.view().results!.teams!.map((x) => [x.team, x.score, x.rank]),
            ).toEqual([
                ["A", 0, 1],
                ["B", 0, 1],
            ]);
        });

        it("does not save a team game for the accounts", () => {
            const t = running();
            for (let i = 0; i < 2; i++) {
                t.clock.now += 60_000;
                t.manager.tick();
                t.clock.now += 5_000;
                t.manager.tick();
            }
            expect(t.view().game).toBeNull();
            expect(t.manager.takeFinished()).toEqual([]);
        });

        it("can start a new game after the end, with empty results", () => {
            const t = running();
            for (let i = 0; i < 2; i++) {
                t.clock.now += 60_000;
                t.manager.tick();
                t.clock.now += 5_000;
                t.manager.tick();
            }
            expect(t.manager.startGame(t.code, t.ann, WORDS)).toEqual({
                ok: true,
            });
            expect(t.view().results).toBeNull();
            expect(t.view().teamScores).toEqual({ A: 0, B: 0 });
        });
    });

    describe("players who leave", () => {
        it("ends the game when a team has no players left", () => {
            const t = running(["ann", "bob", "cat"]);
            t.manager.leave(t.code, t.bob);
            expect(t.view().game).toBeNull();
            expect(t.view().results).toBeNull();
        });

        it("goes on when a team still has a player", () => {
            const t = running();
            t.manager.leave(t.code, t.cat);
            expect(t.view().game).toMatchObject({
                phase: "drawing",
                drawingTeam: "A",
            });
            expect(t.manager.canUseBoard(t.code, t.ann)).toBe(true);
        });

        it("gives a player who joins in the middle of a game the smaller team", () => {
            const t = running(["ann", "bob", "cat"]);
            const eve = t.manager.join(t.code, { name: "eve", userId: null });
            expect(eve.ok && eve.player.team).toBe("B");
            expect(eve.ok && eve.room.game!.word).toBeNull();
        });

        it("keeps the seat for a player who lost the connection", () => {
            const t = running();
            t.manager.disconnect(t.code, t.ann);
            expect(t.view().game).toMatchObject({ phase: "drawing" });
            t.clock.now += 31_000;
            t.manager.tick();
            // Ann is gone. Cat is still in team A, so the game goes on
            expect(t.view().players.map((p) => p.name)).toEqual([
                "bob",
                "cat",
                "dan",
            ]);
        });

        it("moves the host when the host leaves", () => {
            const t = teamSetup();
            t.manager.leave(t.code, t.ann);
            expect(t.manager.shuffleTeams(t.code, t.bob)).toEqual({ ok: true });
        });
    });
});
