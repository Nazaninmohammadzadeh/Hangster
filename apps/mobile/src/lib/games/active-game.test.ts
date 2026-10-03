import { activeGameStorage } from './active-game-storage';
import {
  __resetActiveGameForTests,
  clearActiveGame,
  loadActiveGame,
  setActiveGame,
  useActiveGameStore,
} from './active-game';

jest.mock('./active-game-storage', () => ({
  activeGameStorage: { read: jest.fn(), write: jest.fn(), remove: jest.fn() },
}));

const storage = jest.mocked(activeGameStorage);
const game = { id: 'g1', token: 'secret', quizTitle: 'World Capitals' };

beforeEach(() => {
  jest.clearAllMocks();
  __resetActiveGameForTests();
});

describe('active game', () => {
  it('loads the stored game once', async () => {
    storage.read.mockResolvedValue(JSON.stringify(game));

    await Promise.all([loadActiveGame(), loadActiveGame()]);

    expect(storage.read).toHaveBeenCalledTimes(1);
    expect(useActiveGameStore.getState()).toEqual({ loaded: true, game });
  });

  it('starts empty when nothing (or garbage) is stored', async () => {
    storage.read.mockResolvedValue('{not json');

    await loadActiveGame();

    expect(useActiveGameStore.getState()).toEqual({ loaded: true, game: null });
  });

  it('never lets a slow read overwrite a game started meanwhile', async () => {
    let finishRead: (value: string | null) => void = () => {};
    storage.read.mockReturnValue(new Promise((resolve) => (finishRead = resolve)));

    const loading = loadActiveGame();
    await setActiveGame(game);
    finishRead(null);
    await loading;

    expect(useActiveGameStore.getState().game).toEqual(game);
  });

  it('remembers a new game and forgets it only by its id', async () => {
    await setActiveGame(game);
    expect(storage.write).toHaveBeenCalledWith(JSON.stringify(game));

    await clearActiveGame('another-game');
    expect(useActiveGameStore.getState().game).toEqual(game);

    await clearActiveGame('g1');
    expect(useActiveGameStore.getState().game).toBeNull();
    expect(storage.remove).toHaveBeenCalledTimes(1);
  });
});
