import {
    PLAYER_COLOURS,
    TEAMS,
    type RoomView,
    type Team,
} from "../../../server/src/protocol";
import type { ChatEntry } from "../roomState";
import { TEAM_NAMES, canStartTeams, myTeam, teamPlayers } from "../teams";
import { ChatBox } from "./ChatBox";
import { ResultsCard } from "./ResultsCard";

interface Props {
    room: RoomView;
    myId: string | null;
    chat: ChatEntry[];
    onChat: (text: string) => void;
    onPick: (team: Team) => void;
    onShuffle: () => void;
    onStart: () => void;
}

/** The lobby of a teams room: pick a team, or let the host shuffle. The host starts the game */
export function TeamLobby({
    room,
    myId,
    chat,
    onChat,
    onPick,
    onShuffle,
    onStart,
}: Props) {
    const mine = myTeam(room, myId);
    const isHost = !!room.players.find((p) => p.id === myId)?.isHost;
    const ready = canStartTeams(room);

    return (
        <>
            {room.results && <ResultsCard results={room.results} />}

            <section className="card">
                <h2>Teams</h2>
                <div className="teams">
                    {TEAMS.map((team) => {
                        const members = teamPlayers(room, team);
                        return (
                            <div
                                key={team}
                                className={`team team-${team}${mine === team ? " mine" : ""}`}
                            >
                                <h3>
                                    {TEAM_NAMES[team]}{" "}
                                    <span className="muted">
                                        ({members.length})
                                    </span>
                                </h3>
                                <ul className="players">
                                    {members.length === 0 && (
                                        <li className="muted">
                                            No players yet
                                        </li>
                                    )}
                                    {members.map((p) => (
                                        <li key={p.id}>
                                            <span
                                                className="avatar"
                                                aria-hidden="true"
                                                style={{
                                                    background:
                                                        PLAYER_COLOURS[
                                                            p.colour
                                                        ] ?? PLAYER_COLOURS[0],
                                                }}
                                            >
                                                {p.name
                                                    .slice(0, 1)
                                                    .toUpperCase()}
                                            </span>
                                            <span className="player-name">
                                                {p.name}
                                            </span>
                                            {p.id === myId && (
                                                <span className="badge">
                                                    You
                                                </span>
                                            )}
                                            {!p.connected && (
                                                <span className="badge quiet">
                                                    Offline
                                                </span>
                                            )}
                                            {p.isHost && (
                                                <span className="badge host">
                                                    Host
                                                </span>
                                            )}
                                        </li>
                                    ))}
                                </ul>
                                <button
                                    type="button"
                                    className="btn small"
                                    disabled={mine === team}
                                    onClick={() => onPick(team)}
                                >
                                    {mine === team
                                        ? "Your team"
                                        : `Join ${TEAM_NAMES[team]}`}
                                </button>
                            </div>
                        );
                    })}
                </div>
                {isHost && (
                    <button
                        type="button"
                        className="btn small shuffle"
                        onClick={onShuffle}
                    >
                        Shuffle teams
                    </button>
                )}
            </section>

            <section className="card">
                <button
                    className="btn primary"
                    disabled={!isHost || !ready}
                    onClick={onStart}
                >
                    Start game
                </button>
                <p className="muted small-note">
                    {!isHost
                        ? "Waiting for the host to start the game."
                        : !ready
                          ? "Each team needs at least 1 player. Share the room code."
                          : room.results
                            ? "Start again when you are ready."
                            : "One team draws a word together. The other team guesses it."}
                </p>
            </section>

            <section className="card">
                <ChatBox
                    messages={chat}
                    placeholder="Say something"
                    onSend={onChat}
                />
            </section>
        </>
    );
}
