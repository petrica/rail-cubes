import { useEffect, useMemo, useRef, useState } from 'react';
import { BOX_INVENTORY, PIECES, PIECE_IDS, type PieceId } from '../core/pieces';
import { defaultOptions, oddTurnCount, sequenceOf, type GenOptions, type Solution } from '../core/search';
import type { Request, Response } from '../workers/search.worker';
import { newId, type SavedTrack } from '../core/storage';
import { PieceCounts } from './PieceCounts';
import { Viewer } from './Viewer';

export function Generator({ onSave }: { onSave: (t: SavedTrack) => void }) {
  const [counts, setCounts] = useState<Record<PieceId, number>>({ ...BOX_INVENTORY });
  const [useAll, setUseAll] = useState(false);
  const [minPieces, setMinPieces] = useState(10);
  const [adventure, setAdventure] = useState(0.6);
  const [seed, setSeed] = useState(() => (Math.random() * 2 ** 31) | 0);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Solution | null>(null);
  const [note, setNote] = useState<string>('Press Generate to search for a loop.');
  const [showSweep, setShowSweep] = useState(false);
  const [showPlastic, setShowPlastic] = useState(true);
  const [running, setRunning] = useState(true);
  const [speed, setSpeed] = useState(1);
  const [saved, setSaved] = useState(false);

  const worker = useRef<Worker | null>(null);
  const reqId = useRef(0);

  useEffect(() => {
    const w = new Worker(new URL('../workers/search.worker.ts', import.meta.url), { type: 'module' });
    worker.current = w;
    w.onmessage = (e: MessageEvent<Response>) => {
      if (e.data.id !== reqId.current) return; // a newer request superseded this one
      setBusy(false);
      setSaved(false);
      if (e.data.solution) {
        setResult(e.data.solution);
        setNote(`Found in ${e.data.ms}ms.`);
      } else {
        setResult(null);
        setNote(
          useAllRef.current
            ? 'No loop found that uses every piece. The crossings (F) are the hardest part to satisfy — try dropping F to 0, or turn off "use every piece".'
            : 'No loop found with these settings. Try lowering the minimum length, or adding more straights.',
        );
      }
    };
    return () => w.terminate();
  }, []);

  const useAllRef = useRef(useAll);
  useAllRef.current = useAll;

  const total = useMemo(() => PIECE_IDS.reduce((n, id) => n + counts[id], 0), [counts]);

  const turnPieces = counts.A + counts.B + counts.C + counts.E;

  const run = (nextSeed: number) => {
    if (!worker.current) return;
    setSeed(nextSeed);
    if (useAll && oddTurnCount(counts)) {
      // decidable without searching
      setResult(null);
      setSaved(false);
      setNote(
        `No loop can use every piece: the inventory has ${turnPieces} turn pieces and a closed loop always uses an even number of them. Add or remove one curve.`,
      );
      return;
    }
    setBusy(true);
    setNote('Searching…');
    const options: GenOptions = {
      ...defaultOptions(),
      counts,
      useAll,
      minPieces: Math.min(minPieces, total),
      adventure,
      seed: nextSeed,
    };
    const id = ++reqId.current;
    worker.current.postMessage({ id, options } satisfies Request);
  };

  const save = () => {
    if (!result) return;
    onSave({
      id: newId(),
      name: `Track ${new Date().toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}`,
      createdAt: new Date().toISOString(),
      seed,
      adventure,
      counts,
      steps: result.steps,
      stats: result.stats,
    });
    setSaved(true);
  };

  return (
    <div className="generator">
      <aside className="panel">
        <h2>Inventory</h2>
        <PieceCounts counts={counts} onChange={setCounts} />
        <button className="link" onClick={() => setCounts({ ...BOX_INVENTORY })}>
          reset to what is in the box
        </button>

        <h2>Search</h2>
        <label className="row">
          <input type="checkbox" checked={useAll} onChange={(e) => setUseAll(e.target.checked)} />
          <span>Use every piece ({total})</span>
        </label>

        <label className={`field ${useAll ? 'disabled' : ''}`}>
          <span>Minimum pieces: {Math.min(minPieces, total)}</span>
          <input
            type="range"
            min={4}
            max={Math.max(4, total)}
            value={Math.min(minPieces, total)}
            disabled={useAll}
            onChange={(e) => setMinPieces(Number(e.target.value))}
          />
        </label>

        <label className="field">
          <span>
            Character: {adventure < 0.25 ? 'flat and simple' : adventure > 0.7 ? 'tall and twisty' : 'balanced'}
          </span>
          <input
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={adventure}
            onChange={(e) => setAdventure(Number(e.target.value))}
          />
        </label>

        <label className="field">
          <span>Seed</span>
          <input
            className="seed"
            type="number"
            value={seed}
            onChange={(e) => setSeed(Number(e.target.value) || 0)}
          />
        </label>

        <div className="actions">
          <button className="primary" disabled={busy} onClick={() => run((Math.random() * 2 ** 31) | 0)}>
            {busy ? 'Searching…' : 'Generate'}
          </button>
          <button disabled={busy} onClick={() => run(seed)} title="Re-run with the seed shown above">
            Rebuild seed
          </button>
        </div>

        <h2>View</h2>
        <label className="row">
          <input type="checkbox" checked={showPlastic} onChange={(e) => setShowPlastic(e.target.checked)} />
          <span>Track pieces</span>
        </label>
        <label className="row">
          <input type="checkbox" checked={showSweep} onChange={(e) => setShowSweep(e.target.checked)} />
          <span>Train clearance cubes</span>
        </label>
        <label className="row">
          <input type="checkbox" checked={running} onChange={(e) => setRunning(e.target.checked)} />
          <span>Run the train</span>
        </label>
        <label className={`field ${running ? '' : 'disabled'}`}>
          <span>Speed</span>
          <input
            type="range"
            min={0.2}
            max={4}
            step={0.1}
            value={speed}
            disabled={!running}
            onChange={(e) => setSpeed(Number(e.target.value))}
          />
        </label>
      </aside>

      <section className="stage">
        {result ? (
          <Viewer
            key={`${seed}-${result.steps.length}`}
            steps={result.steps}
            showSweep={showSweep}
            showPlastic={showPlastic}
            running={running}
            speed={speed}
          />
        ) : (
          <div className="empty">{busy ? 'Searching…' : 'No track yet'}</div>
        )}

        <footer className="readout">
          <p className="note">{note} <span className="hint">Drag to rotate, scroll or use the buttons to zoom.</span></p>
          {result && (
            <>
              <div className="chips">
                <span className="chip">{result.stats.pieces} pieces</span>
                <span className="chip">{result.stats.cells} cubes</span>
                <span className="chip">
                  {result.stats.size[0]}×{result.stats.size[1]}×{result.stats.size[2]}
                </span>
                <span className="chip">{result.stats.turns} turns</span>
                <span className="chip">height {result.stats.height}</span>
                {result.stats.usesCrossing && <span className="chip alt">uses the crossing</span>}
              </div>
              <div className="used">
                {PIECE_IDS.filter((id) => result.stats.used[id] > 0).map((id) => (
                  <span key={id} className="used-item">
                    <span className="swatch" style={{ background: PIECES[id].color }} />
                    {id}×{result.stats.used[id]}
                  </span>
                ))}
              </div>
              <p className="sequence">{sequenceOf(result.steps)}</p>
              <button className="primary" disabled={saved} onClick={save}>
                {saved ? 'Saved to library' : 'Save to library'}
              </button>
            </>
          )}
        </footer>
      </section>
    </div>
  );
}
