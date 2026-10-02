import secrets

from django.db import migrations

# Frozen copy: migrations must not import application code that may change later.
AVATAR_KEYS = (
    "fox",
    "panda",
    "octopus",
    "frog",
    "unicorn",
    "cat",
    "dog",
    "owl",
    "penguin",
    "tiger",
    "alien",
    "robot",
)


def create_missing_profiles(apps, schema_editor):
    """Users created before profiles existed (e.g. a Phase 0 superuser) get one."""
    User = apps.get_model("accounts", "User")
    Profile = apps.get_model("accounts", "Profile")
    for user in User.objects.filter(profile__isnull=True):
        Profile.objects.create(
            user=user, display_name=user.username[:30], avatar=secrets.choice(AVATAR_KEYS)
        )


class Migration(migrations.Migration):
    dependencies = [
        ("accounts", "0002_profile_refresh_tokens_ci_constraints"),
    ]

    operations = [
        migrations.RunPython(create_missing_profiles, migrations.RunPython.noop),
    ]
