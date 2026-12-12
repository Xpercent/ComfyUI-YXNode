// The Issues panel knows which widgets are missing. Input names only fill gaps in its folder metadata.
const INPUT_FOLDERS = new Map(Object.entries({
    unet: "diffusion_models", unet_name: "diffusion_models", checkpoint: "checkpoints", ckpt_name: "checkpoints",
    clip: "text_encoders", clip_name: "text_encoders", vae: "vae", vae_name: "vae", lora_name: "loras",
    control_net_name: "controlnet", style_model_name: "style_models", gligen_name: "gligen",
    audio_encoder_name: "audio_encoders",
}));

function categoryFor({ directory, widgetName }) {
    if (directory === "unet") return "diffusion_models";
    if (directory === "clip") return "text_encoders";
    if (directory) return directory;
    if (/^clip_name\d+$/.test(widgetName)) return "text_encoders";
    return INPUT_FOLDERS.get(widgetName) ?? null;
}

export async function missingModels(app) {
    if (typeof app.refreshMissingModels !== "function") {
        throw new Error("当前 ComfyUI 前端没有缺失模型检测接口，请更新前端。");
    }
    const { confirmedCandidates } = await app.refreshMissingModels({ silent: true });
    return confirmedCandidates.filter((item) => item.isMissing === true).map((item) => ({
        path: item.name.replaceAll("\\", "/"), category: categoryFor(item), hint: item.url,
    }));
}
