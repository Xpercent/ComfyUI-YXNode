"""Register the nodes exposed by this ComfyUI package."""

from .unet_checkpoint_loader import UNetCheckpointMixedLoader


NODE_CLASS_MAPPINGS = {
    "UNetCheckpointMixedLoader": UNetCheckpointMixedLoader,
}

NODE_DISPLAY_NAME_MAPPINGS = {
    "UNetCheckpointMixedLoader": "UNet / Checkpoint 混合加载器",
}
