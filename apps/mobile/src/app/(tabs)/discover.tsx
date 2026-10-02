import { useTranslation } from 'react-i18next';

import { EmptyState } from '@/components/empty-state';

export default function DiscoverRoute() {
  const { t } = useTranslation();

  return (
    <EmptyState
      emoji="🧭"
      title={t('placeholder.discover.title')}
      description={t('placeholder.discover.description')}
      badge={t('placeholder.badge')}
    />
  );
}
