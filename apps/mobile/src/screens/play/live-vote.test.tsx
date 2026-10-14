import '@/i18n';

import { screen, userEvent } from '@testing-library/react-native';

import { useLiveGameSocket } from '@/hooks/use-live-game';
import { gamesApi, type GameState } from '@/lib/api/games';
import { GUEST, HOST, voteQuestion, voteReveal } from '@/lib/api/games-fixtures';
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

beforeEach(async () => {
  jest.clearAllMocks();
  socket.mockReturnValue('open');
  __resetActiveGameForTests();
  await setActiveGame({ id: 'room1', token: 'room-token', quizTitle: 'Food Fight' });
});

describe('This or That', () => {
  it('votes with a big card and waits for the others, without scores', async () => {
    const question = voteQuestion(1);
    api.state.mockResolvedValue(question);
    api.answer.mockResolvedValue({
      ...question,
      seq: question.seq + 1,
      question: { ...question.question!, selected_option: 'c2', answered_count: 1 },
    });
    const user = userEvent.setup();
    await renderWithQuery(<PlayScreen id="room1" />);

    expect(await screen.findByText('Pizza or burger?')).toBeOnTheScreen();
    expect(screen.getByText('or')).toBeOnTheScreen();
    expect(screen.getByText('0 of 3 voted')).toBeOnTheScreen();
    expect(screen.queryByText(/^Score/)).not.toBeOnTheScreen();
    await user.press(screen.getByRole('button', { name: 'Burger' }));

    expect(api.answer).toHaveBeenCalledWith('room1', PLAYER, 1, 'c2');
    expect(await screen.findByText('Voted! Waiting for the others…')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Burger' })).toBeSelected();
    expect(screen.getByRole('button', { name: 'Pizza' })).toBeDisabled();
  });

  it('shows how the room split and who chose what', async () => {
    api.state.mockResolvedValue(voteReveal('c1'));
    await renderWithQuery(<PlayScreen id="room1" />);

    expect(await screen.findByText("You're with the majority 👍")).toBeOnTheScreen();
    expect(screen.getByText('The room picked: Pizza')).toBeOnTheScreen();
    expect(screen.getByLabelText('Pizza: 67%, 2 votes')).toBeOnTheScreen();
    expect(screen.getByLabelText('Burger: 33%, 1 vote')).toBeOnTheScreen();
    expect(screen.getByLabelText(`${HOST.nickname}, ${GUEST.nickname}`)).toBeOnTheScreen();
    expect(screen.getByLabelText('Sara')).toBeOnTheScreen();
    // No leaderboard in between: the host goes straight to the next question.
    expect(screen.getByText(/^Next question in [56] s$/)).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Next question' })).toBeOnTheScreen();
  });

  it('plays Would You Rather on the same screens, in its own words', async () => {
    const reveal = voteReveal('c2');
    api.state.mockResolvedValue({
      ...reveal,
      mode: 'would_you_rather',
      question: {
        ...reveal.question!,
        type: 'would_you_rather',
        text: 'Would you rather travel the world but never stay anywhere for more than a month, or live in your dream country?',
      },
    });
    await renderWithQuery(<PlayScreen id="room1" />);

    expect(await screen.findByText('The room would rather: Pizza')).toBeOnTheScreen();
    expect(screen.getByText("You're in the minority 🦄")).toBeOnTheScreen();
    expect(screen.getByRole('header', { name: /^Would you rather travel/ })).toBeOnTheScreen();
  });

  it.each([
    ['in the minority', voteReveal('c2'), "You're in the minority 🦄"],
    ['on a tie', voteReveal('c1', null), 'Split right down the middle!'],
    ['without a vote', voteReveal(null), "You didn't vote this time"],
  ])('says where a player stands: %s', async (_case, state, message) => {
    api.state.mockResolvedValue(state);
    await renderWithQuery(<PlayScreen id="room1" />);

    expect(await screen.findByText(message)).toBeOnTheScreen();
  });

  it('ends with the group results', async () => {
    const finished: GameState = {
      ...voteQuestion(3),
      state: 'finished',
      question: null,
      group_results: {
        questions: [
          {
            number: 1,
            text: 'Pizza or burger?',
            options: [
              { id: 'c1', text: 'Pizza', count: 3, percent: 100 },
              { id: 'c2', text: 'Burger', count: 0, percent: 0 },
            ],
            majority_option: 'c1',
            selected_option: 'c1',
          },
          {
            number: 2,
            text: 'Coffee or tea?',
            options: [
              { id: 'd1', text: 'Coffee', count: 2, percent: 67 },
              { id: 'd2', text: 'Tea', count: 1, percent: 33 },
            ],
            majority_option: 'd1',
            selected_option: 'd2',
          },
        ],
        most_united: 1,
        most_divisive: 2,
        best_pair: {
          players: [
            { id: HOST.id, nickname: HOST.nickname, avatar: HOST.avatar },
            { id: GUEST.id, nickname: GUEST.nickname, avatar: GUEST.avatar },
          ],
          same: 2,
          of: 2,
        },
      },
      my_results: {
        question_count: 2,
        votes: 2,
        with_majority: 1,
        best_match: {
          player: { id: GUEST.id, nickname: GUEST.nickname, avatar: GUEST.avatar },
          same: 2,
          of: 2,
        },
      },
    };
    api.state.mockResolvedValue(finished);
    await renderWithQuery(<PlayScreen id="room1" />);

    expect(await screen.findByRole('header', { name: 'Group results' })).toBeOnTheScreen();
    expect(screen.getByText('With the majority on 1 of 2 questions')).toBeOnTheScreen();
    expect(screen.getByText('Your best match: Ali (2 of 2)')).toBeOnTheScreen();
    expect(screen.getByText('Most alike: Naz & Ali')).toBeOnTheScreen();
    expect(screen.getByText('The group agreed most on')).toBeOnTheScreen();
    expect(screen.getByText('Pizza 100%')).toBeOnTheScreen();
    expect(screen.getByText('Coffee 67% · Tea 33%')).toBeOnTheScreen();
    expect(screen.getByText('The group was most divided on')).toBeOnTheScreen();
    expect(screen.getByLabelText('Tea: 33%, 1 vote')).toBeOnTheScreen();
    expect(screen.queryByRole('header', { name: 'Final results' })).not.toBeOnTheScreen();
  });
});
