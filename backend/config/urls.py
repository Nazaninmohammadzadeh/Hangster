from django.contrib import admin
from django.urls import include, path, re_path

from apps.accounts.urls import auth_urlpatterns, profile_urlpatterns
from apps.core.api import api_not_found
from apps.games.urls import game_urlpatterns
from apps.quizzes.urls import category_urlpatterns, discover_urlpatterns, quiz_urlpatterns

urlpatterns = [
    path("admin/", admin.site.urls),
    path("api/", include("apps.core.urls")),
    path("api/auth/", include(auth_urlpatterns)),
    path("api/profiles/", include(profile_urlpatterns)),
    path("api/categories/", include(category_urlpatterns)),
    path("api/discover/", include(discover_urlpatterns)),
    path("api/quizzes/", include(quiz_urlpatterns)),
    path("api/games/", include(game_urlpatterns)),
    # Must stay last: unknown API paths get a JSON 404 instead of an HTML page.
    re_path(r"^api/", api_not_found),
]
