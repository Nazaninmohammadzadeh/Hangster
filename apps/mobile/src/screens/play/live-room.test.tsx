import '@/i18n';

import { screen, userEvent, waitFor } from '@testing-library/react-native';
import { Alert, Share } from 'react-native';

import { useLiveGameSocket } from '@/hooks/use-live-game';
import { gamesApi } from '@/lib/api/games';
import { GUEST, HOST, lobbyGame } from '@/lib/api/games-fixtures';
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
  gamesApi: { state: jest.fn(), start: jest.fn(), leave: jest.fn() },
}));
jest.mock('@/hooks/use-live-game', () => ({ useLiveGameSocket: jest.fn(() => 'open') }));

const api = jest.mocked(gamesApi);
const socket = jest.mocked(useLiveGameSocket);
const PLAYER = { kind: 'player', token: 'room-token' } as const;

beforeEach(async () => {
  jest.clearAllMocks();
  socket.mockReturnValue('open');
  __resetActiveGameForTests();
  await setActiveGame({ id: 'room1', token: 'room-token', quizTitle: 'World Capitals' });
});

describe('Live room', () => {
  it('shows the host the code, the players and their presence', async () => {
    api.state.mockResolvedValue(lobbyGame());
    await renderWithQuery(<PlayScreen id="room1" />);

    expect(await screen.findByLabelText('Room code: 4 8 3 9 2 1')).toBeOnTheScreen();
    expect(screen.getByText('483 921')).toBeOnTheScreen();
    expect(screen.getByRole('header', { name: 'Players 2 / 20' })).toBeOnTheScreen();
    expect(screen.getByLabelText('Naz, Host, You, Online')).toBeOnTheScreen();
    expect(screen.getByLabelText('Ali, Offline')).toBeOnTheScreen();
    expect(socket).toHaveBeenCalledWith('room1', 'room-token', true);
  });

  it('lets the host start once enough players are in', async () => {
    api.state.mockResolvedValue(lobbyGame({ players: [HOST] }));
    api.start.mockResolvedValue(lobbyGame());
    await renderWithQuery(<PlayScreen id="room1" />);

    expect(await screen.findByRole('button', { name: 'Start game' })).toBeDisabled();
    expect(screen.getByText('At least 2 players are needed to start.')).toBeOnTheScreen();
  });

  it('starts the game for everyone', async () => {
    const starting = lobbyGame({
      state: 'countdown',
      seq: 4,
      phase_ends_at: new Date(Date.now() + 3_000).toISOString(),
    });
    api.state.mockResolvedValue(lobbyGame());
    api.start.mockResolvedValue(starting);
    const user = userEvent.setup();
    await renderWithQuery(<PlayScreen id="room1" />);

    await user.press(await screen.findByRole('button', { name: 'Start game' }));

    expect(api.start).toHaveBeenCalledWith('room1', PLAYER);
    expect(await screen.findByText('Starting in')).toBeOnTheScreen();
    expect(screen.getByText(/^[1-3]$/)).toBeOnTheScreen();
  });

  it('gets ready once the countdown is over (the server opens the question)', async () => {
    api.state.mockResolvedValue(
      lobbyGame({
        state: 'countdown',
        me: { id: 'p2', is_host: false, plays: true, left: false },
        phase_ends_at: new Date(Date.now() - 1_000).toISOString(),
      }),
    );
    await renderWithQuery(<PlayScreen id="room1" />);

    expect(await screen.findByRole('header', { name: 'Get ready…' })).toBeOnTheScreen();
  });

  it('says when the host runs the game on a screen, and when the host is away', async () => {
    api.state.mockResolvedValue(
      lobbyGame({
        players: [GUEST],
        me: { id: GUEST.id, is_host: false, plays: true, left: false },
        room: {
          code: '483921',
          max_players: 20,
          min_players: 2,
          host: { ...HOST, nickname: 'Host', online: false, plays: false },
        },
      }),
    );
    await renderWithQuery(<PlayScreen id="room1" />);

    expect(await screen.findByText('Host runs the game on a shared screen.')).toBeOnTheScreen();
    expect(
      screen.getByText('The host is offline. The game starts when they are back.'),
    ).toBeOnTheScreen();
    expect(screen.getByRole('header', { name: 'Players 1 / 20' })).toBeOnTheScreen();
  });

  it('tells a guest to wait and shares the code', async () => {
    api.state.mockResolvedValue(
      lobbyGame({ me: { id: GUEST.id, is_host: false, plays: true, left: false } }),
    );
    const share = jest.spyOn(Share, 'share').mockResolvedValue({ action: 'sharedAction' });
    const user = userEvent.setup();
    await renderWithQuery(<PlayScreen id="room1" />);

    expect(await screen.findByText('Waiting for the host to start…')).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Start game' })).not.toBeOnTheScreen();
    expect(screen.getByLabelText('Ali, You, Offline')).toBeOnTheScreen();

    await user.press(screen.getByRole('button', { name: 'Share code' }));
    expect(share).toHaveBeenCalledWith({ message: expect.stringContaining('483921') });
  });

  it('shows a reconnecting notice while the connection is lost', async () => {
    socket.mockReturnValue('reconnecting');
    api.state.mockResolvedValue(lobbyGame());
    await renderWithQuery(<PlayScreen id="room1" />);

    expect(await screen.findByText('Connection lost — reconnecting…')).toBeOnTheScreen();
  });

  it('asks before the host closes the room, then leaves', async () => {
    api.state.mockResolvedValue(lobbyGame());
    api.leave.mockResolvedValue(
      lobbyGame({
        state: 'abandoned',
        seq: 9,
        me: { id: 'p1', is_host: true, plays: true, left: true },
      }),
    );
    const alert = jest
      .spyOn(Alert, 'alert')
      .mockImplementation((_title, _message, buttons) => buttons?.[1]?.onPress?.());
    const user = userEvent.setup();
    await renderWithQuery(<PlayScreen id="room1" />);

    await user.press(await screen.findByRole('button', { name: 'Close room' }));

    expect(alert).toHaveBeenCalledWith(
      'Close this room?',
      'Everyone in the room will be sent out.',
      expect.any(Array),
    );
    expect(api.leave).toHaveBeenCalledWith('room1', PLAYER);
    await waitFor(() => expect(mockRouter.back).toHaveBeenCalled());
    expect(useActiveGameStore.getState().game).toBeNull();
  });

  it('tells the players when the host closed the room', async () => {
    api.state.mockResolvedValue(
      lobbyGame({
        state: 'abandoned',
        me: { id: 'p2', is_host: false, plays: true, left: false },
      }),
    );
    await renderWithQuery(<PlayScreen id="room1" />);

    expect(
      await screen.findByRole('header', { name: 'The host closed the room.' }),
    ).toBeOnTheScreen();
    expect(socket.mock.lastCall?.[2]).toBe(false); // the socket stays closed: no reconnecting
  });
});
