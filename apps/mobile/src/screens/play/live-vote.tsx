import { useTranslation } from 'react-i18next';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import Animated, { cubicBezier, useReducedMotion } from 'react-native-reanimated';

import { Avatar } from '@/components/avatar';
import { Button } from '@/components/button';
import { QuizCoverArt } from '@/components/quiz/quiz-cover-art';
import { ThemedText } from '@/components/themed-text';
import { MaxContentWidth, MinTouchTarget, Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import type { GameMode } from '@/lib/api/catalog';
import type { GameOption, GameState, Reveal, Voter } from '@/lib/api/games';

/** Strong ease-out: the bar arrives fast and settles (results appear, they don't crawl). */
const EASE_OUT = cubicBezier(0.23, 1, 0.32, 1);
const MAX_AVATARS = 8;

type ChoiceCardsProps = {
  options: GameOption[];
  picked: string | null;
  locked: boolean;
  onPick: (optionId: string) => void;
};

/** This or That: the choices side by side as big cards, "or" between them. */
export function ChoiceCards({ options, picked, locked, onPick }: ChoiceCardsProps) {
  const { t } = useTranslation();
  const theme = useTheme();

  return (
    <View style={styles.cards}>
      {options.map((option, index) => {
        const isPicked = option.id === picked;
        return (
          <View key={option.id} style={styles.cardSlot}>
            {index > 0 ? (
              <View style={[styles.or, { backgroundColor: theme.background }]}>
                <ThemedText type="smallBold" themeColor="textSecondary">
                  {t('vote.or')}
                </ThemedText>
              </View>
            ) : null}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={option.text}
              aria-disabled={locked}
              aria-selected={isPicked}
              disabled={locked}
              onPress={() => onPick(option.id)}
              style={({ pressed }) => [
                styles.card,
                {
                  borderColor: isPicked ? theme.primary : theme.border,
                  backgroundColor: isPicked ? theme.backgroundSelected : theme.backgroundElement,
                },
                locked && !isPicked && picked !== null && styles.dimmed,
                pressed && styles.pressed,
              ]}>
              <ThemedText type="subtitle" style={styles.center}>
                {option.text}
              </ThemedText>
            </Pressable>
          </View>
        );
      })}
    </View>
  );
}

/** How the room split: the share of each choice (animated in), its voters, majority or not. */
export function VoteSplit({
  mode,
  options,
  reveal,
  selected,
}: {
  mode: GameMode;
  options: GameOption[];
  reveal: Reveal;
  selected: string | null;
}) {
  const { t } = useTranslation();
  const theme = useTheme();
  const winner = options.find((option) => option.id === reveal.majority_option);
  // The room's choice, in the mode's own words ("The room would rather: Fly").
  const lead = winner
    ? t(mode === 'would_you_rather' ? 'vote.leadWouldYouRather' : 'vote.leadPicked', {
        option: winner.text,
      })
    : null;
  const message =
    selected === null
      ? t('vote.noVote')
      : reveal.majority_option === null
        ? t('vote.tie')
        : selected === reveal.majority_option
          ? t('vote.withMajority')
          : t('vote.inMinority');

  return (
    <View style={styles.block}>
      {lead ? (
        <ThemedText type="smallBold" themeColor="textSecondary" style={styles.center}>
          {lead}
        </ThemedText>
      ) : null}
      <ThemedText
        type="subtitle"
        accessibilityRole="alert"
        accessibilityLiveRegion="polite"
        style={styles.center}>
        {message}
      </ThemedText>
      {reveal.distribution.map((item) => {
        const option = options.find((candidate) => candidate.id === item.option_id);
        const leads = item.option_id === reveal.majority_option;
        const mine = item.option_id === selected;
        return (
          <View
            key={item.option_id}
            testID="vote-share"
            style={[
              styles.share,
              {
                borderColor: mine ? theme.primary : theme.border,
                backgroundColor: theme.backgroundElement,
              },
            ]}>
            <View
              accessible
              accessibilityLabel={t('vote.share', {
                option: option?.text ?? '',
                percent: item.percent,
                count: item.count,
              })}
              style={styles.shareHead}>
              <ThemedText type="defaultBold" style={styles.flex} numberOfLines={2}>
                {option?.text}
              </ThemedText>
              <ThemedText type="subtitle">{item.percent}%</ThemedText>
            </View>
            <VoteBar percent={item.percent} color={leads ? theme.primary : theme.textSecondary} />
            <Voters voters={item.voters ?? []} />
          </View>
        );
      })}
    </View>
  );
}

/** A share of the vote: grows from 0 when it appears (unless reduced motion is on). */
export function VoteBar({ percent, color }: { percent: number; color: string }) {
  const theme = useTheme();
  const reduced = useReducedMotion();
  const width = `${percent}%` as const;

  return (
    <View style={[styles.track, { backgroundColor: theme.backgroundSelected }]}>
      <Animated.View
        style={[
          styles.fill,
          { width, backgroundColor: color },
          reduced
            ? null
            : {
                animationName: { from: { width: '0%' }, to: { width } },
                animationDuration: '400ms',
                animationTimingFunction: EASE_OUT,
              },
        ]}
      />
    </View>
  );
}

function Voters({ voters }: { voters: Voter[] }) {
  if (!voters.length) {
    return null;
  }
  const shown = voters.slice(0, MAX_AVATARS);
  return (
    <View
      style={styles.voters}
      accessible
      accessibilityLabel={voters.map((voter) => voter.nickname).join(', ')}>
      {shown.map((voter) => (
        <Avatar key={voter.id} avatar={voter.avatar} size={28} />
      ))}
      {voters.length > shown.length ? (
        <ThemedText type="smallBold" themeColor="textSecondary">
          +{voters.length - shown.length}
        </ThemedText>
      ) : null}
    </View>
  );
}

/** The end of an opinion game: the group's highlights, this player's numbers, every split. */
export function GroupResultsView({ game, onDone }: { game: GameState; onDone: () => void }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const group = game.group_results;
  const mine = game.my_results;
  if (!group) {
    return null;
  }
  const question = (number: number | null) =>
    group.questions.find((item) => item.number === number);
  const united = question(group.most_united);
  const divided = question(group.most_divisive);
  const top = (item: NonNullable<typeof united>) =>
    item.options.reduce((best, option) => (option.percent > best.percent ? option : best));

  return (
    <ScrollView contentContainerStyle={styles.content}>
      <QuizCoverArt cover={game.quiz.cover} size="md" />
      <View style={styles.heading}>
        <ThemedText type="title" accessibilityRole="header">
          {t('vote.groupResults')}
        </ThemedText>
        <ThemedText themeColor="textSecondary">{game.quiz.title}</ThemedText>
      </View>

      {mine ? (
        <View style={[styles.panel, { borderColor: theme.primary }]} accessible>
          <ThemedText type="smallBold" themeColor="textSecondary">
            {t('vote.yourResults')}
          </ThemedText>
          <ThemedText type="defaultBold">
            {t('vote.withMajorityCount', { count: mine.with_majority, total: mine.votes })}
          </ThemedText>
          {mine.best_match ? (
            <ThemedText>
              {t('vote.bestMatch', {
                name: mine.best_match.player.nickname,
                same: mine.best_match.same,
                of: mine.best_match.of,
              })}
            </ThemedText>
          ) : null}
        </View>
      ) : null}

      {group.best_pair ? (
        <View style={[styles.panel, { borderColor: theme.border }]} accessible>
          <View style={styles.voters}>
            {group.best_pair.players.map((player) => (
              <Avatar key={player.id} avatar={player.avatar} size={36} />
            ))}
          </View>
          <ThemedText type="defaultBold">
            {t('vote.bestPair', {
              a: group.best_pair.players[0].nickname,
              b: group.best_pair.players[1].nickname,
            })}
          </ThemedText>
          <ThemedText themeColor="textSecondary">
            {t('vote.agreed', { same: group.best_pair.same, of: group.best_pair.of })}
          </ThemedText>
        </View>
      ) : null}

      {united ? (
        <Highlight label={t('vote.mostUnited')} text={united.text} options={[top(united)]} />
      ) : null}
      {divided && divided.number !== united?.number ? (
        <Highlight label={t('vote.mostDivisive')} text={divided.text} options={divided.options} />
      ) : null}

      <View style={styles.block}>
        <ThemedText type="subtitle" accessibilityRole="header">
          {t('vote.allQuestions')}
        </ThemedText>
        {group.questions.map((item) => (
          <View key={item.number} style={[styles.recap, { borderColor: theme.border }]}>
            <ThemedText type="defaultBold">
              {item.number}. {item.text}
            </ThemedText>
            {item.options.map((option) => (
              <View
                key={option.id}
                style={styles.recapRow}
                accessible
                accessibilityLabel={t('vote.share', {
                  option: option.text,
                  percent: option.percent,
                  count: option.count,
                })}>
                <ThemedText
                  type="small"
                  style={styles.recapLabel}
                  numberOfLines={1}
                  themeColor={option.id === item.selected_option ? 'primary' : 'text'}>
                  {option.text}
                </ThemedText>
                <View style={styles.flex}>
                  <VoteBar
                    percent={option.percent}
                    color={option.id === item.majority_option ? theme.primary : theme.textSecondary}
                  />
                </View>
                <ThemedText type="smallBold" style={styles.recapPercent}>
                  {option.percent}%
                </ThemedText>
              </View>
            ))}
          </View>
        ))}
      </View>

      <Button label={t('play.done')} onPress={onDone} />
    </ScrollView>
  );
}

function Highlight({
  label,
  text,
  options,
}: {
  label: string;
  text: string;
  /** The winning choice (most united) or every choice (most divided). */
  options: { text: string; percent: number }[];
}) {
  const theme = useTheme();
  return (
    <View style={[styles.panel, { borderColor: theme.border }]} accessible>
      <ThemedText type="smallBold" themeColor="textSecondary">
        {label}
      </ThemedText>
      <ThemedText type="defaultBold">{text}</ThemedText>
      <ThemedText>
        {options.map((option) => `${option.text} ${option.percent}%`).join(' · ')}
      </ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  cards: {
    flexDirection: 'row',
    gap: Spacing.three,
  },
  cardSlot: {
    flex: 1,
  },
  card: {
    minHeight: MinTouchTarget * 3,
    borderWidth: 2,
    borderRadius: Radius.xl,
    padding: Spacing.three,
    alignItems: 'center',
    justifyContent: 'center',
  },
  or: {
    position: 'absolute',
    left: -Spacing.three / 2 - 20, // centred in the gap between the cards
    top: '50%',
    width: 40,
    height: 28,
    marginTop: -14,
    borderRadius: Radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 1,
  },
  dimmed: {
    opacity: 0.55,
  },
  pressed: {
    transform: [{ scale: 0.97 }],
  },
  center: {
    textAlign: 'center',
  },
  block: {
    gap: Spacing.two,
  },
  share: {
    borderWidth: 2,
    borderRadius: Radius.lg,
    padding: Spacing.three,
    gap: Spacing.two,
  },
  shareHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  flex: {
    flex: 1,
  },
  track: {
    height: 12,
    borderRadius: Radius.pill,
    overflow: 'hidden',
  },
  // Absolutely positioned and childless: animating its width re-lays out nothing else.
  fill: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    borderRadius: Radius.pill,
  },
  voters: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: Spacing.one,
  },
  content: {
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
    padding: Spacing.four,
    gap: Spacing.four,
  },
  heading: {
    alignItems: 'center',
    gap: Spacing.one,
  },
  panel: {
    borderWidth: 2,
    borderRadius: Radius.lg,
    padding: Spacing.three,
    gap: Spacing.one,
  },
  recap: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: Spacing.two,
    gap: Spacing.one,
  },
  recapRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  recapLabel: {
    width: '30%',
  },
  recapPercent: {
    minWidth: 40,
    textAlign: 'right',
  },
});
