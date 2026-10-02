"""
WSGI entrypoint (HTTP only). Kept for tooling compatibility; the application
is served over ASGI (see config/asgi.py) because it needs WebSockets.
"""

import os

from django.core.wsgi import get_wsgi_application

os.environ.setdefault("DJANGO_SETTINGS_MODULE", "config.settings.prod")

application = get_wsgi_application()
