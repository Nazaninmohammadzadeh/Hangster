from django.urls import path

from apps.quizzes import views

category_urlpatterns = [
    path("", views.CategoryListView.as_view(), name="category-list"),
]

discover_urlpatterns = [
    path("", views.DiscoverView.as_view(), name="discover"),
]

quiz_urlpatterns = [
    path("", views.QuizListView.as_view(), name="quiz-list"),
    path("<slug:slug>/", views.QuizDetailView.as_view(), name="quiz-detail"),
]
