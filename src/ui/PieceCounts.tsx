import { PIECES, PIECE_IDS, type PieceId } from '../core/pieces';

export function PieceCounts({
  counts,
  onChange,
}: {
  counts: Record<PieceId, number>;
  onChange: (c: Record<PieceId, number>) => void;
}) {
  return (
    <div className="counts">
      {PIECE_IDS.map((id) => (
        <label key={id} className="count">
          <span className="swatch" style={{ background: PIECES[id].color }} />
          <span className="count-id">{id}</span>
          <span className="count-name">{PIECES[id].name}</span>
          <input
            type="number"
            min={0}
            max={40}
            value={counts[id]}
            onChange={(e) =>
              onChange({ ...counts, [id]: Math.max(0, Math.min(40, Number(e.target.value) || 0)) })
            }
          />
        </label>
      ))}
    </div>
  );
}
