import { StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { Button } from '@/components/button';
import { Card } from '@/components/card';
import { ThemedText } from '@/components/themed-text';
import { Radius, Spacing, type ThemeColor } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

import type { RowCheck, StatusSummary, StatusView } from './status-view';

type SystemStatusCardProps = {
  apiUrl: string;
  view: StatusView;
  isRefreshing: boolean;
  onRetry: () => void;
};

const SUMMARY_STYLE: Record<StatusSummary, { symbol: string; color: ThemeColor }> = {
  checking: { symbol: '…', color: 'textSecondary' },
  ok: { symbol: '✓', color: 'success' },
  degraded: { symbol: '!', color: 'warning' },
  unreachable: { symbol: '✕', color: 'danger' },
};

const CHECK_STYLE: Record<RowCheck['state'], { symbol: string; color: ThemeColor }> = {
  pending: { symbol: '…', color: 'textSecondary' },
  unknown: { symbol: '–', color: 'textSecondary' },
  ok: { symbol: '✓', color: 'success' },
  error: { symbol: '✕', color: 'danger' },
};

const SUMMARY_TEXT_KEY: Record<StatusSummary, string> = {
  checking: 'status.checking',
  ok: 'status.allOk',
  degraded: 'status.degraded',
  unreachable: 'status.unreachable',
};

export function SystemStatusCard({ apiUrl, view, isRefreshing, onRetry }: SystemStatusCardProps) {
  const { t } = useTranslation();
  const theme = useTheme();
  const summaryStyle = SUMMARY_STYLE[view.summary];
  const summaryText = t(SUMMARY_TEXT_KEY[view.summary]);

  const checkText = (check: RowCheck) => {
    const state = t(`status.state.${check.state}`);
    return check.state === 'ok'
      ? `${state} · ${t('status.latency', { ms: Math.round(check.latencyMs) })}`
      : state;
  };

  const offsetText =
    view.clockOffsetMs === null
      ? t('status.notAvailable')
      : t('status.offset', { sign: view.clockOffsetMs > 0 ? '+' : '', ms: view.clockOffsetMs });

  return (
    <Card testID="system-status-card">
      <View style={styles.header}>
        <ThemedText type="subtitle" accessibilityRole="header">
          {t('status.title')}
        </ThemedText>
        <ThemedText type="caption" themeColor="textSecondary">
          {t('status.subtitle')}
        </ThemedText>
      </View>

      <View
        testID="system-status-summary"
        accessible
        accessibilityLabel={summaryText}
        style={[styles.summary, { backgroundColor: theme.background }]}>
        <ThemedText type="defaultBold" themeColor={summaryStyle.color}>
          {summaryStyle.symbol}
        </ThemedText>
        <ThemedText type="defaultBold" style={styles.flex}>
          {summaryText}
        </ThemedText>
      </View>
      {view.summary === 'unreachable' ? (
        <ThemedText type="small" themeColor="textSecondary">
          {t('status.unreachableHint')}
        </ThemedText>
      ) : null}

      <View style={styles.rows}>
        {view.rows.map(({ key, check }) => {
          const label = t(`status.rows.${key}`);
          const value = checkText(check);
          const style = CHECK_STYLE[check.state];
          return (
            <View key={key}>
              <View
                testID={`status-row-${key}`}
                accessible
                accessibilityLabel={`${label}: ${value}`}
                style={styles.row}>
                <ThemedText type="small">{label}</ThemedText>
                <ThemedText type="smallBold" themeColor={style.color}>
                  {`${style.symbol} ${value}`}
                </ThemedText>
              </View>
              {check.state === 'error' && check.detail ? (
                <ThemedText type="caption" themeColor="textSecondary" numberOfLines={2}>
                  {check.detail}
                </ThemedText>
              ) : null}
            </View>
          );
        })}
        <View
          testID="status-row-clockOffset"
          accessible
          accessibilityLabel={`${t('status.rows.clockOffset')}: ${offsetText}`}
          style={styles.row}>
          <ThemedText type="small">{t('status.rows.clockOffset')}</ThemedText>
          <ThemedText type="smallBold">{offsetText}</ThemedText>
        </View>
      </View>

      <View style={[styles.urlBox, { borderColor: theme.border }]}>
        <ThemedText type="caption" themeColor="textSecondary">
          {t('status.backendUrl')}
        </ThemedText>
        <ThemedText type="code" selectable testID="status-backend-url">
          {apiUrl}
        </ThemedText>
      </View>

      <Button
        label={t('status.retry')}
        variant="secondary"
        loading={isRefreshing}
        onPress={onRetry}
      />
    </Card>
  );
}

const styles = StyleSheet.create({
  header: {
    gap: Spacing.half,
  },
  summary: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    borderRadius: Radius.md,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
  },
  flex: {
    flex: 1,
  },
  rows: {
    gap: Spacing.two,
  },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    minHeight: 28,
  },
  urlBox: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: Spacing.two,
    gap: Spacing.half,
  },
});
