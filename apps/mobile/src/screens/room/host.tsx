import { useRouter } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { Button } from '@/components/button';
import { FormLayout } from '@/components/form-layout';
import { Notice } from '@/components/notice';
import { RoomIdentityFields } from '@/components/room-identity-fields';
import { useQuiz } from '@/hooks/use-catalog';
import { useHostRoom } from '@/hooks/use-game';
import { describeError, fieldErrorMessages } from '@/lib/api/error-messages';
import { useAuthStore } from '@/lib/auth/auth-store';
import { displayNameError, normalizeDisplayName } from '@/lib/validation';

/** Open a live room for a quiz; the friends join with the room code. */
export function HostGame({ slug }: { slug: string }) {
  const { t } = useTranslation();
  const router = useRouter();
  const quiz = useQuiz(slug);
  const user = useAuthStore((state) => state.user);
  const signedIn = useAuthStore((state) => state.status === 'signedIn');
  const [nickname, setNickname] = useState(user?.display_name ?? '');
  const [avatar, setAvatar] = useState<string | null>(user?.avatar.key ?? null);
  const [nameError, setNameError] = useState<string | null>(null);
  const host = useHostRoom();

  const submit = () => {
    const problem = displayNameError(nickname);
    setNameError(problem ? t(`errors.codes.${problem}`) : null);
    if (problem) {
      return;
    }
    host.mutate(
      {
        quizSlug: slug,
        nickname: normalizeDisplayName(nickname),
        avatar: avatar ?? undefined,
        signedIn,
      },
      {
        onSuccess: ({ game }) =>
          router.replace({ pathname: '/play/[id]', params: { id: game.id } }),
        onError: (error) => setNameError(fieldErrorMessages(error, t).nickname ?? null),
      },
    );
  };

  const formError =
    host.isError && !fieldErrorMessages(host.error, t).nickname
      ? describeError(host.error, t)
      : null;

  return (
    <FormLayout subtitle={t('room.hostSubtitle', { quiz: quiz.data?.title ?? '…' })}>
      {formError ? <Notice tone="error" message={formError} /> : null}
      <RoomIdentityFields
        nickname={nickname}
        onNicknameChange={setNickname}
        nicknameError={nameError}
        avatar={avatar}
        onAvatarChange={setAvatar}
      />
      <Button label={t('room.create')} loading={host.isPending} onPress={submit} />
    </FormLayout>
  );
}
