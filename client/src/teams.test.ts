import { describe, expect, it } from "vitest";
import type { GameView, PlayerView, RoomView } from "../../server/src/protocol";
import { canDrawInTeams, canStartTeams, myTeam, teamPlayers } from "./teams";

const player = (id: string, team?: "A" | "B"): PlayerView => ({
    id,
    name: id,
    isGuest: true,
    isHost: false,
    score: 0,
    guessed: false,
    connected: true,
    colour: 0,
    ...(team ? { team } : {}),
});

const game = (extra: Partial<GameView> = {}): GameView => ({
    phase: "drawing",
    turn: 1,
    totalTurns: 4,
    drawerId: null,
    drawingTeam: "A",
    hint: "_____",
    word: null,
    msLeft: 1000,
    ...extra,
});

const room = (players: PlayerView[], g: GameView | null = null): RoomView => ({
    code: "ABCDE",
    mode: "teams",
    players,
    game: g,
    results: null,
});

describe("teams helpers", () => {
    const players = [
        player("ann", "A"),
        player("bob", "B"),
        player("cat", "A"),
    ];

    it("lists the players of a team in the order of the room", () => {
        expect(teamPlayers(room(players), "A").map((p) => p.id)).toEqual([
            "ann",
            "cat",
        ]);
        expect(teamPlayers(room(players), "B").map((p) => p.id)).toEqual([
            "bob",
        ]);
    });

    it("can start only when each team has a player", () => {
        expect(canStartTeams(room(players))).toBe(true);
        expect(
            canStartTeams(room([player("ann", "A"), player("cat", "A")])),
        ).toBe(false);
        expect(canStartTeams(room([player("bob", "B")]))).toBe(false);
        expect(canStartTeams(room([]))).toBe(false);
        expect(canStartTeams(room([player("ann")]))).toBe(false);
    });

    it("finds the team of a player", () => {
        expect(myTeam(room(players), "bob")).toBe("B");
        expect(myTeam(room(players), "nobody")).toBeUndefined();
        expect(myTeam(room(players), null)).toBeUndefined();
    });

    it("lets only the drawing team draw, and only in the time to draw", () => {
        expect(canDrawInTeams(room(players, game()), "ann")).toBe(true);
        expect(canDrawInTeams(room(players, game()), "cat")).toBe(true);
        expect(canDrawInTeams(room(players, game()), "bob")).toBe(false);
        expect(
            canDrawInTeams(room(players, game({ phase: "reveal" })), "ann"),
        ).toBe(false);
        expect(
            canDrawInTeams(room(players, game({ drawingTeam: "B" })), "ann"),
        ).toBe(false);
        expect(
            canDrawInTeams(room(players, game({ drawingTeam: "B" })), "bob"),
        ).toBe(true);
    });

    it("does not let anyone draw without a game, or without a team", () => {
        expect(canDrawInTeams(room(players), "ann")).toBe(false);
        expect(canDrawInTeams(room(players, game()), null)).toBe(false);
        expect(canDrawInTeams(room(players, game()), "nobody")).toBe(false);
        expect(canDrawInTeams(room([player("ann")], game()), "ann")).toBe(
            false,
        );
    });
});
