import {
    TEAMS,
    type GameView,
    type OwnedStroke,
    type RoomView,
    type StrokeChunk,
} from "../../../server/src/protocol";
import { secondsLeft, useCountdown } from "../countdown";
import type { ChatEntry } from "../roomState";
import { TEAM_NAMES, canDrawInTeams } from "../teams";
import { ChatBox } from "./ChatBox";
import { PlayerList } from "./PlayerList";
import { SharedBoard } from "./SharedBoard";

export interface TeamBoardActions {
    strokes: OwnedStroke[];
    cursors: Record<string, { x: number; y: number }>;
    onLocal: (chunk: StrokeChunk) => void;
    onSend: (chunk: StrokeChunk) => void;
    onCursor: (x: number, y: number) => void;
    onUndo: () => void;
    onClear: () => void;
}

/** A turn of a teams game. One team draws on the shared board. The other team watches and guesses */
export function TeamGameScreen({
    room,
    game,
    myId,
    board,
    chat,
    onChat,
}: {
    room: RoomView;
    game: GameView;
    myId: string | null;
    board: TeamBoardActions;
    chat: ChatEntry[];
    onChat: (text: string) => void;
}) {
    // `room` is a new object for each message from the server, so it restarts the count
    const ms = useCountdown(game.msLeft, room);
    const reveal = game.phase === "reveal";
    const iDraw = canDrawInTeams(room, myId);
    const drawing = game.drawingTeam;
    const placeholder = reveal
        ? "Say something"
        : iDraw
          ? "Talk to your team. The other team cannot read this"
          : "Type your guess";

    return (
        <>
            <section className="card">
                <div className="row">
                    <p className="eyebrow">
                        Turn {game.turn} of {game.totalTurns}
                    </p>
                    <p
                        className="timer"
                        aria-label={`${secondsLeft(ms)} seconds left`}
                    >
                        {secondsLeft(ms)}s
                    </p>
                </div>

                <div className="team-scores" aria-label="Team scores">
                    {TEAMS.map((team) => (
                        <div
                            key={team}
                            className={`team-score team-${team}${drawing === team ? " drawing" : ""}`}
                        >
                            <span>{TEAM_NAMES[team]}</span>
                            <strong>{room.teamScores?.[team] ?? 0}</strong>
                            {drawing === team && (
                                <span className="badge draw">Drawing</span>
                            )}
                        </div>
                    ))}
                </div>

                {reveal ? (
                    <>
                        <p className="muted">The word was</p>
                        <p className="word">{game.word}</p>
                    </>
                ) : iDraw ? (
                    <>
                        <p className="muted">Your team draws this word</p>
                        <p className="word">{game.word}</p>
                    </>
                ) : (
                    <>
                        <p className="muted">
                            {drawing ? TEAM_NAMES[drawing] : "A team"} is
                            drawing. Guess the word
                        </p>
                        <p
                            className="word hint"
                            aria-label={`${game.hint.replace(/ /g, "").length} letters`}
                        >
                            {game.hint}
                        </p>
                    </>
                )}
            </section>

            <section className="card board">
                <SharedBoard
                    fileName={`sketchroom-${room.code}`}
                    myId={myId}
                    players={room.players}
                    strokes={board.strokes}
                    cursors={board.cursors}
                    readOnly={!iDraw}
                    onLocal={board.onLocal}
                    onSend={board.onSend}
                    onCursor={board.onCursor}
                    onUndo={board.onUndo}
                    onClear={board.onClear}
                />
            </section>

            <section className="card">
                <ChatBox
                    messages={chat}
                    placeholder={placeholder}
                    onSend={onChat}
                />
            </section>

            <section className="card">
                <h2>
                    Players{" "}
                    <span className="muted">({room.players.length})</span>
                </h2>
                <PlayerList room={room} myId={myId} />
            </section>
        </>
    );
}
