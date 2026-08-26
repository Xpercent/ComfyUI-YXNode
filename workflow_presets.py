class WorkflowPresets:
    @classmethod
    def INPUT_TYPES(cls):
        return {"required": {}}

    RETURN_TYPES = ()
    FUNCTION = "noop"
    CATEGORY = "YXNode"
    DESCRIPTION = "Stores workflow-local presets that are applied from the node UI."

    def noop(self):
        return ()
