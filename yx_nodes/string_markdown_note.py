"""Render a string as markdown inside the node."""


class StringMarkdownNote:
    @classmethod
    def INPUT_TYPES(cls):
        return {
            "optional": {
                "string": ("STRING", {"multiline": True, "default": ""}),
            },
        }

    RETURN_TYPES = ()
    RETURN_NAMES = ()
    FUNCTION = "note"
    OUTPUT_NODE = True
    CATEGORY = "YXNode"
    ESSENTIALS_CATEGORY = "YXNode"

    def note(self, string=""):
        return {"ui": {"text": (string,)}}
