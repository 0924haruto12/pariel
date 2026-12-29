import type { LogitSurface } from "../lib/logitSurface";
import { buildOptimSurface3D, type Camera3D } from "../lib/svg3d";

const CYCLE_MS = 6500;
const DRAW_MS = 3600;
const FRICTION = 0.92;
const STOP_VEL = 0.0002;
const MIN_PITCH = 0.2;
const MAX_PITCH = 0.9;

function mountOptim3D(svg: SVGSVGElement): void {
  const surface = JSON.parse(svg.dataset.surface ?? "null") as LogitSurface | null;
  const camera = JSON.parse(svg.dataset.camera ?? "null") as Camera3D | null;
  if (!surface || !camera) return;
  const BASE_YAW = camera.yaw;
  const BASE_PITCH = camera.pitch;

  const all = <T extends SVGElement>(selector: string) => Array.from(svg.querySelectorAll<T>(selector));
  const basePaths = all<SVGPathElement>("path.optim-floor");
  const contourPaths = all<SVGPathElement>("path.optim-contour");
  const cagePaths = all<SVGPathElement>("path.s3d-cage");
  const shadowPath = svg.querySelector<SVGPathElement>("path.optim-shadow");
  const quadPaths = all<SVGPathElement>("path.optim-quad");
  const linePaths = all<SVGPathElement>("path.s3d-peak, path.s3d-peak-halo");
  const stepDots = all<SVGCircleElement>("circle.optim-step-dot");
  const headDot = svg.querySelector<SVGCircleElement>("circle.s3d-peak-dot");
  const labelTexts = all<SVGTextElement>("text");

  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  let yaw = BASE_YAW;
  let pitch = BASE_PITCH;
  let velYaw = 0;
  let velPitch = 0;
  let dragging = false;
  let userDragged = false;
  let lastX = 0;
  let lastY = 0;
  let dragStartX = 0;
  let dragStartY = 0;
  let dragBaseYaw = yaw;
  let dragBasePitch = pitch;
  let inView = true;
  let rafId = 0;
  const startedAt = performance.now();

  const hasMomentum = () => !dragging && Math.hypot(velYaw, velPitch) > STOP_VEL;

  const render = (now: number) => {
    const sway = reduced || userDragged ? 0 : 1;
    const cycle = (now - startedAt) % CYCLE_MS;

    const frame = buildOptimSurface3D(
      surface,
      {
        ...camera,
        yaw: yaw + sway * Math.sin((now - startedAt) * 0.0004) * 0.4,
        pitch: Math.max(MIN_PITCH, Math.min(MAX_PITCH, pitch + sway * Math.sin(now * 0.00045) * 0.05)),
      },
      reduced ? 1 : Math.min(1, cycle / DRAW_MS),
    );

    frame.baseLines.forEach((d, i) => basePaths[i]?.setAttribute("d", d));
    frame.contours.forEach((d, i) => contourPaths[i]?.setAttribute("d", d));
    frame.cageLines.forEach((d, i) => cagePaths[i]?.setAttribute("d", d));
    shadowPath?.setAttribute("d", frame.shadowPath);
    frame.quads.forEach((q, i) => {
      quadPaths[i]?.setAttribute("d", q.d);
      quadPaths[i]?.setAttribute("fill-opacity", (0.12 + q.shade * 0.48).toFixed(3));
    });
    linePaths.forEach((el) => el.setAttribute("d", frame.descentPath));
    frame.stepPoints.forEach((pt, i) => {
      stepDots[i]?.setAttribute("cx", pt.x.toFixed(1));
      stepDots[i]?.setAttribute("cy", pt.y.toFixed(1));
      stepDots[i]?.setAttribute("opacity", pt.visible ? "1" : "0");
    });
    headDot?.setAttribute("cx", frame.headPoint.x.toFixed(1));
    headDot?.setAttribute("cy", frame.headPoint.y.toFixed(1));
    frame.axisLabels.forEach((lbl, i) => {
      labelTexts[i]?.setAttribute("x", lbl.x.toFixed(1));
      labelTexts[i]?.setAttribute("y", lbl.y.toFixed(1));
    });
  };

  const loop = (now: number) => {
    rafId = 0;
    if (!inView || document.hidden) return;
    if (hasMomentum()) {
      yaw += velYaw;
      pitch = Math.max(MIN_PITCH, Math.min(MAX_PITCH, pitch + velPitch));
      velYaw *= FRICTION;
      velPitch *= FRICTION;
      if (!hasMomentum()) {
        velYaw = 0;
        velPitch = 0;
      }
    }
    render(now);
    if (!reduced || dragging || hasMomentum()) {
      rafId = window.requestAnimationFrame(loop);
    }
  };

  const ensureLoop = () => {
    if (!rafId && inView && !document.hidden && (!reduced || dragging || hasMomentum())) {
      rafId = window.requestAnimationFrame(loop);
    }
  };

  svg.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    dragging = true;
    userDragged = true;
    velYaw = 0;
    velPitch = 0;
    dragStartX = e.clientX;
    dragStartY = e.clientY;
    lastX = e.clientX;
    lastY = e.clientY;
    dragBaseYaw = yaw;
    dragBasePitch = pitch;
    svg.classList.add("is-dragging");
    svg.setPointerCapture(e.pointerId);
    ensureLoop();
  });

  svg.addEventListener("pointermove", (e) => {
    if (!dragging) return;
    velYaw = (e.clientX - lastX) * 0.009;
    velPitch = (e.clientY - lastY) * 0.008;
    lastX = e.clientX;
    lastY = e.clientY;
    yaw = dragBaseYaw + (e.clientX - dragStartX) * 0.009;
    pitch = Math.max(MIN_PITCH, Math.min(MAX_PITCH, dragBasePitch + (e.clientY - dragStartY) * 0.008));
    render(performance.now());
  });

  const endDrag = () => {
    if (!dragging) return;
    dragging = false;
    svg.classList.remove("is-dragging");
    ensureLoop();
  };
  svg.addEventListener("pointerup", endDrag);
  svg.addEventListener("pointercancel", endDrag);
  svg.addEventListener("dblclick", () => {
    yaw = BASE_YAW;
    pitch = BASE_PITCH;
    velYaw = 0;
    velPitch = 0;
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
