"""
Production settings. DEBUG is hardcoded to False here (not read from
env) so a misconfigured environment variable can never accidentally
enable debug mode in production — see docs/patient-summary-ai-design.md
§13, "A05 Security Misconfiguration: DEBUG=False obligatoire en prod".
"""

from .base import *  # noqa: F401,F403
from .base import env

DEBUG = False

# No default here on purpose: production must declare its allowed
# hosts explicitly, unlike dev which defaults to localhost.
ALLOWED_HOSTS = [
    host.strip()
    for host in (env("DJANGO_ALLOWED_HOSTS", required=True) or "").split(",")
    if host.strip()
]
