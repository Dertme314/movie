/* Chromium's device emulation draws out-of-process (cross-origin) iframes
   with a viewport scaled by emulatedDPR / hostDPR, so YouTube trailers and
   provider players render at 1/DPR size. A sandboxed srcdoc iframe is
   site-isolated too, so a hidden probe detects the quirk without any network
   request. When detected, the real iframe is enlarged so the embedded
   document lays out at the intended CSS size. Under mobile-style emulation
   the enlarged paint is also culled by the parent layout viewport, so while
   a trailer or player is open a hidden absolute spacer widens the layout
   viewport and the overlay itself is pinned to the visual viewport. */
const crossOriginFrameState = {
  scale: 1,
  probe: null,
  pending: 0,
  theatreViewport: null,
  resettingViewport: false,
  syncTimer: 0,
};
const CROSS_ORIGIN_PROBE_SIZE = 300;
const CROSS_ORIGIN_LAYOUT_EXPANDER_ID = "cross-origin-viewport-expander";
const CROSS_ORIGIN_LAYOUT_BUFFER = 1.08;
const CROSS_ORIGIN_THEATRE_PROPS = [
  "--co-viewport-width",
  "--co-viewport-height",
  "--co-frame-width",
  "--co-frame-height",
];

function crossOriginFrameScale() {
  const scale = crossOriginFrameState.scale;
  return scale > 0 && scale < 0.97 ? scale : 1;
}

function applyCrossOriginFrameFix(iframe) {
  if (!iframe) return;
  const scale = crossOriginFrameScale();
  if (scale >= 1) {
    iframe.style.removeProperty("width");
    iframe.style.removeProperty("height");
    return;
  }
  const percent = (100 / scale).toFixed(4) + "%";
  iframe.style.width = percent;
  iframe.style.height = percent;
}

function refreshCrossOriginFrameFixes() {
  document
    .querySelectorAll("#trailer-frame iframe, #player-frame iframe")
    .forEach(applyCrossOriginFrameFix);
  syncCrossOriginTheatre();
}

function setCrossOriginViewportProbeWidth(width) {
  if (!Number.isFinite(width) || width <= 0) return;
  const measured = width / CROSS_ORIGIN_PROBE_SIZE;
  const dpr = Number(window.devicePixelRatio) || 1;
  let next = 1;
  if (measured < 0.97) {
    // The quirk scales iframe viewports by exactly 1 / devicePixelRatio;
    // falling back to the measured ratio keeps the fix safe if that changes.
    next = dpr > 1.02 ? 1 / dpr : Math.max(0.1, measured);
  }
  if (Math.abs(next - crossOriginFrameState.scale) < 0.0005) return;
  crossOriginFrameState.scale = next;
  refreshCrossOriginFrameFixes();
}

function pingCrossOriginViewportProbe() {
  const probe = crossOriginFrameState.probe;
  if (!probe || !probe.contentWindow) return;
  try {
    probe.contentWindow.postMessage({ vkCrossOriginViewportPing: true }, "*");
  } catch {}
}

function initCrossOriginViewportProbe() {
  if (crossOriginFrameState.probe || !document.body) return;
  const probe = document.createElement("iframe");
  probe.id = "cross-origin-viewport-probe";
  probe.tabIndex = -1;
  probe.setAttribute("aria-hidden", "true");
  probe.setAttribute("sandbox", "allow-scripts");
  probe.style.cssText =
    "position:fixed;left:-9999px;top:0;width:300px;height:150px;border:0;visibility:hidden;pointer-events:none;";
  probe.srcdoc =
    '<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><body><script>' +
    "(function(){" +
    "function send(){parent.postMessage({vkCrossOriginViewport:true,width:innerWidth},'*');}" +
    "addEventListener('message',function(e){if(e.data&&e.data.vkCrossOriginViewportPing)send();});" +
    "addEventListener('resize',send);" +
    "send();setTimeout(send,120);" +
    "})();" +
    "<\/script>";
  crossOriginFrameState.probe = probe;
  window.addEventListener("message", (event) => {
    if (event.source !== probe.contentWindow) return;
    const data = event.data;
    if (!data || data.vkCrossOriginViewport !== true) return;
    setCrossOriginViewportProbeWidth(Number(data.width));
  });
  window.addEventListener(
    "resize",
    () => {
      pingCrossOriginViewportProbe();
      syncCrossOriginTheatre();
    },
    { passive: true },
  );
  if (window.visualViewport) {
    window.visualViewport.addEventListener("resize", syncCrossOriginTheatre, {
      passive: true,
    });
  }
  document.body.appendChild(probe);
}

function activeCrossOriginTheatreOverlay() {
  const trailer = document.getElementById("trailer-overlay");
  if (trailer && trailer.classList.contains("active")) return trailer;
  const player = document.getElementById("player-overlay");
  if (player && player.classList.contains("active")) return player;
  return null;
}

function clearCrossOriginTheatreOverlay(overlay) {
  if (!overlay) return;
  overlay.classList.remove("cross-origin-theatre");
  CROSS_ORIGIN_THEATRE_PROPS.forEach((prop) => {
    overlay.style.removeProperty(prop);
  });
}

function removeCrossOriginLayoutExpander() {
  const expander = document.getElementById(CROSS_ORIGIN_LAYOUT_EXPANDER_ID);
  if (expander) expander.remove();
}

function resetCrossOriginVisualViewport() {
  // Changing device metrics while the layout expander is active can leave
  // the emulated visual viewport zoomed to the previous orientation. Briefly
  // tightening then restoring the viewport meta forces it back to scale 1.
  const meta = document.querySelector('meta[name="viewport"]');
  if (!meta) return;
  const content = meta.getAttribute("content");
  meta.setAttribute(
    "content",
    "width=device-width, initial-scale=1, maximum-scale=1",
  );
  void document.documentElement.offsetWidth;
  meta.setAttribute("content", content);
}

function scheduleCrossOriginTheatreSync() {
  if (crossOriginFrameState.syncTimer) {
    clearTimeout(crossOriginFrameState.syncTimer);
  }
  crossOriginFrameState.syncTimer = setTimeout(() => {
    crossOriginFrameState.syncTimer = 0;
    crossOriginFrameState.resettingViewport = false;
    syncCrossOriginTheatre();
  }, 80);
}

function syncCrossOriginTheatre() {
  if (crossOriginFrameState.resettingViewport) return;
  const target =
    crossOriginFrameScale() < 1 ? activeCrossOriginTheatreOverlay() : null;
  document.querySelectorAll(".cross-origin-theatre").forEach((overlay) => {
    if (overlay !== target) clearCrossOriginTheatreOverlay(overlay);
  });
  if (!target || !document.body) {
    removeCrossOriginLayoutExpander();
    crossOriginFrameState.theatreViewport = null;
    return;
  }

  const viewport = window.visualViewport;
  const vw = viewport ? viewport.width : window.innerWidth;
  const vh = viewport ? viewport.height : window.innerHeight;
  if (!(vw > 0) || !(vh > 0)) return;

  let expander = document.getElementById(CROSS_ORIGIN_LAYOUT_EXPANDER_ID);
  const lastViewport = crossOriginFrameState.theatreViewport;
  if (
    expander &&
    lastViewport &&
    (Math.abs(lastViewport.width - vw) > 0.5 ||
      Math.abs(lastViewport.height - vh) > 0.5)
  ) {
    // The screen changed while the expander was active. Drop it, let the
    // emulated viewport settle back to scale 1, then rebuild for the new size.
    expander.remove();
    crossOriginFrameState.theatreViewport = null;
    crossOriginFrameState.resettingViewport = true;
    resetCrossOriginVisualViewport();
    scheduleCrossOriginTheatreSync();
    return;
  }

  // The compositor culls the enlarged out-of-process frame against the
  // layout viewport; widening it past the painted width removes the crop.
  const dpr = Number(window.devicePixelRatio) || 1;
  const layoutWidth = Math.max(
    1,
    Math.ceil(vw * dpr * CROSS_ORIGIN_LAYOUT_BUFFER),
  );
  if (!expander) {
    const previousInnerWidth = window.innerWidth;
    expander = document.createElement("div");
    expander.id = CROSS_ORIGIN_LAYOUT_EXPANDER_ID;
    expander.setAttribute("aria-hidden", "true");
    expander.style.cssText =
      "position:absolute;left:0;top:0;height:1px;opacity:0;pointer-events:none;z-index:-2147483647;";
    expander.style.width = layoutWidth + "px";
    document.body.appendChild(expander);
    void document.documentElement.offsetWidth;
    if (window.innerWidth <= previousInnerWidth + 1) {
      // Layout viewport expansion only applies to mobile-style emulation.
      expander.remove();
      crossOriginFrameState.theatreViewport = null;
      clearCrossOriginTheatreOverlay(target);
      return;
    }
  } else {
    const width = layoutWidth + "px";
    if (expander.style.width !== width) {
      expander.style.width = width;
      void document.documentElement.offsetWidth;
    }
    if (window.innerWidth <= vw + 1) {
      removeCrossOriginLayoutExpander();
      crossOriginFrameState.theatreViewport = null;
      clearCrossOriginTheatreOverlay(target);
      return;
    }
  }

  crossOriginFrameState.theatreViewport = { width: vw, height: vh };
  const frameWidth = Math.min(vw, (vh * 16) / 9);
  const frameHeight = (frameWidth * 9) / 16;
  target.classList.add("cross-origin-theatre");
  target.style.setProperty("--co-viewport-width", vw + "px");
  target.style.setProperty("--co-viewport-height", vh + "px");
  target.style.setProperty("--co-frame-width", frameWidth + "px");
  target.style.setProperty("--co-frame-height", frameHeight + "px");
}

function ensureCrossOriginViewportProbe() {
  initCrossOriginViewportProbe();
  pingCrossOriginViewportProbe();
}


function setResultControls(type = "all", sort = "rating") {
  if (!["all", "movie", "tv"].includes(type)) type = "all";
  if (!["rating", "newest", "popular"].includes(sort)) sort = "rating";
  searchState.type = type;
  searchState.sort = sort;
  const sortSelect = document.getElementById("result-sort");
  if (sortSelect) sortSelect.value = sort;
  document.querySelectorAll("#result-type button").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.type === type);
  });
}


function resetResultControls() {
  setResultControls();
}


function filterRouteHash() {
  const filter = searchState.filter;
  if (!filter) return "";
  const name =
    filter.name ||
    (typeof GENRE_MAP !== "undefined" ? GENRE_MAP[filter.id] : "") ||
    "Browse";
  const path = `#filter/${encodeURIComponent(filter.id)}/${encodeURIComponent(name)}`;
  const params = new URLSearchParams();
  if (searchState.type !== "all") params.set("type", searchState.type);
  if (searchState.sort !== "rating") params.set("sort", searchState.sort);
  const query = params.toString();
  return path + (query ? `?${query}` : "");
}


function currentPageHash() {
  if (appState.page === "filter") {
    const hash = filterRouteHash();
    if (hash) return hash;
  }
  return "#" + appState.page;
}


function syncFilterUrl(mode = "replace") {
  if (appState.page !== "filter" || !searchState.filter) return;
  const hash = filterRouteHash();
  if (!hash || window.location.hash === hash) return;
  const url = window.location.pathname + window.location.search + hash;
  if (mode === "push") history.pushState(null, "", url);
  else history.replaceState(null, "", url);
}


function resetSearchState() {
  clearTimeout(searchState.suggestTimer);
  searchState.suggestTimer = null;
  searchState.filter = null;
  searchState.query = "";
  searchState.page = 1;
  searchState.filterPaging = 1;
  searchState.items = [];
  resetResultControls();
  searchState.fetchingMore = false;
  searchState.hasMore = true;
  searchState.requestId++;

  const sentinel = document.getElementById("infinite-scroll-sentinel");
  if (sentinel) sentinel.style.display = "";
  const loader = document.getElementById("search-loading");
  if (loader) loader.classList.remove("active");
}


const PLAYER_HEALTH_TIMEOUT_MS = 8000;
// VidSrc never posts PLAYER_EVENT; its only liveness proof is a matching
// MEDIA_DATA progress update (sent every ~5s once a video is actually
// playing). Give it a little longer to emit the first one before falling back.
const PLAYER_SILENT_HEALTH_TIMEOUT_MS = 12000;
const PLAYER_FAILED_PILL_MS = 12000;


function clearPlayerResumeTimers() {
  if (!Array.isArray(playerState.resumeTimers)) {
    playerState.resumeTimers = [];
    return;
  }
  playerState.resumeTimers.forEach((timer) => clearTimeout(timer));
  playerState.resumeTimers = [];
}


function scheduleVidSrcProgressPreload(iframe, payload, token) {
  if (!iframe || !iframe.contentWindow) return;
  const post = () => {
    if (token !== playerState.attemptToken) return;
    if (!iframe.isConnected) return;
    try {
      iframe.contentWindow.postMessage({ type: "MEDIA_DATA", data: payload }, "*");
    } catch (_) {}
  };
  const enqueue = (delay) => {
    const timer = setTimeout(() => {
      playerState.resumeTimers = playerState.resumeTimers.filter(
        (pending) => pending !== timer,
      );
      post();
    }, delay);
    playerState.resumeTimers.push(timer);
  };
  // The listener subscribes during VidSrc's module boot, so send a short
  // burst plus retries on iframe load to cover slow connections. Once the
  // first real MEDIA_DATA confirms playback, so pending retries are cleared.
  post();
  [120, 320, 700, 1200, 1900, 2800].forEach(enqueue);
  iframe.addEventListener("load", () => {
    post();
    enqueue(120);
    enqueue(400);
  });
}


function buildPlayerIframeHtml(url, provider) {
  // No sandbox: providers detect it and refuse to play. Top-level redirects are
  // guarded by the beforeunload prompt in script.js while the player is open.
  const allow =
    (provider && provider.allow) ||
    "encrypted-media; autoplay *; fullscreen *; picture-in-picture";
  return `<iframe src="${escapeHtml(url)}" allow="${escapeHtml(allow)}" allowfullscreen></iframe>`;
}


function currentPlayerSource() {
  const source = playerState.source;
  if (!PROVIDERS[source]) return DEFAULT_PLAYER_SOURCE;
  // Ani.pm is anime-only. Regular titles always use a standard provider.
  if (PROVIDERS[source].animeOnly) {
    return playerState.current && isAnimeItem(playerState.current)
      ? source
      : DEFAULT_PLAYER_SOURCE;
  }
  return source;
}


function providerIdsFor(item) {
  const anime = isAnimeItem(item);
  const ids = Object.keys(PROVIDERS).filter(
    (id) => !PROVIDERS[id].animeOnly || anime,
  );
  const rank = (id) => {
    const index = PLAYER_FALLBACK_ORDER.indexOf(id);
    return index === -1 ? PLAYER_FALLBACK_ORDER.length : index;
  };
  ids.sort((a, b) => rank(a) - rank(b));
  // Anime opens in Ani.pm, so show it first in the menu and cycle order.
  if (anime && ids.includes("anipm")) {
    ids.splice(ids.indexOf("anipm"), 1);
    ids.unshift("anipm");
  }
  return ids;
}


function closePlayerSourceMenu() {
  const picker = document.getElementById("player-source-picker");
  if (!picker || !picker.classList.contains("open")) return false;
  picker.classList.remove("open");
  const btn = document.getElementById("player-source-btn");
  if (btn) btn.setAttribute("aria-expanded", "false");
  return true;
}


function renderPlayerSourceMenu() {
  const menu = document.getElementById("player-source-menu");
  if (!menu) return;
  const current = currentPlayerSource();
  menu.innerHTML = providerIdsFor(playerState.current)
    .map((id) => {
      const provider = PROVIDERS[id];
      const active = id === current;
      const check = active
        ? `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"></polyline></svg>`
        : "";
      return `<button type="button" class="player-source-option${active ? " active" : ""}" role="menuitemradio" aria-checked="${active}" data-source="${escapeHtml(id)}">
        <span>${escapeHtml(provider.label)}</span>${check}
      </button>`;
    })
    .join("");
}


function syncPlayerSourceUI() {
  const label = providerLabel();
  const playerText = document.getElementById("player-source-text");
  if (playerText) playerText.textContent = `Player: ${label}`;
  const chipText = document.getElementById("player-chip-text");
  if (chipText) chipText.textContent = label;
  const chipBtn = document.getElementById("player-source-btn");
  if (chipBtn) {
    chipBtn.setAttribute(
      "aria-label",
      `Change streaming player (currently ${label})`,
    );
  }
  renderPlayerSourceMenu();
}


function clearPlayerHealthTimer() {
  if (playerState.healthTimer) {
    clearTimeout(playerState.healthTimer);
    playerState.healthTimer = null;
  }
}


function clearPlayerStatusTimer() {
  if (playerState.statusTimer) {
    clearTimeout(playerState.statusTimer);
    playerState.statusTimer = null;
  }
}


function setPlayerStatus(mode, text = "") {
  const pill = document.getElementById("player-status");
  const pillText = document.getElementById("player-status-text");
  const overlay = document.getElementById("player-overlay");
  if (!pill || !pillText) return;
  if (mode === "hidden") {
    pill.classList.remove("visible", "failed");
    if (overlay) overlay.classList.remove("player-status-active");
    return;
  }
  pillText.textContent = text;
  pill.classList.add("visible");
  pill.classList.toggle("failed", mode === "failed");
  if (overlay) overlay.classList.add("player-status-active");
}


function selectPlayerSource(sourceId, opts = {}) {
  if (!PROVIDERS[sourceId]) return;
  const provider = PROVIDERS[sourceId];
  const anime = Boolean(playerState.current && isAnimeItem(playerState.current));
  if (provider.animeOnly && !anime) return;
  const { explicit = false, reload = true, announce = false } = opts;
  playerState.source = sourceId;
  if (explicit) {
    // Anime keeps its own provider choice so picking Ani.pm never changes the
    // player used for regular movies and TV shows.
    if (anime) {
      safeStorageSet(ANIME_PLAYER_KEY, sourceId);
    } else {
      safeStorageSet("vk_player", sourceId);
      safeStorageSet("vk_player_explicit_v1", "1");
    }
  }
  syncPlayerSourceUI();
  if (announce) showToast(`Player set to ${providerLabel()}`);
  if (reload && playerState.current && playerState.isOpen) {
    playerState.triedSources = [];
    playerState.autoSwitched = false;
    startPlayerAttempt(sourceId, { fallback: false });
  }
}


function cyclePlayerSource(reloadIfPlaying = true) {
  const item = playerState.current && playerState.isOpen
    ? playerState.current
    : null;
  const ids = providerIdsFor(item);
  const current = currentPlayerSource();
  const next = ids[(ids.indexOf(current) + 1) % ids.length];
  selectPlayerSource(next, {
    explicit: true,
    reload: reloadIfPlaying && Boolean(playerState.current) && playerState.isOpen,
    announce: true,
  });
}


function skipProviderAttempt(sourceId) {
  if (!playerState.isOpen || !playerState.current) return;
  const from = PROVIDERS[sourceId] ? sourceId : playerState.source;
  if (from && !playerState.triedSources.includes(from)) {
    playerState.triedSources.push(from);
  }
  const queue = nextProviderOrder(from, playerState.triedSources, {
    isAnime: isAnimeItem(playerState.current),
  });
  if (queue.length) {
    startPlayerAttempt(queue[0], { fallback: true });
    return;
  }
  clearPlayerHealthTimer();
  playerState.status = "failed";
  setPlayerStatus("failed", "Still not starting?");
  if (playerState.statusTimer) clearTimeout(playerState.statusTimer);
  const token = playerState.attemptToken;
  playerState.statusTimer = setTimeout(() => {
    playerState.statusTimer = null;
    if (token !== playerState.attemptToken) return;
    if (!playerState.isOpen || playerState.status !== "failed") return;
    playerState.status = "idle";
    setPlayerStatus("hidden");
  }, PLAYER_FAILED_PILL_MS);
}


async function startPlayerAttempt(sourceId, opts = {}) {
  if (!playerState.isOpen || !playerState.current) return;
  const provider = PROVIDERS[sourceId];
  if (!provider) return;
  const { fallback = false } = opts;
  const item = playerState.current;
  const anime = isAnimeItem(item);
  if (provider.animeOnly && !anime) {
    skipProviderAttempt(sourceId);
    return;
  }
  const s = item.season || 1;
  const e = item.episode || 1;
  const resumeRecord = getResumeProgress(item.id, item.type, s, e);
  const resumeAt = resumeRecord ? Number(resumeRecord.currentTime) || 0 : 0;

  clearPlayerHealthTimer();
  clearPlayerStatusTimer();
  clearPlayerResumeTimers();
  const token = ++playerState.attemptToken;
  playerState.source = sourceId;
  playerState.lastEmbedSaveAt = 0;
  if (fallback) playerState.autoSwitched = true;
  syncPlayerSourceUI();

  // Ani.pm needs a TMDB -> AniList/MAL lookup before it has an embed URL.
  // Close, a second Play, or a provider switch bumps attemptToken and makes
  // this lookup stale, so it can never mount an old iframe.
  let anipmTarget = null;
  if (provider.anipm) {
    const frame = document.getElementById("player-frame");
    if (frame) frame.innerHTML = "";
    playerState.status = "starting";
    setPlayerStatus("starting", "Finding anime on Ani.pm…");
    try {
      anipmTarget = await resolveAnipmTarget(item, s, e);
    } catch (_) {
      anipmTarget = null;
    }
    if (token !== playerState.attemptToken) return;
    if (!playerState.isOpen || playerState.current !== item) return;
    if (!anipmTarget) {
      skipProviderAttempt(sourceId);
      return;
    }
  }

  // Keep the resolved mapping on the active item so auto-next can convert
  // Ani.pm episode numbers back to TMDB seasons and episodes.
  item.anipmTarget = provider.anipm ? anipmTarget : null;

  const url = provider.buildUrl({
    type: item.type,
    id: item.id,
    season: s,
    episode: e,
    progress: resumeAt,
    color: "e50914",
    anipmTarget,
    lang: anipmTarget ? anipmTarget.lang || "sub" : undefined,
  });
  if (!url) {
    skipProviderAttempt(sourceId);
    return;
  }

  const frame = document.getElementById("player-frame");
  if (!frame) return;
  playerState.ignoreMessages = true;
  item.expectedResume = resumeAt;
  item.userSeeked = false;
  frame.innerHTML = buildPlayerIframeHtml(url, provider);
  const iframe = frame.querySelector("iframe");
  if (iframe && provider.resumeViaMessage) {
    const payload = buildVidSrcProgressPayload({
      id: item.id,
      type: item.type,
      title: item.title || "",
      season: s,
      episode: e,
      currentTime: resumeAt,
      duration: resumeRecord ? resumeRecord.duration || 0 : 0,
    });
    scheduleVidSrcProgressPreload(iframe, payload, token);
  }
  ensureCrossOriginViewportProbe();
  applyCrossOriginFrameFix(iframe);
  syncCrossOriginTheatre();
  playerState.ignoreMessages = false;

  syncPlayerSourceUI();
  const text = `${fallback ? "Trying" : "Starting"} ${provider.label}…`;
  playerState.status = "starting";
  setPlayerStatus("starting", text);

  const healthDelay =
    provider.reportsPlayback === false
      ? PLAYER_SILENT_HEALTH_TIMEOUT_MS
      : PLAYER_HEALTH_TIMEOUT_MS;
  playerState.healthTimer = setTimeout(() => {
    playerState.healthTimer = null;
    if (token !== playerState.attemptToken) return;
    if (!playerState.isOpen || !playerState.current) return;
    if (playerState.status === "playing") return;
    handlePlayerHealthTimeout();
  }, healthDelay);
}


function handlePlayerHealthTimeout() {
  if (!playerState.isOpen || !playerState.current) return;
  skipProviderAttempt(playerState.source);
}


function notePlayerPlaybackSignal(origin) {
  if (!playerState.isOpen || !playerState.current) return;
  const providerId = currentPlayerSource();
  const provider = PROVIDERS[providerId];
  if (!provider) return;
  if (origin && !providerAcceptsOrigin(providerId, origin)) return;
  if (playerState.status === "playing") return;
  const switched = playerState.autoSwitched;
  playerState.status = "playing";
  playerState.autoSwitched = false;
  clearPlayerHealthTimer();
  clearPlayerStatusTimer();
  clearPlayerResumeTimers();
  playerState.attemptToken++;
  // Stick to the provider that actually started playback so future titles
  // open with it first. Only a manual pick sets the explicit-choice marker.
  // For anime, only a working Ani.pm confirms the anime preference: a fallback
  // for one title must not demote Ani.pm for every other anime, and an
  // explicit pick is already saved by selectPlayerSource().
  if (playerState.current && isAnimeItem(playerState.current)) {
    if (PROVIDERS[providerId] && PROVIDERS[providerId].anipm) {
      safeStorageSet(ANIME_PLAYER_KEY, providerId);
    }
  } else {
    safeStorageSet("vk_player", providerId);
  }
  setPlayerStatus("hidden");
  syncPlayerSourceUI();
  if (switched) showToast(`Switched to ${provider.label}`);
}


function notePlayerPlaybackError(origin) {
  if (!playerState.isOpen || !playerState.current) return;
  const providerId = currentPlayerSource();
  if (!PROVIDERS[providerId]) return;
  if (origin && !providerAcceptsOrigin(providerId, origin)) return;
  if (playerState.status === "failed") return;
  // The player mounted but reported it cannot play (e.g. no sources). Move to
  // the next provider immediately instead of waiting out the health timeout.
  clearPlayerHealthTimer();
  clearPlayerStatusTimer();
  handlePlayerHealthTimeout();
}


function retryPlayerPlayback() {
  if (!playerState.isOpen || !playerState.current) return;
  playerState.triedSources = [];
  playerState.autoSwitched = false;
  startPlayerAttempt(currentPlayerSource(), { fallback: false });
}


function initPlayerControls() {
  syncPlayerSourceUI();
  const retryBtn = document.getElementById("player-status-retry");
  if (retryBtn) {
    retryBtn.onclick = (e) => {
      e.stopPropagation();
      retryPlayerPlayback();
    };
  }
  const picker = document.getElementById("player-source-picker");
  const sourceBtn = document.getElementById("player-source-btn");
  const sourceMenu = document.getElementById("player-source-menu");
  if (picker && sourceBtn && sourceMenu) {
    sourceBtn.onclick = (e) => {
      e.stopPropagation();
      const open = !picker.classList.contains("open");
      picker.classList.toggle("open", open);
      sourceBtn.setAttribute("aria-expanded", String(open));
    };
    sourceMenu.onclick = (e) => {
      const option = e.target.closest(".player-source-option");
      if (!option) return;
      e.stopPropagation();
      const source = option.dataset.source;
      closePlayerSourceMenu();
      if (!PROVIDERS[source] || source === currentPlayerSource()) return;
      selectPlayerSource(source, {
        explicit: true,
        reload: true,
        announce: true,
      });
    };
    document.addEventListener("click", (e) => {
      if (!picker.classList.contains("open")) return;
      if (picker.contains(e.target)) return;
      closePlayerSourceMenu();
    });
  }
}


function countVisibleResults(items) {
  return (items || []).filter(
    (i) => searchState.type === "all" || i.type === searchState.type,
  ).length;
}


function setResultSentinel() {
  const sentinel = document.getElementById("infinite-scroll-sentinel");
  if (!sentinel) return;
  const sp = document.getElementById("search-page");
  const active = Boolean(sp && sp.classList.contains("active"));
  const show =
    active &&
    searchState.hasMore !== false &&
    countVisibleResults(searchState.items) > 0;
  sentinel.style.display = show ? "" : "none";
}


function maybeLoadNextPage() {
  if (searchState.fetchingMore || searchState.hasMore === false) return;
  const sp = document.getElementById("search-page");
  if (!sp || !sp.classList.contains("active")) return;
  const sentinel = document.getElementById("infinite-scroll-sentinel");
  if (!sentinel || sentinel.style.display === "none") return;
  if (sentinel.getBoundingClientRect().top <= window.innerHeight + 500) {
    loadNextPage();
  }
}


function scheduleInfiniteCheck() {
  if (typeof requestAnimationFrame === "function") {
    requestAnimationFrame(() => maybeLoadNextPage());
  }
}


async function loadNextPage() {
  const sp = document.getElementById("search-page");
  if (
    !sp ||
    !sp.classList.contains("active") ||
    searchState.fetchingMore ||
    searchState.hasMore === false
  )
    return;

  const requestId = searchState.requestId;
  const visibleBefore = countVisibleResults(searchState.items);
  searchState.fetchingMore = true;
  const loader = document.getElementById("search-loading");
  loader.classList.add("active");

  try {
    let results = [];
    let nextPage = 1;
    let totalPages = Infinity;

    if (searchState.filter) {
      nextPage = searchState.filterPaging + 1;
      const extra = { page: nextPage };
      if (searchState.filter.name === "Anime")
        extra.with_original_language = "ja";
      const targets = genreTargets(searchState.filter.id);
      const [m, t] = await Promise.all([
        targets.movieId
          ? tmdb("/discover/movie", {
              ...extra,
              with_genres: targets.movieId,
            })
          : Promise.resolve({ results: [], total_pages: 0 }),
        targets.tvId
          ? tmdb("/discover/tv", { ...extra, with_genres: targets.tvId })
          : Promise.resolve({ results: [], total_pages: 0 }),
      ]);
      if (requestId !== searchState.requestId) return;
      searchState.filterPaging = nextPage;
      totalPages = Math.max(m.total_pages || 0, t.total_pages || 0) || Infinity;
      results = [
        ...(m.results || []).map((r) => norm(r, "movie")),
        ...(t.results || []).map((r) => norm(r, "tv")),
      ].filter(Boolean);
    } else if (searchState.query) {
      nextPage = searchState.page + 1;
      // Page 1 uses /search/multi, so later pages must too. Mixing per-type
      // endpoints here would skip items from the first mixed page.
      const data = await tmdb("/search/multi", {
        query: searchState.query,
        page: nextPage,
      });
      if (requestId !== searchState.requestId) return;
      searchState.page = nextPage;
      totalPages = data.total_pages || 0;
      results = (data.results || []).map((r) => norm(r)).filter(Boolean);
    } else {
      return;
    }

    const items = results.filter((i) => i && i.poster);
    const seen = new Set(searchState.items.map((i) => `${i.type}_${i.id}`));
    const fresh = items.filter((i) => !seen.has(`${i.type}_${i.id}`));
    searchState.items = searchState.items.concat(fresh);

    let hasMore = results.length > 0 && nextPage < totalPages;
    // If a full page added nothing for the selected type, stop paging so a
    // movie-only genre under "Shows" doesn't fetch hundreds of useless pages.
    if (
      hasMore &&
      countVisibleResults(searchState.items) <= visibleBefore
    ) {
      hasMore = false;
    }
    searchState.hasMore = hasMore;
    appendResultCards(fresh);
  } catch (e) {
    console.error("Paging error", e);
  } finally {
    if (requestId === searchState.requestId) {
      searchState.fetchingMore = false;
      loader.classList.remove("active");
      if (searchState.hasMore !== false) scheduleInfiniteCheck();
    }
  }
}


async function fetchAllRows() {
  const BATCH_SIZE = 10;
  const allResults = [];
  for (let i = 0; i < ROWS.length; i += BATCH_SIZE) {
    const batch = ROWS.slice(i, i + BATCH_SIZE);
    const tasks = batch.map(async (cfg) => {
      let ep = cfg.endpoint;
      if (ep.includes("/discover/") && cfg.randomPage !== false) {
        const page = Math.floor(Math.random() * 3) + 1;
        ep += `&page=${page}`;
      }
      let data;
      if (cfg.id === "trending") {
        // One page of /trending/all/week is mostly one media type some days,
        // leaving the Movies or TV tab without a full top 10 (especially after
        // the hero title is removed). Keep loading pages until both types have
        // enough candidates for the ranked row's cap.
        data = await fetchTrendingCandidateData(ep, (cfg.limit || 10) + 1);
        appState.trending = data;
      } else {
        data = await tmdb(ep);
      }
      return {
        cfg,
        items: (data.results || [])
          .map((r) => norm(r, cfg.mediaType))
          .filter(Boolean),
      };
    });
    allResults.push(...(await Promise.allSettled(tasks)));
  }
  return allResults;
}

// Placeholders reserve the real layout up front, so the page never jumps
// when network responses arrive.

function skeletonCard() {
  return '<div class="card skeleton" aria-hidden="true"></div>';
}


function renderRowsSkeleton() {
  const main = document.getElementById("main-rows");
  if (!main) return;
  main.innerHTML = Array.from({ length: 4 }, () => `
    <section class="content-row skeleton-row" aria-hidden="true">
      <div class="row-head"><div class="skeleton skeleton-title"></div></div>
      <div class="slider-wrap"><div class="slider-track">
        ${Array.from({ length: 6 }, skeletonCard).join("")}
      </div></div>
    </section>`).join("");
}


function renderHeroSkeleton() {
  const hero = document.getElementById("hero");
  if (!hero) return;
  stopHeroTrailerPreview();
  hero.classList.add("is-loading");
  const title = document.getElementById("hero-title");
  const overview = document.getElementById("hero-overview");
  const meta = document.getElementById("hero-metadata");
  const typeText = document.getElementById("hero-type-text");
  if (title) title.classList.add("skeleton", "skeleton-hero-title");
  if (overview) overview.classList.add("skeleton", "skeleton-hero-text");
  if (meta) meta.innerHTML = '<span class="skeleton skeleton-hero-meta"></span>';
  if (typeText) typeText.textContent = "";
  ["hero-play-btn", "hero-info-btn", "hero-list-btn"].forEach((id) => {
    const btn = document.getElementById(id);
    if (btn) btn.disabled = true;
  });
  const dots = document.getElementById("hero-dots");
  if (dots) {
    dots.innerHTML = "";
    dots.classList.add("hidden");
  }
  stopHeroRotation();
  heroAnimateNext = false;
  const content = document.querySelector("#hero .hero-content");
  if (content) content.classList.remove("hero-swap");
}


function clearHeroSkeleton() {
  const hero = document.getElementById("hero");
  if (hero) hero.classList.remove("is-loading");
  ["hero-title", "hero-overview"].forEach((id) => {
    document.getElementById(id)?.classList.remove(
      "skeleton", "skeleton-hero-title", "skeleton-hero-text",
    );
  });
  ["hero-play-btn", "hero-info-btn", "hero-list-btn"].forEach((id) => {
    const btn = document.getElementById(id);
    if (btn) btn.disabled = false;
  });
}


function renderGridSkeleton(grid, count = 12) {
  if (!grid) return;
  grid.innerHTML = Array.from({ length: count }, skeletonCard).join("");
}


function renderSimilarSkeleton() {
  const sg = document.getElementById("similar-grid");
  if (!sg) return;
  sg.innerHTML = Array.from(
    { length: 6 },
    () => '<div class="sim-card skeleton" aria-hidden="true"></div>',
  ).join("");
}


function renderEpisodesSkeleton() {
  const list = document.getElementById("episodes-list");
  if (!list) return;
  list.innerHTML = Array.from(
    { length: 4 },
    () => '<div class="ep-card skeleton" aria-hidden="true"></div>',
  ).join("");
}


function errorMarkup(title, message, secondaryHtml = "", compact = false) {
  return `
    <div class="empty-state error-state${compact ? " compact" : ""}">
      <svg width="60" height="60" viewBox="0 0 24 24" fill="none" stroke-width="1">
        <circle cx="12" cy="12" r="10"></circle>
        <line x1="12" y1="8" x2="12" y2="12"></line>
        <line x1="12" y1="16" x2="12" y2="16"></line>
      </svg>
      <h3>${escapeHtml(title)}</h3>
      <p>${escapeHtml(message)}</p>
      <button type="button" class="btn-hero btn-white retry-btn">Try Again</button>
      ${secondaryHtml}
    </div>`;
}


function bindRetry(container, fn) {
  const btn = container?.querySelector?.(".retry-btn");
  if (btn && fn) btn.onclick = fn;
}


function renderAllRows(allResults) {
  const main = document.getElementById("main-rows");
  main.innerHTML = "";

  // Only Trending and Popular share a cross-row dedupe set. Other chart and
  // genre rows dedupe only within themselves, so Now Playing, Top Rated, and
  // Upcoming keep their full lists. Movie and TV ids share a numeric space, so
  // key by type AND id.
  const chartSeenIds = new Set();
  const sharedDedupeRows = new Set(["trending", "popular-m"]);
  allResults.forEach((r) => {
    if (r.status !== "fulfilled") return;
    const { cfg, items } = r.value;
    const seenIds = sharedDedupeRows.has(cfg.id) ? chartSeenIds : new Set();
    // A ranked row carries spare candidates so each tab can still fill its
    // cap. Only the ones that can ever be visible (limit + hero spare per
    // type) should hide matching titles from the next shared-dedupe row.
    const dedupeCap =
      sharedDedupeRows.has(cfg.id) && cfg.layout === "ranked" && cfg.limit
        ? cfg.limit + 1
        : Infinity;
    const dedupeCounts = new Map();
    const unique = items.filter((item) => {
      const key = `${item.type}_${item.id}`;
      if (seenIds.has(key)) return false;
      if (Number.isFinite(dedupeCap)) {
        const count = dedupeCounts.get(item.type) || 0;
        if (count >= dedupeCap) return true;
        dedupeCounts.set(item.type, count + 1);
      }
      seenIds.add(key);
      return true;
    });
    // Ranked rows keep the full candidate pool. Hidden cards (the hero
    // duplicate, the other tab's titles, or overflow past the cap) must not
    // shrink the visible list below cfg.limit; applyTabFilterToRow sets the cap.
    const limited =
      cfg.limit && cfg.layout !== "ranked" && unique.length > cfg.limit
        ? unique.slice(0, cfg.limit)
        : unique;
    if (!limited.length) return;
    const row = makeRow(cfg, limited);
    main.appendChild(row);
    setTimeout(() => {
      const track = row.querySelector(".slider-track");
      if (track) updateTrackEdges(track);
    }, 200);
  });
}


function updateTrackEdges(track) {
  const cards = Array.from(track.querySelectorAll(".card")).filter(
    (card) =>
      !card.classList.contains("tab-hidden") &&
      !card.classList.contains("hero-duplicate"),
  );
  const trackRect = track.getBoundingClientRect();

  // Read all geometry first, then mutate classes in a second pass so the
  // browser only recalculates layout once per row.
  const rects = cards.map((card) => card.getBoundingClientRect());

  let first = null;
  let last = null;
  cards.forEach((card, i) => {
    card.classList.remove("is-at-start", "is-at-end");
    const rect = rects[i];
    if (rect.right > trackRect.left + 20 && rect.left < trackRect.right - 20) {
      if (!first) first = card;
      last = card;
    }
  });

  if (first) first.classList.add("is-at-start");
  if (last) last.classList.add("is-at-end");

  const wrap = track.closest(".slider-wrap");
  if (wrap) {
    const maxScroll = Math.max(0, track.scrollWidth - track.clientWidth);
    // A few pixels of subpixel/scroll-snap drift still counts as fully at the
    // edge; otherwise the left arrow looks clickable but moves nothing.
    const atStart = track.scrollLeft <= 3;
    const atEnd = maxScroll <= 3 || track.scrollLeft >= maxScroll - 3;
    wrap.classList.toggle("is-at-start", atStart);
    wrap.classList.toggle("is-at-end", atEnd);
    const left = wrap.querySelector(".slide-arrow.l");
    const right = wrap.querySelector(".slide-arrow.r");
    if (left) left.disabled = atStart;
    if (right) right.disabled = atEnd;
  }
}


function scrollRow(track, direction) {
  if (!track) return;
  const maxScroll = Math.max(0, track.scrollWidth - track.clientWidth);
  if (maxScroll <= 3) return;
  const page = Math.max(240, track.clientWidth * 0.82);
  const current = track.scrollLeft;
  // When the remaining distance is less than one page, land exactly on the
  // edge so the arrow reliably reaches 0 / maxScroll instead of stopping short.
  const target =
    direction < 0
      ? current <= page + 1
        ? 0
        : Math.max(0, current - page)
      : current >= maxScroll - page - 1
        ? maxScroll
        : Math.min(maxScroll, current + page);
  const reduced = window.matchMedia?.(
    "(prefers-reduced-motion: reduce)",
  )?.matches;
  track.scrollTo({ left: target, behavior: reduced ? "auto" : "smooth" });
}

let trackResizeTimer;
window.addEventListener(
  "resize",
  () => {
    clearTimeout(trackResizeTimer);
    trackResizeTimer = setTimeout(() => {
      document.querySelectorAll(".slider-track").forEach(updateTrackEdges);
    }, 100);
  },
  { passive: true },
);


function rankedHeadingFor(baseTitle, count) {
  if (!baseTitle) return "";
  return baseTitle.replace(/\d+/, String(count));
}


function applyTabFilterToRow(row, page = appState.page) {
  if (!row || row.dataset.type !== "all") return;
  const expected = heroTypeForPage(page);
  const ranked = row.classList.contains("ranked-row");
  const pageChanged = row.dataset.filterPage !== page;
  row.dataset.filterPage = page;
  const limit = ranked
    ? Math.max(1, Number(row.dataset.rankLimit) || 10)
    : Infinity;
  let visible = 0;
  row.querySelectorAll(".card").forEach((card) => {
    const slot = card.closest(".rank-slot");
    const typeMatch =
      !expected ||
      !card.dataset.mediaType ||
      card.dataset.mediaType === expected;
    const heroDuplicate = card.classList.contains("hero-duplicate");
    const show = ranked
      ? typeMatch && !heroDuplicate && visible < limit
      : typeMatch;
    card.classList.toggle("tab-hidden", !show);
    if (slot) slot.classList.toggle("tab-hidden", !show);
    if (show && (ranked || !heroDuplicate)) visible++;
  });
  row.classList.toggle("hidden", Boolean(expected) && visible === 0);
  if (ranked) {
    const heading = row.querySelector(".row-head h2");
    if (heading) {
      heading.textContent = rankedHeadingFor(row.dataset.rankTitle, visible);
    }
  }
  syncRankedNumbers();
  const track = row.querySelector(".slider-track");
  if (track) {
    // A tab switch changes which slots are visible. Without this reset the
    // browser's scroll anchoring can keep an old TV slot in view and leave
    // the ranked row scrolled away from rank 1.
    if (ranked && pageChanged) track.scrollLeft = 0;
    updateTrackEdges(track);
  }
}


function syncRankedNumbers() {
  document.querySelectorAll(".ranked-row").forEach((row) => {
    let rank = 0;
    row.querySelectorAll(".rank-slot").forEach((slot) => {
      const card = slot.querySelector(".card");
      const hidden =
        slot.classList.contains("tab-hidden") ||
        slot.classList.contains("hero-duplicate") ||
        card?.classList.contains("tab-hidden") ||
        card?.classList.contains("hero-duplicate");
      if (hidden) return;
      rank++;
      slot.dataset.rank = String(rank);
      const number = slot.querySelector(".rank-number");
      if (number) number.textContent = String(rank);
    });
  });
}


function makeRow(cfg, items) {
  const ranked = cfg.layout === "ranked";
  const sec = document.createElement("section");
  sec.className = ranked ? "content-row ranked-row" : "content-row";
  sec.dataset.type = cfg.mediaType;
  sec.dataset.rowid = cfg.id;
  if (ranked) {
    sec.dataset.rankTitle = cfg.title;
    sec.dataset.rankLimit = String(cfg.limit || 10);
  }

  // Only /discover/ rows have a real full-list page behind "Explore All".
  const genreMatch = cfg.endpoint && cfg.endpoint.match(/with_genres=(\d+)/);
  const seeAllGenre = genreMatch ? genreMatch[1] : null;
  const seeAllName = cfg.id === "anime-tv" ? "Anime" : cfg.title;
  const seeAllHtml = seeAllGenre
    ? `<span class="see-all" role="button" tabindex="0" data-genre="${seeAllGenre}" data-genre-name="${escapeHtml(seeAllName)}" aria-label="Explore all ${escapeHtml(seeAllName)}">Explore All <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"></polyline></svg></span>`
    : "";
  sec.innerHTML = `
        <div class="row-head">
            <h2>${escapeHtml(cfg.title)}</h2>
            ${seeAllHtml}
        </div>
        <div class="slider-wrap">
            <button class="slide-arrow l" type="button" aria-label="Scroll left">
                <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
                    <polyline points="15 18 9 12 15 6"></polyline>
                </svg>
            </button>
            <div class="slider-track"></div>
            <button class="slide-arrow r" type="button" aria-label="Scroll right">
                <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
                    <polyline points="9 18 15 12 9 6"></polyline>
                </svg>
            </button>
        </div>`;
  const track = sec.querySelector(".slider-track");
  const wrap = sec.querySelector(".slider-wrap");
  const cardOptions = { canRemoveFromContinue: cfg.id === "continue" };
  items.forEach((item, idx) => {
    const card = makeCard(item, ranked ? null : cfg.badge, idx, cardOptions);
    if (ranked) {
      const slot = document.createElement("div");
      slot.className = "rank-slot";
      slot.dataset.rank = String(idx + 1);
      const number = document.createElement("span");
      number.className = "rank-number";
      number.setAttribute("aria-hidden", "true");
      number.textContent = String(idx + 1);
      slot.appendChild(number);
      slot.appendChild(card);
      track.appendChild(slot);
    } else {
      track.appendChild(card);
    }
  });
  applyTabFilterToRow(sec);
  const leftBtn = sec.querySelector(".slide-arrow.l");
  const rightBtn = sec.querySelector(".slide-arrow.r");
  leftBtn.onclick = () => scrollRow(track, -1);
  rightBtn.onclick = () => scrollRow(track, 1);

  const seeAll = sec.querySelector(".see-all");
  if (seeAll) {
    seeAll.onclick = () =>
      applyFilter(seeAll.dataset.genre, seeAll.dataset.genreName);
    makeInteractive(seeAll);
  }

  // Keep arrow state accurate immediately, not just after a debounce: scroll
  // snapping and late layout can otherwise leave the left arrow stuck or hidden.
  let edgeFrame = 0;
  const scheduleEdges = () => {
    if (edgeFrame) return;
    edgeFrame = requestAnimationFrame(() => {
      edgeFrame = 0;
      updateTrackEdges(track);
    });
  };
  track.addEventListener("scroll", scheduleEdges, { passive: true });
  track.addEventListener("scrollend", () => updateTrackEdges(track));
  wrap.addEventListener("pointerenter", () => updateTrackEdges(track));
  track.querySelectorAll("img").forEach((img) => {
    img.addEventListener("load", scheduleEdges, { once: true });
  });
  requestAnimationFrame(() => updateTrackEdges(track));
  setTimeout(() => updateTrackEdges(track), 250);

  return sec;
}


const CARD_ICONS = {
  plus:
    '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>',
  check:
    '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="20 6 9 17 4 12"/></svg>',
  remove:
    '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>',
};

// One entry per card keeps the item out of hundreds of per-node listeners.
// All card clicks/keys are handled by the two document listeners below.

const cardItems = new WeakMap();


function paintCardListButton(button, inList) {
  if (!button) return;
  button.innerHTML = inList ? CARD_ICONS.check : CARD_ICONS.plus;
  button.title = inList ? "Remove from List" : "Add to My List";
  button.setAttribute("aria-label", button.title);
  button.classList.toggle("in-list", inList);
}


// Every entry point that toggles My List paints the hero, detail modal and
// every visible card for that title together so no control goes stale.
function syncListButtonsForItem(item) {
  if (!item) return;
  const key = myListKey(item.id, item.type);
  const inList = isInMyList(item.id, item.type);
  document.querySelectorAll(".card").forEach((card) => {
    const data = cardItems.get(card);
    if (!data) return;
    if (myListKey(data.item.id, data.item.type) !== key) return;
    paintCardListButton(card.querySelector('[data-do="list"]'), inList);
  });
  if (
    appState.hero &&
    myListKey(appState.hero.id, appState.hero.type) === key
  )
    syncHeroListBtn(appState.hero);
  if (
    appState.detailItem &&
    myListKey(appState.detailItem.id, appState.detailItem.type) === key
  )
    syncListBtn(appState.detailItem);
}


function syncAllListButtons() {
  document.querySelectorAll(".card").forEach((card) => {
    const data = cardItems.get(card);
    if (!data) return;
    paintCardListButton(
      card.querySelector('[data-do="list"]'),
      isInMyList(data.item.id, data.item.type),
    );
  });
  if (appState.hero) syncHeroListBtn(appState.hero);
  if (appState.detailItem) syncListBtn(appState.detailItem);
}


function wireCardDelegation() {
  document.addEventListener("click", (e) => {
    const card = e.target.closest && e.target.closest(".card");
    if (!card) return;
    const data = cardItems.get(card);
    if (!data) return;

    const { item } = data;
    const button = e.target.closest && e.target.closest("[data-do]");
    if (button && card.contains(button)) {
      const action = button.dataset.do;
      if (action === "play") {
        playContent(item);
      } else if (action === "list") {
        toggleMyList(item);
        syncListButtonsForItem(item);
        if (appState.page === "mylist" && !isInMyList(item.id, item.type))
          showMyList();
      } else if (action === "remove-continue") {
        removeFromContinueWatching(item);
      } else if (action === "info") {
        openDetail(item, true, card);
      }
      // Pointer clicks focus the button, which would otherwise keep the
      // hover panel pinned open via :focus-within after the cursor leaves.
      if (e.detail > 0) button.blur();
      return;
    }
    openDetail(item, true, card);
  });

  document.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" && e.key !== " ") return;
    const target = e.target;
    if (target.closest && target.closest("[data-do]")) return;
    const card = target.closest && target.closest(".card");
    if (!card) return;
    const data = cardItems.get(card);
    if (!data) return;
    e.preventDefault();
    openDetail(data.item, true, card);
  });
}


function makeCard(item, badgeType, idx, options = {}) {
  const card = document.createElement("div");
  card.className = "card";
  card.dataset.mediaType = item.type;
  card.style.animationDelay = `${(idx % 20) * 0.05}s`;
  card.tabIndex = 0;
  card.setAttribute("role", "button");
  card.setAttribute("aria-label", `View details for ${item.title}`);

  const cardImage = item.poster || item.backdrop;
  if (cardImage) {
    const img = document.createElement("img");
    img.loading = "lazy";
    img.alt = item.title;
    img.src = cardImage;
    let restingTitle = null;
    img.onerror = () => {
      img.remove();
      card.classList.add("no-img");
      card.textContent = item.title;
      restingTitle?.remove();
    };
    card.appendChild(img);

    // 2:3 poster art already has the title baked in - duplicating it in white
    // text on top looks broken. Only a 16:9 backdrop needs a readable title.
    if (!item.poster) {
      restingTitle = document.createElement("div");
      restingTitle.className = "card-resting-title";
      restingTitle.textContent = item.title;
      card.appendChild(restingTitle);
    }
  } else {
    card.classList.add("no-img");
    card.textContent = item.title;
  }

  if (badgeType === "top10" && idx < 10) {
    const b = document.createElement("div");
    b.className = "top-badge";
    b.textContent = `TOP ${idx + 1}`;
    card.appendChild(b);
  } else if (badgeType === "new") {
    const b = document.createElement("div");
    b.className = "new-badge";
    b.textContent = "New";
    card.appendChild(b);
  }

  const prog = getProgress(item.id, item.type);
  if (prog && prog.progress > 2) {
    const bar = document.createElement("div");
    bar.className = "card-progress";
    const fill = document.createElement("div");
    fill.className = "card-progress-fill";
    fill.style.width = Math.min(prog.progress, 100) + "%";
    bar.appendChild(fill);
    card.appendChild(bar);
  }

  const resume = resumeDescriptor(item);
  const genres = genreNames(item.genreIds).slice(0, 3).join(" · ");
  const panel = document.createElement("div");
  panel.className = "card-panel";
  const inList = isInMyList(item.id, item.type);
  const removeContinueButton = options.canRemoveFromContinue
    ? `<button type="button" class="card-circle card-remove-btn" data-do="remove-continue" title="Remove from Continue Watching" aria-label="Remove from Continue Watching">${CARD_ICONS.remove}</button>`
    : "";
  panel.innerHTML = `
        <div class="card-btns">
            <button type="button" class="card-circle play-c" data-do="play" title="Play" aria-label="Play">
                <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor"><path d="M6 4l15 8-15 8z"/></svg>
            </button>
            <button type="button" class="card-circle ${inList ? "in-list" : ""}" data-do="list" title="${inList ? "Remove from List" : "Add to My List"}" aria-label="${inList ? "Remove from List" : "Add to My List"}">${inList ? CARD_ICONS.check : CARD_ICONS.plus}</button>
            ${removeContinueButton}
            <button type="button" class="card-circle card-info-btn" data-do="info" title="More Info" aria-label="More Info">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="6 9 12 15 18 9"/></svg>
            </button>
        </div>
        ${(() => {
          const match = computeMatch(item);
          return match ? `<div class="card-match">${match}% Match</div>` : "";
        })()}
        ${isUnreleased(item)
          ? `<span class="card-new card-unreleased">Unreleased</span>`
          : item.type === "movie" && isRecent(item.date, 14)
          ? `<span class="card-new">Recently Added</span>`
          : ""}
        ${item.rating ? `<div class="card-rating">★ ${escapeHtml(item.rating)}</div>` : ""}
        <div class="card-name">${escapeHtml(item.title)}</div>
        ${resume ? `<div class="card-resume">${escapeHtml(resume.label)}</div>` : ""}
        ${genres ? `<div class="card-tags">${escapeHtml(genres)}</div>` : ""}`;
  card.appendChild(panel);
  if (isHeroItem(item)) card.classList.add("hero-duplicate");
  cardItems.set(card, { item, options });
  return card;
}


function updateCardProgress(card, item) {
  if (!card || !item) return;
  const oldBar = card.querySelector(".card-progress");
  if (oldBar) oldBar.remove();
  const prog = getProgress(item.id, item.type);
  if (prog && prog.progress > 2) {
    const bar = document.createElement("div");
    bar.className = "card-progress";
    const fill = document.createElement("div");
    fill.className = "card-progress-fill";
    fill.style.width = Math.min(prog.progress, 100) + "%";
    bar.appendChild(fill);
    card.appendChild(bar);
  }

  const panel = card.querySelector(".card-panel");
  if (!panel) return;
  const oldResume = panel.querySelector(".card-resume");
  const resume = resumeDescriptor(item);
  if (!resume) {
    if (oldResume) oldResume.remove();
    return;
  }
  if (oldResume) {
    oldResume.textContent = resume.label;
    return;
  }
  const label = document.createElement("div");
  label.className = "card-resume";
  label.textContent = resume.label;
  const tags = panel.querySelector(".card-tags");
  if (tags) panel.insertBefore(label, tags);
  else panel.appendChild(label);
}


function refreshProgressIndicators() {
  document.querySelectorAll(".card").forEach((card) => {
    const data = cardItems.get(card);
    if (data) updateCardProgress(card, data.item);
  });
  if (appState.hero) renderHero();
}


function heroTypeForPage(page) {
  if (page === "movies") return "movie";
  if (page === "tv") return "tv";
  return null;
}


function isHeroItem(item) {
  const hero = appState.hero;
  return Boolean(
    hero &&
      item &&
      String(item.id) === String(hero.id) &&
      item.type === hero.type,
  );
}


// Keep the hero out of rows visually without deleting cards from the DOM, so
// changing heroes restores previous picks instead of shrinking rows over time.
function syncHeroCardVisibility() {
  const tracks = new Set();
  document.querySelectorAll(".card").forEach((card) => {
    const data = cardItems.get(card);
    if (!data) return;
    const hide = isHeroItem(data.item);
    if (card.classList.contains("hero-duplicate") === hide) return;
    card.classList.toggle("hero-duplicate", hide);
    const slot = card.closest(".rank-slot");
    if (slot) slot.classList.toggle("hero-duplicate", hide);
    const track = card.closest(".slider-track");
    if (track) tracks.add(track);
  });
  document
    .querySelectorAll(".ranked-row")
    .forEach((row) => applyTabFilterToRow(row, appState.page));
  syncRankedNumbers();
  tracks.forEach((track) => updateTrackEdges(track));
}


const HERO_POOL_SIZE = 5;
const HERO_TIMING = {
  rotate: 10000,
  trailerDelay: 2500,
  trailerTimeout: 8000,
  trailerFade: 650,
  blockedPoll: 1500,
};
const HERO_OVERLAY_SELECTOR =
  ".detail-overlay.active, .player-overlay.active, .trailer-overlay.active, .legal-overlay.active, .sync-overlay.active, .migrate-overlay.active";
// Overscan crops baked-in trailer letterbox bars and YouTube edge chrome
// outside the clipped hero layer so the video reads as full-bleed backdrop.
const HERO_TRAILER_OVERSCAN = 1.28;
let heroAutoTimer = null;
let heroCarouselBound = false;
let heroHoverPaused = false;
let heroFocusPaused = false;
let heroInView = true;
let heroAnimateNext = false;
let heroSwapTimer = null;
let heroBackdropToken = 0;
let youtubeIframeApiPromise = null;

// Background trailer lifecycle. A trailer holds the carousel from the moment
// its pre-roll is queued until it either fails or finishes its fade-out.
const heroStage = {
  phase: "idle", // idle | loading | playing | outro
  target: "",
  failedTarget: "",
  attempt: 0,
  preloadTimer: null,
  watchdog: null,
  cleanupTimer: null,
  player: null,
  resizeObserver: null,
  advanceAfterOutro: false,
  item: null,
};

function heroMediaActive() {
  return Boolean(
    heroStage.preloadTimer ||
      heroStage.phase === "loading" ||
      heroStage.phase === "playing" ||
      heroStage.phase === "outro",
  );
}


function loadYouTubeIframeApi() {
  if (window.YT && window.YT.Player) return Promise.resolve(window.YT);
  if (youtubeIframeApiPromise) return youtubeIframeApiPromise;

  youtubeIframeApiPromise = new Promise((resolve, reject) => {
    const previousReady = window.onYouTubeIframeAPIReady;
    let settled = false;
    const finish = (fn, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(apiTimeout);
      fn(value);
    };
    const apiTimeout = setTimeout(() => {
      youtubeIframeApiPromise = null;
      finish(reject, new Error("YouTube's trailer player timed out"));
    }, HERO_TIMING.trailerTimeout + 1500);
    const script = document.createElement("script");
    script.src = "https://www.youtube.com/iframe_api";
    script.async = true;
    script.onload = () => {
      if (window.YT && window.YT.Player) finish(resolve, window.YT);
    };
    script.onerror = () => {
      youtubeIframeApiPromise = null;
      finish(reject, new Error("YouTube's trailer player could not be loaded"));
    };
    window.onYouTubeIframeAPIReady = () => {
      if (typeof previousReady === "function") previousReady();
      if (window.YT && window.YT.Player) finish(resolve, window.YT);
      else finish(reject, new Error("YouTube's trailer player did not initialize"));
    };
    document.head.appendChild(script);
  });
  return youtubeIframeApiPromise;
}


function isMobileHeroViewport() {
  return Boolean(
    window.matchMedia && window.matchMedia("(max-width: 768px)").matches,
  );
}


function heroOverlayOpen() {
  return Boolean(document.querySelector(HERO_OVERLAY_SELECTOR));
}


function heroTrailerAllowed() {
  return (
    document.visibilityState !== "hidden" &&
    heroInView &&
    !isMobileHeroViewport() &&
    !prefersReducedMotion() &&
    location.protocol !== "file:" &&
    !heroOverlayOpen()
  );
}


function setHeroTrailerMuteButton(muted) {
  const button = document.getElementById("hero-trailer-toggle");
  if (!button) return;
  const action = muted ? "Unmute" : "Mute";
  button.setAttribute("aria-label", `${action} hero trailer`);
  button.setAttribute("title", `${action} hero trailer`);
  button.setAttribute("aria-pressed", String(!muted));
  button.innerHTML = muted
    ? `<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11 5 6 9H3v6h3l5 4V5z"/><line x1="17" y1="9" x2="23" y2="15"/><line x1="23" y1="9" x2="17" y2="15"/></svg>`
    : `<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11 5 6 9H3v6h3l5 4V5z"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M19 5a10 10 0 0 1 0 14"/></svg>`;
}


function toggleHeroTrailerMute() {
  const player = heroStage.player;
  if (!player || heroStage.phase !== "playing") return;
  try {
    const nextMuted = !player.isMuted();
    if (nextMuted) player.mute();
    else player.unMute();
    // YouTube's JS wrapper updates isMuted() asynchronously, so drive the UI
    // from the intended state instead of re-reading immediately.
    setHeroTrailerMuteButton(nextMuted);
  } catch (_) {}
}


function resizeHeroTrailerPlayer() {
  const player = heroStage.player;
  if (!player) return;
  const layer = document.getElementById("hero-trailer-layer");
  const rect = layer?.getBoundingClientRect();
  if (!rect || !rect.width || !rect.height) return;
  const width = Math.max(rect.width, rect.height * (16 / 9)) * HERO_TRAILER_OVERSCAN;
  const height = Math.max(rect.height, rect.width * (9 / 16)) * HERO_TRAILER_OVERSCAN;
  try {
    player.setSize(Math.ceil(width), Math.ceil(height));
  } catch (_) {}
}


function setHeroTrailerPlaying(playing) {
  document
    .getElementById("hero")
    ?.classList.toggle("trailer-playing", Boolean(playing));
}


function resetHeroTrailerLayer() {
  if (heroStage.resizeObserver) {
    heroStage.resizeObserver.disconnect();
    heroStage.resizeObserver = null;
  }
  window.removeEventListener("resize", resizeHeroTrailerPlayer);
  const player = heroStage.player;
  heroStage.player = null;
  if (player) {
    try {
      player.destroy();
    } catch (_) {}
  }
  const layer = document.getElementById("hero-trailer-layer");
  if (layer) {
    layer.classList.remove("active", "is-leaving");
    layer.innerHTML = '<div id="hero-trailer-player"></div>';
  }
  setHeroTrailerPlaying(false);
  const button = document.getElementById("hero-trailer-toggle");
  if (button) button.hidden = true;
}


function teardownHeroTrailer() {
  heroStage.attempt++;
  if (heroStage.preloadTimer) {
    clearTimeout(heroStage.preloadTimer);
    heroStage.preloadTimer = null;
  }
  if (heroStage.watchdog) {
    clearTimeout(heroStage.watchdog);
    heroStage.watchdog = null;
  }
  if (heroStage.cleanupTimer) {
    clearTimeout(heroStage.cleanupTimer);
    heroStage.cleanupTimer = null;
  }
  heroStage.phase = "idle";
  heroStage.advanceAfterOutro = false;
  heroStage.item = null;
  resetHeroTrailerLayer();
  syncHeroAutoplay();
}


function stopHeroTrailerPreview() {
  teardownHeroTrailer();
}


function failHeroTrailerAttempt(attempt, reason) {
  if (attempt !== heroStage.attempt) return;
  if (heroStage.target) heroStage.failedTarget = heroStage.target;
  if (reason) console.warn("Hero trailer preview unavailable", reason);
  teardownHeroTrailer();
}


function armHeroTrailerWatchdog(attempt) {
  if (heroStage.watchdog) clearTimeout(heroStage.watchdog);
  heroStage.watchdog = setTimeout(() => {
    heroStage.watchdog = null;
    failHeroTrailerAttempt(attempt, "timed out waiting for playback");
  }, HERO_TIMING.trailerTimeout);
}


function activateHeroTrailer(attempt) {
  if (attempt !== heroStage.attempt || heroStage.phase === "outro") return;
  if (heroStage.watchdog) {
    clearTimeout(heroStage.watchdog);
    heroStage.watchdog = null;
  }
  if (heroStage.phase === "playing") return;
  const layer = document.getElementById("hero-trailer-layer");
  if (!layer) return;
  heroStage.phase = "playing";
  setHeroTrailerMuteButton(true);
  const button = document.getElementById("hero-trailer-toggle");
  if (button) button.hidden = false;
  layer.classList.remove("is-leaving");
  layer.classList.add("active");
  setHeroTrailerPlaying(true);
  resizeHeroTrailerPlayer();
  if ("ResizeObserver" in window) {
    if (heroStage.resizeObserver) heroStage.resizeObserver.disconnect();
    heroStage.resizeObserver = new ResizeObserver(resizeHeroTrailerPlayer);
    heroStage.resizeObserver.observe(layer);
  } else {
    window.addEventListener("resize", resizeHeroTrailerPlayer);
  }
  syncHeroAutoplay();
}


function finishHeroTrailer(attempt) {
  if (attempt !== heroStage.attempt || heroStage.phase === "outro") return;
  if (heroStage.watchdog) {
    clearTimeout(heroStage.watchdog);
    heroStage.watchdog = null;
  }
  heroStage.phase = "outro";
  heroStage.advanceAfterOutro = (appState.heroPool || []).length > 1;
  stopHeroRotation();
  const layer = document.getElementById("hero-trailer-layer");
  if (layer) {
    layer.classList.remove("active");
    layer.classList.add("is-leaving");
  }
  setHeroTrailerPlaying(false);
  const button = document.getElementById("hero-trailer-toggle");
  if (button) button.hidden = true;
  heroStage.cleanupTimer = setTimeout(
    () => {
      heroStage.cleanupTimer = null;
      if (heroStage.phase !== "outro") return;
      const advance = heroStage.advanceAfterOutro && (appState.heroPool || []).length > 1;
      teardownHeroTrailer();
      if (advance) showHeroAt(appState.heroIndex + 1);
    },
    prefersReducedMotion() ? 0 : HERO_TIMING.trailerFade,
  );
}


async function startHeroTrailerPreview(item, attempt) {
  if (
    attempt !== heroStage.attempt ||
    appState.hero !== item ||
    !heroTrailerAllowed()
  )
    return;
  heroStage.phase = "loading";
  heroStage.item = item;
  stopHeroRotation();
  armHeroTrailerWatchdog(attempt);
  try {
    const YT = await loadYouTubeIframeApi();
    if (
      attempt !== heroStage.attempt ||
      appState.hero !== item ||
      !heroTrailerAllowed()
    ) {
      if (attempt === heroStage.attempt) teardownHeroTrailer();
      return;
    }
    const layer = document.getElementById("hero-trailer-layer");
    if (!layer) {
      failHeroTrailerAttempt(attempt, "missing trailer layer");
      return;
    }
    layer.innerHTML = '<div id="hero-trailer-player"></div>';
    const player = new YT.Player("hero-trailer-player", {
      width: "100%",
      height: "100%",
      videoId: item.trailerKey,
      playerVars: {
        autoplay: 1,
        cc_load_policy: 0,
        controls: 0,
        disablekb: 1,
        enablejsapi: 1,
        fs: 0,
        iv_load_policy: 3,
        modestbranding: 1,
        mute: 1,
        origin: location.origin,
        playsinline: 1,
        rel: 0,
      },
      events: {
        onReady(event) {
          if (
            attempt !== heroStage.attempt ||
            appState.hero !== item ||
            !heroTrailerAllowed()
          ) {
            try {
              event.target.destroy();
            } catch (_) {}
            return;
          }
          heroStage.player = event.target;
          try {
            const iframe = event.target.getIframe?.();
            if (iframe) {
              iframe.tabIndex = -1;
              iframe.setAttribute("aria-hidden", "true");
            }
            event.target.mute();
            event.target.playVideo();
          } catch (error) {
            failHeroTrailerAttempt(attempt, error);
          }
        },
        onStateChange(event) {
          if (attempt !== heroStage.attempt) return;
          if (event.data === YT.PlayerState.PLAYING) {
            activateHeroTrailer(attempt);
          } else if (event.data === YT.PlayerState.ENDED) {
            finishHeroTrailer(attempt);
          }
        },
        onError(event) {
          if (attempt !== heroStage.attempt) return;
          failHeroTrailerAttempt(attempt, `player error ${event.data}`);
        },
        onAutoplayBlocked() {
          if (attempt !== heroStage.attempt) return;
          failHeroTrailerAttempt(attempt, "autoplay blocked");
        },
      },
    });
    heroStage.player = player;
  } catch (error) {
    failHeroTrailerAttempt(attempt, error);
  }
}


function syncHeroTrailerPreview(item = appState.hero) {
  if (!item) {
    heroStage.target = "";
    heroStage.failedTarget = "";
    teardownHeroTrailer();
    stopHeroRotation();
    return;
  }
  const target = `${item.type}:${item.id}:${item.trailerKey || ""}`;
  if (target !== heroStage.target) {
    teardownHeroTrailer();
    heroStage.target = target;
    heroStage.failedTarget = "";
  }

  const canTry =
    Boolean(item.trailerKey) &&
    heroTrailerAllowed() &&
    heroStage.failedTarget !== target;

  if (!canTry) {
    if (heroMediaActive()) teardownHeroTrailer();
    else syncHeroAutoplay();
    return;
  }
  if (heroMediaActive()) return;

  const attempt = heroStage.attempt;
  stopHeroRotation();
  heroStage.preloadTimer = setTimeout(() => {
    heroStage.preloadTimer = null;
    if (attempt !== heroStage.attempt) return;
    if (appState.hero !== item || !heroTrailerAllowed()) {
      syncHeroAutoplay();
      return;
    }
    void startHeroTrailerPreview(item, attempt);
  }, HERO_TIMING.trailerDelay);
}


function prefersReducedMotion() {
  return Boolean(
    window.matchMedia &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches,
  );
}


function stopHeroRotation() {
  if (heroAutoTimer) {
    clearTimeout(heroAutoTimer);
    heroAutoTimer = null;
  }
}


function heroRotationBlocked() {
  if (document.hidden) return true;
  if (heroHoverPaused || heroFocusPaused) return true;
  if (!heroInView) return true;
  if (heroOverlayOpen()) return true;
  if (heroMediaActive()) return true;
  return false;
}


function heroRotateTick() {
  heroAutoTimer = null;
  const pool = appState.heroPool || [];
  if (pool.length < 2 || prefersReducedMotion()) return;
  if (heroRotationBlocked()) {
    heroAutoTimer = setTimeout(heroRotateTick, HERO_TIMING.blockedPoll);
    return;
  }
  showHeroAt(appState.heroIndex + 1, { resetTimer: false });
}


function scheduleHeroRotation(delay = HERO_TIMING.rotate) {
  stopHeroRotation();
  const pool = appState.heroPool || [];
  if (pool.length < 2 || prefersReducedMotion()) return;
  if (heroRotationBlocked()) return;
  heroAutoTimer = setTimeout(heroRotateTick, delay);
}


// Re-evaluate autoplay after every state change. This is the single place that
// decides whether the carousel may advance; trailer playback always wins.
function syncHeroAutoplay(delay = HERO_TIMING.rotate) {
  scheduleHeroRotation(delay);
}


function initHeroCarouselControls() {
  if (heroCarouselBound) return;
  const hero = document.getElementById("hero");
  if (!hero) return;
  heroCarouselBound = true;
  const trailerToggle = document.getElementById("hero-trailer-toggle");
  if (trailerToggle) trailerToggle.onclick = toggleHeroTrailerMute;
  hero.addEventListener("mouseenter", () => {
    heroHoverPaused = true;
    scheduleHeroRotation();
  });
  hero.addEventListener("mouseleave", () => {
    heroHoverPaused = false;
    scheduleHeroRotation();
  });
  hero.addEventListener("focusin", (e) => {
    // Mouse clicks focus buttons too; only keyboard focus should pause.
    let keyboardFocus = true;
    try {
      keyboardFocus = e.target.matches(":focus-visible");
    } catch (_) {}
    if (!keyboardFocus) return;
    heroFocusPaused = true;
    scheduleHeroRotation();
  });
  hero.addEventListener("focusout", (e) => {
    if (!hero.contains(e.relatedTarget)) {
      heroFocusPaused = false;
      scheduleHeroRotation();
    }
  });
  document.addEventListener("visibilitychange", () => {
    syncHeroTrailerPreview(appState.hero);
    scheduleHeroRotation();
  });
  if (window.matchMedia) {
    const onHeroPreferenceChange = () => {
      syncHeroTrailerPreview(appState.hero);
      scheduleHeroRotation();
    };
    const mobileHeroQuery = window.matchMedia("(max-width: 768px)");
    if (mobileHeroQuery.addEventListener)
      mobileHeroQuery.addEventListener("change", onHeroPreferenceChange);
    else if (mobileHeroQuery.addListener)
      mobileHeroQuery.addListener(onHeroPreferenceChange);
    const reducedMotionQuery = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    );
    if (reducedMotionQuery.addEventListener)
      reducedMotionQuery.addEventListener("change", onHeroPreferenceChange);
    else if (reducedMotionQuery.addListener)
      reducedMotionQuery.addListener(onHeroPreferenceChange);
  }
  if ("IntersectionObserver" in window) {
    new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        heroInView = entry ? entry.isIntersecting : true;
        syncHeroTrailerPreview(appState.hero);
        scheduleHeroRotation();
      },
      { threshold: 0.15 },
    ).observe(hero);
  }
  if ("MutationObserver" in window) {
    const overlays = document.querySelectorAll(
      ".detail-overlay, .player-overlay, .trailer-overlay, .legal-overlay, .sync-overlay, .migrate-overlay",
    );
    const overlayObserver = new MutationObserver(() =>
      syncHeroTrailerPreview(appState.hero),
    );
    overlays.forEach((overlay) =>
      overlayObserver.observe(overlay, {
        attributes: true,
        attributeFilter: ["class"],
      }),
    );
  }
}


function showHeroAt(index, options = {}) {
  const pool = appState.heroPool || [];
  if (!pool.length) return;
  const len = pool.length;
  const nextIndex = ((index % len) + len) % len;
  if (options.resetTimer !== false) scheduleHeroRotation();
  if (pool[nextIndex] === appState.hero) return;
  appState.heroIndex = nextIndex;
  heroAnimateNext =
    options.animate !== false && len > 1 && !prefersReducedMotion();
  const requestId = ++appState.heroRequest;
  setHero(pool[nextIndex], appState.heroPoolFromTaste, requestId);
}


function startHeroCarousel(items, fromTaste, requestId) {
  if (!items.length || requestId !== appState.heroRequest) return;
  stopHeroRotation();
  appState.heroPool = items.slice(0, HERO_POOL_SIZE);
  appState.heroPoolFromTaste = Boolean(fromTaste);
  initHeroCarouselControls();
  const start = Math.floor(Math.random() * appState.heroPool.length);
  appState.heroIndex = start;
  heroAnimateNext = false;
  setHero(appState.heroPool[start], fromTaste, requestId);
  scheduleHeroRotation();
}


async function setHero(item, fromTaste, requestId) {
  if (!item || requestId !== appState.heroRequest) return;
  appState.hero = item;
  appState.hero.fromTaste = fromTaste;
  renderHero();
  syncHeroCardVisibility();
  await enrichHeroItem(item, requestId);
}


async function enrichHeroItem(item, requestId) {
  if (!item || item.logoFetched || item.logoFetching) return;
  item.logoFetching = true;
  try {
    const data = await tmdb(`/${item.type}/${item.id}`, DETAIL_EXTRA);
    if (!item.logoFetched) {
      item.titleLogo = item.titleLogo || pickTitleLogo(data);
      item.certification =
        item.certification || pickCertification(data, item.type);
      item.trailerKey = item.trailerKey || pickTrailer(data);
      item.releaseInfo = item.releaseInfo || pickReleaseInfo(data, item.type);
      item.releaseStatus = data.status || item.releaseStatus;
      item.voteCount = Number(data.vote_count) || item.voteCount || 0;
      item.runtime = item.runtime || pickRuntime(data, item.type);
      item.logoFetched = true;
    }
    if (appState.hero === item && requestId === appState.heroRequest) {
      renderHero();
    }
  } catch (_) {
    // Leave the item unmarked so a later turn in the carousel retries.
  } finally {
    item.logoFetching = false;
  }
}


async function pickHero(pageType = appState.page) {
  stopHeroRotation();
  const requestId = ++appState.heroRequest;
  appState.heroPool = [];
  appState.heroPoolFromTaste = false;
  appState.heroIndex = -1;
  renderHeroDots();
  const heroType = heroTypeForPage(pageType);
  const matchesType = (item) => !heroType || item.type === heroType;

  const taste = getTasteProfile();
  if (taste.hasTaste && taste.topGenres.length) {
    try {
      const items = await fetchTasteCandidates();
      if (requestId !== appState.heroRequest) return;
      const use = items
        .filter(
          (item) =>
            item.backdrop &&
            item.desc &&
            matchesType(item) &&
            isReleased(item) &&
            computeMatch(item),
        )
        .sort((a, b) => computeMatch(b) - computeMatch(a));
      if (use.length) {
        return startHeroCarousel(
          use.slice(0, HERO_POOL_SIZE),
          true,
          requestId,
        );
      }
    } catch (_) {}
  }
  return pickTrendingHero(heroType, requestId);
}


async function pickTrendingHero(heroType = null, requestId = appState.heroRequest) {
  const use = (data) => {
    const all = (data.results || [])
      .map((r) => norm(r))
      .filter((i) => i && i.backdrop && i.desc);
    const seen = new Set();
    const list = all.filter((i) => {
      if ((heroType && i.type !== heroType) || !isReleased(i)) return false;
      const key = `${i.type}_${i.id}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    if (!list.length) return;
    return startHeroCarousel(list.slice(0, HERO_POOL_SIZE), false, requestId);
  };
  if (appState.trending) return use(appState.trending);
  return tmdb("/trending/all/week").then(use).catch(() => {});
}


function primaryHeroGenre(item) {
  for (const id of item?.genreIds || []) {
    const name = GENRE_MAP[id];
    if (name) return name;
  }
  return null;
}


function applyHeroBackdrop(url, posterUrl) {
  if (!url) return;
  const layers = [...document.querySelectorAll("#hero .hero-backdrop")];
  if (!layers.length) return;
  const poster = posterUrl || url;
  const key = `${url}|${poster}`;
  const active = layers.find((layer) => layer.classList.contains("active"));
  if (active && active.dataset.src === key) return;
  const next = layers.find((layer) => layer !== active) || layers[0];
  const reveal = () => {
    next.style.setProperty("--hero-desktop", `url("${url}")`);
    next.style.setProperty("--hero-poster", `url("${poster}")`);
    next.dataset.src = key;
    next.classList.add("active");
    if (active && active !== next) active.classList.remove("active");
  };
  if (!active || prefersReducedMotion()) {
    reveal();
    return;
  }
  const token = ++heroBackdropToken;
  // Preload the artwork the current viewport actually shows (phone cards use
  // the vertical poster; desktop uses the wide backdrop).
  const img = new Image();
  img.onload = () => {
    if (token === heroBackdropToken) reveal();
  };
  img.onerror = () => {
    if (token === heroBackdropToken) reveal();
  };
  const usePoster =
    window.matchMedia && window.matchMedia("(max-width: 768px)").matches;
  img.src = usePoster ? poster : url;
}


function renderHeroDots() {
  const box = document.getElementById("hero-dots");
  if (!box) return;
  const pool = appState.heroPool || [];
  if (pool.length < 2) {
    box.classList.add("hidden");
    box.innerHTML = "";
    delete box.dataset.pool;
    return;
  }
  box.classList.remove("hidden");
  const sig = pool.map((item) => `${item.type}_${item.id}`).join("|");
  if (box.dataset.pool !== sig) {
    box.dataset.pool = sig;
    box.innerHTML = "";
    pool.forEach((item, i) => {
      const dot = document.createElement("button");
      dot.type = "button";
      dot.className = "hero-dot";
      dot.setAttribute("aria-label", `Show featured title ${i + 1}: ${item.title}`);
      dot.addEventListener("click", () => showHeroAt(i));
      dot.addEventListener("keydown", (event) => {
        const dir =
          event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
        if (!dir) return;
        event.preventDefault();
        const next = (i + dir + pool.length) % pool.length;
        showHeroAt(next);
        box.children[next]?.focus();
      });
      box.appendChild(dot);
    });
  }
  [...box.children].forEach((dot, i) => {
    const isActive = i === appState.heroIndex;
    dot.classList.toggle("active", isActive);
    if (isActive) dot.setAttribute("aria-current", "true");
    else dot.removeAttribute("aria-current");
  });
}


function syncHeroListBtn(item) {
  const btn = document.getElementById("hero-list-btn");
  if (!btn || !item) return;
  const yes = isInMyList(item.id, item.type);
  btn.classList.toggle("in-list", yes);
  btn.title = yes ? "Remove from My List" : "Add to My List";
  btn.setAttribute("aria-label", btn.title);
  btn.onclick = () => {
    toggleMyList(item);
    syncListButtonsForItem(item);
    if (appState.page === "mylist") showMyList();
  };
}


function replayHeroContentSwap() {
  const content = document.querySelector("#hero .hero-content");
  if (!content) return;
  content.classList.remove("hero-swap");
  void content.offsetWidth;
  content.classList.add("hero-swap");
  clearTimeout(heroSwapTimer);
  heroSwapTimer = setTimeout(() => content.classList.remove("hero-swap"), 650);
}


function renderHero() {
  if (!appState.hero) return;
  clearHeroSkeleton();
  const hero = appState.hero;
  applyHeroBackdrop(
    hero.backdropOriginal || hero.backdrop,
    hero.posterLarge || hero.poster || hero.backdropOriginal || hero.backdrop,
  );

  const titleEl = document.getElementById("hero-title");
  const logoEl = document.getElementById("hero-logo");
  titleEl.textContent = hero.title;
  if (logoEl) {
    if (hero.titleLogo) {
      logoEl.src = hero.titleLogo;
      logoEl.alt = hero.title;
      logoEl.style.display = "block";
      titleEl.style.display = "none";
    } else {
      logoEl.removeAttribute("src");
      logoEl.style.display = "none";
      titleEl.style.display = "";
    }
  }

  document.getElementById("hero-overview").textContent = hero.desc;
  document.getElementById("hero-type-text").textContent =
    hero.type === "tv" ? "S E R I E S" : "F I L M";

  const meta = document.getElementById("hero-metadata");
  meta.innerHTML = "";
  const heroMatch = computeMatch(hero);
  const metaParts = [];
  if (hero.rating) metaParts.push(`★ ${hero.rating}`);
  if (hero.year) metaParts.push(hero.year);
  const genre = primaryHeroGenre(hero);
  if (genre) metaParts.push(genre);
  if (hero.certification) metaParts.push(hero.certification);
  metaParts.forEach((text, i) => {
    if (i) {
      const sep = document.createElement("span");
      sep.className = "hero-meta-sep";
      sep.setAttribute("aria-hidden", "true");
      sep.textContent = "·";
      meta.appendChild(sep);
    }
    const item = document.createElement("span");
    item.className = "hero-meta-item";
    item.textContent = text;
    meta.appendChild(item);
  });

  const pickLabel = document.getElementById("hero-pick-label");
  if (pickLabel) {
    if (hero.fromTaste && heroMatch) {
      pickLabel.textContent = "Picked for you";
      pickLabel.classList.remove("hidden");
    } else {
      pickLabel.textContent = "";
      pickLabel.classList.add("hidden");
    }
  }

  const playBtn = document.getElementById("hero-play-btn");
  if (playBtn) {
    // A future release date is authoritative even when the release-info
    // append is missing - never offer Play for a title that isn't out yet.
    const futureRelease = releaseStatus(hero) === false;
    const needsTrailer = futureRelease || heroNeedsTrailer(hero);
    const useTrailer = needsTrailer && hero.trailerKey;
    const resume = useTrailer ? null : resumeDescriptor(hero);
    const label = playBtn.querySelector("span");
    if (label)
      label.textContent = futureRelease
        ? useTrailer
          ? "Watch Trailer"
          : "Coming Soon"
        : useTrailer
        ? "Play Trailer"
        : resume
        ? resume.label
        : "Play";
    playBtn.style.display =
      !futureRelease && needsTrailer && !hero.trailerKey ? "none" : "";
    playBtn.onclick = useTrailer
      ? () => openTrailer(hero.trailerKey)
      : futureRelease
      ? () => showToast(unavailableMessage(hero))
      : () => playContent(hero, resume?.season, resume?.episode);
  }
  syncHeroListBtn(hero);
  document.getElementById("hero-info-btn").onclick = (e) =>
    openDetail(hero, true, e.currentTarget);
  renderHeroDots();
  syncHeroTrailerPreview(hero);
  if (heroAnimateNext) {
    heroAnimateNext = false;
    replayHeroContentSwap();
  }
}


function syncDetailTitle(item) {
  const titleEl = document.getElementById("detail-title");
  const logoEl = document.getElementById("detail-logo");
  if (!titleEl) return;
  titleEl.textContent = item.title;
  if (!logoEl) return;
  if (item.titleLogo) {
    logoEl.src = item.titleLogo;
    logoEl.alt = item.title;
    logoEl.style.display = "block";
    titleEl.style.display = "none";
  } else {
    logoEl.removeAttribute("src");
    logoEl.style.display = "none";
    titleEl.style.display = "";
  }
}


function setupDetailPlayBtn(item, details) {
  const pb = document.getElementById("detail-play-btn");
  if (!pb) return;
  const pr = getProgress(item.id, item.type);
  const resume = resumeDescriptor(item);
  const availability = playbackStatus(item);
  if (isPlaybackBlocked(item)) {
    const span = pb.querySelector("span");
    if (item.trailerKey) {
      span.textContent = "Play Trailer";
      pb.onclick = () => openTrailer(item.trailerKey);
    } else {
      span.textContent = availability === "unreleased" ? "Unreleased" : "Not Available";
      pb.onclick = () => showToast(unavailableMessage(item));
    }
  } else if (item.type === "tv" && pr && pr.season && pr.episode) {
    const finished = (pr.progress || 0) >= 95;
    const seasons = (details && details.seasons ? details.seasons : [])
      .filter((season) => season.season_number > 0 && season.episode_count > 0)
      .sort((a, b) => a.season_number - b.season_number);
    const currentSeason = seasons.find(
      (season) => Number(season.season_number) === Number(pr.season),
    );
    let next = null;
    if (finished) {
      if (!currentSeason || Number(pr.episode) < currentSeason.episode_count) {
        next = { season: pr.season, episode: Number(pr.episode) + 1 };
      } else {
        const nextSeason = seasons.find(
          (season) => season.season_number > Number(pr.season),
        );
        if (nextSeason) next = { season: nextSeason.season_number, episode: 1 };
      }
    }
    pb.querySelector("span").textContent = finished
      ? next
        ? `Next: S${next.season}:E${next.episode}`
        : "Play"
      : resume
      ? resume.label
      : "Play";
    pb.onclick = () =>
      playContent(
        item,
        finished ? (next ? next.season : undefined) : pr.season,
        finished ? (next ? next.episode : undefined) : pr.episode,
      );
  } else if (resume) {
    pb.querySelector("span").textContent = resume.label;
    pb.onclick = () => playContent(item);
  } else {
    pb.querySelector("span").textContent = "Play";
    pb.onclick = () => playContent(item);
  }
}


function syncDetailUnreleased(item, status) {
  const meta = document.getElementById("detail-meta");
  const note = document.getElementById("detail-note");
  if (status) item.releaseStatus = status;
  const availability = playbackStatus(item);
  const flagged = NOT_PLAYABLE.includes(availability);

  if (!flagged) {
    const oldBadge = document.getElementById("detail-unreleased-badge");
    if (oldBadge) oldBadge.remove();
    if (note) {
      note.textContent = "";
      note.classList.remove("active");
    }
    return;
  }

  const badgeLabels = {
    unreleased: "Unreleased",
    premiere: "Premiere Only",
    theatrical: "In Theaters",
  };
  if (meta && !document.getElementById("detail-unreleased-badge")) {
    const ub = document.createElement("span");
    ub.className = "badge badge-unreleased";
    ub.id = "detail-unreleased-badge";
    ub.textContent = badgeLabels[availability];
    meta.appendChild(ub);
  } else if (meta) {
    const badge = document.getElementById("detail-unreleased-badge");
    if (badge) badge.textContent = badgeLabels[availability];
  }
  if (note) {
    note.textContent = unavailableMessage(item);
    note.classList.add("active");
  }
}


// TMDB's /similar endpoint only matches loose keywords; /recommendations is
// the curated "more like this" list. Only fall back when it comes back empty.
async function fetchRelated(item) {
  const fallback = () =>
    tmdb(`/${item.type}/${item.id}/similar`).catch(() => ({ results: [] }));
  const prune = (data) => ({
    ...(data || {}),
    results: keepHighSignal(data?.results || []),
  });
  try {
    const data = await tmdb(`/${item.type}/${item.id}/recommendations`);
    return data && (data.results || []).length ? prune(data) : prune(await fallback());
  } catch (_) {
    return prune(await fallback());
  }
}


let detailSwipe = null;
let detailSwipeBound = false;
let detailSwipeMovedAt = 0;
let detailSwipeResetTimer = null;
let detailSwipeCloseTimer = null;


function clearDetailSwipeStyles() {
  if (detailSwipeResetTimer) {
    clearTimeout(detailSwipeResetTimer);
    detailSwipeResetTimer = null;
  }
  if (detailSwipeCloseTimer) {
    clearTimeout(detailSwipeCloseTimer);
    detailSwipeCloseTimer = null;
  }
  detailSwipe = null;
  const modal = document.getElementById("detail-modal");
  const overlay = document.getElementById("detail-overlay");
  if (modal) {
    modal.style.transition = "";
    modal.style.transform = "";
    modal.style.willChange = "";
  }
  if (overlay) {
    overlay.style.transition = "";
  }
}


function settleDetailSheet(overlay, modal) {
  modal.style.transition = "transform .28s cubic-bezier(.22, 1, .36, 1)";
  modal.style.transform = "translateY(0)";
  if (overlay) overlay.style.transition = "none";
  if (detailSwipeResetTimer) clearTimeout(detailSwipeResetTimer);
  detailSwipeResetTimer = setTimeout(() => {
    detailSwipeResetTimer = null;
    if (detailSwipe) return;
    modal.style.transition = "";
    modal.style.transform = "";
    modal.style.willChange = "";
    if (overlay) overlay.style.transition = "";
  }, 320);
}


function dismissDetailSheet(overlay, modal) {
  modal.style.transition = "transform .24s cubic-bezier(.4, 0, .2, 1)";
  modal.style.transform = "translateY(110%)";
  if (overlay) overlay.style.transition = "none";
  if (detailSwipeCloseTimer) clearTimeout(detailSwipeCloseTimer);
  detailSwipeCloseTimer = setTimeout(() => {
    detailSwipeCloseTimer = null;
    detailSwipe = null;
    if (appState.detailItem) closeDetail();
    else {
      const modalEl = document.getElementById("detail-modal");
      if (modalEl) {
        modalEl.style.transition = "";
        modalEl.style.transform = "";
        modalEl.style.willChange = "";
      }
      if (overlay) overlay.style.transition = "";
    }
  }, 230);
}


function initDetailSwipeDismiss() {
  if (detailSwipeBound) return;
  const overlay = document.getElementById("detail-overlay");
  const modal = document.getElementById("detail-modal");
  if (!overlay || !modal) return;
  detailSwipeBound = true;

  modal.addEventListener(
    "touchstart",
    (event) => {
      if (
        !overlay.classList.contains("active") ||
        detailSwipeCloseTimer ||
        event.touches.length !== 1 ||
        modal.scrollTop > 0
      ) {
        detailSwipe = null;
        return;
      }
      if (detailSwipeResetTimer) {
        clearTimeout(detailSwipeResetTimer);
        detailSwipeResetTimer = null;
      }
      const touch = event.touches[0];
      detailSwipe = {
        startX: touch.clientX,
        startY: touch.clientY,
        lastY: touch.clientY,
        lastTime: performance.now(),
        velocity: 0,
        distance: 0,
        dragging: false,
      };
      if (modal.style.transition || modal.style.transform) {
        modal.style.transition = "";
        modal.style.transform = "";
        modal.style.willChange = "";
      }
      overlay.style.transition = "";
    },
    { passive: true },
  );

  modal.addEventListener(
    "touchmove",
    (event) => {
      const drag = detailSwipe;
      if (!drag) return;
      if (event.touches.length !== 1) {
        detailSwipe = null;
        if (drag.dragging) settleDetailSheet(overlay, modal);
        return;
      }
      const touch = event.touches[0];
      const dx = touch.clientX - drag.startX;
      const dy = touch.clientY - drag.startY;
      if (!drag.dragging) {
        // Horizontal intent or an upward swipe: let the browser handle it.
        if (Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy)) {
          detailSwipe = null;
          return;
        }
        if (dy < -8 || modal.scrollTop > 0) {
          detailSwipe = null;
          return;
        }
        if (dy < 8 || Math.abs(dx) > dy * 1.1) return;
        drag.dragging = true;
        modal.style.transition = "none";
        modal.style.willChange = "transform";
        overlay.style.transition = "none";
      }
      if (event.cancelable) event.preventDefault();
      const now = performance.now();
      const dt = now - drag.lastTime;
      if (dt > 0) {
        const instant = (touch.clientY - drag.lastY) / dt;
        drag.velocity = drag.velocity
          ? drag.velocity * 0.6 + instant * 0.4
          : instant;
      }
      drag.lastY = touch.clientY;
      drag.lastTime = now;
      drag.distance = Math.max(0, dy);
      modal.style.transform = `translateY(${drag.distance}px)`;
    },
    { passive: false },
  );

  const finishDrag = (cancelled) => {
    const drag = detailSwipe;
    detailSwipe = null;
    if (!drag || !drag.dragging) return;
    detailSwipeMovedAt = performance.now();
    const idle = performance.now() - drag.lastTime;
    const velocity = idle > 90 ? 0 : drag.velocity;
    const threshold = Math.min(110, Math.max(72, modal.offsetHeight * 0.2));
    const shouldDismiss =
      !cancelled &&
      (drag.distance >= threshold ||
        (velocity > 0.55 && drag.distance > 24));
    if (shouldDismiss) dismissDetailSheet(overlay, modal);
    else settleDetailSheet(overlay, modal);
  };
  modal.addEventListener("touchend", () => finishDrag(false), { passive: true });
  modal.addEventListener("touchcancel", () => finishDrag(true), {
    passive: true,
  });

  // A drag that ends over a button should not also activate that button.
  modal.addEventListener(
    "click",
    (event) => {
      if (performance.now() - detailSwipeMovedAt < 400) {
        detailSwipeMovedAt = 0;
        event.preventDefault();
        event.stopPropagation();
      }
    },
    true,
  );
}


function cancelDetailSwitch() {
  if (uiState.detailSwitchTimer) {
    clearTimeout(uiState.detailSwitchTimer);
    uiState.detailSwitchTimer = null;
  }
}


function applyDetailHero(item) {
  const hero = document.getElementById("detail-hero");
  const media = document.getElementById("detail-hero-media");
  if (!hero || !media) return;
  const url =
    item?.backdropOriginal ||
    item?.backdrop ||
    item?.posterLarge ||
    item?.poster ||
    "";
  if (url) {
    media.style.backgroundImage = `url("${url}")`;
    hero.classList.remove("is-empty");
  } else {
    media.style.backgroundImage = "";
    hero.classList.add("is-empty");
  }
}


function setDetailTrailerButton(trailerKey) {
  const btn = document.getElementById("detail-trailer-btn");
  if (!btn) return;
  if (trailerKey) {
    btn.classList.remove("is-unavailable");
    btn.disabled = false;
    btn.removeAttribute("aria-hidden");
    btn.onclick = (e) => {
      e.stopPropagation();
      openTrailer(trailerKey);
    };
  } else {
    btn.classList.add("is-unavailable");
    btn.disabled = true;
    btn.setAttribute("aria-hidden", "true");
    btn.onclick = null;
  }
}


let detailFocusTrapBound = false;

function detailModalFocusables(modal) {
  return Array.from(
    modal.querySelectorAll(
      'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])',
    ),
  ).filter(
    (el) =>
      !el.disabled &&
      el.tabIndex >= 0 &&
      el.getClientRects().length > 0 &&
      getComputedStyle(el).visibility !== "hidden",
  );
}

function detailOverlayIsTopmost(overlay) {
  if (!overlay.classList.contains("active")) return false;
  return !document.querySelector(
    ".trailer-overlay.active, .player-overlay.active, .sync-overlay.active, .migrate-overlay.active, .legal-overlay.active",
  );
}

function initDetailFocusTrap() {
  if (detailFocusTrapBound) return;
  const overlay = document.getElementById("detail-overlay");
  if (!overlay) return;
  detailFocusTrapBound = true;
  // Bind on document: clicking non-focusable modal content blurs to <body>,
  // and the next Tab must still land inside the dialog, not the page behind.
  document.addEventListener("keydown", (event) => {
    if (event.key !== "Tab" || !detailOverlayIsTopmost(overlay)) return;
    const modal = document.getElementById("detail-modal");
    if (!modal) return;
    const focusable = detailModalFocusables(modal);
    const active = document.activeElement;
    if (!focusable.length) {
      event.preventDefault();
      modal.focus({ preventScroll: true });
      return;
    }
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (!modal.contains(active) || active === modal) {
      event.preventDefault();
      (event.shiftKey ? last : first).focus();
      return;
    }
    if (event.shiftKey && active === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && active === last) {
      event.preventDefault();
      first.focus();
    }
  });
  document.addEventListener("focusin", (event) => {
    if (!detailOverlayIsTopmost(overlay)) return;
    const modal = document.getElementById("detail-modal");
    if (!modal || modal.contains(event.target)) return;
    const target = detailModalFocusables(modal)[0] || modal;
    target.focus({ preventScroll: true });
  });
}


async function openDetail(item, updateUrl = true, focusEl = null) {
  if (!item) return;
  invalidateRouteRequest();
  stopHeroTrailerPreview();
  clearDetailSwipeStyles();
  cancelDetailSwitch();
  closeRatingMenu();
  const requestId = ++uiState.detailRequest;
  rememberReturnFocus("detailReturnFocus", focusEl);
  appState.detailItem = item;
  appState.detailSeason = null;
  setDocumentTitle(item.year ? `${item.title} (${item.year})` : item.title);

  if (updateUrl) {
    history.pushState(
      { isDetail: true, type: item.type, id: item.id },
      "",
      `#browse/${item.type}/${item.id}`,
    );
  }

  const ov = document.getElementById("detail-overlay");

  applyDetailHero(item);
  syncDetailTitle(item);
  document.getElementById("detail-overview").textContent = item.desc;

  const meta = document.getElementById("detail-meta");
  meta.innerHTML = "";
  const itemMatch = computeMatch(item);
  if (itemMatch) {
    const s = document.createElement("span");
    s.className = "match";
    s.textContent = `${itemMatch}% Match`;
    meta.appendChild(s);
  }
  if (item.rating) {
    const s = document.createElement("span");
    s.className = "detail-rating";
    s.textContent = `★ ${item.rating}/10`;
    meta.appendChild(s);
  }
  if (item.year) {
    const s = document.createElement("span");
    s.className = "year";
    s.textContent = item.year;
    meta.appendChild(s);
  }
  const b = document.createElement("span");
  b.className = "badge";
  b.textContent = item.type === "tv" ? "Series" : "Movie";
  meta.appendChild(b);
  const hd = document.createElement("span");
  hd.className = "badge";
  hd.textContent = "HD";
  meta.appendChild(hd);
  syncDetailUnreleased(item, null);

  setDetailTrailerButton(item.trailerKey || null);

  document.getElementById("detail-genre-line").innerHTML = genreNames(
    item.genreIds,
  ).length
    ? `<span>Genres:</span> ${genreNames(item.genreIds).join(", ")}`
    : "";

  setupDetailPlayBtn(item);
  syncListBtn(item);
  syncRatingBtn(item);

  document.getElementById("episodes-section").classList.remove("active");
  document.getElementById("detail-cast-line").innerHTML = "";
  renderSimilarSkeleton();
  document.getElementById("about-title").textContent = item.title;
  document.getElementById("about-details").innerHTML = "";

  ov.classList.add("active");
  syncBodyScrollLock();
  ov.scrollTop = 0;
  const detailModal = document.getElementById("detail-modal");
  if (detailModal) {
    detailModal.scrollTo(0, 0);
    detailModal.setAttribute("aria-label", item.title);
    detailModal.focus({ preventScroll: true });
  }

  try {
    const [det, cred, sim, videos] = await Promise.all([
      tmdb(`/${item.type}/${item.id}`, DETAIL_EXTRA),
      tmdb(`/${item.type}/${item.id}/credits`),
      fetchRelated(item),
      tmdb(`/${item.type}/${item.id}/videos`).catch(() => ({ results: [] })),
    ]);
    if (requestId !== uiState.detailRequest || appState.detailItem !== item)
      return;

    item.titleLogo = pickTitleLogo(det);
    item.certification = pickCertification(det, item.type);
    item.releaseInfo = pickReleaseInfo(det, item.type);
    item.runtime = pickRuntime(det, item.type) || item.runtime || null;
    if (det.vote_average) {
      item.rating = Number(det.vote_average).toFixed(1);
      item.vote = Number(det.vote_average) || item.vote;
    }
    if (det.backdrop_path) {
      item.backdropOriginal = `${IMG}/original${det.backdrop_path}`;
      item.backdrop = `${IMG}/w1280${det.backdrop_path}`;
    }
    if (det.poster_path && !item.poster) {
      item.poster = `${IMG}/w500${det.poster_path}`;
      item.posterLarge = `${IMG}/w780${det.poster_path}`;
    }
    applyDetailHero(item);
    syncDetailTitle(item);

    if (det.overview) {
      item.desc = det.overview;
      document.getElementById("detail-overview").textContent = det.overview;
    }
    if (det.genres) {
      item.genreIds = det.genres.map((g) => g.id);
      document.getElementById("detail-genre-line").innerHTML =
        `<span>Genres:</span> ${det.genres.map((g) => g.name).join(", ")}`;
    }
    if (det.original_language) item.originalLanguage = det.original_language;

    const cast = (cred.cast || []).slice(0, 8);
    if (cast.length)
      document.getElementById("detail-cast-line").innerHTML =
        `<span>Cast:</span> ${cast.map((c) => c.name).join(", ")}`;

    const abt = document.getElementById("about-details");
    const rows = [];
    if (cast.length)
      rows.push(
        `<div class="about-row"><strong>Cast:</strong> ${cast.map((c) => c.name).join(", ")}</div>`,
      );
    if (det.genres)
      rows.push(
        `<div class="about-row"><strong>Genres:</strong> ${det.genres.map((g) => g.name).join(", ")}</div>`,
      );
    if (det.status)
      rows.push(
        `<div class="about-row"><strong>Status:</strong> ${det.status}</div>`,
      );
    if (det.runtime)
      rows.push(
        `<div class="about-row"><strong>Runtime:</strong> ${det.runtime} min</div>`,
      );
    if (det.vote_average)
      rows.push(
        `<div class="about-row"><strong>Rating:</strong> ${det.vote_average.toFixed(1)}/10</div>`,
      );
    const detailMatch = computeMatch(item);
    if (detailMatch)
      rows.push(
        `<div class="about-row"><strong>Your match:</strong> ${detailMatch}%</div>`,
      );
    abt.innerHTML = rows.join("");

    const trailerKey = pickTrailer(videos);
    item.trailerKey = trailerKey || item.trailerKey || null;
    item.voteCount = Number(det.vote_count) || item.voteCount || 0;
    setDetailTrailerButton(item.trailerKey);

    item.date = det.release_date || det.first_air_date || item.date;
    syncDetailUnreleased(item, det.status);
    setupDetailPlayBtn(item, det);

    if (item.type === "tv" && det.seasons) {
      const seasons = det.seasons.filter((s) => s.season_number > 0);
      if (seasons.length) {
        meta.querySelector(".badge").textContent =
          `${seasons.length} Season${seasons.length > 1 ? "s" : ""}`;
        const pick = document.getElementById("season-picker");
        pick.innerHTML = seasons
          .map(
            (s) =>
              `<option value="${s.season_number}">Season ${s.season_number}</option>`,
          )
          .join("");
        const sp = getProgress(item.id, "tv");
        if (sp && sp.season) pick.value = sp.season;
        const selectedSeason = Number(pick.value);
        appState.detailSeason = selectedSeason;
        pick.onchange = () => {
          const season = Number(pick.value);
          if (uiState.detailSwitchTimer) clearTimeout(uiState.detailSwitchTimer);
          // Coalesce rapid season changes; only the last selection renders.
          uiState.detailSwitchTimer = setTimeout(() => {
            uiState.detailSwitchTimer = null;
            if (appState.detailItem !== item) return;
            appState.detailSeason = season;
            fetchEps(item.id, season);
          }, 0);
        };
        await fetchEps(item.id, selectedSeason);
        if (
          requestId !== uiState.detailRequest ||
          appState.detailItem !== item ||
          appState.detailSeason !== selectedSeason
        )
          return;
        document.getElementById("episodes-section").classList.add("active");
      }
    }

    const sims = (sim.results || [])
      .slice(0, 9)
      .map((r) => norm(r, item.type))
      .filter(Boolean);
    const sg = document.getElementById("similar-grid");
    sg.innerHTML = "";
    sims.forEach((si) => {
      const sc = document.createElement("div");
      sc.className = "sim-card";
      sc.tabIndex = 0;
      sc.setAttribute("role", "button");
      sc.setAttribute("aria-label", `View details for ${escapeHtml(si.title)}`);
      sc.onkeydown = (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          sc.click();
        }
      };
      sc.innerHTML = `
                <img class="sim-card-img" src="${escapeHtml(si.backdrop || si.poster || "")}" alt="${escapeHtml(si.title)}" loading="lazy"
                     onerror="this.style.background='#333'">
                <div class="sim-card-body">
                    <div class="sim-card-head">
                        ${(() => {
                          const match = computeMatch(si);
                          return match ? `<span class="sim-match">${match}%</span>` : "<span></span>";
                        })()}
                        ${si.rating ? `<span class="sim-rating">★ ${si.rating}</span>` : ""}
                        ${si.year ? `<span class="sim-year">${escapeHtml(si.year)}</span>` : ""}
                    </div>
                    <div class="sim-card-title">${escapeHtml(si.title)}</div>
                    <div class="sim-card-desc">${escapeHtml(si.desc)}</div>
                </div>`;
      sc.onclick = () => {
        cancelDetailSwitch();
        closeDetail();
        const ticket = uiState.detailRequest;
        uiState.detailSwitchTimer = setTimeout(() => {
          uiState.detailSwitchTimer = null;
          if (uiState.detailRequest !== ticket || appState.detailItem) return;
          openDetail(si);
        }, 350);
      };
      sg.appendChild(sc);
    });
  } catch (e) {
    if (requestId !== uiState.detailRequest || appState.detailItem !== item)
      return;
    console.warn("Detail", e);
    const castLine = document.getElementById("detail-cast-line");
    if (castLine) castLine.innerHTML = "";
    const sg = document.getElementById("similar-grid");
    if (sg) {
      sg.innerHTML = errorMarkup(
        "Couldn't load details",
        "Some details didn't load. Try again.",
        '<button type="button" class="btn-hero btn-gray" onclick="closeDetail()">Go Back</button>',
        true,
      );
      bindRetry(sg, () => openDetail(item, false));
    }
  }
}


function closeDetail(updateUrl = true) {
  cancelDetailSwitch();
  closeRatingMenu();
  // Invalidate any in-flight detail/episode fetch before tearing down state.
  uiState.detailRequest++;
  const detailOverlay = document.getElementById("detail-overlay");
  detailOverlay.classList.remove("active");
  clearDetailSwipeStyles();
  syncHeroTrailerPreview(appState.hero);
  syncBodyScrollLock();
  appState.detailItem = null;
  appState.detailSeason = null;
  restoreReturnFocus("detailReturnFocus");
  setPageTitle();

  if (updateUrl) {
    if (appState.page === "home") {
      history.pushState(
        null,
        "",
        window.location.pathname + window.location.search,
      );
    } else {
      history.pushState(null, "", currentPageHash());
    }
  }
}


function syncListBtn(item) {
  const btn = document.getElementById("detail-list-btn");
  if (!btn || !item) return;
  const yes = isInMyList(item.id, item.type);
  btn.classList.toggle("in-list", yes);
  btn.title = yes ? "Remove from List" : "Add to My List";
  btn.setAttribute("aria-label", btn.title);
  btn.onclick = () => {
    toggleMyList(item);
    syncListButtonsForItem(item);
    if (appState.page === "mylist") showMyList();
  };
}


function closeRatingMenu() {
  const control = document.getElementById("detail-rating-control");
  const btn = document.getElementById("detail-like-btn");
  const menu = document.getElementById("detail-rating-menu");
  if (!control || !control.classList.contains("open")) {
    if (menu) menu.setAttribute("aria-hidden", "true");
    if (btn) btn.setAttribute("aria-expanded", "false");
    return;
  }
  const hadFocus = Boolean(menu && menu.contains(document.activeElement));
  control.classList.remove("open");
  if (btn) btn.setAttribute("aria-expanded", "false");
  if (menu) menu.setAttribute("aria-hidden", "true");
  if (hadFocus && btn) btn.focus({ preventScroll: true });
}


function syncRatingBtn(item) {
  const btn = document.getElementById("detail-like-btn");
  const control = document.getElementById("detail-rating-control");
  const menu = document.getElementById("detail-rating-menu");
  if (!btn || !control || !menu) return;
  const ratingChoice = getRating(item.id, item.type);

  btn.classList.toggle("disliked", ratingChoice === "dislike");
  btn.classList.toggle("liked", ratingChoice === "like");
  btn.classList.toggle("loved", ratingChoice === "love");
  btn.title = ratingChoice ? `Rated: ${ratingChoice}` : "Rate";
  btn.setAttribute(
    "aria-label",
    ratingChoice ? `Rated ${ratingChoice}. Change rating` : "Rate",
  );

  btn.onclick = (e) => {
    e.stopPropagation();
    const open = !control.classList.contains("open");
    control.classList.toggle("open", open);
    btn.setAttribute("aria-expanded", String(open));
    menu.setAttribute("aria-hidden", String(!open));
    if (open) {
      const target =
        menu.querySelector("[data-rating].active") ||
        menu.querySelector("[data-rating]");
      target?.focus({ preventScroll: true });
    }
  };

  menu.onkeydown = (e) => {
    const choices = Array.from(menu.querySelectorAll("[data-rating]"));
    if (!choices.length) return;
    const idx = choices.indexOf(document.activeElement);
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const dir = e.key === "ArrowDown" ? 1 : -1;
      const next = (Math.max(idx, 0) + dir + choices.length) % choices.length;
      choices[next].focus();
    } else if (e.key === "Home") {
      e.preventDefault();
      choices[0].focus();
    } else if (e.key === "End") {
      e.preventDefault();
      choices[choices.length - 1].focus();
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      closeRatingMenu();
    } else if (e.key === "Tab") {
      e.preventDefault();
      closeRatingMenu();
    }
  };

  menu.querySelectorAll("[data-rating]").forEach((choice) => {
    const choiceValue = choice.dataset.rating;
    const active = choiceValue === ratingChoice;
    choice.classList.toggle("active", active);
    choice.setAttribute("aria-checked", String(active));
    choice.onclick = (e) => {
      e.stopPropagation();
      if (choiceValue === ratingChoice) {
        clearItemRating(item);
      } else {
        setItemRating(item, choiceValue);
      }
      closeRatingMenu();
      syncRatingBtn(item);
    };
  });
}


function playCurrentDetailEpisode(season, episode) {
  if (!appState.detailItem) return;
  playContent(appState.detailItem, season, episode);
}


async function fetchEps(tvId, sNum) {
  const requestedDetail = appState.detailItem;
  const requestId = ++uiState.episodeRequest;
  const list = document.getElementById("episodes-list");
  renderEpisodesSkeleton();
  const stale = () =>
    requestId !== uiState.episodeRequest ||
    appState.detailItem !== requestedDetail ||
    appState.detailSeason !== sNum;
  try {
    const d = await tmdb(`/tv/${tvId}/season/${sNum}`);
    if (stale()) return;
    const eps = d.episodes || [];
    if (!eps.length) {
      list.innerHTML =
        '<div class="empty-state"><svg width="60" height="60" viewBox="0 0 24 24" fill="none" stroke-width="1"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg><h3>No episodes</h3><p>Episodes for this season are not available yet.</p><button class="btn-hero btn-gray" onclick="closeDetail()">Go Back</button></div>';
      return;
    }
    list.innerHTML = eps
      .map((ep) => {
        const still = ep.still_path ? `${IMG}/w300${ep.still_path}` : "";
        const rt = ep.runtime ? `${ep.runtime}m` : "";
        const showPr = getProgress(tvId, "tv");
        const exactPr = getProgress(tvId, "tv", sNum, ep.episode_number);
        const epPr =
          exactPr ||
          (showPr &&
          Number(showPr.season) === Number(sNum) &&
          Number(showPr.episode) === Number(ep.episode_number)
            ? showPr
            : null);
        const pct = epPr ? Math.min(100, epPr.progress || 0) : 0;
        const isDone = pct >= 95;
        const isCurrent = !isDone && pct > 0;
        return `
                <div class="ep-card${isDone ? " watched" : ""}${isCurrent ? " current" : ""}" tabindex="0" role="button" aria-label="${isCurrent ? `Resume S${sNum}:E${ep.episode_number}: ` : `Play episode ${ep.episode_number}: `}${escapeHtml(ep.name) || "Episode " + ep.episode_number}" onkeydown="if(event.key==='Enter'||event.key===' ') { event.preventDefault(); this.click(); }" onclick="playCurrentDetailEpisode(${sNum},${ep.episode_number})">
                    <div class="ep-index">${ep.episode_number}</div>
                    <div class="ep-thumb" style="background-image:url(${escapeHtml(still)})">
                        <div class="ep-play-overlay"><svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg></div>
                        ${
                          pct > 0 && !isDone
                            ? `<div class="ep-progress"><div style="width:${pct}%"></div></div>`
                            : ""
                        }
                    </div>
                    <div class="ep-info">
                        <div class="ep-info-top">
                            <span class="ep-name">${escapeHtml(ep.name) || "Episode " + ep.episode_number}</span>
                            ${isDone ? '<span class="ep-watched">Watched</span>' : isCurrent ? `<span class="ep-resume" title="Resume S${sNum}:E${ep.episode_number}">Resume</span>` : ""}
                            <span class="ep-len">${escapeHtml(rt)}</span>
                        </div>
                        <div class="ep-synopsis">${escapeHtml(ep.overview || "")}</div>
                    </div>
                </div>`;
      })
      .join("");
  } catch (e) {
    if (stale()) return;
    list.innerHTML = errorMarkup(
      "Failed to load episodes",
      "We couldn't reach this season. Try again.",
      '<button type="button" class="btn-hero btn-gray" onclick="closeDetail()">Go Back</button>',
      true,
    );
    bindRetry(list, () => fetchEps(tvId, sNum));
  }
}


function getResumeProgress(id, type, season, episode) {
  const exact =
    type === "tv" ? getProgress(id, type, season, episode) : getProgress(id, type);
  const pr = exact || (type === "tv" ? getProgress(id, type) : null);
  if (!pr || !(Number(pr.currentTime) > 5) || (pr.progress || 0) >= 95) {
    return null;
  }
  if (type === "tv" && !exact) {
    // Show-level entry only counts if it points at this same episode
    if (Number(pr.season) !== Number(season) || Number(pr.episode) !== Number(episode))
      return null;
  }
  return pr;
}


function getResumePosition(id, type, season, episode) {
  const pr = getResumeProgress(id, type, season, episode);
  return pr ? Number(pr.currentTime) || 0 : 0;
}


function playContent(item, season, episode, updateUrl = true) {
  if (!item) return;
  invalidateRouteRequest();
  stopHeroTrailerPreview();
  const availability = playbackStatus(item);
  if (isPlaybackBlocked(item)) {
    warnUnreleased(item);
    return;
  }
  if (availability === "theatrical")
    showToast(`${unavailableMessage(item)} Trying anyway.`);
  saveHistory(item);

  destroyPlayerFrame();

  if (item.type === "tv" && !season && !episode) {
    const pr = getProgress(item.id, "tv");
    if (pr && pr.season && pr.episode) {
      season = pr.season;
      episode = pr.episode;
    }
  }

  const s = season || 1;
  const e = episode || 1;

  const resumeAt = getResumePosition(item.id, item.type, s, e);
  // Anime opens with its own saved provider (Ani.pm by default). Regular
  // titles keep the standard provider choice.
  const startSource = isAnimeItem(item)
    ? resolveAnimePlayerSource()
    : currentPlayerSource();
  playerState.source = startSource;

  playerState.current = {
    id: String(item.id),
    type: item.type,
    title: item.title || "",
    season: s,
    episode: e,
    year: item.year || null,
    date: item.date || "",
    genreIds: item.genreIds || [],
    originalLanguage: item.originalLanguage || "",
    expectedResume: resumeAt,
    userSeeked: false,
  };
  const mountItem = playerState.current;
  playerState.isOpen = true;
  playerState.triedSources = [];
  playerState.autoSwitched = false;
  playerState.status = "starting";

  closeDetail(false);
  // The detail close restored focus to the original card; capture it so
  // closing the player lands the keyboard cursor back on that same card.
  rememberReturnFocus("playerReturnFocus");
  const episodeLabel =
    item.type === "tv" && s && e ? ` S${s}E${e}` : "";
  setDocumentTitle(`Watching ${item.title}${episodeLabel}`);

  if (updateUrl) {
    let watchHash;
    if (item.type === "tv") {
      watchHash = season && episode ? `#tv/${item.id}/${s}/${e}` : `#tv/${item.id}`;
    } else {
      watchHash = `#movie/${item.id}`;
    }
    history.pushState(
      { isPlayer: true, type: item.type, id: item.id, season: s, episode: e },
      "",
      watchHash,
    );
  }

  // A quick close (or a second Play) must never let a stale timer inject an
  // iframe and start audio in the background.
  if (playerState.mountTimer) clearTimeout(playerState.mountTimer);
  playerState.mountTimer = setTimeout(() => {
    playerState.mountTimer = null;
    if (!playerState.isOpen || playerState.current !== mountItem) return;
    startPlayerAttempt(startSource, { fallback: false });
  }, 150);

  document.getElementById("player-overlay").classList.add("active");
  syncBodyScrollLock();
  syncPlayerSourceUI();
  const startProvider = PROVIDERS[startSource];
  setPlayerStatus(
    "starting",
    startProvider && startProvider.anipm
      ? "Finding anime on Ani.pm…"
      : `Starting ${providerLabel()}…`,
  );
}


function destroyPlayerFrame() {
  if (playerState.mountTimer) {
    clearTimeout(playerState.mountTimer);
    playerState.mountTimer = null;
  }
  clearPlayerHealthTimer();
  clearPlayerStatusTimer();
  clearPlayerResumeTimers();
  closePlayerSourceMenu();
  playerState.attemptToken++;
  playerState.triedSources = [];
  playerState.autoSwitched = false;
  playerState.status = "idle";
  playerState.lastEmbedSaveAt = 0;
  setPlayerStatus("hidden");
  playerState.isOpen = false;
  playerState.ignoreMessages = true;
  playerState.current = null;
  // Drop any anime-only source so the closed player shows the regular choice.
  playerState.source = resolvePlayerSource();
  const wrap = document.getElementById("player-frame");
  const iframe = wrap.querySelector("iframe");
  if (iframe) {
    iframe.src = "about:blank";
    iframe.remove();
  }
  wrap.innerHTML = "";
}


function closePlayer(updateUrl = true) {
  playerState.isOpen = false;
  playerState.ignoreMessages = true;
  destroyPlayerFrame();
  document.getElementById("player-overlay").classList.remove("active");
  syncCrossOriginTheatre();
  syncHeroTrailerPreview(appState.hero);
  syncBodyScrollLock();
  preserveViewportDuring(() => buildContinueRow());
  restoreReturnFocus("playerReturnFocus");
  setPageTitle();

  if (updateUrl) {
    if (appState.page === "home") {
      history.pushState(
        null,
        "",
        window.location.pathname + window.location.search,
      );
    } else {
      history.pushState(null, "", currentPageHash());
    }
  }
}


async function applyFilter(genreId, genreName, options = {}) {
  const { updateUrl = true, type = "all", sort = "rating" } = options;
  const sp = document.getElementById("search-page");
  const mr = document.getElementById("main-rows");
  const he = document.getElementById("hero");
  const ml = document.getElementById("mylist-page");
  const grid = document.getElementById("search-grid");
  const loader = document.getElementById("search-loading");

  const requestId = ++searchState.requestId;
  searchState.fetchingMore = false;
  searchState.hasMore = true;
  searchState.filter = { id: genreId, name: genreName };
  searchState.filterPaging = 1;
  searchState.query = "";
  searchState.items = [];
  setResultControls(type, sort);
  if (loader) loader.classList.remove("active");
  const sentinel = document.getElementById("infinite-scroll-sentinel");
  if (sentinel) sentinel.style.display = "none";
  navTo("filter", false);
  if (updateUrl) syncFilterUrl("push");

  he.style.display = "none";
  mr.style.display = "none";
  ml.classList.remove("active");
  sp.classList.add("active");
  setPageTitle();

  document.getElementById("search-heading").innerHTML =
    `Movies & Shows: <span>${escapeHtml(genreName)}</span>`;
  renderGridSkeleton(grid);

  try {
    const extra = {};
    if (genreName === "Anime") extra.with_original_language = "ja";
    const targets = genreTargets(genreId);
    const [m, t] = await Promise.all([
      targets.movieId
        ? tmdb("/discover/movie", {
            ...extra,
            with_genres: targets.movieId,
          })
        : Promise.resolve({ results: [], total_pages: 0 }),
      targets.tvId
        ? tmdb("/discover/tv", { ...extra, with_genres: targets.tvId })
        : Promise.resolve({ results: [], total_pages: 0 }),
    ]);
    if (requestId !== searchState.requestId) return;
    const items = [
      ...(m.results || []).map((r) => norm(r, "movie")),
      ...(t.results || []).map((r) => norm(r, "tv")),
    ].filter((i) => i && i.poster);

    if (!items.length) {
      searchState.items = [];
      searchState.hasMore = false;
      grid.innerHTML =
        '<div class="empty-state" style="grid-column: 1 / -1;"><svg width="60" height="60" viewBox="0 0 24 24" fill="none" stroke-width="1"><polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3" /></svg><h3>No matches found</h3><p>Try selecting a different genre.</p><button class="btn-hero btn-white" onclick="navTo(\'home\')">Browse Home</button></div>';
      setResultSentinel();
      return;
    }
    const totalPages = Math.max(m.total_pages || 0, t.total_pages || 0);
    searchState.items = items;
    searchState.hasMore = totalPages > 1;
    renderResultGrid();
  } catch (e) {
    if (requestId !== searchState.requestId) return;
    searchState.hasMore = false;
    setResultSentinel();
    grid.innerHTML = `<div style="grid-column: 1 / -1;">${errorMarkup(
      "Something went wrong",
      "We couldn't load this genre. Try again.",
      '<button type="button" class="btn-hero btn-gray" onclick="navTo(\'home\')">Browse Home</button>',
    )}</div>`;
    bindRetry(grid, () =>
      applyFilter(genreId, genreName, { updateUrl: false, type, sort }),
    );
  }
}


function sortResultItems(items) {
  if (searchState.sort === "newest")
    return items.sort((a, b) =>
      String(b.date || "").localeCompare(String(a.date || "")),
    );
  if (searchState.sort === "popular")
    return items.sort((a, b) => (b.popularity || 0) - (a.popularity || 0));
  return items.sort(
    (a, b) => (parseFloat(b.rating) || 0) - (parseFloat(a.rating) || 0),
  );
}

function appendResultCards(newItems) {
  const grid = document.getElementById("search-grid");
  if (!grid) return;
  const items = sortResultItems(
    newItems.filter(
      (i) => searchState.type === "all" || i.type === searchState.type,
    ),
  );
  if (!items.length) {
    setResultSentinel();
    return;
  }
  if (grid.querySelector(".empty-state")) grid.innerHTML = "";
  items.forEach((i) => grid.appendChild(makeCard(i)));
  setResultSentinel();
  scheduleInfiniteCheck();
}

function renderResultGrid() {
  const grid = document.getElementById("search-grid");
  if (!grid) return;
  const items = sortResultItems(
    searchState.items.filter(
      (i) => searchState.type === "all" || i.type === searchState.type,
    ),
  );

  if (!items.length) {
    grid.innerHTML = `<div class="empty-state" style="grid-column: 1 / -1;"><h3>No ${searchState.type === "tv" ? "shows" : searchState.type === "movie" ? "movies" : "titles"} here</h3><p>Try a different filter or sort.</p></div>`;
    setResultSentinel();
    return;
  }
  grid.innerHTML = "";
  items.forEach((i) => grid.appendChild(makeCard(i)));
  setResultSentinel();
  scheduleInfiniteCheck();
}


async function doSearch(q) {
  const sp = document.getElementById("search-page");
  const mr = document.getElementById("main-rows");
  const he = document.getElementById("hero");
  const ml = document.getElementById("mylist-page");
  const grid = document.getElementById("search-grid");
  const loader = document.getElementById("search-loading");

  if (!q.trim()) {
    sp.classList.remove("active");
    ml.classList.remove("active");
    mr.style.display = "";
    he.style.display = "";
    resetSearchState();
    setResultSentinel();
    setPageTitle();
    return;
  }
  const requestId = ++searchState.requestId;
  searchState.fetchingMore = false;
  searchState.hasMore = true;
  searchState.items = [];
  searchState.query = q;
  searchState.page = 1;
  searchState.filter = null;
  resetResultControls();
  if (loader) loader.classList.remove("active");
  const sentinel = document.getElementById("infinite-scroll-sentinel");
  if (sentinel) sentinel.style.display = "none";
  he.style.display = "none";
  mr.style.display = "none";
  ml.classList.remove("active");
  sp.classList.add("active");
  setPageTitle();

  document.getElementById("search-heading").innerHTML =
    `Search results for "<span>${escapeHtml(q)}</span>"`;
  renderGridSkeleton(grid);

  try {
    const data = await tmdb("/search/multi", { query: q });
    if (requestId !== searchState.requestId) return;
    const items = (data.results || [])
      .map((r) => norm(r))
      .filter((i) => i && i.poster);
    if (!items.length) {
      searchState.items = [];
      searchState.hasMore = false;
      grid.innerHTML =
        '<div class="empty-state" style="grid-column: 1 / -1;"><svg width="60" height="60" viewBox="0 0 24 24" fill="none" stroke-width="1"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg><h3>No results found</h3><p>Try adjusting your search query.</p><button class="btn-hero btn-white" onclick="document.getElementById(\'search-clear\').click()">Clear Search</button></div>';
      setResultSentinel();
      return;
    }
    searchState.items = items;
    searchState.hasMore = (data.total_pages || 1) > 1;
    renderResultGrid();
  } catch (e) {
    if (requestId !== searchState.requestId) return;
    searchState.hasMore = false;
    setResultSentinel();
    grid.innerHTML = `<div style="grid-column: 1 / -1;">${errorMarkup(
      "Something went wrong",
      "We couldn't finish this search. Try again.",
      '<button type="button" class="btn-hero btn-gray" onclick="document.getElementById(\'search-clear\').click()">Clear Search</button>',
    )}</div>`;
    bindRetry(grid, () => doSearch(q));
  }
}


async function fetchSuggestions(q) {
  const box = document.getElementById("search-suggestions");
  if (!q || q.length < 2) {
    box.classList.remove("active");
    box.innerHTML = "";
    return;
  }
  try {
    const data = await tmdb("/search/multi", { query: q });
    const items = (data.results || [])
      .map((r) => norm(r))
      .filter((i) => i && i.poster)
      .slice(0, 6);
    if (!items.length) {
      box.classList.remove("active");
      box.innerHTML = "";
      return;
    }
    box.innerHTML =
      items
        .map(
          (i) => `
            <div class="suggest-item" tabindex="0" role="button" aria-label="${escapeHtml(i.title)}" onkeydown="if(event.key==='Enter'||event.key===' ') { event.preventDefault(); this.click(); }" data-id="${escapeHtml(i.id)}" data-type="${escapeHtml(i.type)}">
                <img class="suggest-poster" src="${escapeHtml(i.poster)}" alt="${escapeHtml(i.title)}" loading="lazy" onerror="this.style.background='#333'">
                <div class="suggest-info">
                    <div class="suggest-title">${escapeHtml(i.title)}</div>
                    <div class="suggest-meta">
                        <span class="sug-type">${i.type === "tv" ? "Series" : "Movie"}</span>
                        ${i.year ? ` · ${escapeHtml(i.year)}` : ""}
                        ${i.rating ? ` · ★ ${i.rating}` : ""}
                    </div>
                </div>
            </div>
        `,
        )
        .join("") +
      `<div class="suggest-footer" id="suggest-see-all">See all results for "${escapeHtml(q)}"</div>`;
    box.querySelectorAll(".suggest-item").forEach((el, idx) => {
      el.onclick = () => {
        addRecentSearch(q);
        collapseSearch();
        openDetail(items[idx]);
      };
    });
    document.getElementById("suggest-see-all").onclick = () => {
      addRecentSearch(q);
      collapseSearch();
      doSearch(q);
    };
    box.classList.add("active");
  } catch (_) {
    box.classList.remove("active");
  }
}


function hideSuggestions() {
  const box = document.getElementById("search-suggestions");
  box.classList.remove("active");
  box.innerHTML = "";
}


function getRecentSearches() {
  try {
    const arr = JSON.parse(safeStorageGet("vk_recent_searches") || "[]");
    return Array.isArray(arr)
      ? arr.filter((s) => typeof s === "string" && s.trim()).slice(0, 5)
      : [];
  } catch (_) {
    return [];
  }
}


function addRecentSearch(q) {
  const term = String(q || "").trim();
  if (term.length < 2) return;
  const list = getRecentSearches().filter(
    (s) => s.toLowerCase() !== term.toLowerCase(),
  );
  list.unshift(term);
  try {
    safeStorageSet("vk_recent_searches", JSON.stringify(list.slice(0, 5)));
  } catch (_) {}
}


function clearRecentSearches() {
  try {
    safeStorageRemove("vk_recent_searches");
  } catch (_) {}
}


function showRecentSearches() {
  const box = document.getElementById("search-suggestions");
  const list = getRecentSearches();
  if (!box || !list.length) return false;
  const clock =
    '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><polyline points="12 7 12 12 15 14"/></svg>';
  box.innerHTML =
    list
      .map(
        (q) => `
        <div class="suggest-item recent-item" tabindex="0" role="button" aria-label="Search for ${escapeHtml(q)}">
            <div class="suggest-recent-icon">${clock}</div>
            <div class="suggest-info">
                <div class="suggest-title">${escapeHtml(q)}</div>
            </div>
        </div>`,
      )
      .join("") +
    '<div class="suggest-footer" id="recent-clear">Clear recent searches</div>';
  box.querySelectorAll(".recent-item").forEach((el, idx) => {
    el.onclick = () => {
      const val = list[idx];
      addRecentSearch(val);
      collapseSearch();
      doSearch(val);
    };
  });
  const clearBtn = document.getElementById("recent-clear");
  if (clearBtn)
    clearBtn.onclick = () => {
      clearRecentSearches();
      hideSuggestions();
    };
  box.classList.add("active");
  return true;
}


function moveSuggestion(dir) {
  const box = document.getElementById("search-suggestions");
  if (!box || !box.classList.contains("active")) return;
  const items = [...box.querySelectorAll(".suggest-item")];
  if (!items.length) return;
  let idx = items.findIndex((el) => el.classList.contains("hover"));
  if (idx < 0) idx = dir > 0 ? 0 : items.length - 1;
  else idx = (idx + dir + items.length) % items.length;
  items.forEach((el, i) => el.classList.toggle("hover", i === idx));
  items[idx].scrollIntoView({ block: "nearest" });
}


function toggleMyList(item) {
  const ls = [...getMyList()];
  const key = myListKey(item.id, item.type);
  const idx = ls.findIndex((i) => myListKey(i.id, i.type) === key);
  if (idx >= 0) {
    ls.splice(idx, 1);
    showToast("Removed from My List");
  } else {
    ls.unshift({
      id: item.id,
      title: item.title,
      type: item.type,
      poster: item.poster,
      backdrop: item.backdrop,
      desc: item.desc,
      rating: item.rating,
      year: item.year,
      date: item.date || "",
      releaseStatus: item.releaseStatus || "",
      genreIds: item.genreIds || [],
      originalLanguage: item.originalLanguage || "",
    });
    showToast("Added to My List");
  }
  const stored = ls.slice(0, 100);
  safeStorageSet("vk_mylist", JSON.stringify(stored));
  appState.myListCache = stored;
  syncMyListCount();
}


function syncMyListCount() {
  const count = getMyList().length;
  document.querySelectorAll(".mylist-count").forEach((el) => {
    el.textContent = String(count);
    el.setAttribute("aria-label", `${count} ${count === 1 ? "item" : "items"}`);
    el.classList.toggle("hidden", count === 0);
  });
}

function showMyList() {
  const ls = getMyList(),
    g = document.getElementById("mylist-grid"),
    em = document.getElementById("mylist-empty");
  g.innerHTML = "";
  if (!ls.length) {
    em.classList.remove("hidden");
    return;
  }
  em.classList.add("hidden");
  const sorted = [...ls];
  if (uiState.listSort === "az")
    sorted.sort((a, b) =>
      String(a.title || "").localeCompare(String(b.title || "")),
    );
  else if (uiState.listSort === "rating")
    sorted.sort(
      (a, b) => (parseFloat(b.rating) || 0) - (parseFloat(a.rating) || 0),
    );
  sorted.forEach((i) => g.appendChild(makeCard(i)));
}


function removeFromContinueWatching(item) {
  const h = readJsonArray("vk_hist").filter(
    (x) => !(String(x.id) === String(item.id) && x.type === item.type),
  );
  safeStorageSet("vk_hist", JSON.stringify(h));
  removeProgressForItem(item);
  invalidateTasteProfile();
  buildContinueRow();
  buildTasteRow();
  showToast("Removed from Continue Watching");
}


function buildContinueRow() {
  const old = document.querySelector('[data-rowid="continue"]');
  if (old) old.remove();
  const h = readJsonArray("vk_hist").filter((x) => {
    const p = getProgress(x.id, x.type);
    return (
      p &&
      !(x.type === "movie" && (p.progress || 0) >= 95) &&
      ((p.currentTime || 0) > 0 || (p.progress || 0) > 0)
    );
  });
  if (!h.length) return;
  const main = document.getElementById("main-rows");
  const row = makeRow(
    { id: "continue", title: "Continue Watching for You", mediaType: "all" },
    h,
  );
  main.insertBefore(row, main.firstChild);
  const track = row.querySelector(".slider-track");
  if (track) updateTrackEdges(track);
}


async function buildTasteRow() {
  const old = document.querySelector('[data-rowid="taste"]');
  if (old) old.remove();

  const taste = getTasteProfile();
  if (!taste.hasTaste || !taste.topGenres.length) return;

  try {
    const candidates = await fetchTasteCandidates();
    const hero = appState.hero;
    const items = candidates
      .map((item) => ({ item, match: computeMatch(item) ?? 0 }))
      .filter((entry) => entry.match > 0)
      .filter(
        (entry) =>
          !hero ||
          String(entry.item.id) !== String(hero.id) ||
          entry.item.type !== hero.type,
      )
      .sort((a, b) => b.match - a.match)
      .slice(0, 24)
      .map((entry) => entry.item);

    if (!items.length) return;

    const main = document.getElementById("main-rows");
    const continueRow = document.querySelector('[data-rowid="continue"]');
    const row = makeRow(
      { id: "taste", title: "Recommended for You", mediaType: "all" },
      items,
    );
    main.insertBefore(row, continueRow ? continueRow.nextSibling : main.firstChild);
    const track = row.querySelector(".slider-track");
    if (track) {
      updateTrackEdges(track);
      requestAnimationFrame(() => updateTrackEdges(track));
    }
  } catch (e) {
    console.warn("Taste recommendations", e);
  }
}


// Editorial spotlight inserted between home rows. Picks a fresh trending title
// each day (never the current hero) and enriches it with a single detail call.
let spotlightItem = null;
let spotlightObserver = null;

function spotlightMetaHtml(item) {
  const parts = [];
  if (item.rating)
    parts.push(`<span class="spotlight-star">★ ${escapeHtml(item.rating)}</span>`);
  if (item.year) parts.push(`<span>${escapeHtml(item.year)}</span>`);
  if (item.runtime) parts.push(`<span>${escapeHtml(item.runtime)} min</span>`);
  const genres = genreNames(item.genreIds).slice(0, 3).join(" · ");
  if (genres) parts.push(`<span>${escapeHtml(genres)}</span>`);
  return parts.join("");
}

function syncSpotlightContent(item) {
  const titleEl = document.getElementById("spotlight-title");
  const logoEl = document.getElementById("spotlight-logo");
  if (titleEl) titleEl.textContent = item.title || "";
  if (logoEl) {
    if (item.titleLogo) {
      logoEl.src = item.titleLogo;
      logoEl.alt = item.title || "";
      logoEl.hidden = false;
      if (titleEl) titleEl.hidden = true;
    } else {
      logoEl.hidden = true;
      logoEl.removeAttribute("src");
      if (titleEl) titleEl.hidden = false;
    }
  }
  const meta = document.getElementById("spotlight-meta");
  if (meta) meta.innerHTML = spotlightMetaHtml(item);
  const desc = document.getElementById("spotlight-desc");
  if (desc) desc.textContent = item.desc || "";
  const genreChip = document.getElementById("spotlight-genre");
  if (genreChip) {
    genreChip.textContent =
      genreNames(item.genreIds)[0] || (item.type === "tv" ? "Series" : "Movie");
  }
  const poster = document.getElementById("spotlight-poster");
  if (poster) {
    if (item.poster) {
      poster.src = item.poster;
      poster.alt = `${item.title} poster`;
      poster.hidden = false;
    } else {
      poster.hidden = true;
      poster.removeAttribute("src");
    }
  }
  const backdrop = document.querySelector("#home-spotlight .spotlight-backdrop");
  if (backdrop && item.backdrop) {
    backdrop.style.backgroundImage = `url("${item.backdrop}")`;
  }
}

function buildSpotlight() {
  document.getElementById("home-spotlight")?.remove();
  if (spotlightObserver) {
    spotlightObserver.disconnect();
    spotlightObserver = null;
  }
  spotlightItem = null;

  const main = document.getElementById("main-rows");
  const trending = appState.trending?.results;
  if (!main || !Array.isArray(trending)) return;

  const candidates = trending
    .map((r) => norm(r))
    .filter(
      (i) =>
        i &&
        i.backdrop &&
        i.poster &&
        i.desc &&
        !isUnreleased(i) &&
        !isHeroItem(i),
    )
    .slice(0, 8);
  if (!candidates.length) return;

  const day = Math.floor(Date.now() / 86400000);
  const item = candidates[day % candidates.length];
  spotlightItem = item;

  const section = document.createElement("section");
  section.id = "home-spotlight";
  section.className = "home-spotlight";
  section.setAttribute("aria-label", "Dert Spotlight");
  section.innerHTML = `
    <div class="spotlight-card">
      <div class="spotlight-backdrop" aria-hidden="true"></div>
      <div class="spotlight-wash" aria-hidden="true"></div>
      <div class="spotlight-frame" aria-hidden="true">
        <span class="spotlight-tick tl"></span>
        <span class="spotlight-tick br"></span>
      </div>
      <div class="spotlight-inner">
        <div class="spotlight-copy">
          <div class="spotlight-eyebrow">
            <span class="spotlight-dot" aria-hidden="true"></span>
            <span id="spotlight-kicker">DERT SPOTLIGHT</span>
            <span class="spotlight-genre" id="spotlight-genre"></span>
          </div>
          <img class="spotlight-logo" id="spotlight-logo" alt="" hidden>
          <h2 class="spotlight-title" id="spotlight-title"></h2>
          <div class="spotlight-meta" id="spotlight-meta"></div>
          <p class="spotlight-desc" id="spotlight-desc"></p>
          <div class="spotlight-actions">
            <button class="btn-hero btn-white spotlight-play" id="spotlight-play" type="button">
              <span>Start watching</span>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <line x1="7" y1="17" x2="17" y2="7"></line>
                <polyline points="7 7 17 7 17 17"></polyline>
              </svg>
            </button>
            <button class="spotlight-info" id="spotlight-info" type="button">More info</button>
          </div>
        </div>
        <div class="spotlight-art" aria-hidden="true">
          <div class="spotlight-art-glow"></div>
          <img class="spotlight-poster" id="spotlight-poster" alt="" hidden>
        </div>
      </div>
    </div>`;

  const anchor =
    main.querySelector('[data-rowid="now-play"]') ||
    Array.from(main.querySelectorAll(".content-row"))[2];
  if (anchor && anchor.nextSibling) main.insertBefore(section, anchor.nextSibling);
  else main.appendChild(section);

  const logoEl = section.querySelector("#spotlight-logo");
  const titleEl = section.querySelector("#spotlight-title");
  logoEl.onerror = () => {
    logoEl.hidden = true;
    logoEl.removeAttribute("src");
    if (titleEl) titleEl.hidden = false;
  };
  syncSpotlightContent(item);

  section.querySelector("#spotlight-play").onclick = () => playContent(item);
  section.querySelector("#spotlight-info").onclick = (e) =>
    openDetail(item, true, e.currentTarget);

  if ("IntersectionObserver" in window) {
    spotlightObserver = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            section.classList.add("in-view");
            spotlightObserver?.unobserve(section);
          }
        });
      },
      { threshold: 0.12 },
    );
    spotlightObserver.observe(section);
  } else {
    section.classList.add("in-view");
  }

  tmdb(`/${item.type}/${item.id}`, DETAIL_EXTRA)
    .then((det) => {
      if (spotlightItem !== item || !det) return;
      item.titleLogo = pickTitleLogo(det) || item.titleLogo;
      item.runtime = pickRuntime(det, item.type) || item.runtime;
      item.desc = det.overview || item.desc;
      if (det.vote_average) item.rating = Number(det.vote_average).toFixed(1);
      if (Array.isArray(det.genres) && det.genres.length) {
        item.genreIds = det.genres.map((g) => g.id);
      }
      syncSpotlightContent(item);
    })
    .catch(() => {});
}

