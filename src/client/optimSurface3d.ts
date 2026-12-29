import { buildOptimSurface3D } from "../lib/svg3d";

const BASE_YAW = -0.58;
const BASE_PITCH = 0.48;
const CYCLE_MS = 4200;
const DRAW_MS = 2400;

function mountOptim3D(svg: SVGSVGElement): void {
  const basePaths = Array.from(svg.querySelectorAll<SVGPathElement>("[data-optim-layer='base'] path"));
  const uPaths = Array.from(svg.querySelectorAll<SVGPathElement>("[data-optim-layer='u'] path"));
  const vPaths = Array.from(svg.querySelectorAll<SVGPathElement>("[data-optim-layer='v'] path"));
  const haloPath = svg.querySelector<SVGPathElement>("[data-optim-layer='descent'] path.s3d-peak-halo");
  const descentPath = svg.querySelector<SVGPathElement>("[data-optim-layer='descent'] path.s3d-peak");
  const stepDots = Array.from(svg.querySelectorAll<SVGCircleElement>("[data-optim-layer='descent'] circle.optim-step-dot"));
  const headDot = svg.querySelector<SVGCircleElement>("[data-optim-layer='descent'] circle.s3d-peak-dot");
  const minRing = svg.querySelector<SVGCircleElement>("[data-optim-layer='descent'] circle.optim-min-ring");
  const labelTexts = Array.from(svg.querySelectorAll<SVGTextElement>("[data-optim-layer='labels'] text"));

  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  let yaw = BASE_YAW;
  let pitch = BASE_PITCH;
  let dragging = false;
  let userDragged = false;
  let dragStartX = 0;
  let dragStartY = 0;
  let dragBaseYaw = yaw;
  let dragBasePitch = pitch;
  let inView = true;
  let rafId = 0;
  const startedAt = performance.now();

  const render = (now: number) => {
    const orbitYaw = reduced || userDragged ? 0 : (now - startedAt) * 0.00018;
    const orbitPitch = reduced || userDragged ? 0 : Math.sin(now * 0.00045) * 0.06;
    const cycle = (now - startedAt) % CYCLE_MS;
    const rawProgress = reduced ? 1 : Math.min(1, cycle / DRAW_MS);
    const progress = 1 - (1 - rawProgress) ** 3;

    const frame = buildOptimSurface3D(
      {
        yaw: yaw + orbitYaw,
        pitch: Math.max(0.14, Math.min(1.18, pitch + orbitPitch)),
        dist: 3.9,
        focal: 520,
        cx: 280,
        cy: 174,
      },
      progress,
    );

    frame.baseLines.forEach((d, i) => basePaths[i]?.setAttribute("d", d));
    frame.uLines.forEach((l, i) => uPaths[i]?.setAttribute("d", l.d));
    frame.vLines.forEach((l, i) => vPaths[i]?.setAttribute("d", l.d));
    haloPath?.setAttribute("d", frame.descentGlow);
    descentPath?.setAttribute("d", frame.descentPath);
    frame.stepPoints.forEach((pt, i) => {
      const el = stepDots[i];
      if (!el) return;
      el.setAttribute("cx", pt.x.toFixed(1));
      el.setAttribute("cy", pt.y.toFixed(1));
      el.setAttribute("opacity", pt.visible ? "1" : "0");
    });
    headDot?.setAttribute("cx", frame.headPoint.x.toFixed(1));
    headDot?.setAttribute("cy", frame.headPoint.y.toFixed(1));
    minRing?.setAttribute("cx", frame.minimumPoint.x.toFixed(1));
    minRing?.setAttribute("cy", frame.minimumPoint.y.toFixed(1));
    frame.axisLabels.forEach((lbl, i) => {
      const el = labelTexts[i];
      if (!el) return;
      el.setAttribute("x", lbl.x.toFixed(1));
      el.setAttribute("y", lbl.y.toFixed(1));
      el.textContent = lbl.text;
    });
  };

  const loop = (now: number) => {
    rafId = 0;
    if (!inView || document.hidden) return;
    render(now);
    if (!reduced || dragging) {
      rafId = window.requestAnimationFrame(loop);
    }
  };

  const ensureLoop = () => {
    if (!rafId && inView && !document.hidden && (!reduced || dragging)) {
      rafId = window.requestAnimationFrame(loop);
    }
  };

  svg.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    dragging = true;
    userDragged = true;
    dragStartX = e.clientX;
    dragStartY = e.clientY;
    dragBaseYaw = yaw;
    dragBasePitch = pitch;
    svg.classList.add("is-dragging");
    svg.setPointerCapture(e.pointerId);
    ensureLoop();
  });

  svg.addEventListener("pointermove", (e) => {
    if (!dragging) return;
    yaw = dragBaseYaw + (e.clientX - dragStartX) * 0.009;
    pitch = Math.max(0.14, Math.min(1.18, dragBasePitch + (e.clientY - dragStartY) * 0.008));
    render(performance.now());
  });

  const endDrag = () => {
    if (!dragging) return;
    dragging = false;
    svg.classList.remove("is-dragging");
  };
  svg.addEventListener("pointerup", endDrag);
  svg.addEventListener("pointercancel", endDrag);
  svg.addEventListener("dblclick", () => {
    yaw = BASE_YAW;
    pitch = BASE_PITCH;
    userDragged = false;
    render(performance.now());
    ensureLoop();
  });

  document.addEventListener("visibilitychange", () => {
    if (document.hidden && rafId) {
      window.cancelAnimationFrame(rafId);
      rafId = 0;
    } else {
      ensureLoop();
    }
  });

  if ("IntersectionObserver" in window) {
    new IntersectionObserver(
      (entries) => {
        inView = entries[0]?.isIntersecting ?? true;
        if (!inView && rafId) {
          window.cancelAnimationFrame(rafId);
          rafId = 0;
        } else {
          ensureLoop();
        }
      },
      { threshold: 0.02 },
    ).observe(svg);
  }

  render(performance.now());
  ensureLoop();
}

document.querySelectorAll<SVGSVGElement>("[data-optim-3d]").forEach(mountOptim3D);
