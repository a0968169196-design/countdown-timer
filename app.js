(() => {
  "use strict";

  const RING_RADIUS = 114;
  const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

  const elements = {
    ringProgress: document.getElementById("ringProgress"),
    statusBadge: document.getElementById("statusBadge"),
    timeDisplay: document.getElementById("timeDisplay"),
    endTimeHint: document.getElementById("endTimeHint"),
    alarmBanner: document.getElementById("alarmBanner"),
    stopAlarmBtn: document.getElementById("stopAlarmBtn"),
    startPauseBtn: document.getElementById("startPauseBtn"),
    resetBtn: document.getElementById("resetBtn"),
    hoursInput: document.getElementById("hoursInput"),
    minutesInput: document.getElementById("minutesInput"),
    secondsInput: document.getElementById("secondsInput"),
    stepButtons: document.querySelectorAll(".step-btn"),
    presetButtons: document.querySelectorAll(".chip-btn"),
    soundTypeSelect: document.getElementById("soundTypeSelect"),
    volumeSlider: document.getElementById("volumeSlider"),
    volumeValue: document.getElementById("volumeValue"),
    testSoundBtn: document.getElementById("testSoundBtn"),
  };

  elements.ringProgress.style.strokeDasharray = `${RING_CIRCUMFERENCE}`;
  elements.ringProgress.style.strokeDashoffset = "0";

  class AlarmAudio {
    constructor() {
      this.ctx = null;
      this.loopTimer = null;
    }

    ensureContext() {
      if (!this.ctx) {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return null;
        this.ctx = new AudioCtx();
      }
      if (this.ctx.state === "suspended") {
        this.ctx.resume().catch(() => {});
      }
      return this.ctx;
    }

    unlock() {
      this.ensureContext();
    }

    playOnce(type, volumeRatio) {
      const ctx = this.ensureContext();
      if (!ctx || volumeRatio <= 0) return;

      const now = ctx.currentTime;
      const masterGain = ctx.createGain();
      masterGain.gain.setValueAtTime(Math.max(0.001, volumeRatio * 0.65), now);
      masterGain.connect(ctx.destination);

      if (type === "chime") {
        const notes = [523.25, 659.25, 783.99, 1046.5];
        notes.forEach((freq, idx) => {
          this.scheduleTone(ctx, masterGain, freq, now + idx * 0.12, 0.35, "sine", 0.7);
        });
      } else if (type === "urgent") {
        for (let i = 0; i < 4; i++) {
          const t = now + i * 0.16;
          this.scheduleTone(ctx, masterGain, i % 2 === 0 ? 980 : 760, t, 0.11, "square", 0.45);
        }
      } else {
        // 經典鬧鈴（嗶-嗶-嗶）
        for (let i = 0; i < 3; i++) {
          const t = now + i * 0.22;
          this.scheduleTone(ctx, masterGain, 880, t, 0.14, "triangle", 0.85);
        }
      }
    }

    scheduleTone(ctx, destination, frequency, startTime, duration, waveType, peakGain) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = waveType;
      osc.frequency.setValueAtTime(frequency, startTime);

      gain.gain.setValueAtTime(0.0001, startTime);
      gain.gain.exponentialRampToValueAtTime(peakGain, startTime + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

      osc.connect(gain);
      gain.connect(destination);

      osc.start(startTime);
      osc.stop(startTime + duration + 0.02);
    }

    startLoop(getType, getVolume) {
      this.stopLoop();
      this.playOnce(getType(), getVolume());
      this.loopTimer = window.setInterval(() => {
        this.playOnce(getType(), getVolume());
      }, 1150);
    }

    stopLoop() {
      if (this.loopTimer !== null) {
        clearInterval(this.loopTimer);
        this.loopTimer = null;
      }
    }
  }

  const alarmAudio = new AlarmAudio();

  const state = {
    status: "idle", // "idle" | "running" | "paused" | "alarming"
    configuredSeconds: 300,
    totalMs: 300000,
    remainingMs: 300000,
    endTimestamp: 0,
    tickTimer: null,
    titleBlinkTimer: null,
    titleBlinkFlag: false,
  };

  function clamp(value, min, max) {
    if (Number.isNaN(value)) return min;
    return Math.min(max, Math.max(min, Math.trunc(value)));
  }

  function formatTime(totalSeconds) {
    const safeSec = Math.max(0, Math.floor(totalSeconds));
    const hrs = Math.floor(safeSec / 3600);
    const mins = Math.floor((safeSec % 3600) / 60);
    const secs = safeSec % 60;
    return [hrs, mins, secs].map((n) => String(n).padStart(2, "0")).join(":");
  }

  function formatDurationLabel(totalSeconds) {
    const hrs = Math.floor(totalSeconds / 3600);
    const mins = Math.floor((totalSeconds % 3600) / 60);
    const secs = totalSeconds % 60;
    const parts = [];
    if (hrs > 0) parts.push(`${hrs} 小時`);
    if (mins > 0) parts.push(`${mins} 分`);
    if (secs > 0 || parts.length === 0) parts.push(`${secs} 秒`);
    return `設定 ${parts.join(" ")}`;
  }

  function syncInputsFromSeconds(totalSeconds) {
    const hrs = Math.floor(totalSeconds / 3600);
    const mins = Math.floor((totalSeconds % 3600) / 60);
    const secs = totalSeconds % 60;
    elements.hoursInput.value = String(hrs);
    elements.minutesInput.value = String(mins);
    elements.secondsInput.value = String(secs);
  }

  function readSecondsFromInputs() {
    const hrs = clamp(Number(elements.hoursInput.value), 0, 99);
    const mins = clamp(Number(elements.minutesInput.value), 0, 59);
    const secs = clamp(Number(elements.secondsInput.value), 0, 59);

    elements.hoursInput.value = String(hrs);
    elements.minutesInput.value = String(mins);
    elements.secondsInput.value = String(secs);

    return hrs * 3600 + mins * 60 + secs;
  }

  function updateRing(remainingMs, totalMs) {
    const ratio = totalMs > 0 ? Math.max(0, Math.min(1, remainingMs / totalMs)) : 0;
    const offset = RING_CIRCUMFERENCE * (1 - ratio);
    elements.ringProgress.style.strokeDashoffset = String(offset);
  }

  function stopTitleBlink() {
    if (state.titleBlinkTimer !== null) {
      clearInterval(state.titleBlinkTimer);
      state.titleBlinkTimer = null;
    }
    state.titleBlinkFlag = false;
  }

  function startTitleBlink() {
    stopTitleBlink();
    document.title = "⏰ 時間到！ - 倒數計時器";
    state.titleBlinkTimer = window.setInterval(() => {
      state.titleBlinkFlag = !state.titleBlinkFlag;
      document.title = state.titleBlinkFlag ? "🔴 時間到了！" : "⏰ 時間到！ - 倒數計時器";
    }, 600);
  }

  function render() {
    const isRunning = state.status === "running";
    const isPaused = state.status === "paused";
    const isAlarming = state.status === "alarming";

    document.body.classList.toggle("is-running", isRunning);
    document.body.classList.toggle("is-paused", isPaused);
    document.body.classList.toggle("is-alarming", isAlarming);

    const displaySeconds = isRunning
      ? Math.ceil(state.remainingMs / 1000)
      : Math.round(state.remainingMs / 1000);

    const formatted = formatTime(displaySeconds);
    elements.timeDisplay.textContent = formatted;
    updateRing(state.remainingMs, state.totalMs);

    if (isAlarming) {
      elements.statusBadge.textContent = "時間到！";
      elements.endTimeHint.textContent = "倒數已結束";
      elements.alarmBanner.hidden = false;
      elements.startPauseBtn.textContent = "開始計時";
      elements.startPauseBtn.disabled = true;
    } else if (isRunning) {
      elements.statusBadge.textContent = "倒數中";
      const endAt = new Date(Date.now() + state.remainingMs);
      const hh = String(endAt.getHours()).padStart(2, "0");
      const mm = String(endAt.getMinutes()).padStart(2, "0");
      const ss = String(endAt.getSeconds()).padStart(2, "0");
      elements.endTimeHint.textContent = `預計 ${hh}:${mm}:${ss} 結束`;
      elements.alarmBanner.hidden = true;
      elements.startPauseBtn.textContent = "暫停";
      elements.startPauseBtn.disabled = false;
      document.title = `${formatted} - 倒數計時器`;
    } else if (isPaused) {
      elements.statusBadge.textContent = "已暫停";
      elements.endTimeHint.textContent = formatDurationLabel(state.configuredSeconds);
      elements.alarmBanner.hidden = true;
      elements.startPauseBtn.textContent = "繼續計時";
      elements.startPauseBtn.disabled = state.remainingMs <= 0;
      document.title = `已暫停 ${formatted} - 倒數計時器`;
    } else {
      elements.statusBadge.textContent = "準備就緒";
      elements.endTimeHint.textContent = formatDurationLabel(state.configuredSeconds);
      elements.alarmBanner.hidden = true;
      elements.startPauseBtn.textContent = "開始計時";
      elements.startPauseBtn.disabled = state.configuredSeconds <= 0;
      document.title = "倒數計時器";
    }

    const lockInputs = isRunning;
    elements.hoursInput.disabled = lockInputs;
    elements.minutesInput.disabled = lockInputs;
    elements.secondsInput.disabled = lockInputs;
    elements.stepButtons.forEach((btn) => {
      btn.disabled = lockInputs;
    });
    elements.presetButtons.forEach((btn) => {
      btn.disabled = lockInputs;
    });

    elements.resetBtn.disabled = state.status === "idle" && state.remainingMs === state.configuredSeconds * 1000;
  }

  function clearTickTimer() {
    if (state.tickTimer !== null) {
      clearInterval(state.tickTimer);
      state.tickTimer = null;
    }
  }

  function stopAlarm() {
    alarmAudio.stopLoop();
    stopTitleBlink();
    if (state.status === "alarming") {
      state.status = "idle";
      state.remainingMs = state.configuredSeconds * 1000;
      state.totalMs = state.remainingMs;
      render();
    }
  }

  function triggerAlarm() {
    clearTickTimer();
    state.status = "alarming";
    state.remainingMs = 0;
    render();
    startTitleBlink();
    alarmAudio.startLoop(
      () => elements.soundTypeSelect.value,
      () => Number(elements.volumeSlider.value) / 100
    );
  }

  function tick() {
    const remaining = state.endTimestamp - performance.now();
    if (remaining <= 0) {
      triggerAlarm();
      return;
    }
    state.remainingMs = remaining;
    render();
  }

  function startTimer() {
    alarmAudio.unlock();
    if (state.status === "alarming") {
      stopAlarm();
    }
    if (state.remainingMs <= 0) {
      if (state.configuredSeconds <= 0) return;
      state.remainingMs = state.configuredSeconds * 1000;
      state.totalMs = state.remainingMs;
    }

    state.status = "running";
    state.endTimestamp = performance.now() + state.remainingMs;
    clearTickTimer();
    state.tickTimer = window.setInterval(tick, 100);
    render();
  }

  function pauseTimer() {
    if (state.status !== "running") return;
    state.remainingMs = Math.max(0, state.endTimestamp - performance.now());
    clearTickTimer();
    state.status = "paused";
    render();
  }

  function resetTimer() {
    clearTickTimer();
    alarmAudio.stopLoop();
    stopTitleBlink();
    state.status = "idle";
    state.remainingMs = state.configuredSeconds * 1000;
    state.totalMs = state.remainingMs;
    render();
  }

  function applyConfiguredSeconds(seconds) {
    if (state.status === "running") return;
    if (state.status === "alarming") {
      alarmAudio.stopLoop();
      stopTitleBlink();
    }
    const clamped = clamp(seconds, 0, 99 * 3600 + 59 * 60 + 59);
    state.configuredSeconds = clamped;
    state.totalMs = clamped * 1000;
    state.remainingMs = clamped * 1000;
    state.status = "idle";
    syncInputsFromSeconds(clamped);
    render();
  }

  function handleStep(unit, delta) {
    if (state.status === "running") return;
    alarmAudio.unlock();

    let hrs = clamp(Number(elements.hoursInput.value), 0, 99);
    let mins = clamp(Number(elements.minutesInput.value), 0, 59);
    let secs = clamp(Number(elements.secondsInput.value), 0, 59);

    if (unit === "hours") {
      hrs = clamp(hrs + delta, 0, 99);
    } else if (unit === "minutes") {
      mins = clamp(mins + delta, 0, 59);
    } else if (unit === "seconds") {
      secs = clamp(secs + delta, 0, 59);
    }

    applyConfiguredSeconds(hrs * 3600 + mins * 60 + secs);
  }

  // 事件綁定
  elements.startPauseBtn.addEventListener("click", () => {
    if (state.status === "running") {
      pauseTimer();
    } else {
      startTimer();
    }
  });

  elements.resetBtn.addEventListener("click", resetTimer);
  elements.stopAlarmBtn.addEventListener("click", stopAlarm);

  [elements.hoursInput, elements.minutesInput, elements.secondsInput].forEach((input) => {
    input.addEventListener("change", () => {
      const nextSeconds = readSecondsFromInputs();
      applyConfiguredSeconds(nextSeconds);
    });
    input.addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        const nextSeconds = readSecondsFromInputs();
        applyConfiguredSeconds(nextSeconds);
        if (nextSeconds > 0) startTimer();
      }
    });
  });

  elements.stepButtons.forEach((btn) => {
    btn.addEventListener("click", () => {
      const unit = btn.dataset.unit;
      const delta = Number(btn.dataset.delta);
      handleStep(unit, delta);
    });
  });

  elements.presetButtons.forEach((btn) => {
    btn.addEventListener("click", () => {
      alarmAudio.unlock();
      const presetSeconds = Number(btn.dataset.preset);
      applyConfiguredSeconds(presetSeconds);
    });
  });

  elements.volumeSlider.addEventListener("input", () => {
    elements.volumeValue.textContent = `${elements.volumeSlider.value}%`;
  });

  elements.testSoundBtn.addEventListener("click", () => {
    alarmAudio.unlock();
    alarmAudio.playOnce(
      elements.soundTypeSelect.value,
      Number(elements.volumeSlider.value) / 100
    );
  });

  document.addEventListener("keydown", (event) => {
    const activeTag = document.activeElement?.tagName;
    if (activeTag === "INPUT" || activeTag === "SELECT") {
      return;
    }

    if (event.code === "Space") {
      event.preventDefault();
      if (state.status === "alarming") {
        stopAlarm();
      } else if (state.status === "running") {
        pauseTimer();
      } else {
        startTimer();
      }
    } else if (event.code === "Escape" && state.status === "alarming") {
      stopAlarm();
    } else if (event.key.toLowerCase() === "r") {
      resetTimer();
    }
  });

  // 初始畫面渲染
  syncInputsFromSeconds(state.configuredSeconds);
  render();
})();
