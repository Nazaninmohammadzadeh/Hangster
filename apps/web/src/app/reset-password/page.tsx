import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';

import { ResetPasswordForm } from '@/components/reset-password-form';
import { SiteHeader } from '@/components/site-header';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('resetPassword');
  return {
    title: t('metaTitle'),
    // One-time links must never be indexed.
    robots: { index: false, follow: false },
  };
}

function firstValue(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value) ?? '';
}

/** Opened from the password reset email: /reset-password?uid=…&token=… */
export default async function ResetPasswordPage({ searchParams }: PageProps<'/reset-password'>) {
  const params = await searchParams;
  const t = await getTranslations('resetPassword');

  return (
    <div className="flex flex-1 flex-col">
      <SiteHeader />
      <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-6 px-6 pt-6 pb-16">
        <h1 className="text-3xl font-extrabold tracking-tight">{t('title')}</h1>
        <ResetPasswordForm uid={firstValue(params.uid)} token={firstValue(params.token)} />
      </main>
    </div>
  );
}
