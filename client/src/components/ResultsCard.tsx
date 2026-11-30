import type { ResultsView } from "../../../server/src/protocol";

/** The final scores of the last game */
export function ResultsCard({ results }: { results: ResultsView }) {
    if (results.teams) {
        const draw = results.teams.every((t) => t.rank === 1);
        return (
            <section className="card">
                <h2>{draw ? "It is a draw!" : "Final scores"}</h2>
                <ol className="results">
                    {results.teams.map((t) => (
                        <li
                            key={t.team}
                            className={
                                t.rank === 1 && !draw ? "winner" : undefined
                            }
                        >
                            <span className="rank">{t.rank}</span>
                            <span className="player-name">
                                Team {t.team}{" "}
                                <span className="muted">
                                    ({t.players.join(", ")})
                                </span>
                            </span>
                            <span className="points">{t.score}</span>
                        </li>
                    ))}
                </ol>
            </section>
        );
    }
    return (
        <section className="card">
            <h2>Final scores</h2>
            <ol className="results">
                {results.players.map((p) => (
                    <li
                        key={p.name}
                        className={p.rank === 1 ? "winner" : undefined}
                    >
                        <span className="rank">{p.rank}</span>
                        <span className="player-name">{p.name}</span>
                        {p.isGuest && (
                            <span className="badge quiet">Guest</span>
                        )}
                        <span className="points">{p.score}</span>
                    </li>
                ))}
            </ol>
        </section>
    );
}
