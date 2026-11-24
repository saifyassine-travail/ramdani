from rest_framework.test import APIRequestFactory

from summary.throttling import SummarizeThrottle

factory = APIRequestFactory()


class _DummyView:
    throttle_scope = "summarize"


def _request(api_key: str | None = None):
    headers = {"HTTP_X_API_KEY": api_key} if api_key else {}
    return factory.post("/api/v1/summarize/", {}, format="json", **headers)


def _throttle() -> SummarizeThrottle:
    throttle = SummarizeThrottle()
    throttle.scope = "summarize"  # normally set by ScopedRateThrottle.allow_request()
    return throttle


class TestSummarizeThrottleCacheKey:
    def test_different_api_keys_produce_different_cache_keys(self) -> None:
        view = _DummyView()

        key_a = _throttle().get_cache_key(_request("key-a"), view)
        key_b = _throttle().get_cache_key(_request("key-b"), view)

        assert key_a != key_b

    def test_the_same_api_key_always_produces_the_same_cache_key(self) -> None:
        view = _DummyView()

        key_1 = _throttle().get_cache_key(_request("same-key"), view)
        key_2 = _throttle().get_cache_key(_request("same-key"), view)

        assert key_1 == key_2

    def test_falls_back_to_the_client_ip_when_no_api_key_header_is_present(self) -> None:
        view = _DummyView()

        key = _throttle().get_cache_key(_request(), view)

        assert key is not None

    def test_returns_none_when_the_view_has_no_scope(self) -> None:
        throttle = SummarizeThrottle()
        throttle.scope = None
        view = _DummyView()

        assert throttle.get_cache_key(_request("some-key"), view) is None
