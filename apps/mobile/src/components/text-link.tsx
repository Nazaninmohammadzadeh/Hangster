import { Pressable, StyleSheet } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { MinTouchTarget } from '@/constants/theme';

type TextLinkProps = {
  label: string;
  onPress: () => void;
};

/** Inline text action with a full-size touch target. */
export function TextLink({ label, onPress }: TextLinkProps) {
  return (
    <Pressable accessibilityRole="link" hitSlop={8} onPress={onPress} style={styles.link}>
      <ThemedText type="smallBold" themeColor="primary">
        {label}
      </ThemedText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  link: {
    minHeight: MinTouchTarget,
    justifyContent: 'center',
    alignSelf: 'flex-start',
  },
});
