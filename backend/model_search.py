"""Find exact model files from workflow metadata, Manager and the file archive."""

import asyncio
import json
import re
import time
from html.parser import HTMLParser
from urllib.parse import quote, unquote, urlencode, urlsplit
from urllib.request import Request, urlopen

from .model_storage import LORA_EXTENSIONS

ARCHIVE = "https://civitaiarchive.com"

CATALOG = "https://raw.githubusercontent.com/Comfy-Org/ComfyUI-Manager/main/model-list.json"
TYPES = {"checkpoint": "checkpoints", "diffusion_model": "diffusion_models", "clip": "text_encoders",
         "lora": "loras", "upscale": "upscale_models", "embedding": "embeddings", "model_patch": "model_patches"}
ARCHIVE_TYPES = {"loras": {"LORA", "LOCON"}, "checkpoints": {"CHECKPOINT"}, "vae": {"VAE"},
                 "upscale_models": {"UPSCALER"}, "controlnet": {"CONTROLNET"}, "embeddings": {"TEXTUALINVERSION"}}


def mirror(url, filename):
    if not isinstance(url, str):
        return None
    try:
        parts = urlsplit(url)
    except ValueError:
        return None
    if parts.scheme != "https" or parts.netloc.lower() not in {"huggingface.co", "www.huggingface.co", "hf-mirror.net"}:
        return None
    segments = [unquote(part) for part in parts.path[1:].split("/")]
    if len(segments) < 5 or segments[2] not in {"resolve", "blob"} or segments[-1] != filename:
        return None
    if any(not part or part in {".", ".."} or re.search(r"[/\\\x00-\x1f]", part) for part in segments):
        return None
    segments[2] = "resolve"
    return "https://hf-mirror.net/" + "/".join(quote(s, safe="") for s in segments) + "?download=true"


def load_catalog():
    with urlopen(CATALOG, timeout=12) as response:
        models = json.load(response)["models"]
    index = {}
    for model in models:
        filename = model.get("filename")
        url = mirror(model.get("url"), filename)
        if not url:
            continue
        category = model.get("save_path", "").split("/")[0]
        if category in {"default", ""}:
            kind = model.get("type", "").lower()
            category = TYPES.get(kind, kind)
        key = (category, filename)
        if index.setdefault(key, url) != url:
            index[key] = None  # Conflicting repositories: do not choose by list order.
    return index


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


def lora_stem(filename):
    filename = filename.replace("\\", "/").rsplit("/", 1)[-1]
    lowered = filename.lower()
    for extension in LORA_EXTENSIONS:
        if lowered.endswith(extension):
            return filename[:-len(extension)]
    return filename


def archive_match_lora_name(name):
    wanted = name.casefold()
    params = {"q": name, "rating": "all", "kind": "file"}
    matches = {}
    for entry in archive_page("/search", params)["data"]["results"]:
        if str(entry.get("type")).upper() not in ARCHIVE_TYPES["loras"]:
            continue
        path = entry.get("url")
        if not isinstance(path, str) or not re.fullmatch(r"/sha256/[a-fA-F0-9]{64}", path):
            continue
        for file in archive_page(path).get("files", []):
            filename = file.get("filename")
            if not isinstance(filename, str) or not filename.lower().endswith(LORA_EXTENSIONS) \
                    or lora_stem(filename).casefold() != wanted:
                continue
            url = mirror(file.get("url"), filename)
            if url:
                matches[filename] = (url, path)
                if len(matches) > 1:
                    return {"state": "ambiguous"}
    if matches:
        filename, (url, path) = next(iter(matches.items()))
        return {"state": "ready", "filename": filename, "url": url,
                "source": ARCHIVE + path, "matchedCategory": "loras"}
    return {"state": "not_found"}

def archive_match(category, filename):
    types = ARCHIVE_TYPES.get(category)
    params = {"q": filename, "rating": "all", "kind": "file"}
    for entry in archive_page("/search", params)["data"]["results"]:
        kind = str(entry.get("type")).upper()
        if entry.get("name") != filename or (types and kind not in types):
            continue
        path = entry.get("url")
        if not isinstance(path, str) or not re.fullmatch(r"/sha256/[a-fA-F0-9]{64}", path):
            continue
        for file in archive_page(path).get("files", []):
            url = mirror(file.get("url"), filename)
            if file.get("filename") == filename and url:
                matched = next((key for key, kinds in ARCHIVE_TYPES.items() if kind in kinds), None)
                return {"state": "ready", "url": url, "source": ARCHIVE + path, "matchedCategory": matched}
    return {"state": "not_found"}


class Search:
    def __init__(self):
        self.catalog = {}
        self.expires = 0
        self.catalog_error = None
        self.lock = asyncio.Lock()

    async def refresh_catalog(self):
        async with self.lock:
            if time.monotonic() < self.expires:
                return
            try:
                self.catalog = await asyncio.to_thread(load_catalog)
            except (OSError, ValueError, KeyError) as error:
                # A batch should not incur one connection timeout per model.
                self.catalog_error = str(error)
                self.expires = time.monotonic() + 30
            else:
                self.catalog_error = None
                self.expires = time.monotonic() + 900

    async def lookup(self, category, filename, hint):
        url = mirror(hint, filename)
        if url:
            return {"state": "ready", "url": url, "source": "工作流"}
        await self.refresh_catalog()
        matched = category
        if category is None:
            matches = [(key, link) for (key, name), link in self.catalog.items() if name == filename]
            if len(matches) > 1:
                return {"state": "ambiguous"}
            matched, url = matches[0] if matches else (None, None)
        else:
            url = self.catalog.get((category, filename))
        if url:
            return {"state": "ready", "url": url, "source": "ComfyUI-Manager", "matchedCategory": matched}
        if category is None or category in ARCHIVE_TYPES:
            result = await asyncio.to_thread(archive_match, category, filename)
            if result["state"] == "ready":
                return result
        if self.catalog_error:
            raise ValueError(self.catalog_error)
        return {"state": "not_found"}

    async def lookup_lora_name(self, name):
        await self.refresh_catalog()
        wanted = lora_stem(name).casefold()
        matches = {
            filename: url for (category, filename), url in self.catalog.items()
            if category == "loras" and isinstance(url, str) and filename.lower().endswith(LORA_EXTENSIONS)
            and lora_stem(filename).casefold() == wanted
        }
        if len(matches) > 1:
            return {"state": "ambiguous"}
        if matches:
            filename, url = next(iter(matches.items()))
            return {"state": "ready", "filename": filename, "url": url,
                    "source": "ComfyUI-Manager", "matchedCategory": "loras"}
        result = await asyncio.to_thread(archive_match_lora_name, name.rsplit("/", 1)[-1])
        if result["state"] != "not_found":
            return result
        if self.catalog_error:
            raise ValueError(self.catalog_error)
        return result

