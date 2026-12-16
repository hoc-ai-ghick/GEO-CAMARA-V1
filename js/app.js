(() => {
  "use strict";

  const KEYS = {
    settings: "cg.settings",
    form: "cg.form",
    favs: "cg.favs",
    logo: "cg.logo",
    lastAddress: "cg.lastAddress"
  };

  const DEFAULT_SETTINGS = {
    logo: true,
    address: true,
    coords: true,
    datum: true,
    zone: true,
    alt: true,
    pres: true,
    date: true,
    time: true,
    filename: true,
    autoRotate: true,
    autoInc: true
  };

  const DEFAULT_FORM = {
    prefix: "GEO",
    num: "066",
    desc: ""
  };

  function readStorage(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  }

  function writeStorage(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
      return true;
    } catch {
      return false;
    }
  }

  function removeStorage(key) {
    try {
      localStorage.removeItem(key);
    } catch {
      // ignore storage errors
    }
  }

  const els = {
    video: document.getElementById("video"),
    canvas: document.getElementById("canvas"),
    flash: document.getElementById("flash-overlay"),
    logoPreview: document.getElementById("logo-preview"),
    logoFile: document.getElementById("logo-file"),
    gpsPill: document.getElementById("gps-pill"),
    gpsText: document.getElementById("gps-status-text"),
    btnSettings: document.getElementById("btn-settings"),
    btnTorch: document.getElementById("btn-torch"),
    liveInfo: document.getElementById("live-info"),
    orientBadge: document.getElementById("orient-badge"),
    zoomBtns: Array.from(document.querySelectorAll(".zoom-btn")),
    prefix: document.getElementById("prefix"),
    num: document.getElementById("num"),
    desc: document.getElementById("desc"),
    btnFavSave: document.getElementById("btn-fav-save"),
    btnFavList: document.getElementById("btn-fav-list"),
    captureBtn: document.getElementById("capture-btn"),
    toast: document.getElementById("toast"),
    backdrop: document.getElementById("sheet-backdrop"),
    settingsSheet: document.getElementById("settings-sheet"),
    favsSheet: document.getElementById("favs-sheet"),
    favsList: document.getElementById("favs-list"),
    favsEmpty: document.getElementById("favs-empty"),
    btnChangeLogo: document.getElementById("btn-change-logo"),
    btnResetLogo: document.getElementById("btn-reset-logo"),
    installSection: document.getElementById("install-section"),
    btnInstallApp: document.getElementById("btn-install-app"),
    iosInstallHint: document.getElementById("ios-install-hint")
  };

  const ctx = els.canvas.getContext("2d");

  let settings = { ...DEFAULT_SETTINGS, ...readStorage(KEYS.settings, {}) };
  let formState = { ...DEFAULT_FORM, ...readStorage(KEYS.form, {}) };
  let favs = Array.isArray(readStorage(KEYS.favs, [])) ? readStorage(KEYS.favs, []) : [];

  const geo = {
    ready: false,
    lat: null,
    lon: null,
    alt: null,
    accuracy: null,
    utmE: null,
    utmN: null,
    zone: null,
    hemi: null,
    address: readStorage(KEYS.lastAddress, "") || "Buscando ubicación...",
    pressureHpa: null,
    pressureEstimated: false,
    lastGeoLookupAt: 0,
    lastGeoLat: null,
    lastGeoLon: null,
    lastPresAt: 0
  };

  let currentStream = null;
  let cameraStartPromise = null;
  let activeZoom = 1;
  let hwZoomCaps = null;
  let digitalZoom = 1;
  let torchOn = false;
  let toastTimer = null;
  let deferredInstallPrompt = null;
  let deviceOrient = "portrait";
  let motionListening = false;

  function showToast(msg) {
    els.toast.textContent = msg;
    els.toast.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => els.toast.classList.remove("show"), 2600);
  }

  function isIOS() {
    return /iPad|iPhone|iPod/.test(navigator.userAgent) ||
      (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  }

  function haversineMeters(lat1, lon1, lat2, lon2) {
    const R = 6371000;
    const toRad = d => d * Math.PI / 180;
    const dLat = toRad(lat2 - lat1);
    const dLon = toRad(lon2 - lon1);
    const a = Math.sin(dLat / 2) ** 2 +
      Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(a));
  }

  function formatDate(d) {
    const dd = String(d.getDate()).padStart(2, "0");
    const mm = String(d.getMonth() + 1).padStart(2, "0");
    const yyyy = d.getFullYear();
    return `${dd}/${mm}/${yyyy}`;
  }

  function formatTime(d) {
    const h24 = d.getHours();
    const ampm = h24 >= 12 ? "PM" : "AM";
    const h = String(h24 % 12 || 12).padStart(2, "0");
    const m = String(d.getMinutes()).padStart(2, "0");
    return `${h}:${m} ${ampm}`;
  }

  function estimatePressure(altMeters) {
    return Math.round(1013.25 * Math.pow(1 - 2.25577e-5 * altMeters, 5.25588));
  }

  function buildInfoLines() {
    const lines = [];
    const now = new Date();

    if (settings.address && geo.address) {
      lines.push({ text: geo.address, style: "title" });
    }

    if (settings.coords) {
      if (geo.utmE !== null && geo.utmN !== null) {
        lines.push({ text: `E: ${geo.utmE.toFixed(2)}   N: ${geo.utmN.toFixed(2)}`, style: "strong" });
      } else {
        lines.push({ text: "E: --   N: --", style: "strong" });
      }
    }

    const datumZone = [];
    if (settings.datum) datumZone.push("Datum WGS84");
    if (settings.zone) {
      datumZone.push(geo.zone !== null ? `Zona ${geo.zone}${geo.hemi}` : "Zona --");
    }
    if (datumZone.length) lines.push({ text: datumZone.join("  ·  "), style: "muted" });

    const altPres = [];
    if (settings.alt) {
      altPres.push(geo.alt !== null ? `Alt ${geo.alt.toFixed(1)} msnm` : "Alt N/D");
    }
    if (settings.pres) {
      if (geo.pressureHpa !== null) {
        const prefix = geo.pressureEstimated ? "≈" : "";
        altPres.push(`Pres ${prefix}${geo.pressureHpa} hPa`);
      } else {
        altPres.push("Pres N/D");
      }
    }
    if (altPres.length) lines.push({ text: altPres.join("  ·  "), style: "muted" });

    const dateTime = [];
    if (settings.date) dateTime.push(formatDate(now));
    if (settings.time) dateTime.push(formatTime(now));
    if (dateTime.length) lines.push({ text: dateTime.join("  ·  "), style: "datetime" });

    return lines.filter(item => Boolean(item.text));
  }

  function renderLiveInfo() {
    const lines = buildInfoLines();
    els.liveInfo.textContent = "";
    for (const item of lines) {
      const div = document.createElement("div");
      div.className = `li-${item.style}`;
      div.textContent = item.text;
      els.liveInfo.appendChild(div);
    }
  }

  function updateGpsPill() {
    if (geo.ready && geo.accuracy !== null) {
      els.gpsPill.classList.add("ready");
      els.gpsPill.classList.remove("error");
      els.gpsText.textContent = `GPS ±${Math.round(geo.accuracy)} m`;
    } else if (geo.ready) {
      els.gpsPill.classList.add("ready");
      els.gpsPill.classList.remove("error");
      els.gpsText.textContent = "GPS activo";
    }
  }

  async function maybeFetchAddress(lat, lon) {
    if (!navigator.onLine) return;
    const now = Date.now();
    const movedEnough = geo.lastGeoLat === null ||
      haversineMeters(geo.lastGeoLat, geo.lastGeoLon, lat, lon) > 200;
    const stale = now - geo.lastGeoLookupAt > 5 * 60 * 1000;
    if (!movedEnough && !stale) return;

    geo.lastGeoLookupAt = now;
    geo.lastGeoLat = lat;
    geo.lastGeoLon = lon;

    try {
      const url = `https://nominatim.openstreetmap.org/reverse?format=json&lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lon)}&zoom=14&accept-language=es`;
      const res = await fetch(url);
      if (!res.ok) return;
      const data = await res.json();
      const d = data.address || {};
      const parts = [
        d.suburb || d.neighbourhood || d.village || d.town || d.city || d.county,
        d.state || d.region,
        d.country
      ].filter(Boolean);
      if (parts.length) {
        geo.address = parts.join(", ");
        writeStorage(KEYS.lastAddress, geo.address);
        renderLiveInfo();
      }
    } catch {
      // keep previous or cached address
    }
  }

  async function maybeFetchPressure(lat, lon) {
    const now = Date.now();
    if (navigator.onLine && now - geo.lastPresAt > 10 * 60 * 1000) {
      geo.lastPresAt = now;
      try {
        const url = `https://api.open-meteo.com/v1/forecast?latitude=${encodeURIComponent(lat)}&longitude=${encodeURIComponent(lon)}&current=surface_pressure`;
        const res = await fetch(url);
        if (res.ok) {
          const data = await res.json();
          const sp = data?.current?.surface_pressure;
          if (typeof sp === "number" && Number.isFinite(sp)) {
            geo.pressureHpa = Math.round(sp);
            geo.pressureEstimated = false;
            renderLiveInfo();
            return;
          }
        }
      } catch {
        // fallback to altitude estimate below
      }
    }

    if ((geo.pressureHpa === null || geo.pressureEstimated) && geo.alt !== null) {
      geo.pressureHpa = estimatePressure(geo.alt);
      geo.pressureEstimated = true;
      renderLiveInfo();
    }
  }

  function startGeolocation() {
    if (!navigator.geolocation) {
      els.gpsPill.classList.add("error");
      els.gpsText.textContent = "Sin GPS";
      return;
    }

    navigator.geolocation.watchPosition(
      pos => {
        const { latitude, longitude, altitude, accuracy } = pos.coords;
        geo.ready = true;
        geo.lat = latitude;
        geo.lon = longitude;
        geo.accuracy = typeof accuracy === "number" ? accuracy : null;
        geo.alt = typeof altitude === "number" && Number.isFinite(altitude) ? altitude : null;

        const utm = window.toUTM(latitude, longitude);
        geo.utmE = utm.E;
        geo.utmN = utm.N;
        geo.zone = utm.zone;
        geo.hemi = utm.hemi;

        if (geo.alt !== null && geo.pressureHpa === null) {
          geo.pressureHpa = estimatePressure(geo.alt);
          geo.pressureEstimated = true;
        }

        updateGpsPill();
        renderLiveInfo();
        maybeFetchAddress(latitude, longitude);
        maybeFetchPressure(latitude, longitude);
      },
      () => {
        if (!geo.ready) {
          els.gpsPill.classList.add("error");
          els.gpsText.textContent = "GPS sin señal";
        }
      },
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 15000 }
    );
  }

  function getActiveVideoTrack() {
    return currentStream ? currentStream.getVideoTracks()[0] || null : null;
  }

  function updateZoomButtonsUI(z) {
    for (const btn of els.zoomBtns) {
      btn.classList.toggle("active", Number(btn.dataset.zoom) === z);
    }
  }

  async function applyZoom(targetZoom, silent = false) {
    const track = getActiveVideoTrack();
    if (targetZoom === 0.5) {
      if (!hwZoomCaps || hwZoomCaps.min > 0.6) {
        if (!silent) showToast("Gran angular no disponible en este teléfono (navegador)");
        activeZoom = 1;
        digitalZoom = 1;
        els.video.style.setProperty("--dz", "1");
        updateZoomButtonsUI(1);
        return;
      }
    }

    activeZoom = targetZoom;
    updateZoomButtonsUI(targetZoom);

    if (hwZoomCaps && track) {
      const clamped = targetZoom === 1
        ? Math.max(hwZoomCaps.min, 1)
        : targetZoom === 2
          ? Math.min(2, hwZoomCaps.max)
          : Math.max(hwZoomCaps.min, 0.5);
      digitalZoom = 1;
      els.video.style.setProperty("--dz", "1");
      try {
        await track.applyConstraints({ advanced: [{ zoom: clamped }] });
      } catch {
        if (targetZoom === 2) {
          digitalZoom = 2;
          els.video.style.setProperty("--dz", "2");
        }
      }
      return;
    }

    digitalZoom = targetZoom === 2 ? 2 : 1;
    els.video.style.setProperty("--dz", String(digitalZoom));
  }

  function setupZoomAndTorch(caps) {
    hwZoomCaps = caps && caps.zoom ? caps.zoom : null;
    const hasTorch = Boolean(caps && caps.torch);
    els.btnTorch.classList.toggle("hidden", !hasTorch);
    if (!hasTorch) {
      torchOn = false;
      els.btnTorch.classList.remove("active");
      els.btnTorch.setAttribute("aria-pressed", "false");
    }
  }

  function stopCamera() {
    if (currentStream) {
      for (const track of currentStream.getTracks()) {
        track.onended = null;
        track.stop();
      }
      currentStream = null;
    }
    els.video.srcObject = null;
    torchOn = false;
    els.btnTorch.classList.remove("active");
    els.btnTorch.setAttribute("aria-pressed", "false");
  }

  async function startCamera() {
    if (cameraStartPromise) return cameraStartPromise;
    cameraStartPromise = (async () => {
      try {
        stopCamera();
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: "environment" },
            width: { ideal: 2560 },
            height: { ideal: 1440 }
          },
          audio: false
        });
        currentStream = stream;
        els.video.srcObject = stream;
        await els.video.play();

        const track = getActiveVideoTrack();
        const caps = track?.getCapabilities ? track.getCapabilities() : {};
        setupZoomAndTorch(caps);
        await applyZoom(activeZoom, true);
        updateOrientBadge();

        if (track) {
          track.onended = () => {
            if (document.visibilityState === "visible") {
              startCamera();
            }
          };
        }
      } catch (err) {
        showToast("No se pudo iniciar la cámara");
        console.warn("Camera start error:", err);
      } finally {
        cameraStartPromise = null;
      }
    })();
    return cameraStartPromise;
  }

  async function toggleTorch() {
    const track = getActiveVideoTrack();
    if (!track) return;
    const next = !torchOn;
    try {
      await track.applyConstraints({ advanced: [{ torch: next }] });
      torchOn = next;
      els.btnTorch.classList.toggle("active", torchOn);
      els.btnTorch.setAttribute("aria-pressed", String(torchOn));
    } catch {
      showToast("No se pudo controlar la linterna");
    }
  }

  function effectiveRotation() {
    if (!settings.autoRotate) return 0;
    if (screen.orientation?.type?.startsWith("landscape")) return 0;
    if (els.video.videoWidth > els.video.videoHeight) return 0;
    if (deviceOrient === "left") return -90;
    if (deviceOrient === "right") return 90;
    return 0;
  }

  function updateOrientBadge() {
    const rot = effectiveRotation();
    els.orientBadge.classList.toggle("hidden", rot === 0);
    document.body.classList.toggle("ui-rot-left", rot === -90);
    document.body.classList.toggle("ui-rot-right", rot === 90);
  }

  function handleDeviceMotion(e) {
    const acc = e.accelerationIncludingGravity;
    if (!acc || acc.x === null || acc.y === null) return;
    const xn = isIOS() ? -acc.x : acc.x;
    const yn = isIOS() ? -acc.y : acc.y;

    let next = deviceOrient;
    if (Math.abs(xn) > 6.5 && Math.abs(xn) > Math.abs(yn) + 2) {
      next = xn > 0 ? "left" : "right";
    } else if (Math.abs(yn) > 6.5 && Math.abs(yn) > Math.abs(xn) + 2) {
      next = "portrait";
    }

    if (next !== deviceOrient) {
      deviceOrient = next;
      updateOrientBadge();
    }
  }

  async function enableMotion() {
    if (motionListening || typeof DeviceMotionEvent === "undefined") return;
    if (typeof DeviceMotionEvent.requestPermission === "function") {
      try {
        const res = await DeviceMotionEvent.requestPermission();
        if (res !== "granted") return;
      } catch {
        return;
      }
    }
    window.addEventListener("devicemotion", handleDeviceMotion);
    motionListening = true;
  }

  function applySettingsToUI() {
    for (const input of document.querySelectorAll("[data-setting]")) {
      const key = input.dataset.setting;
      input.checked = Boolean(settings[key]);
    }
    els.logoPreview.classList.toggle("hidden", !settings.logo);
    renderLiveInfo();
    updateOrientBadge();
  }

  function loadLogoFromStorage() {
    try {
      const saved = localStorage.getItem(KEYS.logo);
      els.logoPreview.src = saved || "logo.png";
    } catch {
      els.logoPreview.src = "logo.png";
    }
  }

  function saveFormState() {
    formState = {
      prefix: els.prefix.value,
      num: els.num.value,
      desc: els.desc.value
    };
    writeStorage(KEYS.form, formState);
  }

  function restoreFormState() {
    if ([...els.prefix.options].some(o => o.value === formState.prefix)) {
      els.prefix.value = formState.prefix;
    }
    els.num.value = formState.num || "066";
    els.desc.value = formState.desc || "";
  }

  function renderFavs() {
    els.favsList.textContent = "";
    els.favsEmpty.classList.toggle("hidden", favs.length > 0);
    favs.forEach((item, index) => {
      const li = document.createElement("li");
      li.className = "fav-item";

      const pickBtn = document.createElement("button");
      pickBtn.type = "button";
      pickBtn.className = "fav-select-btn";
      pickBtn.textContent = item;
      pickBtn.addEventListener("click", () => {
        els.desc.value = item;
        saveFormState();
        closeSheets();
      });

      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "fav-del-btn";
      delBtn.setAttribute("aria-label", `Eliminar ${item}`);
      delBtn.textContent = "×";
      delBtn.addEventListener("click", () => {
        favs.splice(index, 1);
        writeStorage(KEYS.favs, favs);
        renderFavs();
      });

      li.append(pickBtn, delBtn);
      els.favsList.appendChild(li);
    });
  }

  function openSheet(sheetEl) {
    closeSheets(true);
    els.backdrop.hidden = false;
    sheetEl.hidden = false;
    requestAnimationFrame(() => {
      els.backdrop.classList.add("open");
      sheetEl.classList.add("open");
    });
  }

  function closeSheets(immediate = false) {
    els.backdrop.classList.remove("open");
    els.settingsSheet.classList.remove("open");
    els.favsSheet.classList.remove("open");
    if (immediate) {
      els.backdrop.hidden = true;
      els.settingsSheet.hidden = true;
      els.favsSheet.hidden = true;
      return;
    }
    setTimeout(() => {
      if (!els.settingsSheet.classList.contains("open") && !els.favsSheet.classList.contains("open")) {
        els.backdrop.hidden = true;
        els.settingsSheet.hidden = true;
        els.favsSheet.hidden = true;
      }
    }, 240);
  }

  function drawRoundedRect(c, x, y, w, h, r) {
    c.beginPath();
    if (typeof c.roundRect === "function") {
      c.roundRect(x, y, w, h, r);
    } else {
      c.rect(x, y, w, h);
    }
    c.closePath();
  }

  function sanitizeFilenamePart(str) {
    return String(str || "").trim().replace(/[\/\\:*?"<>|]/g, "-");
  }

  async function saveImageBlob(blob, fileName) {
    const file = new File([blob], fileName, { type: "image/jpeg" });
    if (isIOS() && navigator.canShare && navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({ files: [file], title: fileName });
        return true;
      } catch (err) {
        if (err && err.name === "AbortError") return false;
      }
    }

    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return true;
  }

  function triggerFlash() {
    els.flash.classList.add("active");
    requestAnimationFrame(() => {
      setTimeout(() => els.flash.classList.remove("active"), 60);
    });
    if (navigator.vibrate) navigator.vibrate(30);
  }

  function truncateToWidth(c, text, maxWidth) {
    if (c.measureText(text).width <= maxWidth) return text;
    let trimmed = text;
    while (trimmed.length > 1 && c.measureText(trimmed + "…").width > maxWidth) {
      trimmed = trimmed.slice(0, -1);
    }
    return trimmed + "…";
  }

  async function capturePhoto() {
    const vw = els.video.videoWidth;
    const vh = els.video.videoHeight;
    if (!vw || !vh) {
      showToast("Cámara aún iniciando…");
      return;
    }

    await document.fonts.ready;

    let sx = 0;
    let sy = 0;
    let sw = vw;
    let sh = vh;
    if (digitalZoom > 1) {
      sw = vw / digitalZoom;
      sh = vh / digitalZoom;
      sx = (vw - sw) / 2;
      sy = (vh - sh) / 2;
    }

    const rot = effectiveRotation();
    const W = rot !== 0 ? vh : vw;
    const H = rot !== 0 ? vw : vh;

    els.canvas.width = W;
    els.canvas.height = H;

    ctx.save();
    if (rot === -90) {
      ctx.translate(0, H);
      ctx.rotate(-Math.PI / 2);
    } else if (rot === 90) {
      ctx.translate(W, 0);
      ctx.rotate(Math.PI / 2);
    }
    ctx.drawImage(els.video, sx, sy, sw, sh, 0, 0, vw, vh);
    ctx.restore();

    const minDim = Math.min(W, H);
    const s = minDim / 1080;
    const margin = 32 * s;

    // Logo superior derecha con fondo blanco al 55%
    if (settings.logo && els.logoPreview.complete && els.logoPreview.naturalWidth > 0) {
      const logoW = 0.18 * minDim;
      const logoH = logoW * (els.logoPreview.naturalHeight / els.logoPreview.naturalWidth);
      const pad = 14 * s;
      const x = W - logoW - pad - margin;
      ctx.fillStyle = "rgba(255, 255, 255, 0.55)";
      drawRoundedRect(ctx, x - pad, margin, logoW + 2 * pad, logoH + 2 * pad, 14 * s);
      ctx.fill();
      ctx.drawImage(els.logoPreview, x, margin + pad, logoW, logoH);
    }

    // Bloque de datos inferior derecha con jerarquía visual
    const items = buildInfoLines();
    let infoBoxRect = null;
    if (items.length) {
      const styleTable = {
        title: { weight: 700, size: 36 * s, color: "#FFFFFF", gap: 0 },
        strong: { weight: 700, size: 28 * s, color: "#FFFFFF", gap: 12 * s },
        muted: { weight: 500, size: 23 * s, color: "rgba(255, 255, 255, 0.70)", gap: 8 * s },
        datetime: { weight: 700, size: 30 * s, color: "#FFFFFF", gap: 16 * s, divider: true }
      };

      const padX = 28 * s;
      const padY = 24 * s;
      const accentW = 5 * s;
      const capMaxW = 0.62 * W - 2 * padX;

      let maxW = 0;
      let contentH = 0;
      const measured = items.map((item, idx) => {
        const st = styleTable[item.style];
        ctx.font = `${st.weight} ${st.size}px Inter, sans-serif`;
        const text = item.style === "title" ? truncateToWidth(ctx, item.text, capMaxW) : item.text;
        const w = Math.min(capMaxW, ctx.measureText(text).width);
        if (w > maxW) maxW = w;
        const gap = idx === 0 ? 0 : st.gap;
        const lineH = st.size * 1.25;
        const yOffset = contentH + gap;
        contentH = yOffset + lineH;
        return { text, style: item.style, st, gap, yOffset };
      });

      const boxW = maxW + 2 * padX + accentW;
      const boxH = contentH + 2 * padY;
      const boxX = W - boxW - margin;
      const boxY = H - boxH - margin;
      infoBoxRect = { x: boxX, y: boxY, w: boxW, h: boxH };

      ctx.fillStyle = "rgba(10, 10, 12, 0.62)";
      drawRoundedRect(ctx, boxX, boxY, boxW, boxH, 14 * s);
      ctx.fill();

      ctx.save();
      drawRoundedRect(ctx, boxX, boxY, boxW, boxH, 14 * s);
      ctx.clip();
      ctx.fillStyle = "#E11D2E";
      ctx.fillRect(boxX, boxY, accentW, boxH);
      ctx.restore();

      const textX = boxX + accentW + padX;
      ctx.textBaseline = "top";

      measured.forEach((m, idx) => {
        const y = boxY + padY + m.yOffset;
        if (m.st.divider && idx > 0) {
          const divY = y - m.gap / 2;
          ctx.fillStyle = "rgba(255, 255, 255, 0.20)";
          ctx.fillRect(textX, divY - (1.5 * s) / 2, maxW, 1.5 * s);
        }
        ctx.font = `${m.st.weight} ${m.st.size}px Inter, sans-serif`;
        ctx.fillStyle = m.st.color;
        ctx.fillText(m.text, textX, y);
      });
    }

    // Nomenclatura inferior izquierda
    const prefix = els.prefix.value;
    const rawNum = els.num.value.replace(/\D/g, "");
    const numStr = (rawNum || "0").padStart(3, "0");
    const descClean = sanitizeFilenamePart(els.desc.value);

    if (settings.filename) {
      const labelFontSize = 30 * s;
      const padX = 20 * s;
      const padY = 14 * s;
      ctx.font = `700 ${labelFontSize}px "Space Grotesk", Inter, sans-serif`;
      ctx.textBaseline = "middle";

      const redPart = `${prefix}_`;
      const redW = ctx.measureText(redPart).width;
      const maxLabelW = W - 2 * margin;
      const maxWhiteW = Math.max(40 * s, maxLabelW - padX * 2 - redW);
      const rawWhitePart = `${numStr}${descClean ? "_" + descClean : ""}`;
      const whitePart = truncateToWidth(ctx, rawWhitePart, maxWhiteW);
      const whiteW = ctx.measureText(whitePart).width;
      const labelW = redW + whiteW + padX * 2;
      const labelH = labelFontSize + padY * 2;
      const labelX = margin;
      let labelY = H - labelH - margin;
      if (infoBoxRect && labelX + labelW > infoBoxRect.x - 16 * s) {
        labelY = Math.max(margin, infoBoxRect.y - labelH - 16 * s);
      }

      ctx.fillStyle = "rgba(0, 0, 0, 0.55)";
      drawRoundedRect(ctx, labelX, labelY, labelW, labelH, 12 * s);
      ctx.fill();

      const textY = labelY + labelH / 2;
      ctx.fillStyle = "#E11D2E";
      ctx.fillText(redPart, labelX + padX, textY);
      ctx.fillStyle = "#F5F5F5";
      ctx.fillText(whitePart, labelX + padX + redW, textY);
    }

    const fileName = `${prefix}_${numStr}${descClean ? "_" + descClean : ""}.jpg`;
    triggerFlash();

    els.canvas.toBlob(async blob => {
      if (!blob) {
        showToast("Error al generar la foto");
        return;
      }
      const saved = await saveImageBlob(blob, fileName);
      if (saved && settings.autoInc) {
        const nextNum = String((parseInt(numStr, 10) || 0) + 1).padStart(3, "0");
        els.num.value = nextNum;
        saveFormState();
      }
    }, "image/jpeg", 0.92);
  }

  function handleLogoUpload(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const maxSide = 512;
        const ratio = Math.min(1, maxSide / Math.max(img.width, img.height));
        const w = Math.max(1, Math.round(img.width * ratio));
        const h = Math.max(1, Math.round(img.height * ratio));
        const off = document.createElement("canvas");
        off.width = w;
        off.height = h;
        const octx = off.getContext("2d");
        octx.drawImage(img, 0, 0, w, h);
        const dataUrl = off.toDataURL("image/png");
        try {
          localStorage.setItem(KEYS.logo, dataUrl);
          els.logoPreview.src = dataUrl;
          showToast("Logo actualizado");
        } catch {
          showToast("Logo demasiado grande");
        }
      };
      img.onerror = () => showToast("Imagen de logo no válida");
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  }

  function setupInstallHelpers() {
    window.addEventListener("beforeinstallprompt", e => {
      e.preventDefault();
      deferredInstallPrompt = e;
      els.installSection.classList.remove("hidden");
      els.btnInstallApp.classList.remove("hidden");
    });

    els.btnInstallApp.addEventListener("click", async () => {
      if (!deferredInstallPrompt) return;
      deferredInstallPrompt.prompt();
      await deferredInstallPrompt.userChoice;
      deferredInstallPrompt = null;
      els.btnInstallApp.classList.add("hidden");
    });

    if (isIOS() && !window.navigator.standalone) {
      els.installSection.classList.remove("hidden");
      els.iosInstallHint.classList.remove("hidden");
    }
  }

  function bindEvents() {
    els.prefix.addEventListener("change", saveFormState);
    els.num.addEventListener("input", () => {
      els.num.value = els.num.value.replace(/\D/g, "").slice(0, 4);
      saveFormState();
    });
    els.desc.addEventListener("input", saveFormState);

    els.zoomBtns.forEach(btn => {
      btn.addEventListener("click", () => applyZoom(Number(btn.dataset.zoom)));
    });

    els.btnTorch.addEventListener("click", toggleTorch);
    els.captureBtn.addEventListener("click", capturePhoto);

    els.btnSettings.addEventListener("click", () => openSheet(els.settingsSheet));
    els.btnFavList.addEventListener("click", () => {
      renderFavs();
      openSheet(els.favsSheet);
    });

    els.btnFavSave.addEventListener("click", () => {
      const val = els.desc.value.trim();
      if (!val) {
        showToast("Escribe una descripción primero");
        return;
      }
      if (favs.includes(val)) {
        showToast("Ya existe");
        return;
      }
      favs.unshift(val);
      writeStorage(KEYS.favs, favs);
      showToast("Guardado en favoritos");
    });

    els.backdrop.addEventListener("click", () => closeSheets());
    document.querySelectorAll("[data-close-sheet]").forEach(btn => {
      btn.addEventListener("click", () => closeSheets());
    });

    document.querySelectorAll("[data-setting]").forEach(input => {
      input.addEventListener("change", () => {
        settings[input.dataset.setting] = input.checked;
        writeStorage(KEYS.settings, settings);
        applySettingsToUI();
      });
    });

    els.btnChangeLogo.addEventListener("click", () => els.logoFile.click());
    els.logoFile.addEventListener("change", e => {
      const file = e.target.files?.[0];
      handleLogoUpload(file);
      e.target.value = "";
    });

    els.btnResetLogo.addEventListener("click", () => {
      removeStorage(KEYS.logo);
      els.logoPreview.src = "logo.png";
      showToast("Logo restablecido");
    });

    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "hidden") {
        stopCamera();
      } else if (document.visibilityState === "visible") {
        startCamera();
      }
    });

    window.addEventListener("pageshow", e => {
      if (e.persisted) startCamera();
    });

    if (screen.orientation) {
      screen.orientation.addEventListener("change", updateOrientBadge);
    } else {
      window.addEventListener("orientationchange", updateOrientBadge);
    }

    if (typeof DeviceMotionEvent !== "undefined" && typeof DeviceMotionEvent.requestPermission === "function") {
      document.addEventListener("pointerup", enableMotion, { once: true });
    } else {
      enableMotion();
    }
  }

  function registerSW() {
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("./sw.js").catch(err => {
        console.warn("SW registration failed:", err);
      });
    }
  }

  async function init() {
    restoreFormState();
    loadLogoFromStorage();
    applySettingsToUI();
    bindEvents();
    setupInstallHelpers();
    registerSW();

    if (document.fonts && document.fonts.load) {
      document.fonts.load("600 32px Inter").catch(() => {});
      document.fonts.load('700 32px "Space Grotesk"').catch(() => {});
    }

    startCamera();
    startGeolocation();
    renderLiveInfo();
    setInterval(renderLiveInfo, 15000);
  }

  init();
})();
