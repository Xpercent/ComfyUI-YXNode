"""Exact archive lookup and per-service request coalescing."""

import asyncio
import json
import re
import time
from html.parser import HTMLParser
from urllib.parse import parse_qsl, unquote, urlencode, urlsplit, urlunsplit
from urllib.request import Request, urlopen

ARCHIVE = "https://civitaiarchive.com"


class NextDataParser(HTMLParser):
    def __init__(self):
        super().__init__()
        self.inside = False
        self.parts = []

    def handle_starttag(self, tag, attrs):
        if tag == "script" and dict(attrs).get("id") == "__NEXT_DATA__":
            self.inside = True

    def handle_data(self, data):
        if self.inside:
            self.parts.append(data)

    def handle_endtag(self, tag):
        if tag == "script":
            self.inside = False


def archive_page(path, params=None):
    url = ARCHIVE + path
    if params:
        url += "?" + urlencode(params)
    request = Request(url, headers={"User-Agent": "Mozilla/5.0", "Accept": "text/html"})
    with urlopen(request, timeout=25) as response:
        parser = NextDataParser()
        parser.feed(response.read().decode("utf-8"))
    if not parser.parts:
        raise ValueError("归档站未返回模型数据，请稍后重试")
    return json.loads("".join(parser.parts))["props"]["pageProps"]


def mirror_url(url, filename):
    if not isinstance(url, str):
        return None
    try:
        parts = urlsplit(url)
    except ValueError:
        return None
    if parts.scheme != "https" or parts.netloc.lower() not in {"huggingface.co", "www.huggingface.co"}:
        return None
    segments = parts.path.split("/")
    if len(segments) < 6 or segments[3] not in {"resolve", "blob"}:
        return None
    if unquote(segments[-1]) != filename:
        return None
    segments[3] = "resolve"
    query = [(key, value) for key, value in parse_qsl(parts.query) if key != "download"]
    query.append(("download", "true"))
    return urlunsplit(("https", "hf-mirror.net", "/".join(segments), urlencode(query), ""))



def lookup_file(filename):
    matched = False
    seen = set()
    page = 1
    processed = 0
    while True:
        data = archive_page("/search", {"q": filename, "rating": "all", "kind": "file", "page": page})["data"]
        results = data["results"]
        for entry in results:
            if not isinstance(entry, dict) or entry.get("name") != filename:
                continue
            if str(entry.get("type")).upper() not in {"LORA", "LOCON"}:
                continue
            matched = True
            path = entry.get("url", "")
            if not isinstance(path, str) or not re.fullmatch(r"/sha256/[a-fA-F0-9]{64}", path) or path in seen:
                continue
            seen.add(path)
            for file in archive_page(path).get("files", []):
                if not isinstance(file, dict) or file.get("filename") != filename:
                    continue
                url = mirror_url(file.get("url"), filename)
                if url:
                    return {"state": "ready", "url": url, "source": ARCHIVE + path}
        processed += len(results)
        if not results or processed >= data["total_hits"]:
            break
        page += 1
    return {"state": "no_huggingface" if matched else "not_found"}



class Search:
    def __init__(self):
        self.cache = {}
        self.pending = {}

    async def lookup(self, filename):
        cached = self.cache.get(filename)
        if cached and time.monotonic() < cached[0]:
            return cached[1].copy()
        task = self.pending.get(filename)
        if task is None:
            task = asyncio.create_task(asyncio.to_thread(lookup_file, filename))
            self.pending[filename] = task
            # Cleanup belongs to the producer, even if all HTTP waiters disconnect.
            task.add_done_callback(lambda done: self._finish(filename, done))
        return (await asyncio.shield(task)).copy()

    def _finish(self, filename, task):
        del self.pending[filename]
        if task.cancelled() or task.exception() is not None:
            return
        self.cache.pop(filename, None)
        if len(self.cache) >= 512:
            del self.cache[next(iter(self.cache))]
        self.cache[filename] = (time.monotonic() + 900, task.result())
