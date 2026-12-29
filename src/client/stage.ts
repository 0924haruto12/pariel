import { simulatePathsTs } from "../lib/quantFallback";
import { initWasmEngine, simulatePaths } from "./wasmLoader";

const RULES = 400;
const BETS = 400;
const ODDS = 8;
const ROI = 0.8;
const CROWD_MS = 1800;
const PEAK_MS = 950;
const FIRST_SEED = 24;

interface Run {
  seed: number;
  paths: Float32Array;
  /** 最終損益の低い順に並べた行番号 */
  ranked: number[];
  peak: number;
  high: number;
  low: number;
  ms: number;
}

function compute(seed: number, usingWasm: boolean): Run {
  const started = performance.now();
  const paths = usingWasm
    ? simulatePaths(RULES, BETS, ODDS, ROI, BigInt(seed))
    : simulatePathsTs(RULES, BETS, ODDS, ROI, BigInt(seed));
  const ms = performance.now() - started;
  const width = BETS + 1;
  const end = (rule: number) => paths[rule * width + BETS];
  const ranked = Array.from({ length: RULES }, (_, i) => i).sort((a, b) => end(a) - end(b));
  const peak = ranked[RULES - 1];
  let high = 0;
  for (let t = 0; t <= BETS; t++) high = Math.max(high, paths[peak * width + t]);
  return { seed, paths, ranked, peak, high: high * 1.12 + 12, low: end(ranked[4]) * 1.04, ms };
}

function start(stage: HTMLElement, usingWasm: boolean): void {
  const crowd = stage.querySelector<HTMLCanvasElement>("[data-stage-crowd]");
  const top = stage.querySelector<HTMLCanvasElement>("[data-stage-lucky]");
  const label = stage.querySelector<HTMLElement>("[data-stage-label]");
  const probe = stage.querySelector<HTMLElement>("[data-stage-probe]");
  const result = stage.querySelector<HTMLElement>("[data-stage-result]");
  const again = stage.querySelector<HTMLButtonElement>("[data-stage-again]");
  const hudEngine = stage.querySelector<HTMLElement>("[data-hud-engine]");
  const hudSeed = stage.querySelector<HTMLElement>("[data-hud-seed]");
  const hudMs = stage.querySelector<HTMLElement>("[data-hud-ms]");
  const hudPeak = stage.querySelector<HTMLElement>("[data-hud-peak]");
  const back = crowd?.getContext("2d");
  const front = top?.getContext("2d");
  if (!crowd || !top || !label || !result || !again || !back || !front) return;

  const calm = window.matchMedia("(prefers-reduced-motion: reduce)");
  const canHover = window.matchMedia("(hover: hover)");
  const colScratch = new Float32Array(RULES);
  let run = compute(FIRST_SEED, usingWasm);
  let frame = 0;
  let w = 0;
  let h = 0;
  let edge = 0;
  let finished = false;
  let activeProbeT: number | null = null;
  const colors = { ruleLine: "", textMuted: "", accentGold: "", accentBlue: "", bg: "" };

  if (hudEngine) hudEngine.textContent = usingWasm ? "WASM" : "TS";

  const readColors = () => {
    const css = getComputedStyle(stage);
    colors.ruleLine = css.getPropertyValue("--rule-line").trim();
    colors.textMuted = css.getPropertyValue("--text-muted").trim();
    colors.accentGold = css.getPropertyValue("--accent-gold").trim();
    colors.accentBlue = css.getPropertyValue("--accent-blue").trim();
    colors.bg = css.getPropertyValue("--bg").trim();
  };

  const X = (t: number) => (t / BETS) * (w - edge);
  const Y = (v: number) => 8 + ((run.high - v) / (run.high - run.low)) * (h - 16);
  const at = (rule: number, t: number) => run.paths[rule * (BETS + 1) + t];
  const isLight = () => document.documentElement.dataset.theme === "light";

  const statsAt = (t: number): { median: number; p95: number } => {
    const stride = BETS + 1;
    for (let r = 0; r < RULES; r++) colScratch[r] = run.paths[r * stride + t];
    colScratch.sort();
    return {
      median: 0.5 * (colScratch[RULES / 2 - 1] + colScratch[RULES / 2]),
      p95: colScratch[Math.floor(RULES * 0.95)],
    };
  };

  const fit = (): boolean => {
    const box = crowd.getBoundingClientRect();
    if (box.width <= 0 || box.height <= 0) {
      w = 0;
      h = 0;
      return false;
    }
    const scale = Math.min(2, window.devicePixelRatio || 1);
    w = box.width;
    h = box.height;
    edge = w < 700 ? 116 : Math.max(168, (w - 1240) / 2 + 72);
    for (const [canvas, ctx] of [[crowd, back], [top, front]] as const) {
      canvas.width = Math.round(w * scale);
      canvas.height = Math.round(h * scale);
      ctx.setTransform(scale, 0, 0, scale, 0, 0);
    }
    readColors();
    return true;
  };

  /** 400本のモンテカルロ経路をモノクロ銀・スレートで描画する。 */
  const drawCrowd = (from: number, to: number) => {
    if (to <= from) return;
    const light = isLight();
    back.globalCompositeOperation = light ? "multiply" : "lighter";
    back.lineWidth = 0.85;
    back.lineJoin = "round";
    run.ranked.forEach((rule, rank) => {
      if (rule === run.peak) return;
      const s = rank / RULES;
      if (light) {
        const shade = Math.round(145 - 85 * s);
        back.strokeStyle = `rgba(${shade},${shade + 2},${shade + 8},${(0.11 + 0.08 * s).toFixed(3)})`;
      } else {
        const r = Math.round(70 + 135 * s);
        const g = Math.round(76 + 136 * s);
        const b = Math.round(88 + 142 * s);
        back.strokeStyle = `rgba(${r},${g},${b},${(0.08 + 0.14 * s * s).toFixed(3)})`;
      }
      back.beginPath();
      back.moveTo(X(from), Y(at(rule, from)));
      for (let t = from + 1; t <= to; t++) back.lineTo(X(t), Y(at(rule, t)));
      back.stroke();
    });
  };

  /** 終点の右に、最終損益ごとの本数を横棒で並べる。 */
  const drawSpread = () => {
    if (w < 700) return;
    const counts = new Map<number, number>();
    for (const rule of run.ranked) {
      if (rule !== run.peak) counts.set(at(rule, BETS), (counts.get(at(rule, BETS)) ?? 0) + 1);
    }
    const most = Math.max(...counts.values());
    const thick = Math.max(1.5, Math.abs(Y(0) - Y(ODDS)) * 0.36);
    back.globalCompositeOperation = "source-over";
    counts.forEach((count, profit) => {
      const share = count / most;
      back.fillStyle = isLight()
        ? `rgba(24,24,27,${(0.14 + 0.44 * share).toFixed(3)})`
        : `rgba(214,226,255,${(0.12 + 0.44 * share).toFixed(3)})`;
      back.fillRect(w - edge + 6, Y(profit) - thick / 2, 2 + 72 * share, thick);
    });
  };

  const drawPeak = (to: number, probeT: number | null = null) => {
    front.clearRect(0, 0, w, h);
    front.globalAlpha = 1;
    front.strokeStyle = colors.ruleLine;
    front.lineWidth = 1;
    front.setLineDash([2, 5]);
    front.beginPath();
    front.moveTo(w < 900 ? 0 : w * 0.56, Y(0));
    front.lineTo(w - edge, Y(0));
    front.stroke();
    front.setLineDash([]);
    front.fillStyle = colors.textMuted;
    front.font = "11px 'IBM Plex Mono', monospace";
    front.textAlign = "right";
    front.fillText("100%", w - edge - 8, Y(0) - 6);
    front.textAlign = "left";
    if (to < 1) return;

    const amber = colors.accentGold;
    front.strokeStyle = amber;
    front.fillStyle = amber;
    front.lineJoin = "round";
    front.beginPath();
    front.moveTo(X(0), Y(0));
    for (let t = 1; t <= to; t++) front.lineTo(X(t), Y(at(run.peak, t)));
    const layers = isLight() ? [[1.8, 1]] : [[5, 0.14], [1.8, 1]];
    for (const [width, alpha] of layers) {
      front.lineWidth = width;
      front.globalAlpha = alpha;
      front.stroke();
    }
    front.globalAlpha = 1;
    front.beginPath();
    front.arc(X(to), Y(at(run.peak, to)), 3.2, 0, 2 * Math.PI);
    front.fill();

    if (probeT !== null && probeT >= 1 && probeT <= BETS) {
      const px = X(probeT);
      const peakVal = at(run.peak, probeT);
      const { median, p95 } = statsAt(probeT);
      const peakY = Y(peakVal);
      const medY = Y(median);

      front.strokeStyle = colors.ruleLine;
      front.lineWidth = 1;
      front.setLineDash([2, 4]);
      front.beginPath();
      front.moveTo(px, 0);
      front.lineTo(px, h);
      front.stroke();
      front.setLineDash([]);

      front.fillStyle = colors.accentBlue;
      front.strokeStyle = colors.bg;
      front.lineWidth = 2;
      front.beginPath();
      front.arc(px, medY, 4, 0, 2 * Math.PI);
      front.fill();
      front.stroke();

      front.fillStyle = amber;
      front.beginPath();
      front.arc(px, peakY, 4.5, 0, 2 * Math.PI);
      front.fill();
      front.stroke();

      if (probe) {
        const roiAt = (val: number) => `${Math.round(100 * (1 + val / probeT))}%`;
        const sign = (val: number) => `${val >= 0 ? "+" : ""}${Math.round(val)}`;
        probe.innerHTML =
          `<div class="probe-title">t = ${probeT} / ${BETS}</div>` +
          `<div class="probe-row is-gold"><span>max</span><strong>${sign(peakVal)} (${roiAt(peakVal)})</strong></div>` +
          `<div class="probe-row"><span>p95</span><strong>${sign(p95)} (${roiAt(p95)})</strong></div>` +
          `<div class="probe-row is-blue"><span>med</span><strong>${sign(median)} (${roiAt(median)})</strong></div>`;
        probe.hidden = false;
        const flipLeft = px > (w - edge) * 0.62;
        probe.style.left = flipLeft ? `${Math.max(12, px - 180)}px` : `${px + 14}px`;
        const topY = Math.max(72, Math.min(h - 108, peakY - 12));
        probe.style.top = `${topY}px`;
      }
    } else if (probe) {
      probe.hidden = true;
    }
  };

  const finish = () => {
    finished = true;
    const roi = 1 + at(run.peak, BETS) / BETS;
    const roiText = `${(100 * roi).toFixed(0)}%`;
    const number = label.querySelector("strong");
    if (number) number.textContent = roiText;
    label.style.left = `${w - edge + 14}px`;
    const labelY = Math.max(44, Math.min(Math.max(44, h - 44), Y(at(run.peak, BETS))));
    label.style.top = `${labelY}px`;
    label.hidden = false;
    const time = run.ms < 0.1 ? "<0.1 ms" : `${run.ms.toFixed(1)} ms`;
    if (hudSeed) hudSeed.textContent = String(run.seed);
    if (hudMs) hudMs.textContent = time;
    if (hudPeak) hudPeak.textContent = roiText;
    result.textContent = canHover.matches ? "カーソルで各時点の分布を参照" : "";
    again.hidden = false;
  };

  const drawAll = () => {
    window.cancelAnimationFrame(frame);
    if (!fit()) return;
    drawCrowd(0, BETS);
    drawSpread();
    drawPeak(BETS, finished ? activeProbeT : null);
    finish();
  };

  const play = () => {
    window.cancelAnimationFrame(frame);
    finished = false;
    activeProbeT = null;
    if (probe) probe.hidden = true;
    if (calm.matches) return drawAll();
    if (!fit()) return;
    label.hidden = true;
    drawPeak(0);
    if (hudSeed) hudSeed.textContent = String(run.seed);
    if (hudMs) hudMs.textContent = "—";
    if (hudPeak) hudPeak.textContent = "—";
    let drawn = 0;
    let began = 0;
    let spread = false;
    const step = (now: number) => {
      began ||= now;
      const elapsed = now - began;
      const grow = Math.min(1, elapsed / CROWD_MS);
      const to = Math.round(BETS * (1 - (1 - grow) ** 2));
      drawCrowd(drawn, to);
      drawn = Math.max(drawn, to);
      const shine = Math.min(1, Math.max(0, elapsed - CROWD_MS) / PEAK_MS);
      if (shine > 0 && !spread) {
        spread = true;
        drawSpread();
      }
      if (shine > 0) drawPeak(Math.round(BETS * (1 - (1 - shine) ** 3)));
      if (shine < 1) frame = window.requestAnimationFrame(step);
      else finish();
    };
    frame = window.requestAnimationFrame(step);
  };

  const rerun = () => {
    run = compute(Math.floor(Math.random() * 2 ** 31), usingWasm);
    play();
  };

  again.addEventListener("click", rerun);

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

  if (canHover.matches) {
    stage.addEventListener(
      "pointermove",
      (e) => {
        if (!finished || w <= 0) return;
        const rect = crowd.getBoundingClientRect();
        const x = e.clientX - rect.left;
        const y = e.clientY - rect.top;
        const plotW = w - edge;
        if (x < 0 || x > plotW || y < 0 || y > h) {
          if (activeProbeT !== null) {
            activeProbeT = null;
            drawPeak(BETS, null);
          }
          return;
        }
        const t = Math.max(1, Math.min(BETS, Math.round((x / plotW) * BETS)));
        if (t === activeProbeT) return;
        activeProbeT = t;
        drawPeak(BETS, t);
      },
      { passive: true },
    );
    stage.addEventListener("pointerleave", () => {
      if (!finished || activeProbeT === null) return;
      activeProbeT = null;
      drawPeak(BETS, null);
    });
  }

  let resizeTimer = 0;
  let lastWidth = window.innerWidth;
  window.addEventListener("resize", () => {
    // スマホではスクロールで高さだけが変わるので、幅が変わったときに描き直す
    if (window.innerWidth === lastWidth) return;
    lastWidth = window.innerWidth;
    window.clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(drawAll, 120);
  });
  new MutationObserver(drawAll).observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["data-theme"],
  });
  play();
}

const stage = document.querySelector<HTMLElement>("[data-stage]");
if (stage) {
  void initWasmEngine().then((ready) => start(stage, ready));
}
