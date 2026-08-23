from server import PromptServer


TEXT_UPDATED_EVENT = "yxnode.persistent-text.updated"


class PersistentTextPassthrough:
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

    RETURN_TYPES = ("STRING",)
    RETURN_NAMES = ("string",)
    OUTPUT_NODE = True
    FUNCTION = "passthrough"
    CATEGORY = "YXNode/text"
    DESCRIPTION = "Passes text through and keeps the last connected value in a persistent multiline editor."

    def passthrough(self, text="", input=None, unique_id=None):
        value = input if input is not None else text
        if input is not None and input != text and unique_id is not None:
            PromptServer.instance.send_sync(
                TEXT_UPDATED_EVENT,
                {"node_id": str(unique_id), "text": value},
            )
        return (value,)
