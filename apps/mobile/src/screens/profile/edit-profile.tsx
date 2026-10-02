import { useMutation, useQuery } from '@tanstack/react-query';
import { Redirect, useRouter } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, View } from 'react-native';

import { AvatarPicker } from '@/components/avatar-picker';
import { Button } from '@/components/button';
import { FormLayout } from '@/components/form-layout';
import { Notice } from '@/components/notice';
import { TextField } from '@/components/text-field';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import type { Me } from '@/lib/api/auth';
import { describeError, fieldErrorMessages } from '@/lib/api/error-messages';
import { profileApi } from '@/lib/api/profile';
import { useAuthStore } from '@/lib/auth/auth-store';
import { setCurrentUser } from '@/lib/auth/session';
import { closeModal } from '@/lib/navigation';
import { displayNameError, normalizeDisplayName } from '@/lib/validation';

export function EditProfile() {
  const user = useAuthStore((state) => state.user);
  if (!user) {
    return <Redirect href="/sign-in" />;
  }
  return <EditProfileForm user={user} />;
}

function EditProfileForm({ user }: { user: Me }) {
  const { t } = useTranslation();
  const router = useRouter();
  const [displayName, setDisplayName] = useState(user.display_name);
  const [avatar, setAvatar] = useState(user.avatar.key);
  const [nameError, setNameError] = useState<string | null>(null);

  const avatars = useQuery({
    queryKey: ['avatars'],
    queryFn: ({ signal }) => profileApi.listAvatars(signal),
    staleTime: Infinity,
  });

  const save = useMutation({
    mutationFn: () =>
      profileApi.updateMe({ display_name: normalizeDisplayName(displayName), avatar }),
    onSuccess: async (me) => {
      await setCurrentUser(me);
      closeModal(router);
    },
    onError: (error) => setNameError(fieldErrorMessages(error, t).display_name ?? null),
  });

  const submit = () => {
    const code = displayNameError(displayName);
    setNameError(code ? t(`errors.codes.${code}`) : null);
    if (!code) {
      save.mutate();
    }
  };

  const formError =
    save.isError && !Object.keys(fieldErrorMessages(save.error, t)).length
      ? describeError(save.error, t)
      : null;

  return (
    <FormLayout>
      {formError ? <Notice tone="error" message={formError} /> : null}
      <TextField
        label={t('profile.displayName')}
        value={displayName}
        onChangeText={setDisplayName}
        error={nameError}
        autoComplete="nickname"
        textContentType="nickname"
        maxLength={40}
        returnKeyType="done"
      />
      <View style={{ gap: Spacing.two }}>
        <ThemedText type="smallBold">{t('profile.avatar')}</ThemedText>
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
          <AvatarPicker avatars={avatars.data} selected={avatar} onSelect={setAvatar} />
        )}
      </View>
      <Button label={t('profile.save')} loading={save.isPending} onPress={submit} />
    </FormLayout>
  );
}
