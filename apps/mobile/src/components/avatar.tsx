import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import type { Avatar as AvatarData } from '@/lib/api/auth';

type AvatarProps = {
  avatar: AvatarData | null;
  size?: number;
};

const GUEST_AVATAR: AvatarData = { key: 'guest', emoji: '🙂', color: '#8B8796' };

/** Preset emoji avatar on a colored circle. Decorative: names are announced elsewhere. */
export function Avatar({ avatar, size = 56 }: AvatarProps) {
  const { emoji, color } = avatar ?? GUEST_AVATAR;

  return (
    <View
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      style={[
        styles.circle,
        { width: size, height: size, borderRadius: size / 2, backgroundColor: color },
      ]}>
      <ThemedText style={{ fontSize: size * 0.5, lineHeight: size * 0.62 }}>{emoji}</ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  circle: {
    alignItems: 'center',
    justifyContent: 'center',
  },
});
