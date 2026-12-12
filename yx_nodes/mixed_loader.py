"""UNet and checkpoint mixed loader for ComfyUI."""

import folder_paths
import nodes


class UNetCheckpointMixedLoader:
    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "unet": (folder_paths.get_filename_list("diffusion_models"),),
                "clip": (folder_paths.get_filename_list("text_encoders"),),
                "vae": (nodes.VAELoader.vae_list(nodes.VAELoader),),
                "type": (nodes.CLIPLoader.INPUT_TYPES()["required"]["type"][0],),
                "checkpoint": (folder_paths.get_filename_list("checkpoints"),),
                "mode": (
                    "BOOLEAN",
                    {
                        "default": False,
                        "label_on": "Checkpoint",
                        "label_off": "UNet",
                    },
                ),
            }
        }

    RETURN_TYPES = ("MODEL", "CLIP", "VAE")
    RETURN_NAMES = ("模型", "CLIP", "VAE")
    FUNCTION = "load_models"
    CATEGORY = "YXNode"
    ESSENTIALS_CATEGORY = "YXNode"

    def load_models(self, unet, clip, vae, type, checkpoint, mode):
        if mode:
            return nodes.CheckpointLoaderSimple().load_checkpoint(checkpoint)

        model = nodes.UNETLoader().load_unet(unet, "default")[0]
        clip_model = nodes.CLIPLoader().load_clip(clip, type)[0]
        vae_model = nodes.VAELoader().load_vae(vae)[0]
        return model, clip_model, vae_model
