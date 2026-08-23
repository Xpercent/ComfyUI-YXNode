import comfy.samplers
from nodes import common_ksampler


MODEL_NAME_KEYS = ("ckpt_name", "unet_name", "diffusion_model", "model_name")


def find_upstream_model_name(prompt, unique_id):
    if not isinstance(prompt, dict) or unique_id is None:
        return ""

    current_id = str(unique_id)
    visited = set()
    for _ in range(64):
        if current_id in visited:
            break
        visited.add(current_id)
        node = prompt.get(current_id)
        if not isinstance(node, dict):
            break
        inputs = node.get("inputs", {})
        if not isinstance(inputs, dict):
            break

        for key in MODEL_NAME_KEYS:
            value = inputs.get(key)
            if isinstance(value, str) and value.strip():
                return value.strip()

        model_link = inputs.get("model") or inputs.get("MODEL") or inputs.get("模型")
        if not isinstance(model_link, (list, tuple)) or not model_link:
            break
        current_id = str(model_link[0])
    return ""


class YXKSampler:
    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "model": ("MODEL",),
                "seed": (
                    "INT",
                    {
                        "default": 0,
                        "min": 0,
                        "max": 0xFFFFFFFFFFFFFFFF,
                        "control_after_generate": True,
                    },
                ),
                "steps": ("INT", {"default": 20, "min": 1, "max": 10000}),
                "cfg": (
                    "FLOAT",
                    {
                        "default": 8.0,
                        "min": 0.0,
                        "max": 100.0,
                        "step": 0.1,
                        "round": 0.01,
                    },
                ),
                "sampler_name": (comfy.samplers.KSampler.SAMPLERS,),
                "scheduler": (comfy.samplers.KSampler.SCHEDULERS,),
                "positive": ("CONDITIONING",),
                "negative": ("CONDITIONING",),
                "latent_image": ("LATENT",),
                "denoise": (
                    "FLOAT",
                    {"default": 1.0, "min": 0.0, "max": 1.0, "step": 0.01},
                ),
            },
            "hidden": {
                "prompt": "PROMPT",
                "unique_id": "UNIQUE_ID",
            },
        }

    RETURN_TYPES = ("LATENT", "STRING")
    RETURN_NAMES = ("latent", "model_name")
    FUNCTION = "sample"
    CATEGORY = "YXNode/sampling"
    DESCRIPTION = "Official KSampler behavior with reusable YXNode presets."

    def sample(
        self,
        model,
        seed,
        steps,
        cfg,
        sampler_name,
        scheduler,
        positive,
        negative,
        latent_image,
        denoise=1.0,
        prompt=None,
        unique_id=None,
    ):
        sampled = common_ksampler(
            model,
            seed,
            steps,
            cfg,
            sampler_name,
            scheduler,
            positive,
            negative,
            latent_image,
            denoise=denoise,
        )
        return (sampled[0], find_upstream_model_name(prompt, unique_id))
