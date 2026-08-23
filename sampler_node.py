import comfy.samplers
from nodes import common_ksampler


MODEL_NAME_KEYS = ("ckpt_name", "unet_name", "diffusion_model", "model_name")
MODEL_FILE_EXTENSIONS = (".safetensors", ".ckpt", ".pt", ".pth", ".bin", ".gguf")


def _node(prompt, node_id):
    if not isinstance(prompt, dict):
        return None
    return prompt.get(str(node_id)) or prompt.get(node_id)


def _name_from_inputs(node):
    if not isinstance(node, dict):
        return ""
    inputs = node.get("inputs", {})
    if not isinstance(inputs, dict):
        return ""
    for key in MODEL_NAME_KEYS:
        value = inputs.get(key)
        if isinstance(value, str) and value.strip():
            return value.strip()
    return ""


def _looks_like_model_file(value):
    return isinstance(value, str) and value.strip().lower().endswith(MODEL_FILE_EXTENSIONS)


def find_upstream_model_name(prompt, unique_id):
    if not isinstance(prompt, dict) or unique_id is None:
        return ""

    current_id = str(unique_id)
    visited = set()
    for _ in range(64):
        if current_id in visited:
            break
        visited.add(current_id)
        node = _node(prompt, current_id)
        if not isinstance(node, dict):
            break
        inputs = node.get("inputs", {})
        if not isinstance(inputs, dict):
            break

        direct_name = _name_from_inputs(node)
        if direct_name:
            return direct_name

        model_link = inputs.get("model") or inputs.get("MODEL") or inputs.get("模型")
        if not isinstance(model_link, (list, tuple)) or not model_link:
            break
        current_id = str(model_link[0])
    # Custom loaders may use a different model socket name. Prefer their explicit
    # model-file fields when the direct model chain could not be followed.
    for node in prompt.values():
        if not isinstance(node, dict):
            continue
        class_type = str(node.get("class_type", "")).lower()
        if not any(word in class_type for word in ("checkpoint", "loader", "model")):
            continue
        inputs = node.get("inputs", {})
        if not isinstance(inputs, dict):
            continue
        for key, value in inputs.items():
            key_text = str(key).lower()
            if key in MODEL_NAME_KEYS or any(
                token in key_text for token in ("name", "model", "checkpoint", "ckpt")
            ):
                if _looks_like_model_file(value):
                    return value.strip()
    return ""


def _name_from_workflow(extra_pnginfo):
    workflow = extra_pnginfo.get("workflow") if isinstance(extra_pnginfo, dict) else None
    nodes = workflow.get("nodes", []) if isinstance(workflow, dict) else []
    for node in nodes:
        class_type = str(node.get("type", "")).lower()
        if not any(word in class_type for word in ("checkpoint", "loader", "model")):
            continue
        for value in node.get("widgets_values", []):
            if _looks_like_model_file(value):
                return value.strip()
    return ""


def _name_from_model(model):
    objects = [model, getattr(model, "model", None)]
    for item in objects:
        if item is None:
            continue
        for attr in ("model_filename", "filename", "name"):
            value = getattr(item, attr, None)
            if _looks_like_model_file(value):
                return value.strip()
        options = getattr(item, "model_options", None)
        if isinstance(options, dict):
            for key in MODEL_NAME_KEYS:
                value = options.get(key)
                if _looks_like_model_file(value):
                    return value.strip()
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
                "extra_pnginfo": "EXTRA_PNGINFO",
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
        extra_pnginfo=None,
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
        model_name = find_upstream_model_name(prompt, unique_id)
        model_name = model_name or _name_from_workflow(extra_pnginfo)
        model_name = model_name or _name_from_model(model)
        return (sampled[0], model_name)
