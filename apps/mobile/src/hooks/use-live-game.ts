import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';

import { WS_URL } from '@/config/env';
import { acceptGameState, gameKeys } from '@/hooks/use-game';
import { connectGameSocket, type SocketStatus } from '@/lib/realtime/game-socket';

function subscribeToAppState(onChange: () => void) {
  const subscription = AppState.addEventListener('change', onChange);
  return () => subscription.remove();
}

/** True while the app is in the foreground. */
export function useAppActive(): boolean {
  return useSyncExternalStore(
    subscribeToAppState,
    () => AppState.currentState !== 'background' && AppState.currentState !== 'inactive',
  );
}

/**
 * Keeps a live room's WebSocket open while the screen is shown and the app is in the
 * foreground (in the background the player shows as offline), feeding every state the
 * server sends into the game's query cache.
 */
export function useLiveGameSocket(gameId: string, token: string | null, enabled: boolean) {
  const queryClient = useQueryClient();
  const appActive = useAppActive();
  const [status, setStatus] = useState<SocketStatus>('connecting');
  const live = enabled && appActive && token !== null;

  useEffect(() => {
    if (!live || token === null) {
      return;
    }
    const connection = connectGameSocket({
      url: `${WS_URL}/ws/games/${gameId}/`,
      token,
      onState: (state) => acceptGameState(queryClient, state),
      onStatus: setStatus,
      // Left, closed or gone: one more read shows the final state.
      onFinalClose: () => void queryClient.invalidateQueries({ queryKey: gameKeys.detail(gameId) }),
    });
    return () => connection.close();
  }, [live, gameId, token, queryClient]);

  return live ? status : 'closed';
}
