import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';

import { HostPicker } from '@/components/host-picker';
import { SiteHeader } from '@/components/site-header';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('host');
  return { title: t('metaTitle') };
}

/** /host: run a live game on this screen (laptop, TV); players join on their phones. */
export default async function HostPage() {
  const t = await getTranslations('host');

  return (
    <div className="flex flex-1 flex-col">
      <SiteHeader />
      <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-6 px-6 pt-6 pb-16">
        <h1 className="text-3xl font-extrabold tracking-tight">{t('title')}</h1>
        <p className="text-muted max-w-2xl">{t('intro')}</p>
        <HostPicker />
      </main>
    </div>
  );
}
