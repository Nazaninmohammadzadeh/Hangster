import { useTranslation } from 'react-i18next';
import { Alert, Platform, Pressable, ScrollView, Share, StyleSheet, View } from 'react-native';

import { Avatar } from '@/components/avatar';
import { Button } from '@/components/button';
import { Notice } from '@/components/notice';
import { ThemedText } from '@/components/themed-text';
import { MaxContentWidth, MinTouchTarget, Radius, Spacing } from '@/constants/theme';
import { useCountdown } from '@/hooks/use-countdown';
import { useGameAction } from '@/hooks/use-game';
import { useLiveGameSocket } from '@/hooks/use-live-game';
import { useTheme } from '@/hooks/use-theme';
import { describeError } from '@/lib/api/error-messages';
import {
  gamesApi,
  OVER_STATES,
  type GameCredential,
  type GameState,
  type RoomPlayer,
} from '@/lib/api/games';
import type { SocketStatus } from '@/lib/realtime/game-socket';

import { LiveQuestion } from './live-question';
import { FinalResults, Leaderboard } from './live-standings';
import { GroupResultsView } from './live-vote';

type LiveRoomProps = {
  game: GameState;
  credential: GameCredential | null;
  onLeave: () => void;
};

/**
 * A live room: lobby → synchronized countdown → questions with reveal and leaderboard →
 * final results. Every screen shows the state the server sent last; the server moves on.
 */
export function LiveRoom({ game, credential, onLeave }: LiveRoomProps) {
  const { t } = useTranslation();
  const over = OVER_STATES.includes(game.state) || game.me.left;
  const token = credential?.kind === 'player' ? credential.token : null;
  const status = useLiveGameSocket(game.id, token, !over);

  if (game.me.left) {
    return <RoomMessage message={t('room.youLeft')} onDone={onLeave} />;
  }
  if (game.state === 'abandoned') {
    return <RoomMessage message={t('room.closedByHost')} onDone={onLeave} />;
  }
  if (game.state === 'cancelled') {
    return <RoomMessage message={t('play.cancelled')} onDone={onLeave} />;
  }
  if (game.state === 'finished') {
    return game.scored ? (
      <FinalResults game={game} onDone={onLeave} />
    ) : (
      <GroupResultsView game={game} onDone={onLeave} />
    );
  }
  if (!credential) {
    return <RoomMessage message={t('play.unavailable.description')} onDone={onLeave} />;
  }
  return <Room game={game} credential={credential} status={status} onLeave={onLeave} />;
}

function Room({
  game,
  credential,
  status,
  onLeave,
}: {
  game: GameState;
  credential: GameCredential;
  status: SocketStatus;
  onLeave: () => void;
}) {
  const { t, i18n } = useTranslation();
  const leave = useGameAction(game.id, () => gamesApi.leave(game.id, credential));
  if (!game.room) {
    return null;
  }
  const isHost = game.me.is_host;
  const inPlay = game.state !== 'lobby' && game.state !== 'countdown';

  const confirmLeave = () => {
    const title = isHost ? t('room.closeTitle') : t('room.leaveTitle');
    const message = isHost ? t('room.closeMessage') : t('room.leaveMessage');
    // Awaited, not a mutate() callback: leaving unmounts the room before callbacks run.
    const leaveRoom = async () => {
      try {
        await leave.mutateAsync(undefined);
      } catch {
        // Offline: the server notices when the socket goes away; the player can still go.
      }
      onLeave();
    };
    if (Platform.OS === 'web') {
      if (window.confirm(`${title}\n${message}`)) {
        void leaveRoom();
      }
      return;
    }
    Alert.alert(title, message, [
      { text: t('room.stay'), style: 'cancel' },
      {
        text: isHost ? t('room.close') : t('room.leave'),
        style: 'destructive',
        onPress: () => void leaveRoom(),
      },
    ]);
  };

  return (
    <ScrollView contentContainerStyle={styles.content}>
      <View style={styles.header}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={isHost ? t('room.close') : t('room.leave')}
          hitSlop={8}
          onPress={confirmLeave}
          style={styles.headerButton}>
          <ThemedText type="subtitle">✕</ThemedText>
        </Pressable>
        <ThemedText type="defaultBold" numberOfLines={1} style={styles.flex}>
          {inPlay
            ? t('play.questionOf', { number: game.question_number, count: game.question_count })
            : game.quiz.title}
        </ThemedText>
        {inPlay && game.me.plays && game.scored ? (
          <ThemedText type="defaultBold">
            {t('play.score', { score: new Intl.NumberFormat(i18n.language).format(game.score) })}
          </ThemedText>
        ) : null}
      </View>

      {status === 'reconnecting' ? <Notice tone="info" message={t('room.reconnecting')} /> : null}

      {game.state === 'leaderboard' ? (
        <Leaderboard game={game} credential={credential} />
      ) : game.question && inPlay ? (
        // A new key per question resets the picked answer and its request.
        <LiveQuestion
          key={game.question.number}
          game={game}
          question={game.question}
          credential={credential}
        />
      ) : (
        <Lobby game={game} credential={credential} />
      )}
    </ScrollView>
  );
}

/** Before the first question: the code to share, who is here, start (host) or wait. */
function Lobby({ game, credential }: { game: GameState; credential: GameCredential }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const start = useGameAction(game.id, () => gamesApi.start(game.id, credential));
  const room = game.room!;
  const isHost = game.me.is_host;
  const enoughPlayers = game.players.length >= room.min_players;
  const host = room.host;

  return (
    <>
      {game.state === 'lobby' ? (
        <View
          style={[
            styles.codeCard,
            { backgroundColor: theme.backgroundElement, borderColor: theme.border },
          ]}>
          <ThemedText type="smallBold" themeColor="textSecondary">
            {t('room.code')}
          </ThemedText>
          <ThemedText
            type="display"
            accessibilityLabel={`${t('room.code')}: ${room.code.split('').join(' ')}`}
            style={styles.code}>
            {room.code.slice(0, 3)} {room.code.slice(3)}
          </ThemedText>
          <Button
            label={t('room.share')}
            variant="secondary"
            onPress={() =>
              void Share.share({ message: t('room.shareMessage', { code: room.code }) })
            }
          />
        </View>
      ) : (
        <Countdown key={game.phase_ends_at} endsAt={game.phase_ends_at} />
      )}

      {host && !host.plays ? (
        <ThemedText themeColor="textSecondary" style={styles.center}>
          {t('room.screenHost', { name: host.nickname })}
        </ThemedText>
      ) : null}
      {game.state === 'lobby' && host && !host.online && !isHost ? (
        <Notice tone="info" message={t('room.hostOffline')} />
      ) : null}

      <View style={styles.section}>
        <ThemedText type="subtitle" accessibilityRole="header">
          {t('room.players', { count: game.players.length, max: room.max_players })}
        </ThemedText>
        {game.players.map((player) => (
          <PlayerRow key={player.id} player={player} isYou={player.id === game.me.id} />
        ))}
      </View>

      {game.state === 'lobby' ? (
        isHost ? (
          <View style={styles.section}>
            {start.isError ? <Notice tone="error" message={describeError(start.error, t)} /> : null}
            <Button
              label={t('room.start')}
              disabled={!enoughPlayers}
              loading={start.isPending}
              onPress={() => start.mutate(undefined)}
            />
            {!enoughPlayers ? (
              <ThemedText type="small" themeColor="textSecondary" style={styles.center}>
                {t('room.needPlayers', { count: room.min_players })}
              </ThemedText>
            ) : null}
          </View>
        ) : (
          <ThemedText themeColor="textSecondary" style={styles.center}>
            {t('room.waitingForHost')}
          </ThemedText>
        )
      ) : null}
    </>
  );
}

/** 3-2-1 on the server clock: every device reaches zero together. */
function Countdown({ endsAt }: { endsAt: string | null }) {
  const { t } = useTranslation();
  const remaining = useCountdown(endsAt);
  if (remaining > 0) {
    return (
      <View style={styles.countdown} accessibilityLiveRegion="polite">
        <ThemedText type="smallBold" themeColor="textSecondary">
          {t('room.startsIn')}
        </ThemedText>
        <ThemedText type="display" style={styles.bigNumber}>
          {Math.ceil(remaining / 1000)}
        </ThemedText>
      </View>
    );
  }
  // The first question arrives from the server in a moment.
  return (
    <View style={styles.countdown} accessibilityLiveRegion="polite">
      <ThemedText type="title" accessibilityRole="header" style={styles.center}>
        {t('room.getReady')}
      </ThemedText>
    </View>
  );
}

function PlayerRow({ player, isYou }: { player: RoomPlayer; isYou: boolean }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const badges = [player.is_host ? t('room.host') : null, isYou ? t('room.you') : null].filter(
    Boolean,
  );
  const presence = player.online ? t('room.online') : t('room.offline');

  return (
    <View
      accessible
      accessibilityLabel={[player.nickname, ...badges, presence].join(', ')}
      style={[styles.player, { borderColor: theme.border }]}>
      <Avatar avatar={player.avatar} size={40} />
      <View style={styles.flex}>
        <ThemedText type="defaultBold" numberOfLines={1}>
          {player.nickname}
        </ThemedText>
        {badges.length ? (
          <ThemedText type="caption" themeColor="textSecondary">
            {badges.join(' · ')}
          </ThemedText>
        ) : null}
      </View>
      <View style={styles.presence}>
        <View
          style={[
            styles.dot,
            { backgroundColor: player.online ? theme.success : theme.textSecondary },
          ]}
        />
        <ThemedText type="caption" themeColor={player.online ? 'success' : 'textSecondary'}>
          {presence}
        </ThemedText>
      </View>
    </View>
  );
}

function RoomMessage({ message, onDone }: { message: string; onDone: () => void }) {
  const { t } = useTranslation();
  return (
    <View style={styles.centered}>
      <ThemedText type="subtitle" accessibilityRole="header" style={styles.center}>
        {message}
      </ThemedText>
      <Button label={t('play.done')} onPress={onDone} />
    </View>
  );
}

const styles = StyleSheet.create({
  content: {
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
    padding: Spacing.four,
    paddingTop: Spacing.two,
    gap: Spacing.four,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  headerButton: {
    minWidth: MinTouchTarget,
    minHeight: MinTouchTarget,
    alignItems: 'center',
    justifyContent: 'center',
  },
  flex: {
    flex: 1,
  },
  codeCard: {
    alignItems: 'center',
    gap: Spacing.two,
    borderRadius: Radius.xl,
    borderWidth: StyleSheet.hairlineWidth,
    padding: Spacing.four,
  },
  code: {
    letterSpacing: 4,
    fontVariant: ['tabular-nums'],
  },
  section: {
    gap: Spacing.two,
  },
  player: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: Spacing.two,
  },
  presence: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.one,
  },
  dot: {
    width: 10,
    height: 10,
    borderRadius: Radius.pill,
  },
  countdown: {
    alignItems: 'center',
    gap: Spacing.two,
    paddingVertical: Spacing.four,
  },
  bigNumber: {
    fontSize: 72,
    lineHeight: 84,
    fontVariant: ['tabular-nums'],
  },
  center: {
    textAlign: 'center',
  },
  centered: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.three,
    padding: Spacing.four,
  },
});
