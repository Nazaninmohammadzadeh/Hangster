from django.urls import path

from apps.games import views

game_urlpatterns = [
    path("solo/", views.SoloGameStartView.as_view(), name="game-solo-start"),
    path("history/", views.GameHistoryView.as_view(), name="game-history"),
    path("<uuid:session_id>/", views.GameDetailView.as_view(), name="game-detail"),
    path("<uuid:session_id>/answers/", views.GameAnswerView.as_view(), name="game-answer"),
    path("<uuid:session_id>/next/", views.GameNextView.as_view(), name="game-next"),
    path("<uuid:session_id>/abandon/", views.GameAbandonView.as_view(), name="game-abandon"),
]
