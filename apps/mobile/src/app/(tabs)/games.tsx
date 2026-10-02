import { useTranslation } from 'react-i18next';

import { EmptyState } from '@/components/empty-state';

export default function GamesRoute() {
  const { t } = useTranslation();

  return (
    <EmptyState
      emoji="🎮"
      title={t('placeholder.games.title')}
      description={t('placeholder.games.description')}
      badge={t('placeholder.badge')}
    />
  );
}
