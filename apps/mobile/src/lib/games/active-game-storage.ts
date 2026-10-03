/**
 * The game in progress on this device, kept in the OS keystore because it holds
 * the game's player token (master plan §25: guest player tokens in secure storage).
 */

import * as SecureStore from 'expo-secure-store';

const KEY = 'hangster.game.active';

export const activeGameStorage = {
  read(): Promise<string | null> {
    return SecureStore.getItemAsync(KEY);
  },
  write(value: string): Promise<void> {
    return SecureStore.setItemAsync(KEY, value);
  },
  remove(): Promise<void> {
    return SecureStore.deleteItemAsync(KEY);
  },
};
