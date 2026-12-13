"""Join connected string inputs in numeric port order."""


class JoinStringMultiple:
    MAX_STRING_INPUTS = 20

    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "delimiter": ("STRING", {"default": ", ", "multiline": False}),
                "string_count": (
                    "INT",
                    {"default": 2, "min": 2, "max": cls.MAX_STRING_INPUTS, "step": 1},
                ),
            },
        }

    RETURN_TYPES = ("STRING",)
    RETURN_NAMES = ("string",)
    FUNCTION = "join_strings"
    CATEGORY = "YXNode"
    ESSENTIALS_CATEGORY = "YXNode"

    def join_strings(self, delimiter, string_count, **strings):
        values = (
            strings.get(f"string_{index}")
            for index in range(1, string_count + 1)
        )
        return (delimiter.join(value for value in values if value is not None),)
