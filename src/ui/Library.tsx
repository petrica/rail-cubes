import { useState } from 'react';
import { PIECES, PIECE_IDS } from '../core/pieces';
import { crossingLabel, sequenceOf } from '../core/search';
import type { SavedTrack } from '../core/storage';
import { Thumbnail } from './Thumbnail';
import { Viewer } from './Viewer';

export function Library({
  tracks,
  onDelete,
  onRename,
}: {
  tracks: SavedTrack[];
  onDelete: (id: string) => void;
  onRename: (id: string, name: string) => void;
}) {
  const [openId, setOpenId] = useState<string | null>(null);
  const open = tracks.find((t) => t.id === openId) ?? null;

  if (open) {
    return (
      <div className="detail">
        <div className="detail-head">
          <button className="link" onClick={() => setOpenId(null)}>← back to library</button>
          <input
            className="title-input"
            value={open.name}
            onChange={(e) => onRename(open.id, e.target.value)}
          />
        </div>
        <div className="detail-body">
          <Viewer key={open.id} steps={open.steps} showSweep={false} showPlastic running speed={1} />
          <aside className="panel">
            <h2>Build order</h2>
            <ol className="build">
              {open.steps.map((s, i) => (
                <li key={i}>
                  <span className="swatch" style={{ background: PIECES[s.piece].color }} />
                  <b>{crossingLabel(open.steps, i) ?? s.piece}</b>
                  <span>
                    {PIECES[s.piece].name}
                    {s.piece === 'F' ? (s.reuse ? ' — second pass' : ' — first pass') : ''}
                  </span>
                </li>
              ))}
            </ol>
            <h2>Pieces used</h2>
            <div className="used">
              {PIECE_IDS.filter((id) => open.stats.used[id] > 0).map((id) => (
                <span key={id} className="used-item">
                  <span className="swatch" style={{ background: PIECES[id].color }} />
                  {id}×{open.stats.used[id]}
                </span>
              ))}
            </div>
            <p className="sequence">{sequenceOf(open.steps)}</p>
            <p className="meta">seed {open.seed}</p>
          </aside>
        </div>
      </div>
    );
  }

  if (!tracks.length) {
    return <div className="empty tall">No saved tracks yet. Generate one and save it.</div>;
  }

  return (
    <div className="library">
      {tracks.map((t) => (
        <article key={t.id} className="card">
          <button className="card-open" onClick={() => setOpenId(t.id)}>
            <Thumbnail steps={t.steps} />
            <h3>{t.name}</h3>
            <p className="chips">
              <span className="chip">{t.stats.pieces} pieces</span>
              <span className="chip">
                {t.stats.size[0]}×{t.stats.size[1]}×{t.stats.size[2]}
              </span>
              <span className="chip">{t.stats.turns} turns</span>
            </p>
          </button>
          <button className="link danger" onClick={() => onDelete(t.id)}>delete</button>
        </article>
      ))}
    </div>
  );
}
