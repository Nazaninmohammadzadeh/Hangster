from django.http import Http404
from rest_framework.generics import ListAPIView
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.authentication import PublicEndpointAuthentication
from apps.core.api import StandardPagination
from apps.quizzes import selectors
from apps.quizzes.serializers import (
    CategorySerializer,
    QuizCardSerializer,
    QuizDetailSerializer,
    QuizFilterSerializer,
)
from apps.quizzes.throttling import CatalogSearchThrottle


class CategoryListView(APIView):
    """Categories that currently have something to play."""

    permission_classes = [AllowAny]
    authentication_classes = [PublicEndpointAuthentication]

    def get(self, request):
        categories = selectors.categories_with_quizzes()
        return Response(CategorySerializer(categories, many=True).data)


class DiscoverView(APIView):
    """Home feed: featured, party games, trending, new and categories in one request."""

    permission_classes = [AllowAny]
    authentication_classes = [PublicEndpointAuthentication]

    def get(self, request):
        feed = selectors.discover_feed()
        return Response(
            {
                section: QuizCardSerializer(feed[section], many=True).data
                for section in ("featured", "party", "trending", "new")
            }
            | {"categories": CategorySerializer(feed["categories"], many=True).data}
        )


class QuizListView(ListAPIView):
    """Search and browse listed quizzes: ?q=&category=&mode=&language=&live=&ordering=&page="""

    permission_classes = [AllowAny]
    authentication_classes = [PublicEndpointAuthentication]
    serializer_class = QuizCardSerializer
    pagination_class = StandardPagination
    throttle_classes = [CatalogSearchThrottle]

    def get_queryset(self):
        filters = QuizFilterSerializer(data=self.request.query_params)
        filters.is_valid(raise_exception=True)
        data = filters.validated_data
        return selectors.filter_quizzes(
            text=data.get("q", "").strip(),
            category=data.get("category", ""),
            mode=data.get("mode", ""),
            language=data.get("language", ""),
            live=data["live"],
            ordering=data["ordering"],
        )


class QuizDetailView(APIView):
    """A quiz's public page data. Anonymous users may read listed and unlisted quizzes."""

    permission_classes = [AllowAny]

    def get(self, request, slug: str):
        quiz = selectors.get_visible_quiz(slug, request.user)
        if quiz is None:
            raise Http404
        return Response(QuizDetailSerializer(quiz, context={"user": request.user}).data)
