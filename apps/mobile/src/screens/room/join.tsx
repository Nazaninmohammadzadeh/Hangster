import { useRouter } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { Button } from '@/components/button';
import { FormLayout } from '@/components/form-layout';
import { Notice } from '@/components/notice';
import { RoomIdentityFields } from '@/components/room-identity-fields';
import { TextField } from '@/components/text-field';
import { useJoinRoom } from '@/hooks/use-game';
import { ApiError } from '@/lib/api/client';
import { describeError, fieldErrorMessages } from '@/lib/api/error-messages';
import { useAuthStore } from '@/lib/auth/auth-store';
import { displayNameError, normalizeDisplayName } from '@/lib/validation';

const CODE = /^\d{6}$/;

/** Join a friend's room with its 6-digit code — no account needed. */
export function JoinGame() {
  const { t } = useTranslation();
  const router = useRouter();
  const user = useAuthStore((state) => state.user);
  const signedIn = useAuthStore((state) => state.status === 'signedIn');
  const [code, setCode] = useState('');
  const [nickname, setNickname] = useState(user?.display_name ?? '');
  const [avatar, setAvatar] = useState<string | null>(user?.avatar.key ?? null);
  const [codeError, setCodeError] = useState<string | null>(null);
  const [nameError, setNameError] = useState<string | null>(null);
  const join = useJoinRoom();

  const submit = () => {
    const codeProblem = CODE.test(code) ? null : t('errors.codes.invalid_room_code');
    const nameProblem = displayNameError(nickname);
    setCodeError(codeProblem);
    setNameError(nameProblem ? t(`errors.codes.${nameProblem}`) : null);
    if (codeProblem || nameProblem) {
      return;
    }
    join.mutate(
      { code, nickname: normalizeDisplayName(nickname), avatar: avatar ?? undefined, signedIn },
      {
        onSuccess: ({ game }) =>
          router.replace({ pathname: '/play/[id]', params: { id: game.id } }),
        onError: (error) => {
          const fields = fieldErrorMessages(error, t);
          setCodeError(fields.code ?? null);
          setNameError(
            fields.nickname ??
              (error instanceof ApiError && error.code === 'nickname_taken'
                ? describeError(error, t)
                : null),
          );
        },
      },
    );
  };

  const shownBelowAField =
    join.error instanceof ApiError &&
    (join.error.code === 'nickname_taken' || Object.keys(join.error.fields).length > 0);
  const formError = join.isError && !shownBelowAField ? describeError(join.error, t) : null;

  return (
    <FormLayout subtitle={t('room.joinSubtitle')}>
      {formError ? <Notice tone="error" message={formError} /> : null}
      <TextField
        label={t('room.code')}
        value={code}
        onChangeText={(value) => setCode(value.replace(/\D/g, '').slice(0, 6))}
        error={codeError}
        keyboardType="number-pad"
        maxLength={6}
        autoFocus
      />
      <RoomIdentityFields
        nickname={nickname}
        onNicknameChange={setNickname}
        nicknameError={nameError}
        avatar={avatar}
        onAvatarChange={setAvatar}
      />
      <Button label={t('room.joinButton')} loading={join.isPending} onPress={submit} />
    </FormLayout>
  );
}
