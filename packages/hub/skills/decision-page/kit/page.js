// The decision page's own wiring, on CawCo's bridge (window.cawco, injected
// into every page CawCo previews). Picks and their marks are the bridge's:
// a click on a [data-option] inside a [data-cawco-choice] goes to the hub,
// and the page shows what the hub kept. This file adds the progress, each
// card's state line, notes, mockup motion and the send.
(() => {
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;

  /* Mockups animate only while on screen (CONTRACT.md). */
  const live = document.querySelectorAll(".mk");
  if (!reduce && "IntersectionObserver" in window) {
    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const on = entry.isIntersecting;
          if (entry.target.classList.contains("is-live") !== on) {
            entry.target.classList.toggle("is-live", on);
            entry.target.dispatchEvent(
              new CustomEvent(on ? "mk:live" : "mk:idle")
            );
          }
        }
      },
      { threshold: 0.2 }
    );
    for (const el of live) {
      io.observe(el);
    }
  }

  /* A real-size drawing wider than its frame says so in its caption: it
     scrolls inside the frame and is never scaled (RECIPES.md, "At its real
     size"). */
  const frames = document.querySelectorAll(".dp-real-scroll");
  const widest = Math.max(
    0,
    ...[...frames].map((frame) => frame.querySelector(".mk")?.offsetWidth ?? 0)
  );
  if (widest > 0) {
    document
      .querySelector(".dp")
      ?.style.setProperty("--dp-real-w", `${widest}px`);
  }
  const markMore = () => {
    for (const frame of frames) {
      frame
        .closest(".dp-real")
        ?.toggleAttribute(
          "data-dp-more",
          frame.scrollWidth > frame.clientWidth + 1
        );
    }
  };
  if ("ResizeObserver" in window) {
    const watch = new ResizeObserver(markMore);
    for (const frame of frames) {
      watch.observe(frame);
    }
  }
  markMore();

  /* Each option's keycap, its digit in its card (DESIGN.md, option chips). */
  for (const group of document.querySelectorAll("[data-cawco-choice]")) {
    for (const [n, option] of [
      ...group.querySelectorAll("[data-option]"),
    ].entries()) {
      keycap(option.querySelector("b") ?? option, n + 1);
    }
  }

  const choices = [...document.querySelectorAll("[data-cawco-choice]")].filter(
    (el) => el.querySelector("[data-option]") || el.hasAttribute("data-option")
  );
  const ids = [...new Set(choices.map((el) => el.dataset.cawcoChoice))];
  for (const el of document.querySelectorAll("[data-dp-total]")) {
    el.textContent = String(ids.length);
  }

  const bridge = window.cawco;
  if (!bridge) {
    for (const el of document.querySelectorAll("[data-dp-offline]")) {
      el.hidden = false;
    }
    for (const el of document.querySelectorAll(
      "[data-option], [data-dp-send], [data-dp-note]"
    )) {
      el.disabled = true;
    }
    return;
  }

  const send = document.querySelector("[data-dp-send]");
  const sentLine = document.querySelector("[data-dp-sent]");
  let picks = {};

  const stateLine = (n) => {
    if (n === 0) {
      return "Not picked";
    }
    return n > 1 ? `${n} picked` : "Picked";
  };

  function render() {
    const picked = ids.filter((id) => (picks[id]?.options ?? []).length > 0);
    const count = picked.length;
    for (const id of ids) {
      const state = document.querySelector(
        `[data-dp-state="${CSS.escape(id)}"]`
      );
      const n = picks[id]?.options.length ?? 0;
      if (state) {
        state.textContent = stateLine(n);
      }
    }
    for (const el of document.querySelectorAll("[data-dp-count]")) {
      el.textContent = String(count);
    }
    for (const el of document.querySelectorAll("[data-dp-fill]")) {
      el.style.width = `${ids.length ? (100 * count) / ids.length : 0}%`;
    }
    for (const note of document.querySelectorAll("[data-dp-note]")) {
      if (document.activeElement !== note) {
        note.value = picks[note.dataset.dpNote]?.note ?? "";
      }
    }
  }

  bridge.on("picks", (next) => {
    picks = next;
    render();
  });

  /* Notes go to the hub a moment after typing stops. */
  const timers = {};
  for (const note of document.querySelectorAll("[data-dp-note]")) {
    note.addEventListener("input", () => {
      const id = note.dataset.dpNote;
      bridge.typing(id, { note: note.value });
      clearTimeout(timers[id]);
      timers[id] = setTimeout(() => {
        if ((picks[id]?.note ?? "") !== note.value) {
          bridge.note(id, note.value);
        }
      }, 700);
    });
  }

  const sendPicks = async () => {
    send.disabled = true;
    try {
      // The control pressed, as the hub's journal names a page's Send.
      await bridge.send(undefined, "page-send");
      if (sentLine) {
        sentLine.textContent = "Sent. Change anything and send again.";
      }
    } finally {
      send.disabled = false;
    }
  };
  send?.addEventListener("click", () => {
    sendPicks().catch((error) => {
      console.error("[decision-page] send failed:", error);
    });
  });
  render();
})();

/** Option `label`'s keycap digit `n`, once; the words beside it an element (page.css trims them to their x-height). */
function keycap(label, n) {
  if (label.querySelector(".dp-kc")) {
    return;
  }
  if (label.tagName === "B") {
    const words = document.createElement("span");
    words.append(...label.childNodes);
    label.append(words);
  }
  const cap = document.createElement("span");
  cap.className = "dp-kc";
  cap.setAttribute("aria-hidden", "true");
  cap.textContent = String(n);
  label.prepend(cap);
}
