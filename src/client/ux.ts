// One-click code copy on .snippet code plates.
document.addEventListener("click", async (e) => {
  const target =
    e.target instanceof Element
      ? e.target.closest<HTMLButtonElement>("[data-copy-code]")
      : null;
  if (!target) return;
  const figure = target.closest(".snippet");
  const code = figure?.querySelector("pre code");
  const text = code?.textContent ?? "";
  if (!text) return;
  const original = target.dataset.label ?? target.textContent ?? "Copy";
  target.dataset.label = original;
  try {
    await navigator.clipboard.writeText(text);
    target.textContent = "Copied";
    target.classList.add("is-copied");
  } catch {
    target.textContent = "Failed";
  }
  window.setTimeout(() => {
    target.textContent = original;
    target.classList.remove("is-copied");
  }, 1600);
});
