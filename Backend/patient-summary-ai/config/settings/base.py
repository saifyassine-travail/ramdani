"""
Common settings shared by every environment. Never import this module
directly — use config.settings.dev or config.settings.prod, which both
extend it (see docs/patient-summary-ai-design.md §0/§4).
"""

import os
import sys
from pathlib import Path

from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent.parent.parent

# Under pytest, default to the fixture .env.test (fake, non-sensitive
# values — see .env.test) instead of the developer's real .env, so
# tests never depend on (or risk reading) real secrets. Detected via
# sys.modules rather than an env var set from a root conftest.py:
# pytest-django triggers settings import during plugin registration,
# before a conftest.py at the rootdir gets a chance to run — sys.modules
# is already populated by the time Python starts executing this file,
# so it is not subject to that ordering race. DOTENV_FILE still wins
# if set explicitly (e.g. a different fixture file in CI).
_under_pytest = "pytest" in sys.modules
_default_dotenv_file = ".env.test" if _under_pytest else ".env"
# override=True SOUS PYTEST SEULEMENT. Sans lui, load_dotenv laisse gagner
# toute variable déjà présente dans l'environnement : dans le conteneur de
# développement, docker-compose injecte le vrai .env (env_file), .env.test
# est donc ignoré et 13 tests de summary/tests/test_views.py échouent en 401
# — la vraie SERVICE_API_KEY ne correspond pas à celle que les tests
# envoient. Des faux échecs, qui donnent l'impression d'un service cassé.
# Hors pytest on conserve la précédence de l'environnement réel : c'est la
# façon normale de fournir des secrets en production (variables du
# conteneur, secrets Kubernetes, CI) sans toucher au fichier.
load_dotenv(BASE_DIR / os.getenv("DOTENV_FILE", _default_dotenv_file), override=_under_pytest)


def env(key: str, default: str | None = None, required: bool = False) -> str | None:
    """
    Reads an environment variable. Raises immediately if a required
    value is missing, rather than silently falling back to an insecure
    default — there must be no hardcoded secret anywhere in this
    codebase, including as a "convenient" fallback.
    """
    value = os.getenv(key, default)
    if required and not value:
        raise RuntimeError(f"Missing required environment variable: {key}")
    return value


SECRET_KEY = env("DJANGO_SECRET_KEY", required=True)

# Shared secret Laravel sends in the X-API-Key header (see
# summary/permissions.py). Not a Django setting per se, but lives here
# since it follows the same "required, no default" discipline.
SERVICE_API_KEY = env("SERVICE_API_KEY", required=True)

DEBUG = False
ALLOWED_HOSTS: list[str] = []

# Parity with the security headers added on the Laravel/Next.js sides
# (see docs/SECURITE-C5-CONFIGURATIONS-PAR-DEFAUT.md). Low-impact here —
# this is a JSON-only internal API never reached by a browser — but
# free to set and keeps the posture consistent across the whole app.
SECURE_CONTENT_TYPE_NOSNIFF = True
X_FRAME_OPTIONS = "DENY"

# This service is intentionally stateless (see design §0): no models
# of its own, no django.contrib.auth/sessions/admin. INSTALLED_APPS is
# kept deliberately minimal.
INSTALLED_APPS = [
    "corsheaders",
    "rest_framework",
    "summary",
]

MIDDLEWARE = [
    "django.middleware.security.SecurityMiddleware",
    "corsheaders.middleware.CorsMiddleware",
    "django.middleware.common.CommonMiddleware",
    # Required for X_FRAME_OPTIONS above to actually be sent as a header.
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
]

ROOT_URLCONF = "config.urls"
WSGI_APPLICATION = "config.wsgi.application"
ASGI_APPLICATION = "config.asgi.application"

# No database: this service persists nothing (see design §0). Kept as
# an explicit empty dict rather than omitted, so it's clear this is a
# deliberate choice and not an oversight.
DATABASES: dict = {}

# JSON-only API — no browsable API, so no templates/staticfiles needed.
REST_FRAMEWORK = {
    "DEFAULT_RENDERER_CLASSES": ["rest_framework.renderers.JSONRenderer"],
    "DEFAULT_PARSER_CLASSES": ["rest_framework.parsers.JSONParser"],
    "DEFAULT_AUTHENTICATION_CLASSES": [],
    "DEFAULT_PERMISSION_CLASSES": ["rest_framework.permissions.AllowAny"],
    # DRF's perform_authentication() always resolves request.user, which
    # otherwise defaults to django.contrib.auth's AnonymousUser — an
    # import this service can't satisfy on purpose (no auth/contenttypes
    # app installed, see INSTALLED_APPS above). None keeps this service
    # genuinely auth-app-free instead of pulling those apps back in just
    # to satisfy an unused import.
    "UNAUTHENTICATED_USER": None,
    # Translates every exception into the uniform error envelope
    # (design §8/§12) — see summary/exception_handler.py. Never returns
    # None, so a raw Python traceback / Django debug page can never
    # reach the caller, regardless of DEBUG.
    "EXCEPTION_HANDLER": "summary.exception_handler.custom_exception_handler",
    # Opt-in per view (SummarizeView sets throttle_classes explicitly)
    # rather than a global default, so unrelated future views aren't
    # silently throttled by a rate meant for the LLM-calling endpoint.
    "DEFAULT_THROTTLE_CLASSES": [],
    "DEFAULT_THROTTLE_RATES": {
        # "N/min" — see design §13 ("10/min par clé API"). Configurable
        # per environment; not a secret, sensible default is fine here.
        # NOTE: Django's default cache backend (LocMemCache) is
        # per-process — with gunicorn running multiple workers (see
        # Dockerfile), the *effective* limit in production is this
        # rate multiplied by the worker count, not a single global
        # counter. A shared backend (e.g. Redis) would be needed for a
        # strictly global limit — out of scope for now, already
        # anticipated as a future addition in design §11.
        "summarize": env("SUMMARIZE_THROTTLE_RATE", default="10/min"),
    },
}

# Browser-originated cross-origin requests only — the Laravel<->Django
# call itself is server-to-server and is not subject to CORS. Empty by
# default; set DJANGO_CORS_ALLOWED_ORIGINS explicitly if ever needed.
_cors_origins = env("DJANGO_CORS_ALLOWED_ORIGINS", default="") or ""
CORS_ALLOWED_ORIGINS = [origin.strip() for origin in _cors_origins.split(",") if origin.strip()]

DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"

USE_TZ = True
TIME_ZONE = "UTC"

# Without this, the "summary" logger (summary/views.py,
# summary/exception_handler.py) has no handler anywhere in its
# hierarchy: Django's own runserver/gunicorn logging setup only wires
# up its own "django.*" loggers, not arbitrary custom ones. Python's
# "handler of last resort" then silently swallows anything below
# WARNING — discovered by actually running the server and finding the
# INFO-level "summarize request succeeded" line missing from the
# console despite passing under pytest (caplog attaches its own
# handler directly, which masked this gap in automated tests). A
# single console handler is enough for request_id log correlation
# (design §14) — a structured JSON formatter + PII-redaction filter
# (design §14's "logging_utils.py") is a real future improvement,
# deliberately deferred (see IMPLEMENTATION_PROGRESS.md étape 15) since
# it is not required to satisfy this step's own validation criterion.
LOGGING = {
    "version": 1,
    "disable_existing_loggers": False,
    "handlers": {
        "console": {"class": "logging.StreamHandler"},
    },
    "loggers": {
        "summary": {
            "handlers": ["console"],
            "level": "INFO",
            # True (not the more common False-for-a-leaf-logger
            # pattern): pytest's caplog fixture captures by attaching
            # its own handler to the ROOT logger, not to "summary"
            # directly. Root has no handlers of its own here, so
            # propagating doesn't cause a second real print — it just
            # lets caplog observe what the "console" handler above
            # already emits.
            "propagate": True,
        },
    },
}

# --- LLM provider configuration (see summary/llm/) --------------------
#
# LLM_PROVIDER selects the active provider via LLMProviderFactory
# (summary/llm/factory.py) — this is the ONLY place that choice is
# made; nothing downstream (prompt builder, pipeline, view) may accept
# a provider name from the caller. None of the settings below are
# secrets (Ollama needs no API key), so — unlike SECRET_KEY /
# SERVICE_API_KEY above — sensible defaults are fine here.
LLM_PROVIDER = env("LLM_PROVIDER", default="ollama")
LLM_TIMEOUT_SECONDS = float(env("LLM_TIMEOUT_SECONDS", default="20"))

OLLAMA_BASE_URL = env("OLLAMA_BASE_URL", default="http://localhost:11434")
OLLAMA_MODEL = env("OLLAMA_MODEL", default="llama3")

# Deliberately NOT required=True here, unlike SECRET_KEY/SERVICE_API_KEY:
# at most one provider is active at a time (LLM_PROVIDER), and only the
# active provider's class is ever instantiated (see factory.py) — a
# deployment running LLM_PROVIDER=ollama must not be forced to also
# configure OpenAI/Gemini/Groq credentials it will never use. Each
# provider instead enforces its OWN required key in its constructor
# (raises ImproperlyConfigured if missing), the same "fail loudly, no
# insecure default" discipline applied lazily instead of eagerly.
OPENAI_API_KEY = env("OPENAI_API_KEY")
OPENAI_MODEL = env("OPENAI_MODEL", default="gpt-4o-mini")

GEMINI_API_KEY = env("GEMINI_API_KEY")
GEMINI_MODEL = env("GEMINI_MODEL", default="gemini-1.5-flash")

GROQ_API_KEY = env("GROQ_API_KEY")
GROQ_MODEL = env("GROQ_MODEL", default="llama-3.1-8b-instant")
