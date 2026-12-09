"""Register the nodes exposed by this ComfyUI package."""

from .load_save_image import LoadSaveImage
from .unet_checkpoint_loader import UNetCheckpointMixedLoader


NODE_CLASS_MAPPINGS = {
    "UNetCheckpointMixedLoader": UNetCheckpointMixedLoader,
    "LoadSaveImage": LoadSaveImage,
}

NODE_DISPLAY_NAME_MAPPINGS = {
    "UNetCheckpointMixedLoader": "UNet / Checkpoint 混合加载器",
    "LoadSaveImage": "Load Save Image",
}
