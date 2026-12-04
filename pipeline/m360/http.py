import time

import httpx

from . import config


def client() -> httpx.Client:
    return httpx.Client(timeout=60, follow_redirects=True, headers={"User-Agent": config.USER_AGENT})


def request(http: httpx.Client, method: str, url: str, *, retries: int = 3, **kwargs) -> httpx.Response:
    """Retry transport errors and 5xx/429 with backoff. Other statuses are returned to the caller."""
    for attempt in range(retries + 1):
        try:
            resp = http.request(method, url, **kwargs)
            if resp.status_code not in (429, 500, 502, 503, 504) or attempt == retries:
                return resp
        except httpx.TransportError:
            if attempt == retries:
                raise
        time.sleep(2**attempt)
    raise AssertionError("unreachable")
