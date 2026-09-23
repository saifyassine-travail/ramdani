"""
WSGI entrypoint for production servers (gunicorn). Defaults to prod
settings — unlike manage.py, which defaults to dev — so a deployment
that forgets to set DJANGO_SETTINGS_MODULE fails safe with DEBUG=False
rather than accidentally running with dev settings.
"""

import os

from django.core.wsgi import get_wsgi_application

os.environ.setdefault("DJANGO_SETTINGS_MODULE", "config.settings.prod")

application = get_wsgi_application()
