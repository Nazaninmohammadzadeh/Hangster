import { useTranslation } from 'react-i18next';

import { EmptyState } from '@/components/empty-state';

export default function CreateRoute() {
  const { t } = useTranslation();

  return (
    <EmptyState
      emoji="✨"
      title={t('placeholder.create.title')}
      description={t('placeholder.create.description')}
      badge={t('placeholder.badge')}
    />
  );
}
