"""Extract regex matches from a connected string."""

import re


def match_text(match):
    # findall returns tuples when the pattern has several capture groups
    return "".join(part for part in match if part) if isinstance(match, tuple) else match


class StringRegexExtract:
    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "string": ("STRING", {"forceInput": True}),
                "regex": ("STRING", {"default": "", "multiline": False}),
            },
        }

    RETURN_TYPES = ("STRING",)
    RETURN_NAMES = ("string",)
    FUNCTION = "extract"
    CATEGORY = "YXNode"
    ESSENTIALS_CATEGORY = "YXNode"

    def extract(self, string, regex):
        matches = re.findall(regex, string)
        return ("\n".join(match_text(match) for match in matches),)
