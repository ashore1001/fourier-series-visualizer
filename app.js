const waveCanvas = document.querySelector("#waveCanvas");
const circleCanvas = document.querySelector("#circleCanvas");
const spectrumCanvas = document.querySelector("#spectrumCanvas");
const waveCtx = waveCanvas.getContext("2d");
const circleCtx = circleCanvas.getContext("2d");
const spectrumCtx = spectrumCanvas.getContext("2d");

const controls = {
  waveType: document.querySelector("#waveType"),
  terms: document.querySelector("#terms"),
  amplitude: document.querySelector("#amplitude"),
  speed: document.querySelector("#speed"),
  showTarget: document.querySelector("#showTarget"),
  showCircles: document.querySelector("#showCircles"),
  showResidual: document.querySelector("#showResidual"),
  playPause: document.querySelector("#playPause"),
  reset: document.querySelector("#reset"),
};

const labels = {
  termsValue: document.querySelector("#termsValue"),
  amplitudeValue: document.querySelector("#amplitudeValue"),
  speedValue: document.querySelector("#speedValue"),
  equationText: document.querySelector("#equationText"),
  errorText: document.querySelector("#errorText"),
  vectorText: document.querySelector("#vectorText"),
};

const TWO_PI = Math.PI * 2;
const PULSE_HALF_WIDTH = Math.PI * 0.26;
let running = true;
let phase = 0;
let lastTime = performance.now();

const waveNames = {
  square: "方波",
  sawtooth: "锯齿波",
  triangle: "三角波",
  pulse: "窄脉冲",
};

function resizeCanvas(canvas) {
  const rect = canvas.getBoundingClientRect();
  const scale = window.devicePixelRatio || 1;
  const width = Math.max(320, Math.round(rect.width * scale));
  const height = Math.max(240, Math.round(rect.height * scale));
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
}

function getState() {
  let terms = Number(controls.terms.value);
  if (terms % 2 === 0) terms += 1;
  return {
    type: controls.waveType.value,
    terms,
    amplitude: Number(controls.amplitude.value),
    speed: Number(controls.speed.value),
    showTarget: controls.showTarget.checked,
    showCircles: controls.showCircles.checked,
    showResidual: controls.showResidual.checked,
  };
}

function targetValue(type, x, amplitude) {
  const wrapped = ((x % TWO_PI) + TWO_PI) % TWO_PI;
  if (type === "square") return wrapped < Math.PI ? amplitude : -amplitude;
  if (type === "sawtooth") return amplitude * (1 - wrapped / Math.PI);
  if (type === "triangle") return (2 * amplitude / Math.PI) * Math.asin(Math.sin(x));
  if (type === "pulse") {
    const distanceFromZero = Math.min(wrapped, TWO_PI - wrapped);
    return distanceFromZero < PULSE_HALF_WIDTH ? amplitude : -0.55 * amplitude;
  }
  return Math.sin(x) * amplitude;
}

function coefficients(type, terms, amplitude) {
  const list = [];
  if (type === "square") {
    for (let n = 1; n <= terms; n += 2) {
      list.push({ n, amp: (4 * amplitude) / (Math.PI * n), phase: 0, mode: "sin" });
    }
  } else if (type === "sawtooth") {
    for (let n = 1; n <= terms; n += 1) {
      list.push({ n, amp: (2 * amplitude) / (Math.PI * n), phase: Math.PI, mode: "sin" });
    }
  } else if (type === "triangle") {
    for (let n = 1; n <= terms; n += 2) {
      const sign = ((n - 1) / 2) % 2 === 0 ? 1 : -1;
      list.push({ n, amp: sign * (8 * amplitude) / (Math.PI * Math.PI * n * n), phase: 0, mode: "sin" });
    }
  } else if (type === "pulse") {
    const high = amplitude;
    const low = -0.55 * amplitude;
    const halfWidth = PULSE_HALF_WIDTH;
    list.push({ n: 0, amp: low + ((high - low) * halfWidth) / Math.PI, phase: 0, mode: "dc" });
    for (let n = 1; n <= terms; n += 1) {
      const amp = (2 * (high - low) * Math.sin(n * halfWidth)) / (Math.PI * n);
      list.push({ n, amp, phase: 0, mode: "cos" });
    }
  }
  return list;
}

function seriesValue(list, x) {
  return list.reduce((sum, item) => {
    if (item.mode === "dc") return sum + item.amp;
    if (item.mode === "cos") return sum + item.amp * Math.cos(item.n * x + item.phase);
    return sum + item.amp * Math.sin(item.n * x + item.phase);
  }, 0);
}

function toY(height, value, scale) {
  return height / 2 - value * scale;
}

function drawAxes(ctx, width, height, scale) {
  ctx.save();
  ctx.strokeStyle = "#d8e0e6";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, height / 2);
  ctx.lineTo(width, height / 2);
  ctx.moveTo(40, 0);
  ctx.lineTo(40, height);
  ctx.stroke();

  ctx.fillStyle = "#7b8794";
  ctx.font = `${12 * (window.devicePixelRatio || 1)}px system-ui`;
  ctx.fillText("+1", 46, toY(height, 1, scale) - 6);
  ctx.fillText("-1", 46, toY(height, -1, scale) + 16);
  ctx.restore();
}

function plotLine(ctx, points, color, width = 3, dash = []) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = width * (window.devicePixelRatio || 1);
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.setLineDash(dash);
  ctx.beginPath();
  points.forEach((point, index) => {
    if (index === 0) ctx.moveTo(point.x, point.y);
    else ctx.lineTo(point.x, point.y);
  });
  ctx.stroke();
  ctx.restore();
}

function drawWave(state, list) {
  resizeCanvas(waveCanvas);
  const width = waveCanvas.width;
  const height = waveCanvas.height;
  const samples = Math.min(900, Math.floor(width));
  const scale = height * 0.28 / Math.max(1, state.amplitude);
  let totalError = 0;
  const target = [];
  const series = [];
  const residual = [];

  waveCtx.clearRect(0, 0, width, height);
  drawAxes(waveCtx, width, height, scale);

  for (let i = 0; i < samples; i += 1) {
    const ratio = i / (samples - 1);
    const x = ratio * TWO_PI;
    const px = ratio * width;
    const shifted = x + phase;
    const targetY = targetValue(state.type, shifted, state.amplitude);
    const seriesY = seriesValue(list, shifted);
    const diff = targetY - seriesY;
    totalError += Math.abs(diff);
    target.push({ x: px, y: toY(height, targetY, scale) });
    series.push({ x: px, y: toY(height, seriesY, scale) });
    residual.push({ x: px, y: height * 0.84 - diff * scale * 0.45 });
  }

  if (state.showResidual) {
    waveCtx.save();
    waveCtx.fillStyle = "rgba(225, 91, 70, 0.08)";
    waveCtx.fillRect(0, height * 0.72, width, height * 0.24);
    waveCtx.restore();
    plotLine(waveCtx, residual, "#e15b46", 1.8);
  }

  if (state.showTarget) plotLine(waveCtx, target, "rgba(75, 87, 99, 0.55)", 2.2, [8, 8]);
  plotLine(waveCtx, series, "#2067c7", 3.5);

  const cursorX = ((phase % TWO_PI) / TWO_PI) * width;
  waveCtx.save();
  waveCtx.strokeStyle = "rgba(23, 133, 127, 0.55)";
  waveCtx.lineWidth = 2 * (window.devicePixelRatio || 1);
  waveCtx.beginPath();
  waveCtx.moveTo(cursorX, 0);
  waveCtx.lineTo(cursorX, height);
  waveCtx.stroke();
  waveCtx.restore();

  labels.errorText.textContent = `平均误差 ${(totalError / samples).toFixed(3)}`;
}

function drawCircles(state, list) {
  resizeCanvas(circleCanvas);
  const width = circleCanvas.width;
  const height = circleCanvas.height;
  const scale = Math.min(width, height) * 0.22 / Math.max(1, state.amplitude);
  circleCtx.clearRect(0, 0, width, height);

  circleCtx.save();
  circleCtx.translate(width * 0.5, height * 0.53);
  circleCtx.strokeStyle = "#d8e0e6";
  circleCtx.lineWidth = 1 * (window.devicePixelRatio || 1);
  circleCtx.beginPath();
  circleCtx.moveTo(-width, 0);
  circleCtx.lineTo(width, 0);
  circleCtx.moveTo(0, -height);
  circleCtx.lineTo(0, height);
  circleCtx.stroke();

  let x = 0;
  let y = 0;
  const visible = list.filter((item) => item.mode !== "dc").slice(0, 18);
  visible.forEach((item, index) => {
    const radius = Math.abs(item.amp) * scale;
    const angleBase = item.n * phase + item.phase;
    const angle = item.mode === "cos" ? angleBase : angleBase - Math.PI / 2;
    const signed = item.amp < 0 ? angle + Math.PI : angle;
    const nextX = x + Math.cos(signed) * radius;
    const nextY = y + Math.sin(signed) * radius;

    if (state.showCircles) {
      circleCtx.strokeStyle = `rgba(23, 133, 127, ${Math.max(0.16, 0.58 - index * 0.025)})`;
      circleCtx.beginPath();
      circleCtx.arc(x, y, radius, 0, TWO_PI);
      circleCtx.stroke();
    }

    circleCtx.strokeStyle = index === 0 ? "#2067c7" : "#9aa8b6";
    circleCtx.lineWidth = (index === 0 ? 3 : 1.7) * (window.devicePixelRatio || 1);
    circleCtx.beginPath();
    circleCtx.moveTo(x, y);
    circleCtx.lineTo(nextX, nextY);
    circleCtx.stroke();

    x = nextX;
    y = nextY;
  });

  circleCtx.fillStyle = "#e15b46";
  circleCtx.beginPath();
  circleCtx.arc(x, y, 5 * (window.devicePixelRatio || 1), 0, TWO_PI);
  circleCtx.fill();
  circleCtx.restore();

  labels.vectorText.textContent = `${visible.length} 个向量`;
}

function drawSpectrum(state, list) {
  resizeCanvas(spectrumCanvas);
  const width = spectrumCanvas.width;
  const height = spectrumCanvas.height;
  spectrumCtx.clearRect(0, 0, width, height);

  const items = list.filter((item) => item.mode !== "dc");
  const maxAmp = Math.max(...items.map((item) => Math.abs(item.amp)), 0.01);
  const left = width * 0.08;
  const bottom = height * 0.82;
  const plotWidth = width * 0.86;
  const plotHeight = height * 0.66;
  const barWidth = Math.max(3, plotWidth / Math.max(items.length, 1) * 0.58);

  spectrumCtx.save();
  spectrumCtx.strokeStyle = "#d8e0e6";
  spectrumCtx.lineWidth = 1 * (window.devicePixelRatio || 1);
  spectrumCtx.beginPath();
  spectrumCtx.moveTo(left, bottom - plotHeight);
  spectrumCtx.lineTo(left, bottom);
  spectrumCtx.lineTo(left + plotWidth, bottom);
  spectrumCtx.stroke();

  items.forEach((item, index) => {
    const x = left + (index + 0.5) * (plotWidth / items.length);
    const h = (Math.abs(item.amp) / maxAmp) * plotHeight;
    spectrumCtx.fillStyle = item.amp >= 0 ? "#2067c7" : "#e15b46";
    spectrumCtx.fillRect(x - barWidth / 2, bottom - h, barWidth, h);
    if (index % Math.ceil(items.length / 8 || 1) === 0) {
      spectrumCtx.fillStyle = "#7b8794";
      spectrumCtx.font = `${11 * (window.devicePixelRatio || 1)}px system-ui`;
      spectrumCtx.textAlign = "center";
      spectrumCtx.fillText(String(item.n), x, bottom + 18 * (window.devicePixelRatio || 1));
    }
  });
  spectrumCtx.restore();
}

function updateLabels(state) {
  labels.termsValue.textContent = String(state.terms);
  labels.amplitudeValue.textContent = state.amplitude.toFixed(2);
  labels.speedValue.textContent = `${state.speed.toFixed(1)}x`;
  labels.equationText.innerHTML =
    `${waveNames[state.type]}<br>` +
    `f(x) ≈ Σ cₙ · ${state.type === "pulse" ? "cos" : "sin"}(n·x + φ)<br>` +
    `当前使用前 ${state.terms} 项，振幅 ${state.amplitude.toFixed(2)}`;
}

function render(now = performance.now()) {
  const state = getState();
  const list = coefficients(state.type, state.terms, state.amplitude);
  const delta = Math.min(0.05, (now - lastTime) / 1000);
  lastTime = now;
  if (running) phase = (phase + delta * state.speed * 1.35) % TWO_PI;

  updateLabels(state);
  drawWave(state, list);
  drawCircles(state, list);
  drawSpectrum(state, list);
  requestAnimationFrame(render);
}

Object.values(controls).forEach((control) => {
  if (control instanceof HTMLInputElement || control instanceof HTMLSelectElement) {
    control.addEventListener("input", () => {
      updateLabels(getState());
    });
  }
});

controls.playPause.addEventListener("click", () => {
  running = !running;
  controls.playPause.textContent = running ? "暂停" : "播放";
});

controls.reset.addEventListener("click", () => {
  phase = 0;
});

window.addEventListener("resize", () => {
  [waveCanvas, circleCanvas, spectrumCanvas].forEach(resizeCanvas);
});

render();
