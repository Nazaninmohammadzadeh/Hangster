import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';

import { Avatar } from '@/components/avatar';
import { MinTouchTarget, Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import type { Avatar as AvatarData } from '@/lib/api/auth';

type AvatarPickerProps = {
  avatars: AvatarData[];
  selected: string;
  onSelect: (key: string) => void;
};

export function AvatarPicker({ avatars, selected, onSelect }: AvatarPickerProps) {
  const { t } = useTranslation();
  const theme = useTheme();

  return (
    <View accessibilityRole="radiogroup" style={styles.grid}>
      {avatars.map((avatar) => {
        const isSelected = avatar.key === selected;
        return (
          <Pressable
            key={avatar.key}
            accessibilityRole="radio"
            accessibilityLabel={t(`avatars.${avatar.key}`, { defaultValue: avatar.key })}
            aria-checked={isSelected}
            onPress={() => onSelect(avatar.key)}
            style={[styles.option, { borderColor: isSelected ? theme.primary : 'transparent' }]}>
            <Avatar avatar={avatar} size={52} />
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.two,
  },
  option: {
    minWidth: MinTouchTarget + 12,
    minHeight: MinTouchTarget + 12,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 3,
    borderRadius: Radius.pill,
    padding: Spacing.half,
  },
});
