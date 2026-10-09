import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query';

import {
  gamesApi,
  OVER_STATES,
  type GameCredential,
  type GameStart,
  type GameState,
  type RoomIdentity,
} from '@/lib/api/games';
import { clearActiveGame, setActiveGame } from '@/lib/games/active-game';

export const gameKeys = {
  all: ['games'] as const,
  detail: (id: string) => [...gameKeys.all, 'detail', id] as const,
  history: () => [...gameKeys.all, 'history'] as const,
};

/** Keeps the newest server state: responses can arrive out of order. */
function newest(current: GameState | undefined, incoming: GameState): GameState {
  return current && current.seq > incoming.seq ? current : incoming;
}

/** A game that is over (or left) no longer needs "Continue"; a finished one joins the history. */
function followUp(queryClient: QueryClient, state: GameState): void {
  if (OVER_STATES.includes(state.state) || state.me.left) {
    void clearActiveGame(state.id);
  }
  if (state.state === 'finished') {
    void queryClient.invalidateQueries({ queryKey: gameKeys.history() });
  }
}

export function acceptGameState(queryClient: QueryClient, state: GameState): void {
  queryClient.setQueryData<GameState>(gameKeys.detail(state.id), (current) =>
    newest(current, state),
  );
  followUp(queryClient, state);
}

/** The authoritative game state; refetched when the app returns to the foreground. */
export function useGame(id: string, credential: GameCredential | null) {
  const queryClient = useQueryClient();
  return useQuery({
    queryKey: gameKeys.detail(id),
    queryFn: async ({ signal }) => {
      if (!credential) {
        throw new Error('No credential for this game');
      }
      const state = await gamesApi.state(id, credential, signal);
      followUp(queryClient, state);
      return newest(queryClient.getQueryData<GameState>(gameKeys.detail(id)), state);
    },
    enabled: credential !== null,
    staleTime: 0,
  });
}

/** Sends an intent (answer, next, quit) and shows the state the server answers with. */
export function useGameAction<TVariables>(
  id: string,
  action: (variables: TVariables) => Promise<GameState>,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (variables: TVariables) => {
      // An older read still in flight must not overwrite the state this action produces.
      await queryClient.cancelQueries({ queryKey: gameKeys.detail(id) });
      return action(variables);
    },
    onSuccess: (state) => acceptGameState(queryClient, state),
  });
}

/** Remembers a game this device just entered (for its token and "Continue"). */
async function enterGame(queryClient: QueryClient, { player_token, game }: GameStart) {
  queryClient.setQueryData(gameKeys.detail(game.id), game);
  await setActiveGame({ id: game.id, token: player_token, quizTitle: game.quiz.title });
}

export function useStartSoloGame() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ quizSlug, signedIn }: { quizSlug: string; signedIn: boolean }) =>
      gamesApi.startSolo(quizSlug, { signedIn }),
    onSuccess: (start) => enterGame(queryClient, start),
  });
}

type RoomRequest = RoomIdentity & { signedIn: boolean };

export function useHostRoom() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ quizSlug, signedIn, ...identity }: RoomRequest & { quizSlug: string }) =>
      gamesApi.hostRoom(quizSlug, identity, { signedIn }),
    onSuccess: (start) => enterGame(queryClient, start),
  });
}

export function useJoinRoom() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ code, signedIn, ...identity }: RoomRequest & { code: string }) =>
      gamesApi.joinRoom(code, identity, { signedIn }),
    onSuccess: (start) => enterGame(queryClient, start),
  });
}

export function useGameHistory(enabled: boolean) {
  return useInfiniteQuery({
    queryKey: gameKeys.history(),
    queryFn: ({ pageParam, signal }) => gamesApi.history(pageParam, signal),
    initialPageParam: 1,
    getNextPageParam: (lastPage, _pages, lastPageParam) =>
      lastPage.next ? lastPageParam + 1 : undefined,
    enabled,
  });
}
