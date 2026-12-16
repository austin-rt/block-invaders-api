import { TOP_N } from './rules';

export interface ScoreEntry {
  initials: string;
  score: number;
}

export interface Board {
  scores: ScoreEntry[];
  rank: number | null;
}

interface Row extends ScoreEntry {
  id: number;
}

const TOP_SQL = `SELECT id, initials, score FROM scores ORDER BY score DESC, id ASC LIMIT ${TOP_N}`;

const entries = (rows: Row[]): ScoreEntry[] => rows.map(({ initials, score }) => ({ initials, score }));

export const getTop = async (db: D1Database): Promise<ScoreEntry[]> => {
  const { results } = await db.prepare(TOP_SQL).all<Row>();
  return entries(results);
};

// One transaction: add the score only if it beats the board, then drop whatever fell below the top N.
// A tie with the lowest score does not displace an earlier entry.
export const addScore = async (db: D1Database, initials: string, score: number): Promise<Board> => {
  const [inserted, , top] = await db.batch<Row>([
    db
      .prepare(
        `INSERT INTO scores (initials, score)
         SELECT ?1, ?2
         WHERE (SELECT COUNT(*) FROM scores) < ${TOP_N} OR ?2 > (SELECT MIN(score) FROM scores)
         RETURNING id`
      )
      .bind(initials, score),
    db.prepare(`DELETE FROM scores WHERE id NOT IN (SELECT id FROM scores ORDER BY score DESC, id ASC LIMIT ${TOP_N})`),
    db.prepare(TOP_SQL),
  ]);

  const newId = (inserted.results[0] as unknown as { id: number } | undefined)?.id;
  const index = newId === undefined ? -1 : top.results.findIndex(row => row.id === newId);
  return { scores: entries(top.results), rank: index === -1 ? null : index + 1 };
};
