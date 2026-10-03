"""
Catalog events other apps react to, so the catalog never depends on them.

`quizzes_removed(quiz_ids=[...])` — the quizzes stopped being playable (archived or
taken back to draft). Games ends their unfinished sessions (apps.games.receivers).
"""

from django.dispatch import Signal

quizzes_removed = Signal()
