from server import PromptServer


MARKDOWN_UPDATED_EVENT = "yxnode.markdown-note.updated"


class MarkdownNote:
    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "text": (
                    "STRING",
                    {
                        "default": "",
                        "multiline": True,
                        "dynamicPrompts": False,
                    },
                ),
            },
            "optional": {
                "input": ("STRING", {"forceInput": True}),
            },
            "hidden": {
                "unique_id": "UNIQUE_ID",
            },
        }

    RETURN_TYPES = ()
    OUTPUT_NODE = True
    FUNCTION = "save"
    CATEGORY = "YXNode"
    DESCRIPTION = "Renders Markdown and keeps the last connected string in the note."

    def save(self, text="", input=None, unique_id=None):
        value = input if input is not None else text
        if input is not None and input != text and unique_id is not None:
            PromptServer.instance.send_sync(
                MARKDOWN_UPDATED_EVENT,
                {"node_id": str(unique_id), "text": value},
            )
        return ()
