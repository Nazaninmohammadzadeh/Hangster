from django.apps import AppConfig


class QuizzesConfig(AppConfig):
    """Quiz catalog: categories, quizzes, questions and options, plus discovery."""

    name = "apps.quizzes"
    label = "quizzes"
    verbose_name = "Quiz catalog"
