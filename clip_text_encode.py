"""Encode positive and negative CLIP conditioning for ComfyUI."""

import nodes


class CLIPTextEncodePositiveNegative:
    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "clip": ("CLIP",),
                "positive": ("STRING", {"multiline": True, "dynamicPrompts": True}),
                "negative": ("STRING", {"multiline": True, "dynamicPrompts": True}),
                "zero_out": (
                    "BOOLEAN",
                    {
                        "default": False,
                        "label_on": "条件零化开启",
                        "label_off": "条件零化关闭",
                    },
                ),
            }
        }

    RETURN_TYPES = ("CONDITIONING", "CONDITIONING")
    RETURN_NAMES = ("positive", "negative")
    FUNCTION = "encode"
    CATEGORY = "YXNode"
    ESSENTIALS_CATEGORY = "YXNode"

    def encode(self, clip, positive, negative, zero_out):
        encoder = nodes.CLIPTextEncode()
        (positive_conditioning,) = encoder.encode(clip, positive)
        if zero_out:
            (negative_conditioning,) = nodes.ConditioningZeroOut().zero_out(
                positive_conditioning
            )
        else:
            (negative_conditioning,) = encoder.encode(clip, negative)
        return positive_conditioning, negative_conditioning
