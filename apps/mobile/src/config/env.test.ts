import { resolveApiUrl, toWebSocketUrl, trimTrailingSlashes } from './env';

describe('resolveApiUrl', () => {
  it('prefers EXPO_PUBLIC_API_URL and trims trailing slashes', () => {
    expect(
      resolveApiUrl({
        envUrl: 'https://api.example.com//',
        hostUri: '192.168.1.5:8081',
        isDev: true,
      }),
    ).toBe('https://api.example.com');
  });

  it('derives the backend from the Metro host in development', () => {
    expect(resolveApiUrl({ hostUri: '192.168.1.173:8081', isDev: true })).toBe(
      'http://192.168.1.173:8000',
    );
  });

  it('never trusts the Metro host outside development', () => {
    expect(resolveApiUrl({ hostUri: '192.168.1.173:8081', isDev: false })).toBe(
      'http://localhost:8000',
    );
  });

  it('uses the browser hostname for the Expo web target', () => {
    expect(resolveApiUrl({ webHostname: '10.0.0.7', isDev: true })).toBe('http://10.0.0.7:8000');
  });
});

describe('toWebSocketUrl', () => {
  it('maps http to ws and https to wss', () => {
    expect(toWebSocketUrl('http://10.0.0.2:8000')).toBe('ws://10.0.0.2:8000');
    expect(toWebSocketUrl('https://api.example.com')).toBe('wss://api.example.com');
  });
});

describe('trimTrailingSlashes', () => {
  it('removes every trailing slash', () => {
    expect(trimTrailingSlashes('http://x:8000///')).toBe('http://x:8000');
  });
});
