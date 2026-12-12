"""Register the nodes exposed by this ComfyUI package."""

from .clip_text_encode import CLIPTextEncodePositiveNegative
from .load_save_image import LoadSaveImage
from .unet_checkpoint_loader import UNetCheckpointMixedLoader


NODE_CLASS_MAPPINGS = {
    "UNetCheckpointMixedLoader": UNetCheckpointMixedLoader,
    "LoadSaveImage": LoadSaveImage,
    "CLIPTextEncodePositiveNegative": CLIPTextEncodePositiveNegative,
}

NODE_DISPLAY_NAME_MAPPINGS = {
    "UNetCheckpointMixedLoader": "UNet / Checkpoint 混合加载器",
    "LoadSaveImage": "Load Save Image",
    "CLIPTextEncodePositiveNegative": "CLIP 文本编码（正向 / 负向）",
}
