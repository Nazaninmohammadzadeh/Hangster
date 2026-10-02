import type { useRouter } from 'expo-router';

type AppRouter = ReturnType<typeof useRouter>;

/** Close the current modal, or go home when it was opened directly (deep link / reload). */
export function closeModal(router: AppRouter): void {
  if (router.canGoBack()) {
    router.back();
  } else {
    router.replace('/');
  }
}
