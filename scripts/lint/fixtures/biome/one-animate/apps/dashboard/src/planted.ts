// Planted: element.animate() made on the dashboard, plain and optional.
const box = document.body;
const maybe = document.querySelector("div");
box.animate([{ opacity: 0 }, { opacity: 1 }], 100);
maybe?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 100 });
// Allowed: the helper, and a method of that name on something else.
const animate = (el: Element, _frames: Keyframe[]) => el;
animate(box, [{ opacity: 1 }]);

export {};
