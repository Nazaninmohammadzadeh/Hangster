"""Reactions to events of other apps (connected in GamesConfig.ready)."""

from django.dispatch import receiver

from apps.games.services import cancel_unfinished_games
from apps.quizzes.signals import quizzes_removed


@receiver(quizzes_removed, dispatch_uid="games.cancel_unfinished_games")
def end_games_of_removed_quizzes(sender, quiz_ids, **kwargs) -> None:
    cancel_unfinished_games(quiz_ids)
