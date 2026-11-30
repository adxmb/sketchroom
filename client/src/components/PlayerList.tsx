import { PLAYER_COLOURS, type RoomView } from "../../../server/src/protocol";

export function PlayerList({
    room,
    myId,
}: {
    room: RoomView;
    myId: string | null;
}) {
    const drawerId = room.game?.drawerId;
    const drawingTeam = room.game?.drawingTeam;
    return (
        <ul className="players">
            {room.players.map((p) => (
                <li key={p.id}>
                    <span
                        className="avatar"
                        aria-hidden="true"
                        style={
                            room.mode !== "compete"
                                ? {
                                      background:
                                          PLAYER_COLOURS[p.colour] ??
                                          PLAYER_COLOURS[0],
                                  }
                                : undefined
                        }
                    >
                        {p.name.slice(0, 1).toUpperCase()}
                    </span>
                    <span className="player-name">{p.name}</span>
                    {p.id === myId && <span className="badge">You</span>}
                    {room.mode === "teams" && p.team && (
                        <span className={`badge team-${p.team}`}>
                            Team {p.team}
                        </span>
                    )}
                    {(p.id === drawerId ||
                        (!!drawingTeam && p.team === drawingTeam)) && (
                        <span className="badge draw">Drawing</span>
                    )}
                    {!p.connected && (
                        <span className="badge quiet">Offline</span>
                    )}
                    {p.guessed && <span className="badge good">Found it</span>}
                    {p.isHost && <span className="badge host">Host</span>}
                    {p.isGuest && <span className="badge quiet">Guest</span>}
                    {/* In a teams game the score belongs to the team, and the score bar shows it */}
                    {room.game && room.mode !== "teams" && (
                        <span className="points">{p.score}</span>
                    )}
                </li>
            ))}
        </ul>
    );
}
