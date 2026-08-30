/// <reference lib="webworker" />
import { generate, type GenOptions, type Solution } from '../core/search';

export interface Request {
  id: number;
  options: GenOptions;
}
export interface Response {
  id: number;
  solution: Solution | null;
  ms: number;
}

self.onmessage = (e: MessageEvent<Request>) => {
  const t0 = performance.now();
  const solution = generate(e.data.options);
  const msg: Response = { id: e.data.id, solution, ms: Math.round(performance.now() - t0) };
  (self as unknown as Worker).postMessage(msg);
};
