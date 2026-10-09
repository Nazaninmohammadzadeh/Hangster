import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, View } from 'react-native';

import { AvatarPicker } from '@/components/avatar-picker';
import { Button } from '@/components/button';
import { Notice } from '@/components/notice';
import { TextField } from '@/components/text-field';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { profileApi } from '@/lib/api/profile';

type RoomIdentityFieldsProps = {
  nickname: string;
  onNicknameChange: (value: string) => void;
  nicknameError: string | null;
  /** Null: none picked yet (the server picks one). */
  avatar: string | null;
  onAvatarChange: (key: string) => void;
};

/** The name and avatar other players see in a room. */
export function RoomIdentityFields({
  nickname,
  onNicknameChange,
  nicknameError,
  avatar,
  onAvatarChange,
}: RoomIdentityFieldsProps) {
  const { t } = useTranslation();
  const avatars = useQuery({
    queryKey: ['avatars'],
    queryFn: ({ signal }) => profileApi.listAvatars(signal),
    staleTime: Infinity,
  });

  return (
    <>
      <TextField
        label={t('room.nickname')}
        value={nickname}
        onChangeText={onNicknameChange}
        error={nicknameError}
        autoComplete="nickname"
        textContentType="nickname"
        maxLength={40}
        returnKeyType="done"
      />
      <View style={{ gap: Spacing.two }}>
        <ThemedText type="smallBold">{t('room.avatar')}</ThemedText>
        {avatars.isPending ? (
          <ActivityIndicator />
        ) : avatars.isError ? (
          <View style={{ gap: Spacing.two }}>
            <Notice tone="error" message={t('profile.avatarsFailed')} />
            <Button
              label={t('common.retry')}
              variant="secondary"
              onPress={() => avatars.refetch()}
            />
          </View>
        ) : (
          <AvatarPicker avatars={avatars.data} selected={avatar ?? ''} onSelect={onAvatarChange} />
        )}
      </View>
    </>
  );
}
