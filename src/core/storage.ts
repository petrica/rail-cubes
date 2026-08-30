import type { GenOptions, TrackStats } from './search';
import type { Step } from './track';

const KEY = '3dtracks.library.v1';

export interface SavedTrack {
  id: string;
  name: string;
  createdAt: string;
  seed: number;
  adventure: number;
  counts: GenOptions['counts'];
  steps: Step[];
  stats: TrackStats;
}

export function loadLibrary(): SavedTrack[] {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as SavedTrack[]) : [];
  } catch {
    return [];
  }
}

export function saveLibrary(tracks: SavedTrack[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(tracks));
  } catch {
    /* quota or private mode - the app still works, it just will not persist */
  }
}

export const newId = () => Math.random().toString(36).slice(2, 10);
