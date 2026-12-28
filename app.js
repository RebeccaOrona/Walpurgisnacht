/* ============================================================
   CARTA EN LA NOCHE DE WALPURGIS · app.js
   - GSAP + ScrollTrigger (scrub) para la narrativa y la gema.
   - Canvas nativo optimizado para las partículas (sin librería extra).
   - Respaldos: CDN ausente y JS desactivado. Las animaciones se fuerzan por
     defecto; con ?animaciones=0 se respeta prefers-reduced-motion.
   ============================================================ */

(() => {
  "use strict";

  /* ------------------------------------------------------------
     Utilidades
     ------------------------------------------------------------ */

  const doc = document;
  const body = doc.body;
  const html = doc.documentElement;
  const $ = (sel, ctx = doc) => ctx.querySelector(sel);
  const $$ = (sel, ctx = doc) => Array.from(ctx.querySelectorAll(sel));

  const TAU = Math.PI * 2;
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const lerp = (a, b, t) => a + (b - a) * t;
  const rand = (a, b) => a + Math.random() * (b - a);

  const smoothstep = (a, b, x) => {
    const t = clamp((x - a) / (b - a), 0, 1);
    return t * t * (3 - 2 * t);
  };

  const rgba = (hex, alpha) => {
    const n = parseInt(hex.replace("#", ""), 16);
    return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`;
  };

  const forceMotion =
    new URLSearchParams(window.location.search).get("animaciones") !== "0";
  if (forceMotion) html.classList.add("force-motion");
  const prefersReduced = window.matchMedia("(prefers-reduced-motion: reduce)");
  const reduced = prefersReduced.matches && !forceMotion; // se evalúa al cargar
  const hasGSAP = !!(window.gsap && window.ScrollTrigger);
  const CURTAIN_FALLBACK_MS = 2900;
  let curtainPending = false;

  // Canciones (todas en loop). Para añadir otro capítulo, escribe su id
  // ("caida", "calma" o "esperanza") con la ruta de su canción.
  const MUSIC = {
    curtain:
      "media/Amusement Park (NieRAutomata Original Soundtrack)【Audio】.mp3",
    // Portada: la pantalla que queda entre el telón y el capítulo I.
    hero: "media/黑点 藤澤慶昌.mp3",
    chapters: {
      caida: "media/Sis Puella Magica!.mp3",
      calma: "media/The Museum.mp3",
      esperanza:
        "media/Sis puella magica!Yuki Kajiura [Music Box] (Anime Puella Magi Madoka Magica Insert Song).mp3",
    },
    // Volumen general del medidor de la gema (0 = silencio, 1 = máximo).
    masterVolume: 0.5,
    // Ganancia relativa de cada pista respecto al volumen general.
    curtainVolume: 1,
    heroVolume: 1,
    chapterVolume: 1,
  };

  /* ------------------------------------------------------------
     Volumen general y pistas de música
     ------------------------------------------------------------ */

  const MUSIC_STORAGE_KEY = "walpurgis:music";
  let masterVolume = MUSIC.masterVolume;
  let masterMuted = false;

  try {
    const saved = JSON.parse(
      window.localStorage.getItem(MUSIC_STORAGE_KEY) || "null",
    );
    if (saved && typeof saved.volume === "number") {
      masterVolume = clamp(saved.volume, 0, 1);
    }
    if (saved && typeof saved.muted === "boolean") {
      masterMuted = saved.muted;
    }
  } catch (error) {
    // Sin almacenamiento (o datos corruptos): se usan los valores por defecto.
  }

  const musicTracks = new Set();

  function createMusicTrack(src, gain = 1) {
    if (!src || typeof Audio === "undefined") return null;
    const audio = new Audio(src);
    audio.loop = true;
    audio.preload = "auto";
    audio.volume = 0;
    const track = { audio, gain, level: 0, fadeFrame: 0 };
    musicTracks.add(track);
    return track;
  }

  function applyTrackVolume(track) {
    if (!track) return;
    track.audio.volume = masterMuted
      ? 0
      : clamp(track.gain * track.level * masterVolume, 0, 1);
  }

  function applyMusicVolume() {
    musicTracks.forEach(applyTrackVolume);
  }

  function fadeMusicTrack(track, targetLevel, ms, onDone) {
    if (!track) return;
    window.cancelAnimationFrame(track.fadeFrame);
    const from = track.level;
    if (ms <= 0) {
      track.level = targetLevel;
      applyTrackVolume(track);
      if (onDone) onDone();
      return;
    }
    const started = performance.now();
    const step = (now) => {
      const t = clamp((now - started) / ms, 0, 1);
      track.level = from + (targetLevel - from) * t;
      applyTrackVolume(track);
      if (t < 1) {
        track.fadeFrame = window.requestAnimationFrame(step);
      } else {
        track.fadeFrame = 0;
        if (onDone) onDone();
      }
    };
    track.fadeFrame = window.requestAnimationFrame(step);
  }

  /* ------------------------------------------------------------
     Referencias del DOM
     ------------------------------------------------------------ */

  const els = {
    experience: $(".experience"),
    hero: $(".hero"),
    caida: $("#caida"),
    calma: $("#calma"),
    esperanza: $("#esperanza"),
    finale: $(".finale"),
    gem: $("#gem"),
    fire: $("#fire"),
    sigil: $("#sigil"),
    witch: $(".sigil__witch"),
    pure: $(".sigil__pure"),
    bloom: $(".sigil__bloom"),
    rings: $$(".sigil__ring"),
    calmaGem: $("#calmaGem"),
    calmaGemFadeTarget: $(
      "#calma .beat:last-of-type .beat__inner > p:first-child",
    ),
    calmaGemLiquid: $(".calma-gem__liquid-fill"),
    calmaGemSurface: $(".calma-gem__surface-shadow"),
    calmaGemSurfaceGlint: $(".calma-gem__surface-glint"),
    calmaGemDroplets: $$(".calma-gem__droplet"),
    calmaGemCore: $(".calma-gem .cg-core"),
    calmaGemShine: $(".calma-gem .cg-shine"),

    progressBar: $("#progressBar"),
    chapterNow: $("#chapterNow"),
    chapterNum: $("#chapterNum"),
    chapterName: $("#chapterName"),
    railItems: $$(".rail__item"),
    canvas: $("#particles"),
  };

  const CHAPTERS = [
    { id: "caida", num: "I", name: "La caída" },
    { id: "calma", num: "II", name: "La calma" },
    { id: "esperanza", num: "III", name: "La esperanza" },
  ];

  function renderCalmaGem(active) {
    if (!els.calmaGem) return;

    const vh = window.innerHeight || 1;
    const scrollY = window.scrollY || window.pageYOffset || 0;
    const sectionTop = els.calma.getBoundingClientRect().top + scrollY;
    const targetTop = els.calmaGemFadeTarget
      ? els.calmaGemFadeTarget.getBoundingClientRect().top + scrollY
      : els.esperanza.getBoundingClientRect().top + scrollY;
    const hopeTop = els.esperanza.getBoundingClientRect().top + scrollY;
    const startY = sectionTop - vh * 0.88;
    const fadeEndY = Math.max(targetTop + vh * 0.8, hopeTop - vh * 0.15);
    const fadeInEndY = Math.max(startY + 1, targetTop - vh * 0.8);
    const p = clamp((scrollY - startY) / Math.max(1, targetTop - startY), 0, 1);
    const reveal = smoothstep(0, 0.84, p);
    const fadeIn = smoothstep(startY, fadeInEndY, scrollY);
    const fadeOut = smoothstep(targetTop, fadeEndY, scrollY);
    const gemOpacity = (0.1 + fadeIn * 0.9) * (1 - fadeOut);

    els.calmaGem.style.visibility = active ? "visible" : "hidden";
    els.calmaGem.style.opacity = String(active ? gemOpacity : 0);

    // El borde líquido baja de la punta hacia la base, con una ondulación suave.
    const baseY = 106 + reveal * 338;
    const phase = p * 13;
    const points = Array.from({ length: 8 }, (_, i) => {
      const x = 186 + i * (228 / 7);
      const y =
        baseY +
        Math.sin(x * 0.052 + phase) * 5.2 +
        Math.sin(x * 0.097 - phase * 0.72) * 2.1;
      return { x, y };
    });

    const makeSurfacePath = (offsetY = 0) => {
      const linePoints = points.map(({ x, y }) => ({ x, y: y + offsetY }));
      let path = `M ${linePoints[0].x.toFixed(1)} ${linePoints[0].y.toFixed(1)}`;
      for (let i = 0; i < linePoints.length - 1; i += 1) {
        const previous = linePoints[Math.max(0, i - 1)];
        const start = linePoints[i];
        const end = linePoints[i + 1];
        const next = linePoints[Math.min(linePoints.length - 1, i + 2)];
        const span = end.x - start.x;
        const c1x = start.x + span / 3;
        const c2x = end.x - span / 3;
        const c1y = start.y + (end.y - previous.y) / 6;
        const c2y = end.y - (next.y - start.y) / 6;
        path += ` C ${c1x.toFixed(1)} ${c1y.toFixed(1)}, ${c2x.toFixed(1)} ${c2y.toFixed(1)}, ${end.x.toFixed(1)} ${end.y.toFixed(1)}`;
      }
      return path;
    };

    const surfacePath = makeSurfacePath();

    const fillPath = `${surfacePath} L 414 470 L 186 470 Z`;
    if (els.calmaGemLiquid) els.calmaGemLiquid.setAttribute("d", fillPath);
    if (els.calmaGemSurface) els.calmaGemSurface.setAttribute("d", surfacePath);
    if (els.calmaGemSurfaceGlint) {
      els.calmaGemSurfaceGlint.setAttribute("d", makeSurfacePath(-3.2));
      els.calmaGemSurfaceGlint.style.opacity = String(
        0.36 + Math.sin(phase * 0.6) * 0.12,
      );
    }

    els.calmaGemDroplets.forEach((particle, i) => {
      const x = Number(particle.dataset.x || particle.getAttribute("cx"));
      const y =
        baseY +
        Math.sin(x * 0.052 + phase) * 5.2 +
        Math.sin(x * 0.097 - phase * 0.72) * 2.1;
      particle.setAttribute("cy", String(y.toFixed(1)));
      particle.style.opacity = String(
        0.52 + (Math.sin(phase + i * 1.7) + 1) * 0.2,
      );
    });

    // Amplía el barrido a casi todo el recorrido de limpieza para que se perciba
    // como un reflejo continuo y pausado, no como un destello de unos instantes.
    const shinePass = smoothstep(0.12, 0.82, p);
    if (els.calmaGemShine) {
      els.calmaGemShine.setAttribute(
        "transform",
        `translate(${-420 + shinePass * 940} 0)`,
      );
      els.calmaGemShine.style.opacity = String(
        smoothstep(0.08, 0.18, p) * (1 - smoothstep(0.82, 0.94, p)),
      );
    }
    if (els.calmaGemCore) {
      const corePulse = smoothstep(0.78, 0.9, p) * (1 - smoothstep(0.95, 1, p));
      els.calmaGemCore.style.opacity = String(0.52 + corePulse * 0.48);
    }
  }

  /* ------------------------------------------------------------
     Música de las pantallas: portada y capítulos
     (en loop, con fundido al cambiar de pantalla)
     ------------------------------------------------------------ */

  const CHAPTER_FADE_MS = 900;
  const chapterTracks = new Map();
  let chapterTrackId = null;
  let chapterTrack = null;

  function musicSrcFor(id) {
    if (id === "hero") return MUSIC.hero;
    return MUSIC.chapters && MUSIC.chapters[id];
  }

  function musicVolumeFor(id) {
    return id === "hero" ? MUSIC.heroVolume : MUSIC.chapterVolume;
  }

  function ensureChapterTrack(id) {
    if (chapterTracks.has(id)) return chapterTracks.get(id);
    const track = createMusicTrack(musicSrcFor(id), musicVolumeFor(id));
    if (!track) return null;
    chapterTracks.set(id, track);
    return track;
  }

  function playChapterTrack(track) {
    if (chapterTrack !== track) return;
    const attempt = track.audio.play();
    if (!attempt || typeof attempt.catch !== "function") return;
    attempt.catch(() => {
      // Autoplay bloqueado: reintentamos con el siguiente gesto del usuario.
      const retry = () => {
        if (chapterTrack === track && track.audio.paused) {
          playChapterTrack(track);
        }
      };
      doc.addEventListener("pointerdown", retry, { once: true, capture: true });
      doc.addEventListener("touchstart", retry, { once: true, capture: true });
      doc.addEventListener("keydown", retry, { once: true, capture: true });
    });
  }

  // Canción según la sección visible: portada antes del capítulo I.
  function chapterForMusic() {
    if (curtainPending) return null;
    const probe = (window.innerHeight || 1) * 0.52;
    if (els.esperanza.getBoundingClientRect().top <= probe) return "esperanza";
    if (els.calma.getBoundingClientRect().top <= probe) return "calma";
    if (els.caida.getBoundingClientRect().top <= probe) return "caida";
    return "hero";
  }

  function syncChapterMusic() {
    const nextId = chapterForMusic();

    if (nextId === chapterTrackId) {
      if (chapterTrack && chapterTrack.audio.paused) {
        playChapterTrack(chapterTrack);
      }
      return;
    }

    if (chapterTrack) {
      const prev = chapterTrack;
      fadeMusicTrack(prev, 0, CHAPTER_FADE_MS, () => {
        if (chapterTrack !== prev) {
          prev.audio.pause();
          prev.audio.currentTime = 0;
        }
      });
    }

    chapterTrackId = nextId;
    chapterTrack = nextId ? ensureChapterTrack(nextId) : null;

    if (chapterTrack) {
      playChapterTrack(chapterTrack);
      fadeMusicTrack(chapterTrack, 1, CHAPTER_FADE_MS);
    }
  }

  /* ------------------------------------------------------------
     Interfaz: capítulo activo y enlaces internos
     ------------------------------------------------------------ */

  let activeChapter = 0;

  function setChapter(index, immediate = false) {
    if (index === activeChapter || index < 0 || index >= CHAPTERS.length)
      return;
    activeChapter = index;

    els.railItems.forEach((item, i) => {
      const link = $(".rail__link", item);
      const on = i === index;
      item.classList.toggle("is-active", on);
      if (link) {
        if (on) link.setAttribute("aria-current", "true");
        else link.removeAttribute("aria-current");
      }
    });

    const data = CHAPTERS[index];
    const apply = () => {
      els.chapterNum.textContent = data.num;
      els.chapterName.textContent = data.name;
    };

    if (immediate || reduced || !hasGSAP) {
      apply();
      if (hasGSAP) {
        window.gsap.killTweensOf(els.chapterNow);
        window.gsap.set(els.chapterNow, { autoAlpha: 1, y: 0 });
      }
      return;
    }

    const gsap = window.gsap;
    gsap.killTweensOf(els.chapterNow);
    gsap
      .timeline()
      .to(els.chapterNow, {
        autoAlpha: 0,
        y: -5,
        duration: 0.14,
        ease: "power1.in",
        overwrite: true,
      })
      .add(apply)
      .fromTo(
        els.chapterNow,
        { autoAlpha: 0, y: 5 },
        {
          autoAlpha: 1,
          y: 0,
          duration: 0.3,
          ease: "power1.out",
          overwrite: true,
        },
      );
  }

  function initLinks() {
    $$('a[href^="#"]:not(.skip-link)').forEach((link) => {
      link.addEventListener("click", (ev) => {
        const hash = link.getAttribute("href");
        if (!hash || hash.length < 2) return;
        const target = doc.getElementById(hash.slice(1));
        if (!target) return;
        ev.preventDefault();
        const top = target.getBoundingClientRect().top + (window.scrollY || 0);
        window.scrollTo({
          top: Math.max(0, top - 1),
          behavior: reduced ? "auto" : "smooth",
        });
        if (history.replaceState) history.replaceState(null, "", hash);
      });
    });
  }

  /* ============================================================
     TELÓN DE APERTURA (en cada visita)
     Solo se abre al pulsar el botón «Abrir el telón». Mientras siga cerrado
     suena en loop la canción del telón.
     ============================================================ */

  function initCurtain() {
    const curtain = $("#curtain");

    if (!curtain || !html.classList.contains("curtain-locked")) {
      if (curtain) curtain.setAttribute("aria-hidden", "true");
      return false;
    }

    curtainPending = true;

    const button = $("#curtainOpen", curtain);
    const rightLeaf = $(".curtain__leaf--right", curtain);
    const inertTargets = $$(
      "body > :not(#curtain):not(#volumeControl):not(#readableToggle):not(script):not(noscript)",
    );

    // Al ocultar la barra de scroll el viewport se ensancha: compensamos ese hueco
    // en el body para que la carta no dé un salto al abrirse el telón.
    html.classList.remove("curtain-locked");
    const scrollbarWidth = Math.max(0, window.innerWidth - html.clientWidth);
    html.classList.add("curtain-locked");
    if (scrollbarWidth > 0) {
      body.style.paddingRight = `${scrollbarWidth}px`;
    }

    inertTargets.forEach((el) => el.setAttribute("inert", ""));

    // El telón siempre se alza sobre el inicio de la carta.
    if (window.scrollY > 0) window.scrollTo(0, 0);

    let opening = false;
    let finished = false;
    let fallbackTimer = 0;

    /* ----- Música del telón (loop mientras el telón siga sin abrir) ----- */
    const curtainTrack = createMusicTrack(MUSIC.curtain, MUSIC.curtainVolume);

    function removeGestureRetry() {
      doc.removeEventListener("pointerdown", retryOnGesture, true);
      doc.removeEventListener("touchstart", retryOnGesture, true);
      doc.removeEventListener("keydown", retryOnGesture, true);
    }

    function retryOnGesture() {
      if (opening || finished || !curtainTrack) return;
      const attempt = curtainTrack.audio.play();
      if (attempt && typeof attempt.then === "function") {
        attempt.then(removeGestureRetry).catch(() => {});
      } else {
        removeGestureRetry();
      }
    }

    function startCurtainSong() {
      if (opening || finished || !curtainTrack) return;
      curtainTrack.level = 1;
      applyTrackVolume(curtainTrack);
      const attempt = curtainTrack.audio.play();
      if (!attempt || typeof attempt.then !== "function") return;
      attempt.catch(() => {
        if (opening || finished) return;
        // Autoplay bloqueado: reintentamos con el primer gesto del usuario.
        doc.addEventListener("pointerdown", retryOnGesture, true);
        doc.addEventListener("touchstart", retryOnGesture, true);
        doc.addEventListener("keydown", retryOnGesture, true);
      });
    }

    function fadeOutCurtainSong(ms = 1100) {
      if (!curtainTrack || curtainTrack.audio.paused) return;
      fadeMusicTrack(curtainTrack, 0, ms, () => {
        curtainTrack.audio.pause();
        curtainTrack.audio.currentTime = 0;
      });
    }

    function stopCurtainSongNow() {
      if (!curtainTrack) return;
      window.cancelAnimationFrame(curtainTrack.fadeFrame);
      curtainTrack.fadeFrame = 0;
      curtainTrack.level = 0;
      curtainTrack.audio.pause();
      curtainTrack.audio.currentTime = 0;
      applyTrackVolume(curtainTrack);
    }

    function finish() {
      if (finished) return;
      finished = true;
      curtainPending = false;
      window.clearTimeout(fallbackTimer);
      removeGestureRetry();
      stopCurtainSongNow();

      html.classList.remove("curtain-locked");
      html.classList.add("curtain-seen");
      body.style.paddingRight = "";

      curtain.setAttribute("aria-hidden", "true");
      inertTargets.forEach((el) => el.removeAttribute("inert"));
      if (rightLeaf) rightLeaf.removeEventListener("animationend", onLeafEnd);

      // Al liberar el scroll cambian las medidas: recalcular la narrativa.
      if (hasGSAP) window.ScrollTrigger.refresh();
      measureAnchors();
      if (reduced) staticUpdate();
      syncChapterMusic();

      const target = els.experience;
      if (target) {
        try {
          target.focus({ preventScroll: true });
        } catch (error) {
          target.focus();
        }
      }

      doc.dispatchEvent(new CustomEvent("walpurgis:curtain-done"));
    }

    function open() {
      if (opening || finished) return;
      opening = true;
      curtain.classList.add("is-opening");
      if (button) button.disabled = true;

      removeGestureRetry();
      fadeOutCurtainSong();

      // La portada espera esta señal para hacer su entrada cuando ya se ve.
      doc.dispatchEvent(new CustomEvent("walpurgis:curtain-open"));

      if (reduced) {
        finish();
        return;
      }
      fallbackTimer = window.setTimeout(finish, CURTAIN_FALLBACK_MS);
    }

    function onLeafEnd(event) {
      if (
        event.target === rightLeaf &&
        event.animationName === "curtainOpenRight"
      ) {
        finish();
      }
    }

    // Único punto de apertura: el botón «Abrir el telón» (también con Enter/Espacio).
    if (button) button.addEventListener("click", open);
    if (rightLeaf) rightLeaf.addEventListener("animationend", onLeafEnd);

    if (button) {
      window.requestAnimationFrame(() => {
        if (!opening && !finished) button.focus({ preventScroll: true });
      });
    }

    startCurtainSong();

    return true;
  }

  /* ============================================================
     MEDIDOR DE VOLUMEN: LA GEMA DEL ALMA
     Controla el volumen general de todas las canciones (telón, portada
     y capítulos) y recuerda el ajuste entre visitas.
     ============================================================ */

  function initVolumeControl() {
    const control = $("#volumeControl");
    const toggle = $("#volumeToggle");
    const range = $("#volumeRange");
    if (!control || !range) return;

    function persist() {
      try {
        window.localStorage.setItem(
          MUSIC_STORAGE_KEY,
          JSON.stringify({ volume: masterVolume, muted: masterMuted }),
        );
      } catch (error) {
        // Sin almacenamiento disponible: el ajuste dura solo esta visita.
      }
    }

    function render() {
      const pct = Math.round(masterVolume * 100);
      range.value = String(pct);
      range.style.setProperty("--fill", `${pct}%`);
      range.setAttribute(
        "aria-valuetext",
        masterMuted ? "Silenciado" : `${pct}%`,
      );
      control.style.setProperty(
        "--vol",
        String(masterMuted ? 0 : masterVolume),
      );
      control.classList.toggle("is-muted", masterMuted);
      if (toggle) {
        toggle.setAttribute("aria-pressed", String(masterMuted));
        toggle.setAttribute(
          "aria-label",
          masterMuted ? "Activar música" : "Silenciar música",
        );
        toggle.title = masterMuted
          ? "Gema del alma · activar música"
          : "Gema del alma · silenciar música";
      }
    }

    range.addEventListener("input", () => {
      masterVolume = clamp(Number(range.value) / 100, 0, 1);
      if (masterVolume > 0) masterMuted = false;
      applyMusicVolume();
      render();
      persist();
    });

    if (toggle) {
      toggle.addEventListener("click", () => {
        masterMuted = !masterMuted;
        applyMusicVolume();
        render();
        persist();
      });
    }

    render();
  }

  /* ============================================================
     BOTÓN DE LECTURA PARA DISLEXIA
     Activa OpenDyslexic en todo el texto de la carta, recuerda la
     preferencia entre visitas y recalcula la narrativa al cambiar
     la tipografía (las alturas de los bloques cambian).
     ============================================================ */

  const READABILITY_STORAGE_KEY = "walpurgis:dyslexia";

  function initReadability() {
    const toggle = $("#readableToggle");
    if (!toggle) return;

    let refreshTimer = 0;

    function refreshLayout() {
      window.clearTimeout(refreshTimer);
      refreshTimer = window.setTimeout(() => {
        measureAnchors();
        if (hasGSAP) window.ScrollTrigger.refresh();
        if (reduced) staticUpdate();
      }, 80);
    }

    function syncButton(on) {
      toggle.setAttribute("aria-pressed", String(on));
      toggle.title = on
        ? "Desactivar fuente para dislexia"
        : "Activar fuente para dislexia";
    }

    function setMode(on, persist) {
      html.classList.toggle("is-dyslexia", on);
      syncButton(on);

      if (persist) {
        try {
          window.localStorage.setItem(READABILITY_STORAGE_KEY, on ? "1" : "0");
        } catch (error) {
          // Sin almacenamiento: el modo dura solo esta visita.
        }
      }

      refreshLayout();
      if (doc.fonts && doc.fonts.ready) {
        doc.fonts.ready.then(refreshLayout).catch(() => {});
      }
    }

    // El <head> ya aplicó la clase guardada antes de pintar: sincronizamos el botón.
    syncButton(html.classList.contains("is-dyslexia"));

    toggle.addEventListener("click", () => {
      setMode(!html.classList.contains("is-dyslexia"), true);
    });

    if (doc.fonts && doc.fonts.addEventListener) {
      doc.fonts.addEventListener("loadingdone", refreshLayout);
    }
  }

  /* ============================================================
     A. PARTÍCULAS EN CANVAS NATIVO
     ============================================================ */

  const canvas = els.canvas;
  const ctx = canvas ? canvas.getContext("2d") : null;

  let cw = 0;
  let ch = 0;
  let dpr = 1;

  let sprites = null;
  let embers = [];
  let fineAsh = [];
  let ashFlakes = [];
  let burningFeathers = [];
  let lightFeathers = [];
  let sparkles = [];
  let pureMotes = [];

  let anchors = [];
  let purifyProgress = 0;
  let sigilAnchor = { x: 0.86, y: 0.52 };
  let targetMode = 0;
  let modeSmooth = 0;
  let timeSec = 0;
  let running = false;
  let rafId = 0;
  let lastFrame = 0;
  let staticRaf = 0;

  const pick = (arr) => arr[(Math.random() * arr.length) | 0];

  /* ---------- Sprites pre-renderizados (mucho más rápidos que crear gradientes por frame) ---------- */

  function createEmberSprite(stops) {
    const s = 64;
    const c = doc.createElement("canvas");
    c.width = s;
    c.height = s;
    const g = c.getContext("2d");
    const grad = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    stops.forEach(([offset, color]) => grad.addColorStop(offset, color));
    g.fillStyle = grad;
    g.fillRect(0, 0, s, s);
    return c;
  }

  function createFeatherSprite(opt) {
    const W = 96;
    const H = 192;
    const c = doc.createElement("canvas");
    c.width = W;
    c.height = H;
    const g = c.getContext("2d");
    g.translate(W / 2, H / 2);

    const body = new Path2D();
    body.moveTo(0, -80);
    body.bezierCurveTo(-20, -56, -25, -22, -22, 4);
    body.bezierCurveTo(-20, 32, -12, 52, 0, 66);
    body.bezierCurveTo(12, 52, 20, 32, 22, 4);
    body.bezierCurveTo(25, -22, 20, -56, 0, -80);
    body.closePath();

    let fill;
    if (opt.dark) {
      // Pluma carbonizada: cuerpo cálido oscuro para que se lea sobre la ceniza
      fill = g.createLinearGradient(0, -80, 0, 68);
      fill.addColorStop(0, "#3a1315");
      fill.addColorStop(0.45, "#1d0b0e");
      fill.addColorStop(1, "#4c1915");
    } else {
      fill = g.createLinearGradient(-24, 0, 24, 0);
      fill.addColorStop(0, opt.edge);
      fill.addColorStop(0.42, opt.mid);
      fill.addColorStop(0.64, opt.light);
      fill.addColorStop(1, opt.edge);
    }
    g.fillStyle = fill;
    g.fill(body);

    // interior (recortado a la silueta)
    g.save();
    g.clip(body);

    if (opt.dark) {
      const side = opt.rimSide || 1;
      const heat = opt.heat || 1;

      // borde incandescente
      const rim = g.createLinearGradient(-24 * side, 0, 24 * side, 0);
      rim.addColorStop(0, "rgba(255,128,54,0)");
      rim.addColorStop(0.52, "rgba(255,128,54,0)");
      rim.addColorStop(0.82, `rgba(255,122,54,${0.44 * heat})`);
      rim.addColorStop(1, `rgba(255,200,126,${Math.min(0.95, 0.76 * heat)})`);
      g.fillStyle = rim;
      g.fillRect(-30, -90, 60, 170);

      // brasa en la punta
      const tipY = side > 0 ? -56 : 58;
      const tip = g.createRadialGradient(0, tipY, 0, 0, tipY, 88);
      tip.addColorStop(0, `rgba(255,214,150,${0.52 * heat})`);
      tip.addColorStop(0.34, `rgba(255,128,52,${0.34 * heat})`);
      tip.addColorStop(1, "rgba(255,100,40,0)");
      g.fillStyle = tip;
      g.fillRect(-34, -96, 68, 190);

      // veta de rescoldo a lo largo del raquis
      g.globalCompositeOperation = "lighter";
      const vein = g.createLinearGradient(0, -72, 0, 66);
      vein.addColorStop(0, "rgba(255,190,110,0)");
      vein.addColorStop(0.38, `rgba(255,150,70,${0.42 * heat})`);
      vein.addColorStop(0.78, `rgba(255,200,120,${0.72 * heat})`);
      vein.addColorStop(1, "rgba(255,140,60,0)");
      g.fillStyle = vein;
      g.fillRect(-4 * side, -78, 8 * side, 148);
      g.globalCompositeOperation = "source-over";
    } else {
      const sheen = g.createLinearGradient(0, -80, 0, 66);
      sheen.addColorStop(0, "rgba(255,255,255,0.3)");
      sheen.addColorStop(0.45, "rgba(255,255,255,0.06)");
      sheen.addColorStop(1, "rgba(255,255,255,0)");
      g.fillStyle = sheen;
      g.fillRect(-30, -85, 60, 160);
    }

    // barbas de la pluma
    g.lineWidth = 0.9;
    g.strokeStyle = opt.dark
      ? opt.burning
        ? "rgba(255,150,78,0.42)"
        : "rgba(255,136,76,0.25)"
      : "rgba(255,255,255,0.48)";
    const ys = [-58, -44, -30, -16, -2, 12, 26, 40, 52];
    ys.forEach((y) => {
      const spread = 19 - Math.abs(y) * 0.11;
      g.beginPath();
      g.moveTo(0, y);
      g.quadraticCurveTo(-spread * 0.6, y - 4, -spread, y - 15);
      g.stroke();
      g.beginPath();
      g.moveTo(0, y);
      g.quadraticCurveTo(spread * 0.6, y - 4, spread, y - 15);
      g.stroke();
    });
    g.restore();

    // contorno
    g.lineWidth = opt.dark ? 1.5 : 1.1;
    g.lineJoin = "round";
    g.strokeStyle = opt.dark ? "rgba(255,150,78,0.74)" : opt.edge;
    g.stroke(body);

    // cálamo y raquis
    g.lineCap = "round";
    g.strokeStyle = opt.spine;
    g.lineWidth = 2.4;
    g.beginPath();
    g.moveTo(0, 60);
    g.quadraticCurveTo(1.4, 76, 0, 94);
    g.stroke();

    g.lineWidth = 1.5;
    g.beginPath();
    g.moveTo(0, -77);
    g.quadraticCurveTo(1.2, -10, 0, 64);
    g.stroke();

    return c;
  }

  function createAshSprite(opt) {
    const S = 96;
    const c = doc.createElement("canvas");
    c.width = S;
    c.height = S;
    const g = c.getContext("2d");
    g.translate(S / 2, S / 2);
    g.scale(1.7, 1.7);

    // halo de brasa para las pavesas que aún arden
    if (opt.ember) {
      const halo = g.createRadialGradient(3, 3, 0, 3, 3, 27);
      halo.addColorStop(0, "rgba(255,150,66,0.42)");
      halo.addColorStop(0.42, "rgba(236,86,36,0.16)");
      halo.addColorStop(1, "rgba(236,86,36,0)");
      g.fillStyle = halo;
      g.fillRect(-29, -29, 58, 58);
    }

    // silueta irregular de la escama de ceniza
    const n = 11;
    const spin = Math.random() * TAU;
    const body = new Path2D();
    for (let i = 0; i < n; i++) {
      const a = spin + (i / n) * TAU;
      const r = 24 * (0.62 + Math.random() * 0.44);
      const x = Math.cos(a) * r;
      const y = Math.sin(a) * r * 0.78;
      if (i === 0) body.moveTo(x, y);
      else body.lineTo(x, y);
    }
    body.closePath();

    const fill = g.createLinearGradient(-20, -18, 22, 22);
    fill.addColorStop(0, opt.light);
    fill.addColorStop(0.46, opt.mid);
    fill.addColorStop(1, opt.dark);
    g.fillStyle = fill;
    g.fill(body);

    // pliegue interior más claro
    g.save();
    g.clip(body);
    const sheen = g.createLinearGradient(-18, -22, -2, 6);
    sheen.addColorStop(0, "rgba(255,252,250,0.28)");
    sheen.addColorStop(1, "rgba(255,252,250,0)");
    g.fillStyle = sheen;
    g.beginPath();
    g.ellipse(-9, -10, 13, 6, -0.5, 0, TAU);
    g.fill();

    // grietas y poros
    g.strokeStyle = "rgba(16, 13, 16, 0.42)";
    g.lineWidth = 1.4;
    for (let i = 0; i < 3; i++) {
      g.beginPath();
      const x0 = rand(-10, 10);
      const y0 = rand(-12, 10);
      g.moveTo(x0, y0);
      g.quadraticCurveTo(
        x0 + rand(-9, 9),
        y0 + rand(4, 12),
        x0 + rand(-14, 14),
        y0 + rand(10, 18),
      );
      g.stroke();
    }
    g.restore();

    // filo
    g.lineWidth = 1.6;
    g.strokeStyle = opt.rim || "rgba(255, 248, 244, 0.22)";
    g.lineJoin = "round";
    g.stroke(body);

    if (opt.ember) {
      // borde vivo y núcleo encendido
      g.globalCompositeOperation = "lighter";
      g.strokeStyle = "rgba(255, 168, 86, 0.9)";
      g.lineWidth = 2.4;
      g.lineCap = "round";
      g.beginPath();
      g.moveTo(rand(8, 18), rand(-10, 2));
      g.quadraticCurveTo(rand(14, 22), rand(2, 10), rand(2, 12), rand(10, 18));
      g.stroke();
      g.strokeStyle = "rgba(255, 234, 190, 0.75)";
      g.lineWidth = 1.1;
      g.beginPath();
      g.arc(rand(4, 12), rand(2, 10), rand(2, 3.6), 0, TAU);
      g.stroke();
      g.globalCompositeOperation = "source-over";
    }

    return c;
  }

  function createSparkSprite(hex, accent) {
    const s = 96;
    const c = doc.createElement("canvas");
    c.width = s;
    c.height = s;
    const g = c.getContext("2d");
    g.translate(s / 2, s / 2);

    const glow = g.createRadialGradient(0, 0, 0, 0, 0, 46);
    glow.addColorStop(0, rgba(hex, 0.46));
    glow.addColorStop(0.35, rgba(hex, 0.14));
    glow.addColorStop(1, rgba(hex, 0));
    g.fillStyle = glow;
    g.fillRect(-48, -48, 96, 96);

    const star = (R, inner) => {
      g.beginPath();
      g.moveTo(0, -R);
      g.bezierCurveTo(inner, -R * 0.24, R * 0.24, -inner, R, 0);
      g.bezierCurveTo(R * 0.24, inner, inner, R * 0.24, 0, R);
      g.bezierCurveTo(-inner, R * 0.24, -R * 0.24, inner, -R, 0);
      g.bezierCurveTo(-R * 0.24, -inner, -inner, -R * 0.24, 0, -R);
      g.closePath();
    };

    const sg = g.createRadialGradient(0, 0, 0, 0, 0, 42);
    sg.addColorStop(0, "#fffaf2");
    sg.addColorStop(0.2, accent);
    sg.addColorStop(0.62, hex);
    sg.addColorStop(1, rgba(hex, 0.1));
    star(42, 3.6);
    g.fillStyle = sg;
    g.fill();

    g.save();
    g.rotate(Math.PI / 4);
    g.globalAlpha = 0.48;
    g.fillStyle = accent;
    star(23, 2.2);
    g.fill();
    g.restore();

    return c;
  }

  function createSprites() {
    sprites = {
      embers: [
        createEmberSprite([
          [0, "rgba(255,250,225,1)"],
          [0.18, "rgba(255,220,150,0.95)"],
          [0.42, "rgba(255,150,70,0.5)"],
          [0.72, "rgba(255,90,30,0.14)"],
          [1, "rgba(255,60,20,0)"],
        ]),
        createEmberSprite([
          [0, "rgba(255,228,184,1)"],
          [0.22, "rgba(255,150,70,0.9)"],
          [0.48, "rgba(255,90,30,0.45)"],
          [0.78, "rgba(200,40,20,0.12)"],
          [1, "rgba(200,40,20,0)"],
        ]),
        createEmberSprite([
          [0, "rgba(255,186,136,0.96)"],
          [0.25, "rgba(255,90,45,0.8)"],
          [0.52, "rgba(210,40,25,0.36)"],
          [1, "rgba(210,40,25,0)"],
        ]),
      ],
      ashes: {
        pale: createAshSprite({
          light: "#e6dfdc",
          mid: "#aba4a6",
          dark: "#615c62",
          rim: "rgba(255,248,244,0.3)",
        }),
        grey: createAshSprite({
          light: "#c0babc",
          mid: "#8a8589",
          dark: "#48444a",
          rim: "rgba(255,255,255,0.16)",
        }),
        soot: createAshSprite({
          light: "#777277",
          mid: "#4b484d",
          dark: "#1f1d22",
          rim: "rgba(176,166,170,0.26)",
        }),
        char: createAshSprite({
          light: "#5d585d",
          mid: "#38343a",
          dark: "#141217",
          rim: "rgba(255,140,70,0.25)",
          ember: true,
        }),
        ember: createAshSprite({
          light: "#8a6a5c",
          mid: "#5a3a36",
          dark: "#2a1516",
          rim: "rgba(255,170,96,0.45)",
          ember: true,
        }),
      },
      feathers: {
        burning: [
          createFeatherSprite({
            dark: true,
            burning: true,
            heat: 0.95,
            rimSide: 1,
            spine: "rgba(255,176,104,0.62)",
          }),
          createFeatherSprite({
            dark: true,
            burning: true,
            heat: 1.16,
            rimSide: -1,
            spine: "rgba(255,192,120,0.72)",
          }),
          createFeatherSprite({
            dark: true,
            burning: true,
            heat: 1.02,
            rimSide: 1,
            spine: "rgba(255,150,88,0.54)",
          }),
        ],
        ivory: createFeatherSprite({
          edge: "#efb4c8",
          mid: "#ffe7ee",
          light: "#fffafc",
          spine: "rgba(255,255,255,0.9)",
        }),
        blush: createFeatherSprite({
          edge: "#e995b5",
          mid: "#ffc8dc",
          light: "#ffe8f0",
          spine: "rgba(255,242,247,0.9)",
        }),
        rose: createFeatherSprite({
          edge: "#db7ba3",
          mid: "#f5a2c1",
          light: "#ffd0e1",
          spine: "rgba(255,228,238,0.86)",
        }),
      },
      sparks: [
        createSparkSprite("#e6a04c", "#ffe0a2"),
        createSparkSprite("#e27aa3", "#ffd5e3"),
        createSparkSprite("#d26896", "#ffc7dc"),
      ],
      pure: [
        createSparkSprite("#fff2fb", "#ffffff"),
        createSparkSprite("#ffc1e6", "#fff0fa"),
        createSparkSprite("#c9b4ff", "#f3eaff"),
      ],
    };
  }

  /* ---------- Construcción de partículas ---------- */

  function buildParticles() {
    const density = clamp((cw * ch) / (1440 * 900), 0.66, 1);
    const scale = clamp(Math.min(cw, ch) / 900, 0.82, 1.05);
    const featherSet = sprites.feathers;
    const ashSet = sprites.ashes;
    const pickAsh = (emberChance) => {
      const roll = Math.random();
      if (roll < emberChance)
        return Math.random() < 0.5 ? ashSet.ember : ashSet.char;
      if (roll < 0.36) return ashSet.pale;
      if (roll < 0.7) return ashSet.grey;
      return ashSet.soot;
    };

    /* Brasas que suben desde el fuego del pie */
    embers = Array.from({ length: Math.round(34 * density) }, () => {
      const roll = Math.random();
      return {
        x: rand(-0.02, 1.02),
        y: rand(-0.05, 1.05),
        vy: rand(0.045, 0.118),
        vx: rand(-0.008, 0.016),
        size: rand(9, 24) * scale,
        sprite:
          roll < 0.42
            ? sprites.embers[0]
            : roll < 0.86
              ? sprites.embers[1]
              : sprites.embers[2],
        freq: rand(0.6, 1.8),
        phase: rand(0, TAU),
        flick: rand(1.5, 4.2),
        alpha: rand(0.5, 1),
        sway: rand(0.006, 0.018),
      };
    });

    /* Ceniza fina: cae desde arriba como una nevada de hollín y brasas menudas */
    fineAsh = Array.from({ length: Math.round(112 * density) }, () => {
      const sprite = pickAsh(0.22);
      return {
        x: rand(-0.04, 1.04),
        y: rand(-0.08, 1.08),
        vx: rand(-0.018, 0.008),
        vy: rand(0.024, 0.062),
        size: rand(3.6, 9.5) * scale,
        ratio: rand(0.62, 0.95),
        rot: rand(0, TAU),
        vr: rand(-2.4, 2.4),
        swayPx: rand(0.006, 0.026),
        swayFreq: rand(0.35, 1.15),
        phase: rand(0, TAU),
        drift: rand(0.003, 0.011),
        alpha: rand(0.42, 0.9),
        ember: sprite === ashSet.ember,
        sprite,
        flick: rand(2.5, 6.5),
      };
    });

    /* Escamas de ceniza más grandes: aletean al caer y dan profundidad */
    ashFlakes = Array.from({ length: Math.round(34 * density) }, () => {
      const sprite = pickAsh(0.28);
      return {
        x: rand(-0.05, 1.05),
        y: rand(-0.1, 1.1),
        vx: rand(-0.024, 0.006),
        vy: rand(0.028, 0.064),
        size: rand(12, 28) * scale,
        ratio: rand(0.56, 0.86),
        rot: rand(0, TAU),
        vr: rand(-1.8, 1.8),
        swayPx: rand(0.014, 0.042),
        swayFreq: rand(0.32, 0.78),
        phase: rand(0, TAU),
        tiltFreq: rand(0.3, 0.7),
        alpha: rand(0.56, 0.96),
        ember: sprite === ashSet.ember,
        sprite,
        flick: rand(2.2, 5.2),
      };
    });

    /* Plumas ardiendo: caen de arriba abajo dejando chispas y pavesas */
    burningFeathers = Array.from(
      { length: Math.max(6, Math.round(12 * density)) },
      () => {
        const big = Math.random() < 0.22;
        const spriteRoll = Math.random();
        return {
          x: rand(-0.05, 1.05),
          y: rand(-0.12, 1.08),
          vx: rand(-0.018, 0.008),
          vy: rand(0.042, 0.078) * (big ? 0.82 : 1),
          size: (big ? rand(82, 112) : rand(46, 78)) * scale,
          rot: rand(-0.55, 0.55),
          swayRot: rand(0.32, 0.72),
          swayFreq: rand(0.4, 0.85),
          phase: rand(0, TAU),
          swayPx: rand(0.018, 0.046),
          drift: rand(0.008, 0.02),
          alpha: rand(0.84, 1),
          glowScale: rand(1.55, 2.15),
          glowAlpha: rand(0.28, 0.46),
          flick: rand(3.2, 6.5),
          sprite:
            spriteRoll < 0.42
              ? featherSet.burning[0]
              : spriteRoll < 0.68
                ? featherSet.burning[1]
                : featherSet.burning[2],
          sparks: Array.from({ length: 10 }, (_, j) => ({
            life: 0,
            max: 1,
            x: 0,
            y: 0,
            vx: 0,
            vy: 0,
            size: 0,
            rot: 0,
            vr: 0,
            phase: rand(0, TAU),
            flick: rand(4, 9),
            wob: rand(4, 9),
            wobAmp: rand(10, 34),
            alpha: 1,
            sprite: null,
            kind: j < 7 ? 0 : 1,
          })),
        };
      },
    );

    lightFeathers = Array.from(
      { length: Math.max(8, Math.round(18 * density)) },
      () => {
        const roll = Math.random();
        return {
          x: rand(-0.08, 1.08),
          y: rand(-0.1, 1.1),
          vy: rand(0.028, 0.06),
          vx: rand(-0.011, 0.007),
          size: rand(26, 46) * scale,
          rot: rand(-0.5, 0.5),
          swayRot: rand(0.28, 0.62),
          swayFreq: rand(0.38, 0.78),
          phase: rand(0, TAU),
          swayPx: rand(0.014, 0.028),
          alpha: rand(0.52, 0.9),
          sprite:
            roll < 0.38
              ? featherSet.ivory
              : roll < 0.78
                ? featherSet.blush
                : featherSet.rose,
        };
      },
    );

    sparkles = Array.from(
      { length: Math.max(14, Math.round(34 * density)) },
      () => {
        const big = Math.random() < 0.2;
        const roll = Math.random();
        return {
          x: rand(0.01, 0.99),
          y: rand(-0.05, 1.05),
          vy: rand(-0.024, -0.007),
          vx: rand(-0.006, 0.006),
          size: (big ? rand(20, 28) : rand(7, 18)) * scale,
          twFreq: rand(0.7, 2.2),
          phase: rand(0, TAU),
          swayPx: rand(0.006, 0.02),
          swayFreq: rand(0.25, 0.6),
          alpha: rand(0.65, 1),
          sprite:
            roll < 0.5
              ? sprites.sparks[0]
              : roll < 0.82
                ? sprites.sparks[1]
                : sprites.sparks[2],
        };
      },
    );

    /* Purificación: motas de luz y plumitas rosas que brotan del corazón de la bruja.
       Son deterministas: cada una avanza según purifyProgress, no según el azar. */
    pureMotes = Array.from(
      { length: Math.max(38, Math.round(74 * density)) },
      () => {
        const angle = rand(0, TAU);
        const feather = Math.random() < 0.24;
        const reach = rand(0.35, 1);
        const delay = rand(0, 0.48);
        const dur = rand(0.28, 0.42);
        return {
          kind: feather ? 1 : 0,
          ox: rand(-0.06, 0.06),
          oy: rand(-0.11, 0.12),
          dx: Math.cos(angle) * rand(0.025, 0.12) * reach - 0.022,
          dy: Math.sin(angle) * rand(0.02, 0.085) * reach - rand(0.035, 0.11),
          delay,
          dur,
          size: (feather ? rand(24, 46) : rand(9, 26)) * scale,
          rot: rand(0, TAU),
          spin: rand(-2.6, 2.6),
          sway: rand(0.004, 0.014),
          swayFreq: rand(0.9, 2.4),
          phase: rand(0, TAU),
          flick: rand(3, 7),
          alpha: rand(0.7, 1),
          sprite: feather
            ? Math.random() < 0.42
              ? featherSet.ivory
              : Math.random() < 0.72
                ? featherSet.blush
                : featherSet.rose
            : Math.random() < 0.45
              ? sprites.pure[0]
              : Math.random() < 0.72
                ? sprites.pure[1]
                : sprites.pure[2],
        };
      },
    );
  }

  /* ---------- Pesos según el momento narrativo (0 = fuego, 1 = amanecer) ---------- */

  function weightsFor(m) {
    return {
      embers: 1 - smoothstep(0.2, 0.56, m),
      ashes: 1 - smoothstep(0.28, 0.55, m),
      burning: 1 - smoothstep(0.2, 0.5, m),
      light: smoothstep(0.22, 0.55, m) * (1 - 0.8 * smoothstep(0.72, 0.98, m)),
      sparkles: smoothstep(0.7, 1, m),
    };
  }

  function measureAnchors() {
    if (!els.caida || !els.calma || !els.esperanza) return;
    const vh = window.innerHeight || 1;
    const sy = window.scrollY || window.pageYOffset || 0;
    const topOf = (el) => el.getBoundingClientRect().top + sy;

    const caidaTop = topOf(els.caida);
    const caidaH = els.caida.offsetHeight;
    const calmaTop = topOf(els.calma);
    const calmaH = els.calma.offsetHeight;
    const esperanzaTop = topOf(els.esperanza);

    const a1 = Math.max(caidaTop + caidaH - vh * 0.6, vh * 0.55);
    const a2 = Math.max(calmaTop - vh * 0.2, a1 + vh * 0.3);
    const a3 = Math.max(calmaTop + calmaH * 0.55, a2 + vh * 0.5);
    const a4 = Math.max(esperanzaTop - vh * 0.42, a3 + vh * 0.3);

    anchors = [
      { y: 0, m: 0 },
      { y: a1, m: 0.26 },
      { y: a2, m: 0.55 },
      { y: a3, m: 0.78 },
      { y: a4, m: 1 },
    ];
  }

  function measureSigilOrigin() {
    if (!els.sigil || !cw || !ch) return;
    const inner = $(".sigil__inner", els.sigil);
    if (!inner) return;
    const wrap = els.sigil.getBoundingClientRect();
    const size = inner.offsetWidth || wrap.width;
    const top = wrap.top + (wrap.height - size) * 0.5;
    sigilAnchor.x = (wrap.left + wrap.width * 0.5) / cw;
    sigilAnchor.y = (top + size * 0.52) / ch;
  }

  function purifyForScroll() {
    if (!els.calma) return 0;
    const vh = window.innerHeight || 1;
    const top = els.calma.getBoundingClientRect().top;
    // 0 cuando el descenso asoma al 96 % de la pantalla; 1 cuando llega al 26 %
    return clamp((vh * 0.96 - top) / (vh * 0.7), 0, 1);
  }

  function modeForScroll(s = window.scrollY || window.pageYOffset || 0) {
    if (!anchors.length) return 0;
    if (s <= anchors[0].y) return 0;
    for (let i = 1; i < anchors.length; i++) {
      const b = anchors[i];
      if (s <= b.y) {
        const a = anchors[i - 1];
        return lerp(a.m, b.m, (s - a.y) / Math.max(1, b.y - a.y));
      }
    }
    return 1;
  }

  /* ---------- Dibujo ---------- */

  function drawEmbers(dt, t, weight) {
    ctx.globalCompositeOperation = "lighter";
    for (let i = 0; i < embers.length; i++) {
      const p = embers[i];
      if (dt > 0) {
        p.y -= p.vy * dt;
        p.x += p.vx * dt;
        if (p.y < -0.1) {
          p.y = rand(1.04, 1.12);
          p.x = Math.random();
        }
        if (p.x > 1.08) p.x = -0.08;
        else if (p.x < -0.08) p.x = 1.08;
      }
      const fl = 0.72 + 0.28 * Math.sin(t * p.flick + p.phase * 1.7);
      const x = p.x * cw + Math.sin(t * p.freq + p.phase) * p.sway * cw;
      const y = p.y * ch;
      const size = p.size * (0.86 + 0.22 * fl);
      ctx.globalAlpha = clamp(weight * p.alpha * fl, 0, 1);
      ctx.drawImage(p.sprite, x - size / 2, y - size / 2, size, size);
    }
  }

  /* Ceniza fina y escamas grandes: siempre caen de arriba abajo */
  function drawAshLayer(list, dt, t, weight) {
    ctx.globalCompositeOperation = "source-over";
    ctx.lineJoin = "round";
    for (let i = 0; i < list.length; i++) {
      const p = list[i];
      if (dt > 0) {
        p.y += p.vy * dt;
        p.x += (p.vx + Math.sin(t * p.swayFreq * 0.7 + p.phase) * p.drift) * dt;
        p.rot += p.vr * dt;
        if (p.y > 1.07) {
          p.y = rand(-0.12, -0.04);
          p.x = rand(-0.05, 1.05);
        }
        if (p.x > 1.09) p.x = -0.09;
        else if (p.x < -0.09) p.x = 1.09;
      }

      const swayX = Math.sin(t * p.swayFreq + p.phase) * p.swayPx * cw;
      const x = p.x * cw + swayX;
      const y = p.y * ch;
      const h = p.size;
      // las escamas grandes aletean cambiando su ancho aparente
      const flutter = p.tiltFreq
        ? 0.68 + 0.32 * Math.cos(t * p.tiltFreq + p.phase)
        : 1;
      const w = h * p.ratio * flutter;
      const rot = p.rot + Math.sin(t * p.swayFreq * 0.6 + p.phase * 1.4) * 0.55;

      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(rot);
      ctx.globalAlpha = clamp(weight * p.alpha, 0, 1);
      ctx.drawImage(p.sprite, -w / 2, -h / 2, w, h);
      if (p.ember) {
        // rescoldo que palpita dentro de la pavesa
        const fl = 0.62 + 0.38 * Math.sin(t * p.flick + p.phase * 2.3);
        ctx.globalCompositeOperation = "lighter";
        ctx.globalAlpha = clamp(weight * p.alpha * 0.46 * fl, 0, 1);
        const gs = h * 2.3;
        ctx.drawImage(sprites.embers[1], -gs / 2, -gs / 2, gs, gs);
      }
      ctx.restore();
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "source-over";
  }

  /* Plumas ardiendo: caída lenta, aura viva, chispas y pavesas desprendidas */
  function drawBurningFeathers(dt, t, weight) {
    const emberSprite = sprites.embers[1];
    const hotSprite = sprites.embers[0];
    const ashSet = sprites.ashes;

    for (let i = 0; i < burningFeathers.length; i++) {
      const p = burningFeathers[i];

      if (dt > 0) {
        p.y += p.vy * dt;
        p.x +=
          (p.vx + Math.sin(t * p.swayFreq * 0.55 + p.phase) * p.drift) * dt;
        if (p.y > 1.16) {
          p.y = rand(-0.22, -0.1);
          p.x = rand(-0.05, 1.05);
        }
        if (p.x > 1.12) p.x = -0.12;
        else if (p.x < -0.12) p.x = 1.12;
      }

      const x = p.x * cw + Math.sin(t * p.swayFreq + p.phase) * p.swayPx * cw;
      const y = p.y * ch;
      const rot =
        p.rot + Math.sin(t * p.swayFreq * 0.82 + p.phase * 1.25) * p.swayRot;
      const cos = Math.cos(rot);
      const sin = Math.sin(rot);
      const dw = p.size * 0.5;
      const dh = p.size;

      // 1) aura cálida que envuelve la pluma
      const flick = 0.8 + 0.2 * Math.sin(t * p.flick + p.phase * 1.9);
      const glowSize = p.size * p.glowScale;
      ctx.globalCompositeOperation = "lighter";
      ctx.globalAlpha = clamp(weight * p.glowAlpha * flick, 0, 1);
      ctx.drawImage(
        emberSprite,
        x - glowSize / 2,
        y - glowSize * 0.58,
        glowSize,
        glowSize * 1.16,
      );

      // 2) pluma carbonizada
      ctx.globalCompositeOperation = "source-over";
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(rot);
      ctx.globalAlpha = clamp(weight * p.alpha, 0, 1);
      ctx.drawImage(p.sprite, -dw / 2, -dh / 2, dw, dh);
      ctx.restore();

      // 3) chispas (kind 0) y pavesas de ceniza (kind 1) que va soltando
      for (let j = 0; j < p.sparks.length; j++) {
        const q = p.sparks[j];

        if (q.life > 0) {
          if (dt > 0) {
            q.life -= dt;
            q.x += (q.vx + Math.sin(t * q.wob + q.phase) * q.wobAmp) * dt;
            q.y += q.vy * dt;
            q.vy += (q.kind === 0 ? 42 : 28) * dt;
            q.vx *= 1 - 0.75 * dt;
            q.rot += q.vr * dt;
          }
        } else if (
          dt > 0 &&
          weight > 0.02 &&
          Math.random() < dt * (q.kind === 0 ? 7.5 : 4.5) * weight
        ) {
          const side = Math.random() < 0.55 ? -1 : 1;
          const lx = side * p.size * rand(0.06, 0.24);
          const ly = p.size * rand(-0.42, 0.34);
          q.x = x + lx * cos - ly * sin + rand(-3, 3);
          q.y = y + lx * sin + ly * cos + rand(-3, 3);
          q.max = q.kind === 0 ? rand(0.45, 1.05) : rand(0.95, 1.95);
          q.life = q.max;
          q.size =
            p.size * (q.kind === 0 ? rand(0.12, 0.24) : rand(0.06, 0.13));
          q.vx = rand(-24, 18) - p.vx * cw * 0.4;
          q.vy = q.kind === 0 ? rand(-66, -16) : rand(2, 26);
          q.alpha = q.kind === 0 ? rand(0.7, 1) : rand(0.55, 0.9);
          q.sprite =
            q.kind === 0
              ? Math.random() < 0.5
                ? emberSprite
                : hotSprite
              : Math.random() < 0.5
                ? ashSet.ember
                : ashSet.soot;
          q.rot = rand(0, TAU);
          q.vr = rand(-3.4, 3.4);
        }

        if (q.life <= 0) continue;
        const k = clamp(q.life / q.max, 0, 1);

        if (q.kind === 0) {
          const fl = 0.72 + 0.28 * Math.sin(t * q.flick + q.phase);
          const s = q.size * (0.65 + 0.6 * k);
          ctx.globalCompositeOperation = "lighter";
          ctx.globalAlpha = clamp(weight * q.alpha * k * k * fl, 0, 1);
          ctx.drawImage(q.sprite, q.x - s / 2, q.y - s / 2, s, s);
        } else {
          const s = q.size;
          ctx.globalCompositeOperation = "source-over";
          ctx.globalAlpha = clamp(weight * q.alpha * Math.sqrt(k), 0, 1);
          ctx.save();
          ctx.translate(q.x, q.y);
          ctx.rotate(q.rot);
          ctx.drawImage(q.sprite, -s / 2, -s * 0.4, s, s * 0.8);
          ctx.restore();
        }
      }
    }

    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "source-over";
  }

  function drawLightFeathers(dt, t, weight) {
    ctx.globalCompositeOperation = "source-over";
    for (let i = 0; i < lightFeathers.length; i++) {
      const p = lightFeathers[i];
      if (dt > 0) {
        p.y += p.vy * dt;
        p.x += p.vx * dt;
        if (p.y > 1.14) {
          p.y = rand(-0.16, -0.1);
          p.x = rand(-0.05, 1.05);
        }
        if (p.x > 1.15) p.x = -0.15;
        else if (p.x < -0.15) p.x = 1.15;
      }
      const x = p.x * cw + Math.sin(t * p.swayFreq + p.phase) * p.swayPx * cw;
      const y = p.y * ch;
      const rot =
        p.rot + Math.sin(t * p.swayFreq * 0.74 + p.phase * 1.3) * p.swayRot;
      const dw = p.size * 0.5;
      const dh = p.size;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(rot);
      ctx.globalAlpha = clamp(weight * p.alpha, 0, 1);
      ctx.drawImage(p.sprite, -dw / 2, -dh / 2, dw, dh);
      ctx.restore();
    }
  }

  function drawSparkles(dt, t, weight) {
    ctx.globalCompositeOperation = "source-over";
    for (let i = 0; i < sparkles.length; i++) {
      const p = sparkles[i];
      if (dt > 0) {
        p.y += p.vy * dt;
        p.x += p.vx * dt;
        if (p.y < -0.07) {
          p.y = rand(1.02, 1.1);
          p.x = rand(0.02, 0.98);
        }
        if (p.x > 1.04) p.x = -0.04;
        else if (p.x < -0.04) p.x = 1.04;
      }
      const tw = 0.5 + 0.5 * Math.sin(t * p.twFreq + p.phase);
      const pulse = Math.pow(tw, 1.5);
      const x = p.x * cw + Math.sin(t * p.swayFreq + p.phase) * p.swayPx * cw;
      const y = p.y * ch;
      const size = p.size * (0.5 + 0.7 * pulse);
      ctx.globalAlpha = clamp(weight * p.alpha * (0.2 + 0.8 * pulse), 0, 1);
      ctx.drawImage(p.sprite, x - size / 2, y - size / 2, size, size);
    }
  }

  /* Purificación: las motas nacen en el corazón de la silueta y ascienden en abanico.
     Su avance depende solo de purifyProgress (0→1), así que rebobinan con el scroll. */
  function drawPurifyMotes(p, t) {
    for (let i = 0; i < pureMotes.length; i++) {
      const m = pureMotes[i];
      const q = (p - m.delay) / m.dur;
      if (q <= 0 || q >= 1) continue;

      const e = 1 - Math.pow(1 - q, 2.6);
      const fade = Math.sin(Math.PI * q);
      const drift = Math.sin(t * m.swayFreq + m.phase) * m.sway * e;
      const x = (sigilAnchor.x + m.ox + m.dx * e + drift) * cw;
      const y = (sigilAnchor.y + m.oy + m.dy * e - m.sway * 0.8 * e * e) * ch;

      if (m.kind === 0) {
        const tw = 0.66 + 0.34 * Math.sin(t * m.flick + m.phase);
        const size = m.size * (0.55 + 0.65 * e) * (0.86 + 0.18 * tw);
        ctx.globalCompositeOperation = "lighter";
        ctx.globalAlpha = clamp(fade * m.alpha * tw, 0, 1);
        ctx.drawImage(m.sprite, x - size / 2, y - size / 2, size, size);
      } else {
        const dw = m.size * 0.5 * (0.9 + 0.22 * e);
        const dh = m.size * (0.9 + 0.22 * e);
        ctx.globalCompositeOperation = "source-over";
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(
          m.rot + m.spin * e + Math.sin(t * m.swayFreq + m.phase) * 0.35,
        );
        ctx.globalAlpha = clamp(fade * m.alpha, 0, 1);
        ctx.drawImage(m.sprite, -dw / 2, -dh / 2, dw, dh);
        ctx.restore();
      }
    }
  }

  function drawScene(dt, t, mode) {
    if (!ctx || cw === 0) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.globalCompositeOperation = "source-over";
    ctx.globalAlpha = 1;
    ctx.clearRect(0, 0, cw, ch);

    const w = weightsFor(mode);

    // Brasas del fuego al fondo, luego la ceniza que cae, las plumas ardiendo y el amanecer
    if (w.embers > 0.005) drawEmbers(dt, t, w.embers);
    if (w.ashes > 0.005) {
      drawAshLayer(fineAsh, dt, t, w.ashes);
      drawAshLayer(ashFlakes, dt, t, w.ashes);
    }
    if (w.burning > 0.005) drawBurningFeathers(dt, t, w.burning);
    // Purificación: estallido de luz que acompaña a la silueta al cerrar el capítulo I
    if (purifyProgress > 0.002 && purifyProgress < 0.995) {
      drawPurifyMotes(purifyProgress, t);
    }
    if (w.light > 0.005) drawLightFeathers(dt, t, w.light);
    if (w.sparkles > 0.005) drawSparkles(dt, t, w.sparkles);

    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "source-over";
  }

  /* ---------- Bucle de animación ---------- */

  function frame(now) {
    if (!running) return;
    const dt = Math.min(Math.max((now - lastFrame) / 1000, 0.001), 0.05);
    lastFrame = now;
    timeSec += dt;

    targetMode = modeForScroll();
    modeSmooth += (targetMode - modeSmooth) * (1 - Math.exp(-dt * 3.4));
    if (Math.abs(targetMode - modeSmooth) < 0.0004) modeSmooth = targetMode;
    purifyProgress = purifyForScroll();

    drawScene(dt, timeSec, modeSmooth);
    rafId = window.requestAnimationFrame(frame);
  }

  function startLoop() {
    if (!ctx) return;
    if (reduced) {
      staticUpdate();
      return;
    }
    if (running) return;
    running = true;
    lastFrame = performance.now();
    rafId = window.requestAnimationFrame(frame);
  }

  function stopLoop() {
    running = false;
    window.cancelAnimationFrame(rafId);
  }

  function staticUpdate() {
    if (staticRaf) return;
    staticRaf = window.requestAnimationFrame(() => {
      staticRaf = 0;
      targetMode = modeForScroll();
      modeSmooth = targetMode;
      purifyProgress = purifyForScroll();
      drawScene(0, timeSec, modeSmooth);
    });
  }

  function resizeCanvas() {
    if (!canvas || !ctx) return;
    const w = window.innerWidth;
    const h = window.innerHeight;
    dpr = Math.min(window.devicePixelRatio || 1, w < 720 ? 1.75 : 2);
    cw = w;
    ch = h;
    canvas.width = Math.max(1, Math.round(w * dpr));
    canvas.height = Math.max(1, Math.round(h * dpr));
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function initParticles() {
    if (!canvas || !ctx) return;
    resizeCanvas();
    createSprites();
    buildParticles();
    measureAnchors();
    measureSigilOrigin();
    targetMode = modeForScroll();
    modeSmooth = targetMode;
    purifyProgress = purifyForScroll();

    let resizeRaf = 0;

    window.addEventListener(
      "resize",
      () => {
        window.cancelAnimationFrame(resizeRaf);
        resizeRaf = window.requestAnimationFrame(() => {
          resizeCanvas();
          measureAnchors();
          measureSigilOrigin();
          purifyProgress = purifyForScroll();
          if (reduced) staticUpdate();
          else if (!running && !doc.hidden) startLoop();
        });
      },
      { passive: true },
    );

    window.addEventListener(
      "scroll",
      () => {
        if (reduced) staticUpdate();
      },
      { passive: true },
    );

    doc.addEventListener("visibilitychange", () => {
      if (doc.hidden) {
        stopLoop();
      } else if (reduced) {
        staticUpdate();
      } else {
        startLoop();
      }
    });

    if (reduced) staticUpdate();
    else startLoop();
  }

  /* ============================================================
     B. NARRATIVA CON GSAP + SCROLLTRIGGER
     ============================================================ */

  function initAnimations() {
    if (!hasGSAP) return false;

    const gsap = window.gsap;
    const ScrollTrigger = window.ScrollTrigger;

    gsap.registerPlugin(ScrollTrigger);
    ScrollTrigger.config({ ignoreMobileResize: true });
    ScrollTrigger.addEventListener("refresh", () => {
      measureAnchors();
      measureSigilOrigin();
    });

    // scrub = false en movimiento reducido: las escenas se revelan una vez, sin seguir el scroll.
    const cfg = (trigger, start, end, amount = 0.6) => ({
      trigger,
      start,
      end,
      scrub: reduced ? false : amount,
      toggleActions: "play none none reverse",
    });

    const GHOST_OPACITY = 0.42;

    /* ----- Entrada de la portada (solo carga, no scroll) ----- */
    if (!reduced) {
      gsap.set(".topbar", { autoAlpha: 0, y: -12 });
      gsap.set(".rail", { autoAlpha: 0 });
      gsap.set(".hero__kicker", { autoAlpha: 0, y: 16 });
      gsap.set(".hero__title-top", { autoAlpha: 0, y: 24 });
      gsap.set(".hero__title-main", { autoAlpha: 0, y: 46, scale: 0.94 });
      gsap.set(".hero__sub", { autoAlpha: 0, y: 22 });
      gsap.set(".hero__note", { autoAlpha: 0, y: 16 });
      gsap.set(".hero__chapters", { autoAlpha: 0, y: 16 });
      gsap.set(".scroll-cue", { xPercent: -50, autoAlpha: 0, y: 14 });

      const heroIntro = gsap.timeline({
        // Si el telón está cerrado, la portada espera a que se descorra.
        delay: curtainPending ? 0 : 0.16,
        paused: curtainPending,
        defaults: { ease: "power3.out" },
      });

      heroIntro
        .to(".topbar", { autoAlpha: 1, y: 0, duration: 0.8 }, 0)
        .to(".rail", { autoAlpha: 1, duration: 0.8 }, 0.15)
        .to(".hero__kicker", { autoAlpha: 1, y: 0, duration: 0.9 }, 0.14)
        .to(".hero__title-top", { autoAlpha: 1, y: 0, duration: 1 }, 0.28)
        .to(
          ".hero__title-main",
          { autoAlpha: 1, y: 0, scale: 1, duration: 1.35 },
          0.36,
        )
        .to(".hero__sub", { autoAlpha: 1, y: 0, duration: 1 }, 0.76)
        .to(".hero__note", { autoAlpha: 1, y: 0, duration: 0.9 }, 0.86)
        .to(".hero__chapters", { autoAlpha: 1, y: 0, duration: 0.9 }, 0.9)
        .to(".scroll-cue", { autoAlpha: 0.98, y: 0, duration: 0.9 }, 1.02);

      if (curtainPending) {
        doc.addEventListener("walpurgis:curtain-open", () => heroIntro.play(), {
          once: true,
        });
      }

      // La portada se despide con un leve parallax al hacer scroll.
      gsap.to(".hero__inner", {
        yPercent: -10,
        autoAlpha: 0,
        ease: "none",
        scrollTrigger: {
          trigger: els.hero,
          start: "top top",
          end: "bottom top",
          scrub: true,
        },
      });
    }

    /* ----- Barra de progreso ----- */
    gsap.to(els.progressBar, {
      scaleX: 1,
      ease: "none",
      scrollTrigger: {
        trigger: els.experience,
        start: "top top",
        end: "bottom bottom",
        scrub: 0.25,
        invalidateOnRefresh: true,
      },
    });

    /* ----- Capítulo activo (cabecera + barra lateral) -----
       Se deriva siempre de la posición real del scroll (no de estados intermedios),
       para que también sea correcto tras saltos, giros de rueda muy rápidos o "volver arriba". */
    const chapterForScroll = () => {
      const probe = (window.innerHeight || 1) * 0.52;
      if (els.esperanza.getBoundingClientRect().top <= probe) return 2;
      if (els.calma.getBoundingClientRect().top <= probe) return 1;
      return 0;
    };
    const syncChapter = () => {
      setChapter(chapterForScroll());
      syncChapterMusic();
    };

    ScrollTrigger.create({
      trigger: els.experience,
      start: "top top",
      end: "bottom bottom",
      onUpdate: syncChapter,
      onRefresh: syncChapter,
    });
    syncChapter();

    /* ----- Aperturas de capítulo ----- */
    $$(".chapter-intro").forEach((intro) => {
      const isDawn = !!intro.closest(".chapter--dawn");
      // Se dispara sobre el bloque de contenido (centrado en la sección), no sobre la sección entera,
      // para que el reveal ocurra a la vista y no por debajo del pliegue.
      const content = $(".chapter-intro__content", intro) || intro;
      const start = isDawn ? "top 78%" : "top 84%";
      const end = isDawn ? "top 30%" : "top 36%";

      const kicker = $(".chapter-intro__kicker", intro);
      const title = $(".chapter-intro__title", intro);
      const ornament = $(".ornament", intro);
      const lede = $(".chapter-intro__lede", intro);
      const ghost = $(".chapter-intro__ghost", intro);

      if (ghost) gsap.set(ghost, { xPercent: -50, yPercent: -50 });

      const tl = gsap.timeline({
        scrollTrigger: cfg(content, start, end, 0.65),
      });

      if (ghost) {
        tl.fromTo(
          ghost,
          { opacity: 0, scale: 1.14, yPercent: -44 },
          {
            opacity: GHOST_OPACITY,
            scale: 1,
            yPercent: -50,
            duration: 1,
            ease: "none",
          },
          0,
        );
      }
      if (kicker) {
        tl.fromTo(
          kicker,
          { autoAlpha: 0, y: 22 },
          { autoAlpha: 1, y: 0, duration: 0.36, ease: "power2.out" },
          0.03,
        );
      }
      if (title) {
        tl.fromTo(
          title,
          { autoAlpha: 0, y: 44 },
          { autoAlpha: 1, y: 0, duration: 0.5, ease: "power2.out" },
          0.16,
        );
      }
      if (ornament) {
        tl.fromTo(
          ornament,
          { autoAlpha: 0, scaleX: 0.55 },
          { autoAlpha: 1, scaleX: 1, duration: 0.36, ease: "power2.out" },
          0.34,
        );
      }
      if (lede) {
        tl.fromTo(
          lede,
          { autoAlpha: 0, y: 28 },
          { autoAlpha: 1, y: 0, duration: 0.44, ease: "power2.out" },
          0.44,
        );
      }
    });

    /* ----- Bloques de la carta ----- */
    $$(".beat").forEach((beat) => {
      const inner = $(".beat__inner", beat);
      if (!inner) return;
      const parts = Array.from(inner.children);

      const tl = gsap.timeline({
        scrollTrigger: cfg(beat, "top 74%", "top 30%", 0.55),
      });
      tl.fromTo(
        parts,
        { autoAlpha: 0, y: 36 },
        {
          autoAlpha: 1,
          y: 0,
          duration: reduced ? 0.5 : 0.56,
          stagger: reduced ? 0.07 : 0.1,
          ease: "power2.out",
        },
      );

      // Desvanecimiento suave al salir por arriba (solo con movimiento normal)
      if (!reduced) {
        gsap.fromTo(
          inner,
          { autoAlpha: 1, y: 0 },
          {
            autoAlpha: 0,
            y: -32,
            ease: "none",
            immediateRender: false,
            scrollTrigger: {
              trigger: beat,
              // El panel centrado queda a media sección del borde inferior: se despide en el cuarto superior
              start: "bottom 72%",
              end: "bottom 52%",
              scrub: 0.35,
            },
          },
        );
      }
    });

    /* ----- Fuego: se atenúa en el capítulo I y se apaga al entrar en el II ----- */
    gsap.fromTo(
      ".fire__burn",
      { autoAlpha: 1, scaleY: 1 },
      {
        autoAlpha: 0.55,
        scaleY: 0.86,
        ease: "none",
        duration: 1,
        transformOrigin: "50% 100%",
        scrollTrigger: cfg(els.caida, "top 75%", "bottom 55%", 0.6),
      },
    );

    gsap.fromTo(
      els.fire,
      { autoAlpha: 1, yPercent: 0 },
      {
        autoAlpha: 0,
        yPercent: 3,
        ease: "none",
        duration: 1,
        immediateRender: false,
        scrollTrigger: cfg(els.calma, "top 90%", "top 24%", 0.5),
      },
    );

    /* ----- Giro de la bruja ligado al scroll -----
       Una vuelta completa (y algo más) a lo largo de la carta, en sentido negativo.
       Es una animación controlada por el usuario (scrub), por eso se mantiene activa
       incluso con prefers-reduced-motion: no avanza sola, solo acompaña el scroll. */
    if (els.witch) {
      gsap.fromTo(
        els.witch,
        { rotationZ: 0 },
        {
          rotationZ: -440,
          ease: "none",
          scrollTrigger: {
            trigger: els.experience,
            start: "top top",
            end: "bottom bottom",
            scrub: reduced ? true : 0.25,
            invalidateOnRefresh: true,
          },
        },
      );
    }

    /* ----- Silueta de la bruja ----- */
    gsap.fromTo(
      ".sigil__inner",
      { opacity: 1, scale: 1, yPercent: 0, rotation: 0 },
      {
        opacity: 0.96,
        scale: 0.94,
        yPercent: -6,
        rotation: 2,
        ease: "none",
        duration: 1,
        immediateRender: false,
        transformOrigin: "50% 50%",
        scrollTrigger: cfg(els.caida, "top 75%", "bottom 50%", 0.6),
      },
    );

    /* ----- Purificación de la bruja al cerrar el capítulo I -----
       La luz nace en el corazón de la silueta, la recubre de rosa y violeta,
       expande ondas y un resplandor, y por último la disuelve hacia el descenso.
       Se controla con scrub (también en movimiento reducido: solo avanza con el scroll). */
    if (els.pure) {
      const purifyTl = gsap.timeline({
        scrollTrigger: {
          trigger: els.calma,
          start: "top 96%",
          end: "top 26%",
          scrub: reduced ? true : 0.5,
          invalidateOnRefresh: true,
        },
      });

      purifyTl.fromTo(
        els.pure,
        { clipPath: "circle(0% at 50% 52%)" },
        {
          clipPath: "circle(46% at 50% 52%)",
          duration: 0.52,
          ease: "power1.inOut",
        },
        0,
      );

      if (els.bloom) {
        purifyTl.fromTo(
          els.bloom,
          { opacity: 0, scale: 0.22 },
          { opacity: 0.92, scale: 1.3, duration: 0.4, ease: "power2.out" },
          0.12,
        );
        purifyTl.to(
          els.bloom,
          { opacity: 0, scale: 2.75, duration: 0.42, ease: "power1.in" },
          0.58,
        );
      }

      els.rings.forEach((ring, i) => {
        const at = 0.22 + i * 0.17;
        purifyTl
          .fromTo(
            ring,
            { opacity: 0, scale: 0.2 },
            { opacity: 0.9, scale: 1.12, duration: 0.2, ease: "power1.out" },
            at,
          )
          .to(
            ring,
            { opacity: 0, scale: 2.45, duration: 0.36, ease: "power2.out" },
            at + 0.2,
          );
      });

      purifyTl.to(
        els.sigil,
        { autoAlpha: 0, yPercent: 10, duration: 0.34, ease: "power1.in" },
        0.66,
      );
    } else {
      gsap.to(els.sigil, {
        autoAlpha: 0,
        yPercent: 8,
        ease: "none",
        duration: 1,
        scrollTrigger: cfg(els.calma, "top 88%", "top 28%", 0.5),
      });
    }

    /* ----- Gema del alma: el líquido baja por la piedra en La calma -----
       La gema entra al 10% de opacidad y gana presencia mientras el rosado
       desplaza la sombra desde la punta hasta la base. */
    if (els.calmaGem && els.calmaGemLiquid) {
      renderCalmaGem(false);
      ScrollTrigger.create({
        trigger: els.calma,
        start: "top 88%",
        end: () => {
          const vh = window.innerHeight || 1;
          const scrollY = window.scrollY || window.pageYOffset || 0;
          const targetTop = els.calmaGemFadeTarget
            ? els.calmaGemFadeTarget.getBoundingClientRect().top + scrollY
            : els.esperanza.getBoundingClientRect().top + scrollY;
          const hopeTop = els.esperanza.getBoundingClientRect().top + scrollY;
          return Math.max(targetTop + vh * 0.8, hopeTop - vh * 0.15);
        },
        scrub: true,
        invalidateOnRefresh: true,
        onEnter: () => renderCalmaGem(true),
        onEnterBack: () => renderCalmaGem(true),
        onUpdate: () => renderCalmaGem(true),
        onLeave: () => renderCalmaGem(false),
        onLeaveBack: () => renderCalmaGem(false),
        onRefresh: (self) => renderCalmaGem(self.isActive),
      });
    }

    /* ----- Crepúsculo ----- */
    gsap.fromTo(
      ".bg--dusk",
      { autoAlpha: 0 },
      {
        autoAlpha: 1,
        ease: "none",
        duration: 1,
        immediateRender: false,
        scrollTrigger: cfg(els.calma, "top 90%", "top 24%", 0.6),
      },
    );

    gsap.fromTo(
      ".dusk-warm",
      { opacity: 0 },
      {
        opacity: 1,
        ease: "none",
        duration: 1,
        immediateRender: false,
        scrollTrigger: cfg(els.calma, "top 28%", "bottom 58%", 0.6),
      },
    );

    /* ----- Amanecer ----- */
    gsap.fromTo(
      ".bg--dawn",
      { autoAlpha: 0 },
      {
        autoAlpha: 1,
        ease: "none",
        duration: 1,
        immediateRender: false,
        scrollTrigger: cfg(els.esperanza, "top 92%", "top 46%", 0.7),
      },
    );

    ScrollTrigger.create({
      trigger: els.esperanza,
      // A media transición del amanecer (~50 % de la capa clara) la interfaz cambia a tinta oscura
      start: "top 69%",
      end: "bottom top",
      onToggle: (self) => body.classList.toggle("is-dawn", self.isActive),
    });

    /* ----- Finale: aparición de la gema ----- */
    if (els.finale && els.gem) {
      const gemTl = gsap.timeline({
        scrollTrigger: cfg(els.finale, "top 82%", "top 32%", 0.7),
      });

      gemTl
        .fromTo(
          els.gem,
          { autoAlpha: 0, scale: 0.72, yPercent: 8 },
          {
            autoAlpha: 1,
            scale: 1,
            yPercent: 0,
            duration: 0.62,
            ease: "power2.out",
          },
          0,
        )
        .fromTo(
          ".gem-rays",
          { autoAlpha: 0, scale: 0.8, rotation: -16 },
          {
            autoAlpha: 1,
            scale: 1,
            rotation: 0,
            duration: 0.7,
            ease: "power2.out",
            svgOrigin: "300 300",
          },
          0.06,
        )
        .fromTo(
          ".gem-finial",
          { autoAlpha: 0 },
          { autoAlpha: 1, duration: 0.3, ease: "none" },
          0.3,
        )
        .fromTo(
          ".gem-cradle",
          { autoAlpha: 0, y: 12 },
          { autoAlpha: 1, y: 0, duration: 0.34, ease: "power2.out" },
          0.34,
        )
        .fromTo(
          ".gem-orbit",
          { autoAlpha: 0 },
          { autoAlpha: 1, duration: 0.4, ease: "power1.out", stagger: 0.08 },
          0.34,
        );

      /* Texto de cierre */
      const copyBits = [
        ".finale__kicker",
        ".finale__title",
        ".finale__lead",
        ".finale__text",
        ".finale__last",
        ".signature",
        ".back-to-top",
      ]
        .flatMap((sel) => $$(sel, els.finale))
        .filter(Boolean);

      if (copyBits.length) {
        const copyTl = gsap.timeline({
          scrollTrigger: cfg(els.finale, "top 62%", "top 6%", 0.5),
        });
        copyTl.fromTo(
          copyBits,
          { autoAlpha: 0, y: 24 },
          {
            autoAlpha: 1,
            y: 0,
            duration: 0.42,
            stagger: 0.07,
            ease: "power2.out",
          },
        );
      }

      /* Animaciones ambientales de la gema (solo con movimiento normal) */
      if (!reduced) {
        gsap.to(".gem__svg", {
          y: -7,
          duration: 4.8,
          ease: "sine.inOut",
          repeat: -1,
          yoyo: true,
        });

        gsap.to(".gem-halo--outer", {
          scale: 1.06,
          duration: 4.4,
          ease: "sine.inOut",
          repeat: -1,
          yoyo: true,
          svgOrigin: "300 300",
        });
        gsap.to(".gem-halo--inner", {
          scale: 1.1,
          opacity: 0.75,
          duration: 3.2,
          ease: "sine.inOut",
          repeat: -1,
          yoyo: true,
          svgOrigin: "300 300",
        });

        gsap.to(".gem-orbit--a .gem-orbit__spin", {
          rotation: 360,
          duration: 36,
          ease: "none",
          repeat: -1,
          svgOrigin: "300 300",
        });
        gsap.to(".gem-orbit--b .gem-orbit__spin", {
          rotation: -360,
          duration: 48,
          ease: "none",
          repeat: -1,
          svgOrigin: "300 300",
        });
        gsap.to(".gem-rays__spin", {
          rotation: 360,
          duration: 110,
          ease: "none",
          repeat: -1,
          svgOrigin: "300 300",
        });
        gsap.to(".gem-core", {
          opacity: 0.62,
          scale: 1.09,
          duration: 2.9,
          ease: "sine.inOut",
          repeat: -1,
          yoyo: true,
          svgOrigin: "300 300",
        });

        gsap.fromTo(
          ".gem-shine",
          { x: -130 },
          {
            x: 640,
            duration: 1.8,
            ease: "power2.inOut",
            repeat: -1,
            repeatDelay: 4.4,
          },
        );

        $$(".gem-spark").forEach((spark, i) => {
          gsap.fromTo(
            spark,
            { opacity: 0.25 },
            {
              opacity: 1,
              duration: 1.3 + (i % 3) * 0.45,
              ease: "sine.inOut",
              repeat: -1,
              yoyo: true,
              delay: i * 0.21,
            },
          );
        });

        $$(".gem-dot").forEach((dot, i) => {
          gsap.to(dot, {
            opacity: 0.25,
            duration: 1.8 + (i % 4) * 0.35,
            ease: "sine.inOut",
            repeat: -1,
            yoyo: true,
            delay: i * 0.17,
          });
        });
      }
    }

    return true;
  }

  /* ============================================================
     C. RESPALDO SIN GSAP (CDN bloqueado)
     ============================================================ */

  function initFallback() {
    body.classList.add("is-fallback");

    let ticking = false;

    const update = () => {
      ticking = false;
      const vh = window.innerHeight || 1;
      const s = window.scrollY || window.pageYOffset || 0;
      const max = Math.max(1, html.scrollHeight - vh);

      els.progressBar.style.transform = `scaleX(${clamp(s / max, 0, 1)})`;

      const calmaTop = els.calma.getBoundingClientRect().top;
      const esperanzaTop = els.esperanza.getBoundingClientRect().top;

      // Estado equivalente al ScrollTrigger: el respaldo también sigue el texto final.
      if (els.calmaGem && els.calmaGemLiquid) {
        const startY = els.calma.getBoundingClientRect().top + s - vh * 0.88;
        const targetTop = els.calmaGemFadeTarget
          ? els.calmaGemFadeTarget.getBoundingClientRect().top + s
          : els.esperanza.getBoundingClientRect().top + s;
        const hopeTop = els.esperanza.getBoundingClientRect().top + s;
        const endY = Math.max(targetTop + vh * 0.8, hopeTop - vh * 0.15);
        const active = s >= startY && s <= endY;
        renderCalmaGem(active);
      }

      body.classList.toggle("is-dusk", calmaTop <= vh * 0.56);
      // La capa clara empieza a fundirse antes; la interfaz cambia cuando ya hay luz suficiente.
      body.classList.toggle("is-dawn-bg", esperanzaTop <= vh * 0.94);
      body.classList.toggle("is-dawn", esperanzaTop <= vh * 0.62);

      let idx = 0;
      if (esperanzaTop <= vh * 0.52) idx = 2;
      else if (calmaTop <= vh * 0.52) idx = 1;
      setChapter(idx, true);
      syncChapterMusic();
    };

    const request = () => {
      if (!ticking) {
        ticking = true;
        window.requestAnimationFrame(update);
      }
    };

    update();
    window.addEventListener("scroll", request, { passive: true });
    window.addEventListener("resize", request, { passive: true });
  }

  /* ============================================================
     D. ARRANQUE
     ============================================================ */

  let booted = false;

  function main() {
    if (booted) return;
    booted = true;

    initVolumeControl();
    initReadability();
    initCurtain();

    const gsapReady = initAnimations();
    if (!gsapReady) initFallback();

    initLinks();
    initParticles();

    // Las fuentes pueden cambiar la altura de los bloques: recalcular todo al estar listas.
    const refreshAll = () => {
      measureAnchors();
      if (gsapReady) window.ScrollTrigger.refresh();
      if (reduced) staticUpdate();
    };

    if (doc.fonts && doc.fonts.ready) {
      doc.fonts.ready.then(refreshAll).catch(() => {});
    }
    window.addEventListener("load", refreshAll, { once: true });
  }

  if (doc.readyState === "loading") {
    doc.addEventListener("DOMContentLoaded", main, { once: true });
  } else {
    main();
  }
})();
