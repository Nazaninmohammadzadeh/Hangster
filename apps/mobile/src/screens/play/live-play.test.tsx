import '@/i18n';

import { act, screen, userEvent, waitFor } from '@testing-library/react-native';

import { gameKeys } from '@/hooks/use-game';
import { useLiveGameSocket } from '@/hooks/use-live-game';
import { NetworkError } from '@/lib/api/client';
import { gamesApi, type GameState } from '@/lib/api/games';
import {
  GUEST,
  liveLeaderboard,
  liveQuestion,
  liveReveal,
  STANDINGS,
} from '@/lib/api/games-fixtures';
import { __resetActiveGameForTests, setActiveGame } from '@/lib/games/active-game';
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
  gamesApi: { state: jest.fn(), answer: jest.fn(), skip: jest.fn(), leave: jest.fn() },
}));
jest.mock('@/hooks/use-live-game', () => ({ useLiveGameSocket: jest.fn(() => 'open') }));

const api = jest.mocked(gamesApi);
const socket = jest.mocked(useLiveGameSocket);
const PLAYER = { kind: 'player', token: 'room-token' } as const;
const AS_GUEST = { id: GUEST.id, is_host: false, plays: true, left: false };

beforeEach(async () => {
  jest.clearAllMocks();
  socket.mockReturnValue('open');
  __resetActiveGameForTests();
  await setActiveGame({ id: 'room1', token: 'room-token', quizTitle: 'World Capitals' });
});

describe('Live play', () => {
  it('answers once and waits for the others, never seeing their choices', async () => {
    const question = liveQuestion(1);
    api.state.mockResolvedValue(question);
    api.answer.mockResolvedValue({
      ...question,
      seq: question.seq + 1,
      question: { ...question.question!, selected_option: 'o2', answered_count: 1 },
    });
    const user = userEvent.setup();
    await renderWithQuery(<PlayScreen id="room1" />);

    expect(await screen.findByText('Question 1 of 3')).toBeOnTheScreen();
    expect(screen.getByText('0 of 2 answered')).toBeOnTheScreen();
    await user.press(screen.getByRole('button', { name: 'B: Kyoto' }));

    expect(api.answer).toHaveBeenCalledWith('room1', PLAYER, 1, 'o2');
    expect(await screen.findByText('Answer locked in. Waiting for the others…')).toBeOnTheScreen();
    expect(screen.getByText('1 of 2 answered')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'A: Tokyo' })).toBeDisabled();
  });

  it('never shows an answer that did not reach the server as counted', async () => {
    const question = liveQuestion(1);
    api.state.mockResolvedValue(question);
    api.answer.mockRejectedValue(new NetworkError('offline'));
    const user = userEvent.setup();
    const { queryClient } = await renderWithQuery(<PlayScreen id="room1" />);

    await user.press(await screen.findByRole('button', { name: 'B: Kyoto' }));
    expect(await screen.findByText("Couldn't send your answer.")).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeOnTheScreen();

    // Back online after the deadline: the server's result is what counts.
    await act(async () => {
      queryClient.setQueryData(gameKeys.detail('room1'), liveReveal(question, null, 0));
    });

    expect(await screen.findByText("Time's up!")).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: /Kyoto, your answer/ })).not.toBeOnTheScreen();
  });

  it('keeps a choice the server remembers after a reconnect', async () => {
    const question = liveQuestion(2);
    api.state.mockResolvedValue({
      ...question,
      question: { ...question.question!, selected_option: 'o3', answered_count: 1 },
    });
    await renderWithQuery(<PlayScreen id="room1" />);

    expect(await screen.findByText('Answer locked in. Waiting for the others…')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'C: Osaka' })).toBeSelected();
  });

  it('reveals the answer, the points and how the room answered', async () => {
    api.state.mockResolvedValue(liveReveal(liveQuestion(1), 'o1', 950));
    const user = userEvent.setup();
    api.skip.mockResolvedValue(liveLeaderboard(liveReveal(liveQuestion(1), 'o1', 950)));
    await renderWithQuery(<PlayScreen id="room1" />);

    expect(await screen.findByText('Correct!')).toBeOnTheScreen();
    expect(screen.getByText('+950 points')).toBeOnTheScreen();
    expect(screen.getByRole('header', { name: 'How everyone answered' })).toBeOnTheScreen();
    expect(screen.getByLabelText('Tokyo: 1 answer')).toBeOnTheScreen();
    expect(screen.getByLabelText('Osaka: 0 answers')).toBeOnTheScreen();
    expect(screen.getByText(/^Leaderboard in [56] s$/)).toBeOnTheScreen();

    // The host may move on before the reveal ends by itself.
    await user.press(screen.getByRole('button', { name: 'Show leaderboard' }));
    expect(api.skip).toHaveBeenCalledWith('room1', PLAYER, 1, 'question_ended');
    expect(await screen.findByRole('header', { name: 'Leaderboard' })).toBeOnTheScreen();
  });

  it('marks the right answer for a player who ran out of time', async () => {
    api.state.mockResolvedValue({ ...liveReveal(liveQuestion(1), null, 0), me: AS_GUEST });
    await renderWithQuery(<PlayScreen id="room1" />);

    expect(await screen.findByText("Time's up!")).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'A: Tokyo, correct answer' })).toBeOnTheScreen();
    // Only the host moves the room on early.
    expect(screen.queryByRole('button', { name: 'Show leaderboard' })).not.toBeOnTheScreen();
  });

  it('shows the standings between questions', async () => {
    api.state.mockResolvedValue({
      ...liveLeaderboard(liveReveal(liveQuestion(1), 'o2', 0)),
      me: AS_GUEST,
    });
    await renderWithQuery(<PlayScreen id="room1" />);

    expect(await screen.findByRole('header', { name: 'Leaderboard' })).toBeOnTheScreen();
    expect(screen.getByText('After question 1 of 3')).toBeOnTheScreen();
    const rows = screen.getAllByTestId('standing');
    expect(rows).toHaveLength(2);
    expect(screen.getByLabelText('#1 Ali (You), 1,830 points')).toBeOnTheScreen();
    expect(screen.getByText('+950')).toBeOnTheScreen();
    expect(screen.getByText(/^Next question in [45] s$/)).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Next question' })).not.toBeOnTheScreen();
  });

  it('ends with the final standings', async () => {
    const finished: GameState = {
      ...liveQuestion(3),
      state: 'finished',
      question: null,
      standings: STANDINGS,
      summary: {
        score: 820,
        correct_count: 1,
        question_count: 3,
        duration_seconds: 75,
        questions: [],
      },
    };
    api.state.mockResolvedValue(finished);
    const user = userEvent.setup();
    await renderWithQuery(<PlayScreen id="room1" />);

    expect(await screen.findByRole('header', { name: 'Final results' })).toBeOnTheScreen();
    expect(screen.getByText('You finished #2')).toBeOnTheScreen();
    expect(screen.getByText('820 points · 1 of 3 correct')).toBeOnTheScreen();
    expect(socket.mock.lastCall?.[2]).toBe(false); // the game is over: no socket

    await user.press(screen.getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(mockRouter.back).toHaveBeenCalled());
  });

  it('crowns the winner', async () => {
    api.state.mockResolvedValue({
      ...liveQuestion(3),
      state: 'finished',
      question: null,
      me: AS_GUEST,
      standings: STANDINGS,
      summary: {
        score: 1830,
        correct_count: 2,
        question_count: 3,
        duration_seconds: 75,
        questions: [],
      },
    });
    await renderWithQuery(<PlayScreen id="room1" />);

    expect(await screen.findByText('You won! 🏆')).toBeOnTheScreen();
  });
});
