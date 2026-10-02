import Link from 'next/link';
import { getTranslations } from 'next-intl/server';

export async function SiteHeader() {
  const t = await getTranslations('home');

  return (
    <header className="mx-auto flex w-full max-w-6xl items-center px-6 py-6">
      <Link
        href="/"
        className="text-primary focus-visible:outline-primary rounded-md text-xl font-extrabold tracking-tight focus-visible:outline-2 focus-visible:outline-offset-4">
        {t('brand')}
      </Link>
    </header>
  );
}
