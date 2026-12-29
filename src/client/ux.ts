const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const canHover = window.matchMedia("(hover: hover)").matches;

// Pointer-tracking specular spotlight on [data-spotlight] surfaces.
if (canHover) {
  let pending: { el: HTMLElement; x: number; y: number } | null = null;
  let raf = 0;

  document.addEventListener(
    "pointermove",
    (e) => {
      const target = e.target instanceof Element ? e.target.closest<HTMLElement>("[data-spotlight]") : null;
      if (!target) return;
      const rect = target.getBoundingClientRect();
      pending = { el: target, x: e.clientX - rect.left, y: e.clientY - rect.top };
      if (!raf) {
        raf = window.requestAnimationFrame(() => {
          raf = 0;
          if (!pending) return;
          pending.el.style.setProperty("--mx", `${pending.x.toFixed(1)}px`);
          pending.el.style.setProperty("--my", `${pending.y.toFixed(1)}px`);
          pending = null;
        });
      }
    },
    { passive: true },
  );
}

// One-click code copy on .snippet code plates.
document.addEventListener("click", async (e) => {
  const target = e.target instanceof Element ? e.target.closest<HTMLButtonElement>("[data-copy-code]") : null;
  if (!target) return;
  const figure = target.closest(".snippet");
  const code = figure?.querySelector("pre code");
  const text = code?.textContent ?? "";
  if (!text) return;
  const original = target.dataset.label ?? target.textContent ?? "Copy";
  target.dataset.label = original;
  try {
    await navigator.clipboard.writeText(text);
    target.textContent = "Copied ✓";
    target.classList.add("is-copied");
  } catch {
    target.textContent = "Failed";
  }
  window.setTimeout(() => {
    target.textContent = original;
    target.classList.remove("is-copied");
  }, 1800);
});

// Progressive scroll reveals.
const reveals = document.querySelectorAll<HTMLElement>("[data-reveal]");
if (reveals.length > 0) {
  if (reduced || !("IntersectionObserver" in window)) {
    reveals.forEach((el) => el.classList.add("is-visible"));
  } else {
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          entry.target.classList.add("is-visible");
          observer.unobserve(entry.target);
        }
      },
      { threshold: 0.08, rootMargin: "0px 0px -40px 0px" },
    );
    reveals.forEach((el) => observer.observe(el));
  }
}

// One-shot tabular count-up for homepage metrics.
const counters = document.querySelectorAll<HTMLElement>("[data-count]");
if (counters.length > 0 && !reduced && "IntersectionObserver" in window) {
  const counterObserver = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        const el = entry.target as HTMLElement;
        counterObserver.unobserve(el);
        const end = Number(el.dataset.count);
        if (!Number.isFinite(end) || end <= 0) continue;
        const start = performance.now();
        const duration = 820;
        const tick = (now: number) => {
          const t = Math.min(1, (now - start) / duration);
          const eased = 1 - (1 - t) ** 3;
          el.textContent = Math.round(end * eased).toLocaleString("ja-JP");
          if (t < 1) window.requestAnimationFrame(tick);
          else el.textContent = end.toLocaleString("ja-JP");
        };
        window.requestAnimationFrame(tick);
      }
    },
    { threshold: 0.25 },
  );
  counters.forEach((el) => counterObserver.observe(el));
}
