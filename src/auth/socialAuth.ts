import { login as kakaoLogin, logout as kakaoLogout, me as getKakaoProfile } from '@react-native-kakao/user';
import type { Session, User } from '@supabase/supabase-js';
import * as AppleAuthentication from 'expo-apple-authentication';
import * as Crypto from 'expo-crypto';
import { Platform } from 'react-native';

import { supabase } from '@/lib/supabase';

type ProfilePatch = {
  avatarUrl?: string | null;
  nickname?: string | null;
};

const APPLE_NATIVE_CLIENT_ID = 'com.dailyenglish.sentences';
const KAKAO_NATIVE_CLIENT_ID = 'bb53ac5001095de0bcbd0b3a539fbdf0';
// 앱스토어 심사용 데모 계정. 개인정보 없이 Supabase에 별도로 만들어 둔 email/password 계정이다.
const REVIEW_ACCOUNT_EMAIL = 'app-review@dailyenglish.app';
const REVIEW_ACCOUNT_PASSWORD = 'DailyEnglish-Review-2026!';
const GOOGLE_WEB_CLIENT_ID = process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID?.trim();
const GOOGLE_IOS_CLIENT_ID = process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID?.trim();

type IdTokenProvider = 'Apple' | 'Google' | 'Kakao';
type SupabaseIdTokenProvider = 'apple' | 'google' | 'kakao';

const getIdTokenSignInError = (provider: IdTokenProvider, error: Error) => {
  if (!error.message.includes('Unacceptable audience in id_token')) {
    return error;
  }

  const expectedClientId =
    provider === 'Apple'
      ? APPLE_NATIVE_CLIENT_ID
      : provider === 'Kakao'
        ? KAKAO_NATIVE_CLIENT_ID
        : GOOGLE_WEB_CLIENT_ID;

  return new Error(
    expectedClientId
      ? `Supabase ${provider} 로그인 설정의 허용 Client ID에 ${expectedClientId}를 추가해주세요.`
      : `Supabase ${provider} 로그인 설정의 허용 Client ID를 확인해주세요.`
  );
};

const getGoogleConfiguration = () => {
  if (!GOOGLE_WEB_CLIENT_ID?.endsWith('.apps.googleusercontent.com')) {
    throw new Error(
      'EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID에 Google 웹 OAuth 클라이언트 ID를 설정해주세요.'
    );
  }

  if (Platform.OS === 'ios' && !GOOGLE_IOS_CLIENT_ID?.endsWith('.apps.googleusercontent.com')) {
    throw new Error(
      'EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID에 Google iOS OAuth 클라이언트 ID를 설정해주세요.'
    );
  }

  return {
    webClientId: GOOGLE_WEB_CLIENT_ID,
    ...(GOOGLE_IOS_CLIENT_ID ? { iosClientId: GOOGLE_IOS_CLIENT_ID } : {})
  };
};

const getGoogleSignInSdk = async (nonce?: string) => {
  const configuration = getGoogleConfiguration();

  try {
    // Load only on native login so missing native modules do not block app startup.
    const googleSignInSdk: typeof import('react-native-nitro-google-signin') =
      require('react-native-nitro-google-signin');

    googleSignInSdk.GoogleOneTapSignIn.configure({
      ...configuration,
      autoSelectOnSignIn: false,
      nonce
    });

    return googleSignInSdk;
  } catch (error) {
    const detail = error instanceof Error ? ` (${error.message})` : '';
    throw new Error(
      `Google 로그인 SDK가 포함된 개발 앱을 다시 빌드해주세요.${detail}`
    );
  }
};

const getDeviceTimezone = () => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Seoul';
  } catch {
    return 'Asia/Seoul';
  }
};

const requireSession = (session: Session | null) => {
  if (!session) {
    throw new Error('로그인 세션을 만들지 못했습니다. 잠시 후 다시 시도해주세요.');
  }

  return session;
};

const getUserProviders = (user: User) => {
  const providers = new Set<string>();
  const metadataProviders = user.app_metadata.providers;

  if (typeof user.app_metadata.provider === 'string') {
    providers.add(user.app_metadata.provider);
  }

  if (Array.isArray(metadataProviders)) {
    metadataProviders.forEach((provider) => {
      if (typeof provider === 'string') {
        providers.add(provider);
      }
    });
  }

  user.identities?.forEach((identity) => providers.add(identity.provider));
  return providers;
};

const verifySupabaseSession = async (session: Session, provider: SupabaseIdTokenProvider) => {
  const { data, error } = await supabase.auth.getUser(session.access_token);

  if (error || !data.user || data.user.id !== session.user.id) {
    throw new Error('Supabase 로그인 세션을 확인하지 못했습니다. 다시 시도해주세요.');
  }

  if (!getUserProviders(data.user).has(provider)) {
    throw new Error(`Supabase 사용자에 ${provider} 로그인 정보가 연결되지 않았습니다.`);
  }

  return session;
};

const syncProfile = async (session: Session, patch: ProfilePatch) => {
  const metadata: Record<string, string> = {};

  if (patch.nickname) {
    metadata.name = patch.nickname;
  }

  if (patch.avatarUrl) {
    metadata.avatar_url = patch.avatarUrl;
  }

  if (Object.keys(metadata).length > 0) {
    const { error: metadataError } = await supabase.auth.updateUser({ data: metadata });

    if (metadataError) {
      throw metadataError;
    }
  }

  const { error: initializationError } = await supabase.rpc('get_current_content_id');

  if (initializationError) {
    throw initializationError;
  }

  const profileUpdate: {
    nickname?: string;
    profile_image?: string;
    timezone: string;
  } = {
    timezone: getDeviceTimezone()
  };

  if (patch.nickname) {
    profileUpdate.nickname = patch.nickname;
  }

  if (patch.avatarUrl) {
    profileUpdate.profile_image = patch.avatarUrl;
  }

  const { error: profileError } = await supabase
    .from('profiles')
    .update(profileUpdate)
    .eq('id', session.user.id);

  if (profileError) {
    throw profileError;
  }
};

export async function signInWithApple() {
  const isAvailable = await AppleAuthentication.isAvailableAsync();

  if (!isAvailable) {
    throw new Error('애플 로그인을 사용할 수 없는 기기입니다.');
  }

  const rawNonce = Crypto.randomUUID();
  const hashedNonce = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, rawNonce);
  const credential = await AppleAuthentication.signInAsync({
    nonce: hashedNonce,
    requestedScopes: [
      AppleAuthentication.AppleAuthenticationScope.FULL_NAME,
      AppleAuthentication.AppleAuthenticationScope.EMAIL
    ]
  });

  if (!credential.identityToken) {
    throw new Error('Apple ID 토큰을 받지 못했습니다. 다시 시도해주세요.');
  }

  const { data, error } = await supabase.auth.signInWithIdToken({
    provider: 'apple',
    token: credential.identityToken,
    nonce: rawNonce,
    ...(credential.authorizationCode ? { access_token: credential.authorizationCode } : {})
  });

  if (error) {
    throw getIdTokenSignInError('Apple', error);
  }

  const session = await verifySupabaseSession(requireSession(data.session), 'apple');
  const fullName = credential.fullName
    ? AppleAuthentication.formatFullName(credential.fullName).trim() || null
    : null;

  await syncProfile(session, { nickname: fullName });
  return session;
}

export async function signInWithKakao() {
  const token = await kakaoLogin();

  if (!token.idToken) {
    throw new Error(
      '카카오 OpenID Connect 토큰을 받지 못했습니다. Kakao Developers에서 OpenID Connect를 활성화해주세요.'
    );
  }

  const [profile, authResult] = await Promise.all([
    getKakaoProfile(),
    supabase.auth.signInWithIdToken({
      provider: 'kakao',
      token: token.idToken
    })
  ]);

  if (authResult.error) {
    throw getIdTokenSignInError('Kakao', authResult.error);
  }

  const session = await verifySupabaseSession(requireSession(authResult.data.session), 'kakao');
  await syncProfile(session, {
    avatarUrl: profile.profileImageUrl,
    nickname: profile.nickname
  });

  return session;
}

export async function signInWithGoogle() {
  if (Platform.OS !== 'ios' && Platform.OS !== 'android') {
    throw new Error('Google 로그인은 iOS 또는 Android 앱에서 이용해주세요.');
  }

  const rawNonce = Crypto.randomUUID();
  const hashedNonce = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, rawNonce);
  const { GoogleOneTapSignIn, isCancelledResponse, isSuccessResponse } =
    await getGoogleSignInSdk(hashedNonce);

  await GoogleOneTapSignIn.checkPlayServices(true);
  // Always request a fresh token: iOS silent sign-in may return a cached token with an old nonce.
  const response = await GoogleOneTapSignIn.presentExplicitSignIn();

  if (isCancelledResponse(response)) {
    const cancellationError = new Error('로그인이 취소되었습니다.');
    Object.assign(cancellationError, { code: 'SIGN_IN_CANCELLED' });
    throw cancellationError;
  }

  if (!isSuccessResponse(response) || !response.data.idToken) {
    throw new Error('Google ID 토큰을 받지 못했습니다. 다시 시도해주세요.');
  }

  const { data, error } = await supabase.auth.signInWithIdToken({
    provider: 'google',
    token: response.data.idToken,
    nonce: rawNonce
  });

  if (error) {
    throw getIdTokenSignInError('Google', error);
  }

  const session = await verifySupabaseSession(requireSession(data.session), 'google');
  await syncProfile(session, {
    avatarUrl: response.data.user.photo,
    nickname: response.data.user.name
  });

  return session;
}

/** iOS Apple 로그인 계정인지. 회원탈퇴 때 Apple 연결 해제가 필요한지 판단한다. */
export function needsAppleRevocation(session: Session | null) {
  return Platform.OS === 'ios' && session !== null && getUserProviders(session.user).has('apple');
}

// App Store 5.1.1(v): Apple 로그인 계정을 탈퇴시키면 Apple 토큰도 해지해야 한다. Apple 토큰을 저장하지
// 않으려고 탈퇴 직전에 일회용 authorization code(5분 유효)를 새로 받아 서버로 보낸다 (DEC-33).
export async function requestAppleAuthorizationCode() {
  const credential = await AppleAuthentication.signInAsync({ requestedScopes: [] });

  if (!credential.authorizationCode) {
    throw new Error('Apple 확인 정보를 받지 못했어요.');
  }

  return credential.authorizationCode;
}

// 온보딩 화면의 3탭 제스처로 진입하는 앱스토어 심사용 데모 로그인.
export async function signInWithReviewAccount() {
  const { data, error } = await supabase.auth.signInWithPassword({
    email: REVIEW_ACCOUNT_EMAIL,
    password: REVIEW_ACCOUNT_PASSWORD
  });

  if (error) {
    throw error;
  }

  return requireSession(data.session);
}

export async function signOutSocialSession(session: Session | null) {
  const provider = session?.user.app_metadata.provider;

  const { error } = await supabase.auth.signOut();

  if (error) {
    throw error;
  }

  if (provider === 'kakao') {
    try {
      await kakaoLogout();
    } catch (error) {
      console.warn('카카오 SDK 로그아웃을 완료하지 못했습니다.', error);
    }
  }

  if (provider === 'google') {
    try {
      const { GoogleOneTapSignIn } = await getGoogleSignInSdk();
      await GoogleOneTapSignIn.signOut();
    } catch (error) {
      console.warn('Google SDK 로그아웃을 완료하지 못했습니다.', error);
    }
  }
}
