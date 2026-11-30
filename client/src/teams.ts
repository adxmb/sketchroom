import {
    TEAMS,
    type PlayerView,
    type RoomView,
    type Team,
} from "../../server/src/protocol";

export const TEAM_NAMES: Record<Team, string> = { A: "Team A", B: "Team B" };

/** The players of one team, in the order of the room */
export function teamPlayers(room: RoomView, team: Team): PlayerView[] {
    return room.players.filter((p) => p.team === team);
}

/** True if each team has at least one player. The host can start only then */
export function canStartTeams(room: RoomView): boolean {
    return TEAMS.every((team) => teamPlayers(room, team).length > 0);
}

/** The team of this player. undefined for a player with no team, or an unknown id */
export function myTeam(room: RoomView, myId: string | null): Team | undefined {
    return room.players.find((p) => p.id === myId)?.team;
}

/** True if this player is in the team that draws, and the time to draw runs */
export function canDrawInTeams(room: RoomView, myId: string | null): boolean {
    const game = room.game;
    return (
        !!game &&
        game.phase === "drawing" &&
        !!game.drawingTeam &&
        myTeam(room, myId) === game.drawingTeam
    );
}
