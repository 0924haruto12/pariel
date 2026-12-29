import { simulatePathsTs } from "../lib/quantFallback";
import { initWasmEngine, simulatePaths } from "./wasmLoader";

const RULES = 400;
const BETS = 400;
const ODDS = 8;
const ROI = 0.8;
const CROWD_MS = 1900;
const LUCKY_MS = 1100;
const FIRST_SEED = 24;

interface Run {
  paths: Float32Array;
  /** 最終損益の低い順に並べた行番号 */
  ranked: number[];
  lucky: number;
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
  const lucky = ranked[RULES - 1];
  let high = 0;
  for (let t = 0; t <= BETS; t++) high = Math.max(high, paths[lucky * width + t]);
  return { paths, ranked, lucky, high: high * 1.12 + 12, low: end(ranked[4]) * 1.04, ms };
}

function start(stage: HTMLElement, usingWasm: boolean): void {
  const crowd = stage.querySelector<HTMLCanvasElement>("[data-stage-crowd]");
  const top = stage.querySelector<HTMLCanvasElement>("[data-stage-lucky]");
  const label = stage.querySelector<HTMLElement>("[data-stage-label]");
  const result = stage.querySelector<HTMLElement>("[data-stage-result]");
  const again = stage.querySelector<HTMLButtonElement>("[data-stage-again]");
  const back = crowd?.getContext("2d");
  const front = top?.getContext("2d");
  if (!crowd || !top || !label || !result || !again || !back || !front) return;

  const calm = window.matchMedia("(prefers-reduced-motion: reduce)");
  let run = compute(FIRST_SEED, usingWasm);
  let frame = 0;
  let w = 0;
  let h = 0;
  let edge = 0;
  const colors = { ruleLine: "", textMuted: "", accentGold: "" };

  const readColors = () => {
    const css = getComputedStyle(stage);
    colors.ruleLine = css.getPropertyValue("--rule-line").trim();
    colors.textMuted = css.getPropertyValue("--text-muted").trim();
    colors.accentGold = css.getPropertyValue("--accent-gold").trim();
  };

  const X = (t: number) => (t / BETS) * (w - edge);
  const Y = (v: number) => 8 + ((run.high - v) / (run.high - run.low)) * (h - 16);
  const at = (rule: number, t: number) => run.paths[rule * (BETS + 1) + t];
  const isLight = () => document.documentElement.dataset.theme === "light";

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
    edge = w < 700 ? 104 : Math.max(150, (w - 1240) / 2 + 60);
    for (const [canvas, ctx] of [[crowd, back], [top, front]] as const) {
      canvas.width = Math.round(w * scale);
      canvas.height = Math.round(h * scale);
      ctx.setTransform(scale, 0, 0, scale, 0, 0);
    }
    readColors();
    return true;
  };

  /** 群れを from から to まで描き足す。成績の良い線ほど明るくする。 */
  const drawCrowd = (from: number, to: number) => {
    if (to <= from) return;
    const light = isLight();
    back.globalCompositeOperation = light ? "multiply" : "lighter";
    back.lineWidth = 1;
    back.lineJoin = "round";
    run.ranked.forEach((rule, rank) => {
      if (rule === run.lucky) return;
      const s = rank / RULES;
      const [r, g, b] = light
        ? [150 - 110 * s, 175 - 85 * s, 235 - 20 * s]
        : [30 + 60 * s * s, 58 + 118 * s, 150 + 105 * s];
      back.strokeStyle = `rgba(${r.toFixed(0)},${g.toFixed(0)},${b.toFixed(0)},${light ? 0.2 : 0.17 + 0.13 * s})`;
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
      if (rule !== run.lucky) counts.set(at(rule, BETS), (counts.get(at(rule, BETS)) ?? 0) + 1);
    }
    const most = Math.max(...counts.values());
    const thick = Math.max(2, Math.abs(Y(0) - Y(ODDS)) * 0.42);
    back.globalCompositeOperation = "source-over";
    counts.forEach((count, profit) => {
      const share = count / most;
      back.fillStyle = isLight() ? `rgba(30,80,190,${0.35 + 0.5 * share})` : `rgba(98,176,255,${0.3 + 0.6 * share})`;
      back.fillRect(w - edge + 6, Y(profit) - thick / 2, 3 + 76 * share, thick);
    });
  };

  const drawLucky = (to: number) => {
    front.clearRect(0, 0, w, h);
    front.strokeStyle = colors.ruleLine;
    front.lineWidth = 1;
    front.setLineDash([3, 5]);
    front.beginPath();
    front.moveTo(w < 900 ? 0 : w * 0.56, Y(0));
    front.lineTo(w - edge, Y(0));
    front.stroke();
    front.setLineDash([]);
    front.fillStyle = colors.textMuted;
    front.font = "12px 'IBM Plex Mono', monospace";
    front.textAlign = "right";
    front.fillText("収支 0", w - edge - 8, Y(0) - 6);
    front.textAlign = "left";
    if (to < 1) return;
    const gold = colors.accentGold;
    front.strokeStyle = gold;
    front.fillStyle = gold;
    front.lineJoin = "round";
    front.beginPath();
    front.moveTo(X(0), Y(0));
    for (let t = 1; t <= to; t++) front.lineTo(X(t), Y(at(run.lucky, t)));
    // ぼかしは重いので、太さの違う薄い線を重ねて光らせる
    const layers = isLight() ? [[2, 1]] : [[16, 0.05], [10, 0.08], [5, 0.16], [2, 1]];
    for (const [width, alpha] of layers) {
      front.lineWidth = width;
      front.globalAlpha = alpha;
      front.stroke();
    }
    front.beginPath();
    front.arc(X(to), Y(at(run.lucky, to)), 4, 0, 2 * Math.PI);
    front.fill();
  };

  const finish = () => {
    const roi = 1 + at(run.lucky, BETS) / BETS;
    const number = label.querySelector("strong");
    if (number) number.textContent = `${(100 * roi).toFixed(0)}%`;
    label.style.left = `${w - edge + 14}px`;
    const labelY = Math.max(44, Math.min(Math.max(44, h - 44), Y(at(run.lucky, BETS))));
    label.style.top = `${labelY}px`;
    label.hidden = false;
    const time = run.ms < 0.1 ? "0.1ミリ秒未満" : `${run.ms.toFixed(1)}ミリ秒`;
    result.textContent = `${(RULES * BETS).toLocaleString("ja-JP")}回分を${usingWasm ? "Rustで" : "ブラウザで"}計算しました（${time}）。金色の1本は${(100 * roi).toFixed(0)}%に見えますが、運がよかっただけです。`;
    again.hidden = false;
  };

  const drawAll = () => {
    window.cancelAnimationFrame(frame);
    if (!fit()) return;
    drawCrowd(0, BETS);
    drawSpread();
    drawLucky(BETS);
    finish();
  };

  const play = () => {
    window.cancelAnimationFrame(frame);
    if (calm.matches) return drawAll();
    if (!fit()) return;
    label.hidden = true;
    drawLucky(0);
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
      const shine = Math.min(1, Math.max(0, elapsed - CROWD_MS) / LUCKY_MS);
      if (shine > 0 && !spread) {
        spread = true;
        drawSpread();
      }
      if (shine > 0) drawLucky(Math.round(BETS * (1 - (1 - shine) ** 3)));
      if (shine < 1) frame = window.requestAnimationFrame(step);
      else finish();
    };
    frame = window.requestAnimationFrame(step);
  };

  again.addEventListener("click", () => {
    run = compute(Math.floor(Math.random() * 2 ** 31), usingWasm);
    play();
  });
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
