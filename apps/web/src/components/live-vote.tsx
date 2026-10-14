'use client';

import { useTranslations } from 'next-intl';

import type { GameOption, Reveal, RoomState, Voter } from '@/lib/games';

const MAX_AVATARS = 10;

/** This or That: the choices side by side as big buttons, "or" between them. */
export function ChoiceCards({
  options,
  picked,
  locked,
  onPick,
}: {
  options: GameOption[];
  picked: string | null;
  locked: boolean;
  onPick: (optionId: string) => void;
}) {
  const t = useTranslations('vote');
  return (
    <div className="flex items-stretch gap-3">
      {options.map((option, index) => {
        const isPicked = option.id === picked;
        return (
          <div key={option.id} className="contents">
            {index > 0 ? (
              <span className="text-muted self-center text-sm font-bold" aria-hidden="true">
                {t('or')}
              </span>
            ) : null}
            <button
              type="button"
              disabled={locked}
              aria-pressed={isPicked}
              onClick={() => onPick(option.id)}
              className={`focus-visible:outline-primary flex min-h-36 flex-1 items-center justify-center rounded-3xl border-2 p-4 text-center text-xl font-extrabold transition-transform focus-visible:outline-2 active:scale-[0.97] ${isPicked ? 'border-primary bg-surface-strong' : 'border-border bg-surface'} ${locked && picked !== null && !isPicked ? 'opacity-55' : ''}`}>
              {option.text}
            </button>
          </div>
        );
      })}
    </div>
  );
}

/** The two choices on the shared screen while the room votes (nothing is marked). */
export function ChoiceBoard({ options }: { options: GameOption[] }) {
  const t = useTranslations('vote');
  return (
    <div className="flex items-stretch gap-6">
      {options.map((option, index) => (
        <div key={option.id} className="contents">
          {index > 0 ? (
            <span className="text-muted self-center text-3xl font-extrabold">{t('or')}</span>
          ) : null}
          <p className="bg-surface border-border flex min-h-48 flex-1 items-center justify-center rounded-3xl border-2 p-6 text-center text-5xl font-extrabold">
            {option.text}
          </p>
        </div>
      ))}
    </div>
  );
}

export function VoteBar({ percent, lead }: { percent: number; lead: boolean }) {
  return (
    <span className="bg-surface-strong relative block h-3 overflow-hidden rounded-full">
      <span
        className={`animate-share absolute inset-y-0 left-0 rounded-full ${lead ? 'bg-primary' : 'bg-muted'}`}
        style={{ width: `${percent}%` }}
      />
    </span>
  );
}

/** How the room split: the share of each choice, who chose it, and where you stand. */
export function VoteSplit({
  mode,
  options,
  reveal,
  selected,
  large = false,
}: {
  mode: string;
  options: GameOption[];
  reveal: Reveal;
  /** This player's vote; undefined on the shared screen (no personal line). */
  selected?: string | null;
  large?: boolean;
}) {
  const t = useTranslations('vote');
  const winner = options.find((option) => option.id === reveal.majority_option);
  // The room's choice, in the mode's own words ("The room would rather: Fly").
  const lead = winner
    ? t(mode === 'would_you_rather' ? 'leadWouldYouRather' : 'leadPicked', { option: winner.text })
    : null;
  const message =
    selected === undefined
      ? null
      : selected === null
        ? t('noVote')
        : reveal.majority_option === null
          ? t('tie')
          : selected === reveal.majority_option
            ? t('withMajority')
            : t('inMinority');

  return (
    <div className="flex flex-col gap-3">
      {lead ? (
        <p className={`text-center font-extrabold ${large ? 'text-3xl' : 'text-muted text-sm'}`}>
          {lead}
        </p>
      ) : null}
      {message ? (
        <p role="status" className="text-center text-2xl font-extrabold">
          {message}
        </p>
      ) : null}
      <div className={`grid gap-3 ${large ? 'md:grid-cols-2' : ''}`}>
        {reveal.distribution.map((item) => {
          const option = options.find((candidate) => candidate.id === item.option_id);
          const lead = item.option_id === reveal.majority_option;
          return (
            <section
              key={item.option_id}
              data-testid="vote-share"
              aria-label={t('share', {
                option: option?.text ?? '',
                percent: item.percent,
                count: item.count,
              })}
              className={`flex flex-col gap-2 rounded-3xl border-2 p-4 ${item.option_id === selected ? 'border-primary' : 'border-border'} bg-surface`}>
              <p
                className={`flex items-center gap-3 font-extrabold ${large ? 'text-4xl' : 'text-xl'}`}>
                <span className="flex-1">{option?.text}</span>
                <span className="tabular-nums">{item.percent}%</span>
              </p>
              <VoteBar percent={item.percent} lead={lead} />
              <Voters voters={item.voters ?? []} large={large} />
            </section>
          );
        })}
      </div>
    </div>
  );
}

function Voters({ voters, large }: { voters: Voter[]; large: boolean }) {
  if (!voters.length) return null;
  const shown = voters.slice(0, MAX_AVATARS);
  return (
    <ul
      className="flex flex-wrap items-center gap-1"
      aria-label={voters.map((v) => v.nickname).join(', ')}>
      {shown.map((voter) => (
        <li
          key={voter.id}
          title={voter.nickname}
          className={`flex items-center justify-center rounded-full ${large ? 'size-12 text-2xl' : 'size-8 text-base'}`}
          style={{ backgroundColor: voter.avatar.color }}>
          <span aria-hidden="true">{voter.avatar.emoji}</span>
        </li>
      ))}
      {voters.length > shown.length ? (
        <li className="text-muted text-sm font-bold">+{voters.length - shown.length}</li>
      ) : null}
    </ul>
  );
}

/** The end of an opinion game: highlights, this player's numbers, every split. */
export function GroupResultsView({
  state,
  large = false,
  onDone,
}: {
  state: RoomState;
  large?: boolean;
  onDone?: () => void;
}) {
  const t = useTranslations('vote');
  const tLive = useTranslations('live');
  const group = state.group_results;
  const mine = state.my_results;
  if (!group) return null;
  const find = (number: number | null) => group.questions.find((item) => item.number === number);
  const united = find(group.most_united);
  const divided = find(group.most_divisive);
  const top = (item: NonNullable<typeof united>) =>
    item.options.reduce((best, option) => (option.percent > best.percent ? option : best));
  const panel = `bg-surface border-border flex flex-col gap-1 rounded-3xl border-2 p-5 ${large ? 'text-2xl' : ''}`;

  return (
    <div className="flex flex-col gap-5">
      <div className="text-center">
        <p className="text-4xl" aria-hidden="true">
          {state.quiz.cover.emoji}
        </p>
        <h2 className={`font-extrabold ${large ? 'text-5xl' : 'text-3xl'}`}>{t('groupResults')}</h2>
        <p className="text-muted">{state.quiz.title}</p>
      </div>

      <div className={`grid gap-4 ${large ? 'md:grid-cols-3' : ''}`}>
        {mine ? (
          <section className={`${panel} border-primary`}>
            <p className="text-muted text-sm font-bold">{t('yourResults')}</p>
            <p className="font-extrabold">
              {t('withMajorityCount', { count: mine.with_majority, total: mine.votes })}
            </p>
            {mine.best_match ? (
              <p>
                {t('bestMatch', {
                  name: mine.best_match.player.nickname,
                  same: mine.best_match.same,
                  of: mine.best_match.of,
                })}
              </p>
            ) : null}
          </section>
        ) : null}
        {group.best_pair ? (
          <section className={panel}>
            <p className="flex gap-1" aria-hidden="true">
              {group.best_pair.players.map((player) => (
                <span
                  key={player.id}
                  className="flex size-10 items-center justify-center rounded-full text-xl"
                  style={{ backgroundColor: player.avatar.color }}>
                  {player.avatar.emoji}
                </span>
              ))}
            </p>
            <p className="font-extrabold">
              {t('bestPair', {
                a: group.best_pair.players[0].nickname,
                b: group.best_pair.players[1].nickname,
              })}
            </p>
            <p className="text-muted">
              {t('agreed', { same: group.best_pair.same, of: group.best_pair.of })}
            </p>
          </section>
        ) : null}
        {united ? (
          <section className={panel}>
            <p className="text-muted text-sm font-bold">{t('mostUnited')}</p>
            <p className="font-extrabold">{united.text}</p>
            <p>
              {top(united).text} {top(united).percent}%
            </p>
          </section>
        ) : null}
        {divided && divided.number !== united?.number ? (
          <section className={panel}>
            <p className="text-muted text-sm font-bold">{t('mostDivisive')}</p>
            <p className="font-extrabold">{divided.text}</p>
            <p>
              {divided.options.map((option) => `${option.text} ${option.percent}%`).join(' · ')}
            </p>
          </section>
        ) : null}
      </div>

      <section className="flex flex-col gap-3" aria-labelledby="all-questions">
        <h3 id="all-questions" className={`font-bold ${large ? 'text-2xl' : 'text-xl'}`}>
          {t('allQuestions')}
        </h3>
        <ol className="flex flex-col gap-3">
          {group.questions.map((item) => (
            <li key={item.number} className="border-border flex flex-col gap-1 border-t pt-2">
              <p className="font-bold">
                {item.number}. {item.text}
              </p>
              {item.options.map((option) => (
                <p
                  key={option.id}
                  aria-label={t('share', {
                    option: option.text,
                    percent: option.percent,
                    count: option.count,
                  })}
                  className="flex items-center gap-3 text-sm">
                  <span
                    className={`w-1/3 truncate ${option.id === item.selected_option ? 'text-primary font-bold' : ''}`}>
                    {option.text}
                  </span>
                  <span className="flex-1">
                    <VoteBar percent={option.percent} lead={option.id === item.majority_option} />
                  </span>
                  <span className="w-10 text-right font-bold tabular-nums">{option.percent}%</span>
                </p>
              ))}
            </li>
          ))}
        </ol>
      </section>

      {onDone ? (
        <button
          type="button"
          onClick={onDone}
          className="bg-primary text-on-primary focus-visible:outline-primary min-h-12 self-center rounded-full px-8 font-bold focus-visible:outline-2">
          {tLive('done')}
        </button>
      ) : null}
    </div>
  );
}
