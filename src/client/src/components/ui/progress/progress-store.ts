/** Counts what is currently pending on screen, so one progress bar can show it. Presentation only. */
export type ProgressPhase = "idle" | "active" | "done";

const FINISH_MS = 300;

let pending = 0;
let phase: ProgressPhase = "idle";
let timer: ReturnType<typeof setTimeout> | undefined;
const listeners = new Set<() => void>();

function setPhase(next: ProgressPhase) {
  if (phase === next) return;
  phase = next;
  listeners.forEach((listener) => listener());
}

export const progressStore = {
  /** Marks something as pending and returns the function that ends it. */
  begin(): () => void {
    pending += 1;
    clearTimeout(timer);
    setPhase("active");
    let ended = false;
    return () => {
      if (ended) return;
      ended = true;
      pending -= 1;
      if (pending > 0) return;
      // Wait a tick: a loading screen often hands over to the next one in the same commit.
      clearTimeout(timer);
      timer = setTimeout(() => {
        setPhase("done");
        timer = setTimeout(() => setPhase("idle"), FINISH_MS);
      }, 0);
    };
  },
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  getPhase: () => phase,
  getServerPhase: (): ProgressPhase => "idle",
};
