import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { MinTouchTarget, Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import type { GameOption, QuestionResult } from '@/lib/api/games';

const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F'];

type AnswerOptionsProps = {
  options: GameOption[];
  /** The option this player picked (sent or being sent). */
  picked: string | null;
  sending: boolean;
  locked: boolean;
  /** Present once the server has ended the question. */
  result: QuestionResult | null;
  onPick: (optionId: string) => void;
};

/** Options as large buttons; after the question ends, the right and wrong ones are marked. */
export function AnswerOptions({
  options,
  picked,
  sending,
  locked,
  result,
  onPick,
}: AnswerOptionsProps) {
  const { t } = useTranslation();
  const theme = useTheme();

  return (
    <View style={styles.list}>
      {options.map((option, index) => {
        const letter = LETTERS[index] ?? String(index + 1);
        const isPicked = option.id === picked;
        const isCorrect = result?.correct_option === option.id;
        const isWrongPick = result !== null && isPicked && !isCorrect;
        const borderColor = isCorrect
          ? theme.success
          : isWrongPick
            ? theme.danger
            : isPicked
              ? theme.primary
              : theme.border;
        const label = isCorrect
          ? t('play.optionCorrect', { letter, text: option.text })
          : isWrongPick
            ? t('play.optionYoursWrong', { letter, text: option.text })
            : t('play.option', { letter, text: option.text });

        return (
          <Pressable
            key={option.id}
            accessibilityRole="button"
            accessibilityLabel={label}
            aria-disabled={locked}
            aria-selected={isPicked}
            disabled={locked}
            onPress={() => onPick(option.id)}
            style={({ pressed }) => [
              styles.option,
              {
                borderColor,
                backgroundColor: isPicked ? theme.backgroundSelected : theme.backgroundElement,
              },
              result !== null && !isCorrect && !isPicked && styles.dimmed,
              pressed && styles.pressed,
            ]}>
            <View style={[styles.letter, { backgroundColor: borderColor }]}>
              <ThemedText
                type="smallBold"
                style={{
                  color: isCorrect || isWrongPick || isPicked ? theme.onPrimary : theme.text,
                }}>
                {letter}
              </ThemedText>
            </View>
            <ThemedText type="defaultBold" style={styles.text}>
              {option.text}
            </ThemedText>
            {isPicked && sending ? <ActivityIndicator color={theme.primary} /> : null}
            {isCorrect ? (
              <ThemedText type="defaultBold" themeColor="success">
                ✓
              </ThemedText>
            ) : isWrongPick ? (
              <ThemedText type="defaultBold" themeColor="danger">
                ✕
              </ThemedText>
            ) : null}
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  list: {
    gap: Spacing.two,
  },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
    minHeight: MinTouchTarget + 16,
    borderWidth: 2,
    borderRadius: Radius.lg,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
  },
  letter: {
    width: 32,
    height: 32,
    borderRadius: Radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  text: {
    flex: 1,
  },
  dimmed: {
    opacity: 0.55,
  },
  pressed: {
    transform: [{ scale: 0.98 }],
  },
});
