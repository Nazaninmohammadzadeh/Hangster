import Link from 'next/link';
import { getTranslations } from 'next-intl/server';

import { SiteHeader } from '@/components/site-header';
import { SystemStatus } from '@/components/system-status';
import { SHOW_DIAGNOSTICS } from '@/lib/config';

export default async function HomePage() {
  const t = await getTranslations('home');

  return (
    <div className="flex flex-1 flex-col">
      <SiteHeader />

      <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-12 px-6 pb-16 lg:flex-row lg:items-start lg:gap-16 lg:pt-12">
        <section className="flex flex-1 flex-col gap-6">
          <p className="text-muted text-sm font-semibold tracking-wide uppercase">{t('eyebrow')}</p>
          <h1 className="text-5xl font-extrabold tracking-tight text-balance sm:text-6xl">
            {t('headline')}
          </h1>
          <p className="text-muted max-w-xl text-lg">{t('lede')}</p>
          <p className="text-muted">{t('foundationNote')}</p>
          <div className="flex flex-wrap gap-3">
            <Link
              href="/join"
              className="bg-primary text-on-primary focus-visible:outline-primary rounded-full px-6 py-3 font-bold focus-visible:outline-2 focus-visible:outline-offset-2">
              {t('joinCta')}
            </Link>
            <Link
              href="/host"
              className="border-border focus-visible:outline-primary rounded-full border-2 px-6 py-3 font-bold focus-visible:outline-2 focus-visible:outline-offset-2">
              {t('hostCta')}
            </Link>
          </div>
        </section>

        {SHOW_DIAGNOSTICS ? (
          <aside className="w-full lg:max-w-md">
            <SystemStatus />
          </aside>
        ) : null}
      </main>
    </div>
  );
}
