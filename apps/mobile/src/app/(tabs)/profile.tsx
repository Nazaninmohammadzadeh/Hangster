import { useTranslation } from 'react-i18next';

import { EmptyState } from '@/components/empty-state';

export default function ProfileRoute() {
  const { t } = useTranslation();

  return (
    <EmptyState
      emoji="🙂"
      title={t('placeholder.profile.title')}
      description={t('placeholder.profile.description')}
      badge={t('placeholder.badge')}
    />
  );
}
