from rest_framework.request import Request
from rest_framework.test import APIRequestFactory

from summary.permissions import HasValidServiceApiKey

factory = APIRequestFactory()
permission = HasValidServiceApiKey()


def _request(api_key: str | None = None) -> Request:
    headers = {"HTTP_X_API_KEY": api_key} if api_key is not None else {}
    return Request(factory.get("/api/v1/summarize/", **headers))


class TestHasValidServiceApiKey:
    def test_grants_access_with_the_correct_key(self, settings) -> None:
        settings.SERVICE_API_KEY = "the-real-secret"
        assert permission.has_permission(_request("the-real-secret"), None) is True

    def test_denies_access_with_an_incorrect_key(self, settings) -> None:
        settings.SERVICE_API_KEY = "the-real-secret"
        assert permission.has_permission(_request("wrong-key"), None) is False

    def test_denies_access_with_no_key_at_all(self, settings) -> None:
        settings.SERVICE_API_KEY = "the-real-secret"
        assert permission.has_permission(_request(), None) is False

    def test_denies_access_with_an_empty_key(self, settings) -> None:
        settings.SERVICE_API_KEY = "the-real-secret"
        assert permission.has_permission(_request(""), None) is False

    def test_denies_everything_if_the_server_has_no_configured_key(self, settings) -> None:
        # Defense in depth: an empty/missing SERVICE_API_KEY must never
        # be treated as "accept anything".
        settings.SERVICE_API_KEY = ""
        assert permission.has_permission(_request("anything"), None) is False
