import '@/i18n';

import { screen, userEvent, waitFor } from '@testing-library/react-native';
import { Alert } from 'react-native';

import { ApiError, NetworkError } from '@/lib/api/client';
import { gamesApi } from '@/lib/api/games';
import { activeGame, endedGame, finishedGame, secondQuestion } from '@/lib/api/games-fixtures';
import { useAuthStore } from '@/lib/auth/auth-store';
import {
  __resetActiveGameForTests,
  setActiveGame,
  useActiveGameStore,
} from '@/lib/games/active-game';
import { renderWithQuery } from '@/lib/test-utils';

import { PlayScreen } from './index';

const mockRouter = { back: jest.fn(), replace: jest.fn(), push: jest.fn(), canGoBack: () => true };

jest.mock('expo-router', () => ({ useRouter: () => mockRouter }));
jest.mock(
  'react-native-safe-area-context',
  () => jest.requireActual('react-native-safe-area-context/jest/mock').default,
);
jest.mock('@/lib/games/active-game-storage', () => ({
  activeGameStorage: {
    read: jest.fn().mockResolvedValue(null),
    write: jest.fn().mockResolvedValue(undefined),
    remove: jest.fn().mockResolvedValue(undefined),
  },
}));
jest.mock('@/lib/api/games', () => ({
  ...jest.requireActual('@/lib/api/games'),
  gamesApi: {
    state: jest.fn(),
    answer: jest.fn(),
    next: jest.fn(),
    quit: jest.fn(),
    startSolo: jest.fn(),
  },
}));

const api = jest.mocked(gamesApi);
const PLAYER = { kind: 'player', token: 'player-token' } as const;

beforeEach(async () => {
  jest.clearAllMocks();
  __resetActiveGameForTests();
  useAuthStore.setState({ status: 'signedOut', user: null });
  await setActiveGame({ id: 'g1', token: 'player-token', quizTitle: 'World Capitals' });
});

describe('PlayScreen', () => {
  it('plays a question: answer, result, next question', async () => {
    const game = activeGame();
    api.state.mockResolvedValue(game);
    api.answer.mockResolvedValue(
      endedGame(game, { outcome: 'correct', selected_option: 'o1', points: 875 }),
    );
    api.next.mockResolvedValue(
      secondQuestion(endedGame(game, { outcome: 'correct', points: 875 })),
    );
    const user = userEvent.setup();
    await renderWithQuery(<PlayScreen id="g1" />);

    expect(
      await screen.findByRole('header', { name: 'What is the capital of Japan?' }),
    ).toBeOnTheScreen();
    expect(screen.getByText('Question 1 of 2')).toBeOnTheScreen();
    expect(screen.getByLabelText(/^(20|19) seconds left$/)).toBeOnTheScreen();
    expect(api.state).toHaveBeenCalledWith('g1', PLAYER, expect.anything());

    await user.press(screen.getByRole('button', { name: 'A: Tokyo' }));

    expect(api.answer).toHaveBeenCalledWith('g1', PLAYER, 1, 'o1');
    expect(await screen.findByText('Correct!')).toBeOnTheScreen();
    expect(screen.getByText('+875 points')).toBeOnTheScreen();
    expect(screen.getByText('Score 875')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'A: Tokyo, correct answer' })).toBeDisabled();

    await user.press(screen.getByRole('button', { name: 'Next question' }));

    expect(api.next).toHaveBeenCalledWith('g1', PLAYER, 1);
    expect(
      await screen.findByRole('header', { name: 'What is the capital of Canada?' }),
    ).toBeOnTheScreen();
    expect(screen.getByText('Question 2 of 2')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'A: Ottawa' })).toBeEnabled();
  });

  it('marks a wrong answer and shows the right one', async () => {
    const game = activeGame();
    api.state.mockResolvedValue(game);
    api.answer.mockResolvedValue(endedGame(game, { outcome: 'wrong', selected_option: 'o2' }));
    const user = userEvent.setup();
    await renderWithQuery(<PlayScreen id="g1" />);

    await user.press(await screen.findByRole('button', { name: 'B: Kyoto' }));

    expect(await screen.findByText('Not quite')).toBeOnTheScreen();
    expect(screen.getByText('The answer was Tokyo')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'B: Kyoto, your answer, wrong' })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'A: Tokyo, correct answer' })).toBeOnTheScreen();
  });

  it("locks the options when time is up and shows the server's verdict", async () => {
    const expired = activeGame();
    expired.question = {
      ...expired.question!,
      ends_at: new Date(Date.now() - 1_000).toISOString(),
    };
    api.state
      .mockResolvedValueOnce(expired)
      .mockResolvedValue(endedGame(expired, { outcome: 'timeout' }));
    await renderWithQuery(<PlayScreen id="g1" />);

    expect(await screen.findByText("Time's up!")).toBeOnTheScreen();
    expect(screen.getByText('Checking…')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'A: Tokyo' })).toBeDisabled();

    // The device only asks again; the server says the question is over.
    expect(
      await screen.findByText('The answer was Tokyo', {}, { timeout: 3_000 }),
    ).toBeOnTheScreen();
    expect(api.answer).not.toHaveBeenCalled();
  });

  it('lets the player retry when an answer could not be sent', async () => {
    const game = activeGame();
    api.state.mockResolvedValue(game);
    api.answer
      .mockRejectedValueOnce(new NetworkError('offline'))
      .mockResolvedValueOnce(
        endedGame(game, { outcome: 'correct', selected_option: 'o1', points: 900 }),
      );
    const user = userEvent.setup();
    await renderWithQuery(<PlayScreen id="g1" />);

    await user.press(await screen.findByRole('button', { name: 'A: Tokyo' }));
    expect(await screen.findByText("Couldn't send your answer.")).toBeOnTheScreen();
    await user.press(screen.getByRole('button', { name: 'Try again' }));

    expect(await screen.findByText('+900 points')).toBeOnTheScreen();
    expect(api.answer).toHaveBeenNthCalledWith(2, 'g1', PLAYER, 1, 'o1');
  });

  it('shows the server state when an answer arrived too late', async () => {
    const game = activeGame();
    api.state
      .mockResolvedValueOnce(game)
      .mockResolvedValue(endedGame(game, { outcome: 'timeout' }));
    api.answer.mockRejectedValue(
      new ApiError(409, { error: { code: 'too_late', message: 'Time is up for this question.' } }),
    );
    const user = userEvent.setup();
    await renderWithQuery(<PlayScreen id="g1" />);

    await user.press(await screen.findByRole('button', { name: 'C: Osaka' }));

    expect(await screen.findByText("Time's up!")).toBeOnTheScreen();
    expect(screen.getByText('The answer was Tokyo')).toBeOnTheScreen();
    expect(screen.queryByText("Couldn't send your answer.")).not.toBeOnTheScreen();
  });

  it('finishes with a summary, forgets the game and offers to play again', async () => {
    const lastQuestion = secondQuestion(activeGame());
    const ended = endedGame(lastQuestion, {
      outcome: 'wrong',
      selected_option: 'c2',
      correct_option: 'c1',
    });
    api.state.mockResolvedValue(ended);
    api.next.mockResolvedValue(finishedGame(ended));
    api.startSolo.mockResolvedValue({
      player_token: 'new-token',
      game: { ...activeGame(), id: 'g2' },
    });
    const user = userEvent.setup();
    await renderWithQuery(<PlayScreen id="g1" />);

    await user.press(await screen.findByRole('button', { name: 'See results' }));

    expect(await screen.findByRole('header', { name: 'Finished!' })).toBeOnTheScreen();
    expect(screen.getByText('875')).toBeOnTheScreen();
    expect(screen.getByText('1 of 2 correct · 0:35')).toBeOnTheScreen();
    expect(screen.getByText(/Your answer: Toronto/)).toBeOnTheScreen();
    expect(screen.getByText('Correct: Ottawa')).toBeOnTheScreen();
    expect(useActiveGameStore.getState().game).toBeNull();

    await user.press(screen.getByRole('button', { name: 'Play again' }));

    expect(api.startSolo).toHaveBeenCalledWith('world-capitals', { signedIn: false });
    expect(mockRouter.replace).toHaveBeenCalledWith({
      pathname: '/play/[id]',
      params: { id: 'g2' },
    });
    expect(useActiveGameStore.getState().game).toEqual({
      id: 'g2',
      token: 'new-token',
      quizTitle: 'World Capitals',
    });
  });

  it('asks before quitting, then quits on the server and leaves', async () => {
    const game = activeGame();
    api.state.mockResolvedValue(game);
    api.quit.mockResolvedValue({ ...game, state: 'abandoned', seq: 2, question: null });
    const alert = jest
      .spyOn(Alert, 'alert')
      .mockImplementation((_title, _message, buttons) => buttons?.[1]?.onPress?.());
    const user = userEvent.setup();
    await renderWithQuery(<PlayScreen id="g1" />);

    await user.press(await screen.findByRole('button', { name: 'Quit game' }));

    expect(alert).toHaveBeenCalledWith(
      'Quit this game?',
      "Your score won't be saved.",
      expect.any(Array),
    );
    expect(api.quit).toHaveBeenCalledWith('g1', PLAYER);
    await waitFor(() => expect(mockRouter.back).toHaveBeenCalled());
  });

  it('opens a finished game from the history with the account', async () => {
    __resetActiveGameForTests();
    useAuthStore.setState({ status: 'signedIn', user: null });
    api.state.mockResolvedValue(finishedGame(activeGame({ id: 'old' })));
    await renderWithQuery(<PlayScreen id="old" />);

    expect(await screen.findByRole('header', { name: 'Finished!' })).toBeOnTheScreen();
    expect(api.state).toHaveBeenCalledWith('old', { kind: 'account' }, expect.anything());
  });

  it('explains a game ended because its quiz was removed, and forgets it', async () => {
    api.state.mockResolvedValue({ ...activeGame(), state: 'cancelled', seq: 5, question: null });
    await renderWithQuery(<PlayScreen id="g1" />);

    expect(
      await screen.findByRole('header', {
        name: 'This quiz is no longer available, so the game was ended.',
      }),
    ).toBeOnTheScreen();
    expect(useActiveGameStore.getState().game).toBeNull(); // no more "Continue playing"
  });

  it("says so when this device can't open the game", async () => {
    __resetActiveGameForTests();
    await renderWithQuery(<PlayScreen id="someone-elses" />);

    expect(await screen.findByRole('header', { name: 'Game not available' })).toBeOnTheScreen();
    expect(api.state).not.toHaveBeenCalled();
  });
});
