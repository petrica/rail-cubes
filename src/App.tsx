import { useEffect, useState } from 'react';
import { Generator } from './ui/Generator';
import { Library } from './ui/Library';
import { loadLibrary, saveLibrary, type SavedTrack } from './core/storage';

export default function App() {
  const [tab, setTab] = useState<'library' | 'generate'>('generate');
  const [tracks, setTracks] = useState<SavedTrack[]>([]);

  useEffect(() => setTracks(loadLibrary()), []);
  useEffect(() => saveLibrary(tracks), [tracks]);

  return (
    <div className="app">
      <header className="top">
        <h1>Rail Cubes</h1>
        <nav>
          <button className={tab === 'library' ? 'on' : ''} onClick={() => setTab('library')}>
            Library {tracks.length ? `(${tracks.length})` : ''}
          </button>
          <button className={tab === 'generate' ? 'on' : ''} onClick={() => setTab('generate')}>
            Generate
          </button>
        </nav>
      </header>
      {tab === 'generate' ? (
        <Generator
          onSave={(t) => {
            setTracks((prev) => [t, ...prev]);
          }}
        />
      ) : (
        <Library
          tracks={tracks}
          onDelete={(id) => setTracks((prev) => prev.filter((t) => t.id !== id))}
          onRename={(id, name) => setTracks((prev) => prev.map((t) => (t.id === id ? { ...t, name } : t)))}
        />
      )}
    </div>
  );
}
