class JoinStringMulti:
    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "inputcount": (
                    "INT",
                    {"default": 2, "min": 2, "max": 1000, "step": 1},
                ),
                "delimiter": ("STRING", {"default": " ", "multiline": False}),
                "return_list": ("BOOLEAN", {"default": False}),
            },
            "optional": {
                "string_1": ("STRING", {"default": "", "forceInput": True}),
                "string_2": ("STRING", {"default": "", "forceInput": True}),
            },
        }

    RETURN_TYPES = ("STRING",)
    RETURN_NAMES = ("string",)
    FUNCTION = "combine"
    CATEGORY = "YXNode/text"
    DESCRIPTION = """
Creates a single string, or a list of strings, from multiple input strings.
Set the number of inputs with **inputcount**, then click **Update inputs**.
"""

    def combine(self, inputcount, delimiter, **kwargs):
        return_list = kwargs["return_list"]
        strings = [
            value
            for index in range(1, inputcount + 1)
            if (value := kwargs.get(f"string_{index}", ""))
        ]

        if return_list:
            return (strings,)
        return (delimiter.join(strings),)


class CLIPTextEncodePositiveNegative:
    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "clip": ("CLIP",),
                "positive": (
                    "STRING",
                    {"multiline": True, "dynamicPrompts": True},
                ),
                "negative": (
                    "STRING",
                    {"multiline": True, "dynamicPrompts": True},
                ),
                "zero_negative": (
                    "BOOLEAN",
                    {
                        "default": False,
                        "label_on": "Enabled",
                        "label_off": "Disabled",
                    },
                ),
            }
        }

    RETURN_TYPES = ("CONDITIONING", "CONDITIONING")
    RETURN_NAMES = ("positive", "negative")
    FUNCTION = "encode"
    CATEGORY = "YXNode/conditioning"
    DESCRIPTION = "Encodes positive and negative prompts with one CLIP model. When zero_negative is enabled, the positive conditioning is also used as the negative conditioning."

    def encode(self, clip, positive, negative, zero_negative):
        if clip is None:
            raise RuntimeError(
                "ERROR: clip input is invalid: None."
            )

        positive_tokens = clip.tokenize(positive)
        positive_conditioning = clip.encode_from_tokens_scheduled(positive_tokens)

        if zero_negative:
            return (positive_conditioning, positive_conditioning)

        negative_tokens = clip.tokenize(negative)
        negative_conditioning = clip.encode_from_tokens_scheduled(negative_tokens)
        return (positive_conditioning, negative_conditioning)


from .sampler_node import YXKSampler
from .sampler_presets import register_routes
from .text_passthrough import PersistentTextPassthrough
from .image_load_save import LoadSaveImage
from .regex_text import RegexText

register_routes()


NODE_CLASS_MAPPINGS = {
    "JoinStringMulti": JoinStringMulti,
    "CLIPTextEncodePositiveNegative": CLIPTextEncodePositiveNegative,
    "YXKSampler": YXKSampler,
    "PersistentTextPassthrough": PersistentTextPassthrough,
    "LoadSaveImage": LoadSaveImage,
    "RegexText": RegexText,
}

NODE_DISPLAY_NAME_MAPPINGS = {
    "JoinStringMulti": "Join String Multi",
    "CLIPTextEncodePositiveNegative": "CLIP Text Encode Positive Negative",
    "YXKSampler": "KSampler (YX Presets)",
    "PersistentTextPassthrough": "Persistent Text Passthrough",
    "LoadSaveImage": "Load Save Image",
    "RegexText": "Regex Text",
}

# Keep node-source badges/grouping stable even when this package is imported by
# a launcher before ComfyUI's custom-node loader attaches its module metadata.
for node_class in NODE_CLASS_MAPPINGS.values():
    node_class.RELATIVE_PYTHON_MODULE = "custom_nodes.ComfyUI-YXNode"

WEB_DIRECTORY = "./web"

__all__ = [
    "NODE_CLASS_MAPPINGS",
    "NODE_DISPLAY_NAME_MAPPINGS",
    "WEB_DIRECTORY",
]
