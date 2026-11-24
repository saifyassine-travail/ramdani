"""
Rate limiting for POST /api/v1/summarize/ (see
docs/patient-summary-ai-design.md §13: "10/min par clé API").

Identifies callers by their X-API-Key header rather than by IP alone:
this service has a single legitimate caller (Laravel) authenticating
with a shared secret, and pure IP-based throttling would conflate
every request behind a shared reverse proxy/load balancer into one
bucket regardless of which key was used. Falls back to IP if no key
is present (an unauthenticated request is rejected by
HasValidServiceApiKey anyway, but throttling still applies to it so a
flood of keyless requests can't bypass rate limiting entirely).

Rate is configured via REST_FRAMEWORK["DEFAULT_THROTTLE_RATES"]["summarize"]
(config/settings/base.py, env var SUMMARIZE_THROTTLE_RATE) — not
hardcoded here, so it can be tuned per environment without a code change.
"""

from rest_framework.throttling import ScopedRateThrottle


class SummarizeThrottle(ScopedRateThrottle):
    def get_cache_key(self, request, view):
        # self.scope is already set by ScopedRateThrottle.allow_request()
        # (it reads view.throttle_scope) before this is called.
        if self.scope is None:
            return None

        ident = request.headers.get("X-API-Key") or self.get_ident(request)
        return self.cache_format % {"scope": self.scope, "ident": ident}
