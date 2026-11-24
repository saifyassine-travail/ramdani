"""Local development settings. Never used in production (see prod.py)."""

from .base import *  # noqa: F401,F403
from .base import env

DEBUG = True

ALLOWED_HOSTS = [
    host.strip()
    for host in (env("DJANGO_ALLOWED_HOSTS", default="127.0.0.1,localhost") or "").split(",")
    if host.strip()
]
