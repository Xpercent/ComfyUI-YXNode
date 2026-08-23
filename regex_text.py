from __future__ import annotations

import re


class RegexText:
    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "text": ("STRING", {"forceInput": True}),
                "regex": (
                    "STRING",
                    {
                        "default": r"\.[^.]+$",
                        "multiline": False,
                    },
                ),
            }
        }

    RETURN_TYPES = ("STRING",)
    RETURN_NAMES = ("string",)
    FUNCTION = "replace"
    CATEGORY = "YXNode/text"
    DESCRIPTION = "Removes every substring matched by the regular expression."

    def replace(self, text, regex):
        try:
            return (re.sub(regex, "", text),)
        except re.error as error:
            raise ValueError(f"正则表达式无效：{error}") from error
