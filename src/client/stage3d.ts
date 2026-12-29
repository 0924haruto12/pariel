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

function fiducialPath(x: number, y: number): string {
  return `M${(x - 4).toFixed(1)} ${y.toFixed(1)}H${(x + 4).toFixed(1)}M${x.toFixed(1)} ${(y - 4).toFixed(1)}V${(y + 4).toFixed(1)}`;
}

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
  const hudAngle = stage.querySelector<HTMLElement>("[data-hud-angle]");
  const resetBtn = stage.querySelector<HTMLButtonElement>("[data-stage-reset]");
  const againBtn = stage.querySelector<HTMLButtonElement>("[data-stage-again]");
  if (!svg || !plot) return;

  const cagePaths = Array.from(svg.querySelectorAll<SVGPathElement>("[data-layer='cage'] path.s3d-cage"));
  const yAxisTexts = Array.from(svg.querySelectorAll<SVGTextElement>("[data-layer='cage'] text.s3d-y-text"));
  const fiducialPaths = Array.from(svg.querySelectorAll<SVGPathElement>("[data-layer='cage'] path.s3d-fiducial"));
  const floorPaths = Array.from(svg.querySelectorAll<SVGPathElement>("[data-layer='floor'] path.s3d-floor"));
  const peakFloorPath = svg.querySelector<SVGPathElement>("[data-layer='floor'] path.s3d-peak-floor");
  const axisTexts = Array.from(svg.querySelectorAll<SVGTextElement>("[data-layer='floor'] text.s3d-axis-text"));
  const zeroFill = svg.querySelector<SVGPathElement>("[data-layer='zero'] path.s3d-zero-fill");
  const zeroEdge = svg.querySelector<SVGPathElement>("[data-layer='zero'] path.s3d-zero-edge");
  const zeroText = svg.querySelector<SVGTextElement>("[data-layer='zero'] text.s3d-zero-text");
  const sliceGroups = Array.from(svg.querySelectorAll<SVGGElement>("[data-layer='slices'] > g"));
  const sliceCurtains = sliceGroups.map((g) => g.querySelector<SVGPathElement>("path.s3d-curtain"));
  const sliceRidges = sliceGroups.map((g) => g.querySelector<SVGPathElement>("path.s3d-ridge"));
  const ribPaths = Array.from(svg.querySelectorAll<SVGPathElement>("[data-layer='ribs'] path.s3d-rib"));
  const peakCurtain = svg.querySelector<SVGPathElement>("[data-layer='peak'] path.s3d-peak-curtain");
  const dropPath = svg.querySelector<SVGPathElement>("[data-layer='peak'] path.s3d-drop");
  const dropDot = svg.querySelector<SVGCircleElement>("[data-layer='peak'] circle.s3d-drop-dot");
  const peakHalo = svg.querySelector<SVGPathElement>("[data-layer='peak'] path.s3d-peak-halo");
  const peakLine = svg.querySelector<SVGPathElement>("[data-layer='peak'] path.s3d-peak");
  const peakRing = svg.querySelector<SVGCircleElement>("[data-layer='peak'] circle.s3d-peak-ring");
  const peakDot = svg.querySelector<SVGCircleElement>("[data-layer='peak'] circle.s3d-peak-dot");
  const peakLeader = svg.querySelector<SVGPathElement>("[data-layer='peak'] path.s3d-leader");
  const peakBg = svg.querySelector<SVGRectElement>("[data-layer='peak'] rect.s3d-callout-bg");
  const peakValText = svg.querySelector<SVGTextElement>("[data-layer='peak'] text.s3d-peak-value");
  const peakSubText = svg.querySelector<SVGTextElement>("[data-layer='peak'] text.s3d-peak-sub");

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
    if (hudEngine) hudEngine.textContent = usingWasm ? "WASM" : "TS";
    if (hudSeed) hudSeed.textContent = String(data.seed);
    if (hudMs) hudMs.textContent = data.ms < 0.1 ? "<0.1 ms" : `${data.ms.toFixed(1)} ms`;
    if (hudPeak) hudPeak.textContent = `${data.peakRoiPct}%`;
  };

  const render = (now: number) => {
    const mobile = isMobile();
    svg.setAttribute("viewBox", mobile ? "0 0 640 420" : "0 0 1200 720");
    svg.setAttribute("preserveAspectRatio", mobile ? "xMidYMid meet" : "xMidYMid slice");
    const camCfg = baseCam();

    const orbitYaw = reduced || userDragged ? 0 : Math.sin(now * 0.00042) * 0.12;
    const orbitPitch = reduced || userDragged ? 0 : Math.cos(now * 0.00031) * 0.045;

    parallaxX += (targetParallaxX - parallaxX) * 0.08;
    parallaxY += (targetParallaxY - parallaxY) * 0.08;

    const effYaw = yaw + orbitYaw + (userDragged ? 0 : parallaxX * 0.16);
    const effPitch = Math.max(
      0.06,
      Math.min(1.15, pitch + orbitPitch + (userDragged ? 0 : parallaxY * 0.08)),
    );

    const frame = renderManifoldFrame(
      data,
      {
        yaw: effYaw,
        pitch: effPitch,
        dist: camCfg.dist,
        focal: camCfg.focal,
        cx: camCfg.cx,
        cy: camCfg.cy,
      },
      sweep,
      mobile ? 480 : 960,
    );

    frame.cageLines.forEach((d, i) => cagePaths[i]?.setAttribute("d", d));
    frame.yAxisTicks.forEach((lbl, i) => {
      const el = yAxisTexts[i];
      if (!el) return;
      el.setAttribute("x", lbl.x.toFixed(1));
      el.setAttribute("y", lbl.y.toFixed(1));
      el.textContent = lbl.text;
    });
    frame.cornerTicks.forEach((pt, i) => {
      fiducialPaths[i]?.setAttribute("d", fiducialPath(pt.x, pt.y));
    });

    frame.floorLines.forEach((d, i) => floorPaths[i]?.setAttribute("d", d));
    peakFloorPath?.setAttribute("d", frame.peakFloorD);
    frame.axisLabels.forEach((lbl, i) => {
      const el = axisTexts[i];
      if (!el) return;
      el.setAttribute("x", lbl.x.toFixed(1));
      el.setAttribute("y", lbl.y.toFixed(1));
      el.textContent = lbl.text;
    });

    zeroFill?.setAttribute("d", frame.zeroPlaneD);
    zeroEdge?.setAttribute("d", frame.zeroEdgeD);
    if (zeroText) {
      zeroText.setAttribute("x", frame.zeroLabel.x.toFixed(1));
      zeroText.setAttribute("y", frame.zeroLabel.y.toFixed(1));
    }

    frame.slices.forEach((sl, i) => {
      sliceCurtains[i]?.setAttribute("d", sl.curtainD);
      const ridge = sliceRidges[i];
      if (ridge) {
        ridge.setAttribute("d", sl.ridgeD);
        ridge.setAttribute("stroke-opacity", sl.opacity.toFixed(3));
        ridge.setAttribute("stroke-width", sl.strokeWidth.toFixed(2));
      }
    });

    frame.ribs.forEach((rib, i) => {
      const el = ribPaths[i];
      if (!el) return;
      el.setAttribute("d", rib.d);
      el.setAttribute("stroke-opacity", rib.opacity.toFixed(3));
    });

    peakCurtain?.setAttribute("d", frame.peakCurtainD);
    dropPath?.setAttribute("d", frame.peakDropD);
    dropDot?.setAttribute("cx", frame.peakPlanePoint.x.toFixed(1));
    dropDot?.setAttribute("cy", frame.peakPlanePoint.y.toFixed(1));
    peakHalo?.setAttribute("d", frame.peakPath);
    peakLine?.setAttribute("d", frame.peakPath);
    peakRing?.setAttribute("cx", frame.peakPoint.x.toFixed(1));
    peakRing?.setAttribute("cy", frame.peakPoint.y.toFixed(1));
    peakDot?.setAttribute("cx", frame.peakPoint.x.toFixed(1));
    peakDot?.setAttribute("cy", frame.peakPoint.y.toFixed(1));
    peakLeader?.setAttribute("d", frame.peakLeaderD);

    if (peakBg) {
      const bx =
        frame.peakLabelAnchor.align === "end"
          ? frame.peakLabelAnchor.x - 146
          : frame.peakLabelAnchor.x - 8;
      peakBg.setAttribute("x", bx.toFixed(1));
      peakBg.setAttribute("y", (frame.peakLabelAnchor.y - 31).toFixed(1));
    }
    if (peakValText) {
      peakValText.setAttribute("x", frame.peakLabelAnchor.x.toFixed(1));
      peakValText.setAttribute("y", (frame.peakLabelAnchor.y - 4).toFixed(1));
      peakValText.setAttribute("text-anchor", frame.peakLabelAnchor.align);
      peakValText.textContent = `${frame.peakRoiPct}%`;
    }
    if (peakSubText) {
      peakSubText.setAttribute("x", frame.peakLabelAnchor.x.toFixed(1));
      peakSubText.setAttribute("y", (frame.peakLabelAnchor.y + 13).toFixed(1));
      peakSubText.setAttribute("text-anchor", frame.peakLabelAnchor.align);
    }

    if (hudAngle) {
      const degY = Math.round((effYaw * 180) / Math.PI);
      const degP = Math.round((effPitch * 180) / Math.PI);
      hudAngle.textContent = `3D ${degY}° / ${degP}°`;
    }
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
