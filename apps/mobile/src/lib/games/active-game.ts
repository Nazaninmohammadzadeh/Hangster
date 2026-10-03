import { create } from 'zustand';

import { activeGameStorage } from './active-game-storage';

/** A started, not yet finished game on this device (for "Continue playing"). */
export type ActiveGame = { id: string; token: string; quizTitle: string };

type ActiveGameState = {
  loaded: boolean;
  game: ActiveGame | null;
};

export const useActiveGameStore = create<ActiveGameState>()(() => ({ loaded: false, game: null }));

let loading: Promise<void> | null = null;

/** Reads the stored game once (at start-up and before first use). */
export function loadActiveGame(): Promise<void> {
  loading ??= activeGameStorage
    .read()
    .then((raw) => (raw ? (JSON.parse(raw) as ActiveGame) : null))
    .catch(() => null)
    .then((game) => {
      // A game started (or cleared) while reading is newer than what was stored.
      if (!useActiveGameStore.getState().loaded) {
        useActiveGameStore.setState({ loaded: true, game });
      }
    });
  return loading;
}

export async function setActiveGame(game: ActiveGame): Promise<void> {
  useActiveGameStore.setState({ loaded: true, game });
  await activeGameStorage.write(JSON.stringify(game));
}

/** Forgets the game once it is over; other games stay untouched. */
export async function clearActiveGame(id: string): Promise<void> {
  if (useActiveGameStore.getState().game?.id !== id) {
    return;
  }
  useActiveGameStore.setState({ loaded: true, game: null });
  await activeGameStorage.remove();
}

/** Test helper. */
export function __resetActiveGameForTests(): void {
  loading = null;
  useActiveGameStore.setState({ loaded: false, game: null });
}
