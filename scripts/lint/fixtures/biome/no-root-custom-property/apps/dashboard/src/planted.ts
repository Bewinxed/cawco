// Planted: custom properties written on the document's root and body.
document.documentElement.style.setProperty("--rail-w", "240px");
document.body.style.setProperty("--keyboard", "0px");
const frame = document.createElement("iframe");
frame.contentDocument?.documentElement.style.setProperty("--room", "0px");
// Allowed: a box's own, and a property that is not custom.
const box = document.createElement("div");
box.style.setProperty("--rail-w", "240px");
document.body.style.setProperty("overflow", "hidden");

export {};
