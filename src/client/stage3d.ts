import { simulatePathsTs } from "../lib/quantFallback";
import {
  BETS,
  DEFAULT_DESKTOP_CAMERA,
  DEFAULT_MOBILE_CAMERA,
  extractManifold,
  FIRST_SEED,
  type ManifoldData,
  ODDS,
  renderManifoldFrame,
  ROI,
  RULES,
} from "../lib/stage3dGeometry";
import { initWasmEngine, simulatePaths } from "./wasmLoader";

const SWEEP_MS = 1300;
const MOBILE_BREAKPOINT = 900;
const FRICTION = 0.92;
const STOP_VEL = 0.00025;

function computeManifold(seed: number, usingWasm: boolean): ManifoldData {
  const started = performance.now();
  const paths = usingWasm
    ? simulatePaths(RULES, BETS, ODDS, ROI, BigInt(seed))
    : simulatePathsTs(RULES, BETS, ODDS, ROI, BigInt(seed));
  const ms = performance.now() - started;
  return extractManifold(paths, seed, ms);
}

function mountStage3D(stage: HTMLElement, usingWasm: boolean): void {
  const svg = stage.querySelector<SVGSVGElement>("[data-stage-svg]");
  const plot = stage.querySelector<HTMLElement>("[data-stage-plot]");
  const hudEngine = stage.querySelector<HTMLElement>("[data-hud-engine]");
  const hudSeed = stage.querySelector<HTMLElement>("[data-hud-seed]");
  const hudMs = stage.querySelector<HTMLElement>("[data-hud-ms]");
  const hudPeak = stage.querySelector<HTMLElement>("[data-hud-peak]");
  const resetBtn = stage.querySelector<HTMLButtonElement>("[data-stage-reset]");
  const againBtn = stage.querySelector<HTMLButtonElement>("[data-stage-again]");
  if (!svg || !plot) return;

  const all = <T extends SVGElement>(selector: string) => Array.from(svg.querySelectorAll<T>(selector));
  const cagePaths = all<SVGPathElement>("path.s3d-cage");
  const breakEven = svg.querySelector<SVGPathElement>("path.s3d-break-even");
  const yAxisTexts = all<SVGTextElement>("text.s3d-y-text");
  const axisTexts = all<SVGTextElement>("text.s3d-axis-text");
  const curtains = all<SVGPathElement>("path.s3d-curtain");
  const ridges = all<SVGPathElement>("path.s3d-ridge");
  const hots = all<SVGPathElement>("path.s3d-hot");
  const ribPaths = all<SVGPathElement>("path.s3d-rib");
  const endWall = svg.querySelector<SVGPathElement>("path.s3d-end-wall");
  const endEdge = svg.querySelector<SVGPathElement>("path.s3d-end-edge");
  const peakLines = all<SVGPathElement>("path.s3d-peak, path.s3d-peak-halo");
  const peakDots = all<SVGCircleElement>("circle.s3d-peak-ring, circle.s3d-peak-dot");
  const peakLeader = svg.querySelector<SVGPathElement>("path.s3d-leader");
  const peakValue = svg.querySelector<SVGTextElement>("text.s3d-peak-value");
  const peakSub = svg.querySelector<SVGTextElement>("text.s3d-peak-sub");

  const place = (el: SVGTextElement | null | undefined, x: number, y: number) => {
    el?.setAttribute("x", x.toFixed(1));
    el?.setAttribute("y", y.toFixed(1));
  };

  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const canHover = window.matchMedia("(hover: hover)").matches;

  const isMobile = () => window.innerWidth < MOBILE_BREAKPOINT;
  const baseCam = () => (isMobile() ? DEFAULT_MOBILE_CAMERA : DEFAULT_DESKTOP_CAMERA);

  let data = computeManifold(FIRST_SEED, usingWasm);
  let yaw = baseCam().yaw;
  let pitch = baseCam().pitch;
  let velYaw = 0;
  let velPitch = 0;
  let userDragged = false;
  let dragging = false;
  let lastX = 0;
  let lastY = 0;
  let dragStartX = 0;
  let dragStartY = 0;
  let dragBaseYaw = yaw;
  let dragBasePitch = pitch;
  let parallaxX = 0;
  let parallaxY = 0;
  let targetParallaxX = 0;
  let targetParallaxY = 0;
  let sweepStart = performance.now();
  let sweep = reduced ? 1 : 0.04;
  let inView = true;
  let rafId = 0;

  const hasMomentum = () => !dragging && Math.hypot(velYaw, velPitch) > STOP_VEL;

  const updateHud = () => {
    if (hudEngine) hudEngine.textContent = usingWasm ? "Rust / WASM" : "TypeScript";
    if (hudSeed) hudSeed.textContent = String(data.seed);
    if (hudMs) hudMs.textContent = data.ms < 0.1 ? "<0.1 ms" : `${data.ms.toFixed(1)} ms`;
    if (hudPeak) hudPeak.textContent = `${data.peakRoiPct}%`;
  };

  const render = (now: number) => {
    const mobile = isMobile();
    svg.setAttribute("viewBox", mobile ? "0 0 640 420" : "0 0 1200 720");
    const camCfg = baseCam();

    const orbitYaw = reduced || userDragged ? 0 : Math.sin(now * 0.00042) * 0.1;
    const orbitPitch = reduced || userDragged ? 0 : Math.cos(now * 0.00031) * 0.035;

    parallaxX += (targetParallaxX - parallaxX) * 0.08;
    parallaxY += (targetParallaxY - parallaxY) * 0.08;

    const effYaw = yaw + orbitYaw + (userDragged ? 0 : parallaxX * 0.16);
    const effPitch = Math.max(
      0.06,
      Math.min(1.15, pitch + orbitPitch + (userDragged ? 0 : parallaxY * 0.08)),
    );

    const frame = renderManifoldFrame(data, { ...camCfg, yaw: effYaw, pitch: effPitch }, sweep);

    frame.cageLines.forEach((d, i) => cagePaths[i]?.setAttribute("d", d));
    breakEven?.setAttribute("d", frame.breakEvenD);
    frame.yAxisTicks.forEach((t, i) => place(yAxisTexts[i], t.x, t.y));
    frame.axisLabels.forEach((t, i) => place(axisTexts[i], t.x, t.y));

    frame.slices.forEach((sl, i) => {
      curtains[i]?.setAttribute("d", sl.curtainD);
      hots[i]?.setAttribute("d", sl.hotD);
      ridges[i]?.setAttribute("d", sl.ridgeD);
      ridges[i]?.setAttribute("stroke-opacity", sl.opacity.toFixed(3));
      ridges[i]?.setAttribute("stroke-width", sl.strokeWidth.toFixed(2));
    });
    frame.ribs.forEach((rib, i) => {
      ribPaths[i]?.setAttribute("d", rib.d);
      ribPaths[i]?.setAttribute("stroke-opacity", rib.opacity.toFixed(3));
    });
    endWall?.setAttribute("d", frame.endWallD);
    endEdge?.setAttribute("d", frame.endEdgeD);

    peakLines.forEach((el) => el.setAttribute("d", frame.peakPath));
    peakDots.forEach((el) => {
      el.setAttribute("cx", frame.peakPoint.x.toFixed(1));
      el.setAttribute("cy", frame.peakPoint.y.toFixed(1));
    });
    peakLeader?.setAttribute("d", frame.peakLeaderD);
    place(peakValue, frame.peakLabelAnchor.x, frame.peakLabelAnchor.y);
    place(peakSub, frame.peakLabelAnchor.x, frame.peakLabelAnchor.y + 18);
    if (peakValue) peakValue.textContent = `${frame.peakRoiPct}%`;
  };

  const loop = (now: number) => {
    rafId = 0;
    if (!inView || document.hidden) return;
    if (!reduced && sweep < 1) {
      const p = Math.min(1, (now - sweepStart) / SWEEP_MS);
      sweep = 1 - (1 - p) ** 3;
    }
    if (hasMomentum()) {
      yaw += velYaw;
      pitch = Math.max(0.06, Math.min(1.15, pitch + velPitch));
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

  const resetCamera = () => {
    const camCfg = baseCam();
    yaw = camCfg.yaw;
    pitch = camCfg.pitch;
    velYaw = 0;
    velPitch = 0;
    userDragged = false;
    if (resetBtn) resetBtn.hidden = true;
    render(performance.now());
    ensureLoop();
  };

  const rerun = () => {
    const seed = Math.floor(Math.random() * 2 ** 31);
    data = computeManifold(seed, usingWasm);
    updateHud();
    sweep = reduced ? 1 : 0.04;
    sweepStart = performance.now();
    render(sweepStart);
    ensureLoop();
  };

  plot.addEventListener("pointerdown", (e) => {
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
    plot.classList.add("is-dragging");
    plot.setPointerCapture(e.pointerId);
    if (resetBtn) resetBtn.hidden = false;
    ensureLoop();
  });

  plot.addEventListener("pointermove", (e) => {
    if (!dragging) return;
    velYaw = (e.clientX - lastX) * 0.0075;
    velPitch = (e.clientY - lastY) * 0.0065;
    lastX = e.clientX;
    lastY = e.clientY;
    const dx = e.clientX - dragStartX;
    const dy = e.clientY - dragStartY;
    yaw = dragBaseYaw + dx * 0.0075;
    pitch = Math.max(0.06, Math.min(1.15, dragBasePitch + dy * 0.0065));
    render(performance.now());
  });

  const endDrag = () => {
    if (!dragging) return;
    dragging = false;
    plot.classList.remove("is-dragging");
    ensureLoop();
  };
  plot.addEventListener("pointerup", endDrag);
  plot.addEventListener("pointercancel", endDrag);
  plot.addEventListener("dblclick", resetCamera);

  if (canHover) {
    stage.addEventListener(
      "pointermove",
      (e) => {
        if (dragging) return;
        const rect = stage.getBoundingClientRect();
        targetParallaxX = ((e.clientX - rect.left) / Math.max(1, rect.width) - 0.5) * 2;
        targetParallaxY = ((e.clientY - rect.top) / Math.max(1, rect.height) - 0.5) * 2;
      },
      { passive: true },
    );
    stage.addEventListener("pointerleave", () => {
      targetParallaxX = 0;
      targetParallaxY = 0;
    });
  }

  resetBtn?.addEventListener("click", resetCamera);
  againBtn?.addEventListener("click", rerun);

  window.addEventListener("keydown", (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey || e.key.toLowerCase() !== "r") return;
    const target = e.target as HTMLElement | null;
    if (
      target &&
      (target.tagName === "INPUT" ||
        target.tagName === "TEXTAREA" ||
        target.tagName === "SELECT" ||
        target.isContentEditable)
    ) {
      return;
    }
    rerun();
  });

  window.addEventListener("resize", () => render(performance.now()), { passive: true });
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
    ).observe(stage);
  }

  updateHud();
  render(performance.now());
  ensureLoop();
}

const stageEl = document.querySelector<HTMLElement>("[data-stage]");
if (stageEl) {
  void initWasmEngine().then((ready) => mountStage3D(stageEl, ready));
}
