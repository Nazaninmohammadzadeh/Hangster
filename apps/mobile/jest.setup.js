// Reanimated runs worklets on a UI runtime that doesn't exist under Jest: mock that runtime
// with the official react-native-worklets mock and keep Reanimated itself real.
jest.mock('react-native-worklets', () => require('react-native-worklets/src/mock'));
