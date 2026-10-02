from django.contrib.auth import get_user_model
from django.contrib.auth.backends import ModelBackend
from django.db.models import Q

UserModel = get_user_model()


class EmailOrUsernameModelBackend(ModelBackend):
    """Sign in with email *or* username, both case-insensitive."""

    def authenticate(self, request, username=None, password=None, **kwargs):
        identifier = username if username is not None else kwargs.get(UserModel.USERNAME_FIELD)
        if not identifier or password is None:
            return None

        identifier = identifier.strip()
        lookup = (
            Q(email__iexact=identifier) if "@" in identifier else Q(username__iexact=identifier)
        )
        try:
            user = UserModel._default_manager.get(lookup)
        except (UserModel.DoesNotExist, UserModel.MultipleObjectsReturned):
            # Run the hasher anyway so response time doesn't reveal whether the account exists.
            UserModel().set_password(password)
            return None

        if user.check_password(password) and self.user_can_authenticate(user):
            return user
        return None
