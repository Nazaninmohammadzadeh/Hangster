import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';

import { JoinForm } from '@/components/join-form';
import { SiteHeader } from '@/components/site-header';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('join');
  return { title: t('metaTitle') };
}

function firstValue(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value) ?? '';
}

/** /join (optionally /join?code=483921): join a live room from the browser. */
export default async function JoinPage({ searchParams }: PageProps<'/join'>) {
  const params = await searchParams;
  const t = await getTranslations('join');

  return (
    <div className="flex flex-1 flex-col">
      <SiteHeader />
      <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-6 px-6 pt-6 pb-16">
        <h1 className="text-3xl font-extrabold tracking-tight">{t('title')}</h1>
        <JoinForm initialCode={firstValue(params.code)} />
      </main>
    </div>
  );
}
