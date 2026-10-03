/**
 * Web variant for the developer-only Expo web preview: no secure storage on the
 * web and tokens must not go to localStorage, so the game is kept in memory only.
 */

let value: string | null = null;

export const activeGameStorage = {
  async read(): Promise<string | null> {
    return value;
  },
  async write(next: string): Promise<void> {
    value = next;
  },
  async remove(): Promise<void> {
    value = null;
  },
};
