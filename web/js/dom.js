export function element(tag, text, className) {
    const el = document.createElement(tag);
    if (text) el.textContent = text;
    if (className) el.className = className;
    return el;
}

export function button(text, action) {
    const el = element("button", text);
    el.type = "button";
    el.addEventListener("click", action);
    return el;
}
