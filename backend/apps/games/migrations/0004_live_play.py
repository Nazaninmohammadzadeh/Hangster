# Phase 5: live play — the leaderboard phase, phase deadlines, screen hosts and
# heartbeat-based presence (one row per open socket instead of a counter).

import django.db.models.deletion
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('games', '0003_live_rooms'),
    ]

    operations = [
        migrations.RenameField(
            model_name='gamesession',
            old_name='countdown_ends_at',
            new_name='phase_ends_at',
        ),
        migrations.AlterField(
            model_name='gamesession',
            name='state',
            field=models.CharField(choices=[('lobby', 'Lobby'), ('countdown', 'Countdown'), ('question_active', 'Question active'), ('question_ended', 'Question ended'), ('leaderboard', 'Leaderboard'), ('finished', 'Finished'), ('abandoned', 'Abandoned'), ('cancelled', 'Cancelled')], max_length=24),
        ),
        migrations.RemoveConstraint(
            model_name='gamesession',
            name='active_room_code_unique',
        ),
        migrations.AddConstraint(
            model_name='gamesession',
            constraint=models.UniqueConstraint(condition=models.Q(('kind', 'live'), ('state__in', ['lobby', 'countdown', 'question_active', 'question_ended', 'leaderboard'])), fields=('room_code',), name='active_room_code_unique'),
        ),
        migrations.RemoveField(
            model_name='gameplayer',
            name='connections',
        ),
        migrations.AddField(
            model_name='gameplayer',
            name='plays',
            field=models.BooleanField(default=True),
        ),
        migrations.CreateModel(
            name='GameConnection',
            fields=[
                ('channel_name', models.CharField(max_length=200, primary_key=True, serialize=False)),
                ('connected_at', models.DateTimeField()),
                ('last_seen_at', models.DateTimeField()),
                ('player', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name='sockets', to='games.gameplayer')),
            ],
            options={
                'indexes': [models.Index(fields=['player', 'last_seen_at'], name='game_socket_seen_idx')],
            },
        ),
    ]
