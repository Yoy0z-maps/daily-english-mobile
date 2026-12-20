import { render } from '@testing-library/react-native';
import { Platform } from 'react-native';

import { SocialSignInPanel } from '@/auth/SocialSignInPanel';

jest.mock('@/auth/socialAuth', () => ({
  signInWithApple: jest.fn(),
  signInWithGoogle: jest.fn(),
  signInWithKakao: jest.fn()
}));
jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));

const originalOs = Platform.OS;

afterEach(() => {
  Object.defineProperty(Platform, 'OS', { configurable: true, value: originalOs });
});

// DEC-33: expo-apple-authentication works only on iOS.
it('shows Apple, Google and Kakao on iOS', () => {
  Object.defineProperty(Platform, 'OS', { configurable: true, value: 'ios' });
  const screen = render(<SocialSignInPanel onSignedIn={jest.fn()} />);

  expect(screen.getByLabelText('Apple로 로그인')).toBeTruthy();
  expect(screen.getByLabelText('Google로 로그인')).toBeTruthy();
  expect(screen.getByLabelText('카카오로 로그인')).toBeTruthy();
});

it('hides Apple on Android', () => {
  Object.defineProperty(Platform, 'OS', { configurable: true, value: 'android' });
  const screen = render(<SocialSignInPanel onSignedIn={jest.fn()} />);

  expect(screen.queryByLabelText('Apple로 로그인')).toBeNull();
  expect(screen.getByLabelText('Google로 로그인')).toBeTruthy();
  expect(screen.getByLabelText('카카오로 로그인')).toBeTruthy();
});
