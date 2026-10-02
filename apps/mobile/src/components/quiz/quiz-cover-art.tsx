import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';

import { Radius } from '@/constants/theme';
import type { QuizCover } from '@/lib/api/catalog';

const SIZES = {
  sm: { width: 56, height: 56, emoji: 28, radius: Radius.md },
  md: { width: '100%', height: 104, emoji: 44, radius: Radius.lg },
  lg: { width: '100%', height: 176, emoji: 76, radius: Radius.xl },
} as const;

type QuizCoverArtProps = {
  cover: QuizCover;
  size?: keyof typeof SIZES;
  style?: StyleProp<ViewStyle>;
};

/** Emoji on the quiz's color (image covers come with uploads). Decorative for screen readers. */
export function QuizCoverArt({ cover, size = 'md', style }: QuizCoverArtProps) {
  const dimensions = SIZES[size];

  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[
        styles.cover,
        {
          width: dimensions.width,
          height: dimensions.height,
          borderRadius: dimensions.radius,
          backgroundColor: cover.color,
        },
        style,
      ]}>
      <Text style={{ fontSize: dimensions.emoji, lineHeight: Math.round(dimensions.emoji * 1.25) }}>
        {cover.emoji}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  cover: {
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
});
