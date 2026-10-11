import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';

import { RoomView } from '@/components/room-view';
import { SiteHeader } from '@/components/site-header';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('room');
  // Rooms are private and short-lived: never indexed.
  return { title: t('metaTitle'), robots: { index: false, follow: false } };
}

export default async function RoomPage({ params }: PageProps<'/room/[id]'>) {
  const { id } = await params;

  return (
    <div className="flex flex-1 flex-col">
      <SiteHeader />
      {/* Wide enough for a shared screen; player views keep a phone-sized column. */}
      <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-6 px-6 pt-6 pb-16">
        <RoomView gameId={id} />
      </main>
    </div>
  );
}
