"""Register the nodes exposed by this ComfyUI package."""

from .yx_nodes.clip_text_encode import CLIPTextEncodePositiveNegative
from .yx_nodes.join_string_multiple import JoinStringMultiple
from .yx_nodes.load_save_image import LoadSaveImage
from .yx_nodes.mixed_loader import UNetCheckpointMixedLoader
from .yx_nodes.string_markdown_note import StringMarkdownNote
from .yx_nodes.string_regex_extract import StringRegexExtract


NODE_CLASS_MAPPINGS = {
    "UNetCheckpointMixedLoader": UNetCheckpointMixedLoader,
    "LoadSaveImage": LoadSaveImage,
    "CLIPTextEncodePositiveNegative": CLIPTextEncodePositiveNegative,
    "JoinStringMultiple": JoinStringMultiple,
    "StringRegexExtract": StringRegexExtract,
    "StringMarkdownNote": StringMarkdownNote,
}

NODE_DISPLAY_NAME_MAPPINGS = {
    "UNetCheckpointMixedLoader": "UNet / Checkpoint 混合加载器",
    "LoadSaveImage": "Load Save Image",
    "CLIPTextEncodePositiveNegative": "CLIP 文本编码（正向 / 负向）",
    "JoinStringMultiple": "Join String Multiple",
    "StringRegexExtract": "String Regex Extract",
    "StringMarkdownNote": "String Markdown Note",
}
