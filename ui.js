/* ui.js - skeletons, hero, rows/cards, search, detail, player */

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


function resetResultControls() {
  searchState.type = "all";
  searchState.sort = "rating";
  const sortSelect = document.getElementById("result-sort");
  if (sortSelect) sortSelect.value = "rating";
  document.querySelectorAll("#result-type button").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.type === "all");
  });
}


function resetSearchState() {
  clearTimeout(searchState.searchTimer);
  clearTimeout(searchState.suggestTimer);
  searchState.searchTimer = null;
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


function resetPlayerTipTimer(delay = 9000) {
  if (playerState.tipTimer) clearTimeout(playerState.tipTimer);
  playerState.tipTimer = setTimeout(() => {
    const topActions = document.querySelector(".player-top-actions");
    if (topActions) topActions.classList.add("faded");
  }, delay);
}


function cyclePlayerSource(reloadIfPlaying = true) {
  const ids = Object.keys(PROVIDERS);
  const next = ids[(ids.indexOf(playerState.source) + 1) % ids.length];
  playerState.source = PROVIDERS[next] ? next : "vidlink";
  safeStorageSet("vk_player", playerState.source);
  safeStorageSet("vk_player_explicit_v1", "1");

  const lbl = providerLabel();
  const playerText = document.getElementById("player-source-text");
  if (playerText) playerText.textContent = `Player: ${lbl}`;
  const quickText = document.getElementById("player-quick-source-text");
  if (quickText) quickText.textContent = `Player: ${lbl}`;

  showToast(`Player set to ${lbl}`);

  if (reloadIfPlaying && playerState.current && playerState.isOpen) {
    const s = playerState.current.season || 1;
    const e = playerState.current.episode || 1;
    const resumeAt = getResumePosition(playerState.current.id, playerState.current.type, s, e);
    const provider = PROVIDERS[playerState.source] || PROVIDERS.vidlink || PROVIDERS.vidy;
    const url = provider.buildUrl({
      type: playerState.current.type,
      id: playerState.current.id,
      season: s,
      episode: e,
      progress: resumeAt,
      color: "e50914",
    });

    const frame = document.getElementById("player-frame");
    if (frame) {
      playerState.ignoreMessages = true;
      playerState.current.expectedResume = resumeAt;
      playerState.current.userSeeked = false;
      frame.innerHTML = `<iframe src="${url}" allow="encrypted-media; autoplay *; fullscreen *; picture-in-picture" allowfullscreen></iframe>`;
      ensureCrossOriginViewportProbe();
      applyCrossOriginFrameFix(frame.querySelector("iframe"));
      syncCrossOriginTheatre();
      playerState.ignoreMessages = false;
    }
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
      // Movie and TV endpoints need their own genre ids (see genreTargets).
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
    searchState.items = searchState.items.concat(
      items.filter((i) => !seen.has(`${i.type}_${i.id}`)),
    );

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
    renderResultGrid();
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
      if (ep.includes("/discover/")) {
        const page = Math.floor(Math.random() * 3) + 1;
        ep += `&page=${page}`;
      }
      const data = await tmdb(ep);
      if (cfg.id === "trending") appState.trending = data;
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
  // No half-wired buttons while the hero item is still unknown.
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
      <svg width="60" height="60" viewBox="0 0 24 24" fill="none" stroke="#ff4444" stroke-width="1">
        <circle cx="12" cy="12" r="10"></circle>
        <line x1="12" y1="8" x2="12" y2="12"></line>
        <line x1="12" y1="16" x2="12" y2="16"></line>
      </svg>
      <h3 style="color:#ff4444">${escapeHtml(title)}</h3>
      <p>${escapeHtml(message)}</p>
      <button type="button" class="btn-hero btn-white retry-btn" style="margin-top:20px;">Try Again</button>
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
    const unique = items.filter((item) => {
      const key = `${item.type}_${item.id}`;
      if (seenIds.has(key)) return false;
      seenIds.add(key);
      return true;
    });
    if (!unique.length) return;
    const row = makeRow(cfg, unique);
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
}


function applyTabFilterToRow(row, page = appState.page) {
  if (!row || row.dataset.type !== "all") return;
  const expected = heroTypeForPage(page);
  let visible = 0;
  row.querySelectorAll(".card").forEach((card) => {
    const show =
      !expected ||
      !card.dataset.mediaType ||
      card.dataset.mediaType === expected;
    card.classList.toggle("tab-hidden", !show);
    if (show && !card.classList.contains("hero-duplicate")) visible++;
  });
  row.classList.toggle("hidden", Boolean(expected) && visible === 0);
  const track = row.querySelector(".slider-track");
  if (track) updateTrackEdges(track);
}


function makeRow(cfg, items) {
  const sec = document.createElement("section");
  sec.className = "content-row";
  sec.dataset.type = cfg.mediaType;
  sec.dataset.rowid = cfg.id;

  // Only /discover/ rows have a real full-list page behind "Explore All".
  const genreMatch = cfg.endpoint && cfg.endpoint.match(/with_genres=(\d+)/);
  const seeAllGenre = genreMatch ? genreMatch[1] : null;
  const seeAllName = cfg.id === "anime-tv" ? "Anime" : cfg.title;
  const seeAllHtml = seeAllGenre
    ? `<span class="see-all" role="button" tabindex="0" data-genre="${seeAllGenre}" data-genre-name="${escapeHtml(seeAllName)}" aria-label="Explore all ${escapeHtml(seeAllName)}">Explore All <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"></polyline></svg></span>`
    : "";
  sec.innerHTML = `
        <div class="row-head">
            <h2>${cfg.title}</h2>
            ${seeAllHtml}
        </div>
        <div class="slider-wrap">
            <button class="slide-arrow l" aria-label="Left">
                <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
                    <polyline points="15 18 9 12 15 6"></polyline>
                </svg>
            </button>
            <div class="slider-track"></div>
            <button class="slide-arrow r" aria-label="Right">
                <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
                    <polyline points="9 18 15 12 9 6"></polyline>
                </svg>
            </button>
        </div>`;
  const track = sec.querySelector(".slider-track");
  const cardOptions = { canRemoveFromContinue: cfg.id === "continue" };
  items.forEach((item, idx) =>
    track.appendChild(makeCard(item, cfg.badge, idx, cardOptions)),
  );
  applyTabFilterToRow(sec);
  sec.querySelector(".slide-arrow.l").onclick = () =>
    track.scrollBy({ left: -track.clientWidth * 0.82, behavior: "smooth" });
  sec.querySelector(".slide-arrow.r").onclick = () =>
    track.scrollBy({ left: track.clientWidth * 0.82, behavior: "smooth" });

  const seeAll = sec.querySelector(".see-all");
  if (seeAll) {
    seeAll.onclick = () =>
      applyFilter(seeAll.dataset.genre, seeAll.dataset.genreName);
    makeInteractive(seeAll);
  }

  let scrollTimeout;
  track.addEventListener(
    "scroll",
    () => {
      clearTimeout(scrollTimeout);
      scrollTimeout = setTimeout(() => updateTrackEdges(track), 50);
    },
    { passive: true },
  );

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
        const nowInList = isInMyList(item.id, item.type);
        button.innerHTML = nowInList ? CARD_ICONS.check : CARD_ICONS.plus;
        button.title = nowInList ? "Remove from List" : "Add to My List";
        button.setAttribute("aria-label", button.title);
        button.classList.toggle("in-list", nowInList);
        if (!nowInList && appState.page === "mylist") showMyList();
      } else if (action === "remove-continue") {
        removeFromContinueWatching(item);
      } else if (action === "info") {
        openDetail(item, true, card);
      }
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
    ? `<button class="card-circle card-remove-btn" data-do="remove-continue" title="Remove from Continue Watching" aria-label="Remove from Continue Watching">${CARD_ICONS.remove}</button>`
    : "";
  panel.innerHTML = `
        <div class="card-btns">
            <button class="card-circle play-c" data-do="play" title="Play" aria-label="Play">
                <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor"><path d="M6 4l15 8-15 8z"/></svg>
            </button>
            <button class="card-circle ${inList ? "in-list" : ""}" data-do="list" title="${inList ? "Remove from List" : "Add to My List"}" aria-label="${inList ? "Remove from List" : "Add to My List"}">${inList ? CARD_ICONS.check : CARD_ICONS.plus}</button>
            ${removeContinueButton}
            <button class="card-circle card-info-btn" data-do="info" title="More Info" aria-label="More Info">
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
    const track = card.closest(".slider-track");
    if (track) tracks.add(track);
  });
  tracks.forEach((track) => updateTrackEdges(track));
}


const HERO_POOL_SIZE = 5;
const HERO_ROTATE_MS = 10000;
let heroRotateTimer = null;
let heroCarouselBound = false;
let heroHoverPaused = false;
let heroFocusPaused = false;
let heroInView = true;
let heroAnimateNext = false;
let heroSwapTimer = null;
let heroBackdropToken = 0;
let heroTrailerTimer = null;
let heroTrailerPlayTimer = null;
let heroTrailerPlayer = null;
let heroTrailerStarting = false;
let heroTrailerGeneration = 0;
let heroTrailerTarget = "";
let heroTrailerFailedTarget = "";
let heroTrailerResizeObserver = null;
let youtubeIframeApiPromise = null;


function loadYouTubeIframeApi() {
  if (window.YT && window.YT.Player) return Promise.resolve(window.YT);
  if (youtubeIframeApiPromise) return youtubeIframeApiPromise;

  youtubeIframeApiPromise = new Promise((resolve, reject) => {
    const previousReady = window.onYouTubeIframeAPIReady;
    const script = document.createElement("script");
    script.src = "https://www.youtube.com/iframe_api";
    script.async = true;
    script.onload = () => {
      if (window.YT && window.YT.Player) resolve(window.YT);
    };
    script.onerror = () => {
      youtubeIframeApiPromise = null;
      reject(new Error("YouTube's trailer player could not be loaded"));
    };
    window.onYouTubeIframeAPIReady = () => {
      if (typeof previousReady === "function") previousReady();
      if (window.YT && window.YT.Player) resolve(window.YT);
      else reject(new Error("YouTube's trailer player did not initialize"));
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


function heroTrailerAllowed() {
  return (
    document.visibilityState !== "hidden" &&
    heroInView &&
    !isMobileHeroViewport() &&
    !prefersReducedMotion() &&
    location.protocol !== "file:" &&
    !document.querySelector(
      ".detail-overlay.active, .player-overlay.active, .trailer-overlay.active, .legal-overlay.active, .sync-overlay.active, .migrate-overlay.active",
    )
  );
}


function setHeroTrailerMuteButton(muted) {
  const button = document.getElementById("hero-trailer-toggle");
  if (!button) return;
  const action = muted ? "Unmute" : "Mute";
  button.setAttribute("aria-label", `${action} hero trailer`);
  button.setAttribute("title", `${action} hero trailer`);
  button.setAttribute("aria-pressed", String(muted));
  button.innerHTML = muted
    ? `<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11 5 6 9H3v6h3l5 4V5z"/><line x1="17" y1="9" x2="23" y2="15"/><line x1="23" y1="9" x2="17" y2="15"/></svg>`
    : `<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11 5 6 9H3v6h3l5 4V5z"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M19 5a10 10 0 0 1 0 14"/></svg>`;
}


function resizeHeroTrailerPlayer() {
  if (!heroTrailerPlayer) return;
  const layer = document.getElementById("hero-trailer-layer");
  const rect = layer?.getBoundingClientRect();
  if (!rect || !rect.width || !rect.height) return;
  const width = Math.max(rect.width, rect.height * (16 / 9));
  const height = Math.max(rect.height, rect.width * (9 / 16));
  heroTrailerPlayer.setSize(Math.ceil(width), Math.ceil(height));
}


function stopHeroTrailerPreview() {
  heroTrailerGeneration++;
  if (heroTrailerTimer) {
    clearTimeout(heroTrailerTimer);
    heroTrailerTimer = null;
  }
  if (heroTrailerPlayTimer) {
    clearTimeout(heroTrailerPlayTimer);
    heroTrailerPlayTimer = null;
  }
  if (heroTrailerResizeObserver) {
    heroTrailerResizeObserver.disconnect();
    heroTrailerResizeObserver = null;
  }
  window.removeEventListener("resize", resizeHeroTrailerPlayer);
  if (heroTrailerPlayer) {
    heroTrailerPlayer.destroy();
    heroTrailerPlayer = null;
  }
  heroTrailerStarting = false;
  const layer = document.getElementById("hero-trailer-layer");
  if (layer) {
    layer.classList.remove("active");
    layer.innerHTML = '<div id="hero-trailer-player"></div>';
  }
  const button = document.getElementById("hero-trailer-toggle");
  if (button) button.hidden = true;
}


async function startHeroTrailerPreview(item, generation) {
  if (
    generation !== heroTrailerGeneration ||
    appState.hero !== item ||
    !heroTrailerAllowed()
  )
    return;
  heroTrailerStarting = true;
  try {
    const YT = await loadYouTubeIframeApi();
    if (generation !== heroTrailerGeneration) return;
    if (appState.hero !== item || !heroTrailerAllowed()) {
      heroTrailerStarting = false;
      return;
    }
    const layer = document.getElementById("hero-trailer-layer");
    if (!layer) {
      heroTrailerStarting = false;
      return;
    }
    layer.innerHTML = '<div id="hero-trailer-player"></div>';
    heroTrailerPlayer = new YT.Player("hero-trailer-player", {
      width: "100%",
      height: "100%",
      videoId: item.trailerKey,
      playerVars: {
        autoplay: 1,
        controls: 0,
        disablekb: 1,
        enablejsapi: 1,
        loop: 1,
        modestbranding: 1,
        mute: 1,
        origin: location.origin,
        playlist: item.trailerKey,
        playsinline: 1,
        rel: 0,
      },
      events: {
        onReady(event) {
          if (
            generation !== heroTrailerGeneration ||
            appState.hero !== item ||
            !heroTrailerAllowed()
          ) {
            event.target.destroy();
            return;
          }
          heroTrailerPlayer = event.target;
          heroTrailerStarting = false;
          event.target.mute();
          event.target.playVideo();
          heroTrailerPlayTimer = setTimeout(() => {
            heroTrailerPlayTimer = null;
            if (
              generation === heroTrailerGeneration &&
              heroTrailerPlayer &&
              heroTrailerPlayer.getPlayerState() !== YT.PlayerState.PLAYING
            ) {
              heroTrailerFailedTarget = heroTrailerTarget;
              stopHeroTrailerPreview();
            }
          }, 5000);
        },
        onStateChange(event) {
          if (
            generation !== heroTrailerGeneration ||
            event.data !== YT.PlayerState.PLAYING
          )
            return;
          if (heroTrailerPlayTimer) {
            clearTimeout(heroTrailerPlayTimer);
            heroTrailerPlayTimer = null;
          }
          if (layer.classList.contains("active")) return;
          setHeroTrailerMuteButton(true);
          const button = document.getElementById("hero-trailer-toggle");
          if (button) button.hidden = false;
          layer.classList.add("active");
          resizeHeroTrailerPlayer();
          if ("ResizeObserver" in window) {
            heroTrailerResizeObserver = new ResizeObserver(
              resizeHeroTrailerPlayer,
            );
            heroTrailerResizeObserver.observe(layer);
          } else {
            window.addEventListener("resize", resizeHeroTrailerPlayer);
          }
        },
        onError(event) {
          if (generation !== heroTrailerGeneration) return;
          console.warn("Hero trailer preview could not be played", event.data);
          heroTrailerFailedTarget = heroTrailerTarget;
          stopHeroTrailerPreview();
        },
        onAutoplayBlocked() {
          if (generation !== heroTrailerGeneration) return;
          heroTrailerFailedTarget = heroTrailerTarget;
          stopHeroTrailerPreview();
        },
      },
    });
  } catch (error) {
    if (generation !== heroTrailerGeneration) return;
    console.warn("Hero trailer preview is unavailable", error);
    heroTrailerFailedTarget = heroTrailerTarget;
    stopHeroTrailerPreview();
  }
}


function syncHeroTrailerPreview(item = appState.hero) {
  if (!item) {
    stopHeroTrailerPreview();
    heroTrailerTarget = "";
    heroTrailerFailedTarget = "";
    return;
  }
  const target = `${item.type}:${item.id}:${item.trailerKey || ""}`;
  if (target !== heroTrailerTarget) {
    stopHeroTrailerPreview();
    heroTrailerTarget = target;
    heroTrailerFailedTarget = "";
  }
  if (!item.trailerKey || !heroTrailerAllowed()) {
    if (heroTrailerTimer || heroTrailerStarting || heroTrailerPlayer)
      stopHeroTrailerPreview();
    return;
  }
  if (heroTrailerFailedTarget === target) return;
  if (heroTrailerTimer || heroTrailerStarting || heroTrailerPlayer) return;
  const generation = heroTrailerGeneration;
  heroTrailerTimer = setTimeout(() => {
    heroTrailerTimer = null;
    void startHeroTrailerPreview(item, generation);
  }, 2500);
}


function prefersReducedMotion() {
  return Boolean(
    window.matchMedia &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches,
  );
}


function stopHeroRotation() {
  if (heroRotateTimer) {
    clearTimeout(heroRotateTimer);
    heroRotateTimer = null;
  }
}


function heroRotationBlocked() {
  if (document.hidden) return true;
  if (heroHoverPaused || heroFocusPaused) return true;
  if (!heroInView) return true;
  if (
    document.querySelector(
      ".detail-overlay.active, .player-overlay.active, .sync-overlay.active",
    )
  )
    return true;
  return false;
}


function heroRotateTick() {
  heroRotateTimer = null;
  const pool = appState.heroPool || [];
  if (pool.length < 2 || prefersReducedMotion()) return;
  if (heroRotationBlocked()) {
    heroRotateTimer = setTimeout(heroRotateTick, 1500);
    return;
  }
  showHeroAt(appState.heroIndex + 1);
}


function scheduleHeroRotation(delay = HERO_ROTATE_MS) {
  stopHeroRotation();
  const pool = appState.heroPool || [];
  if (pool.length < 2 || prefersReducedMotion()) return;
  heroRotateTimer = setTimeout(heroRotateTick, delay);
}


function initHeroCarouselControls() {
  if (heroCarouselBound) return;
  const hero = document.getElementById("hero");
  if (!hero) return;
  heroCarouselBound = true;
  const trailerToggle = document.getElementById("hero-trailer-toggle");
  if (trailerToggle) {
    trailerToggle.onclick = () => {
      if (!heroTrailerPlayer) return;
      if (heroTrailerPlayer.isMuted()) {
        heroTrailerPlayer.unMute();
        setHeroTrailerMuteButton(false);
      } else {
        heroTrailerPlayer.mute();
        setHeroTrailerMuteButton(true);
      }
    };
  }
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
    scheduleHeroRotation();
    syncHeroTrailerPreview(appState.hero);
  });
  if (window.matchMedia) {
    const mobileHeroQuery = window.matchMedia("(max-width: 768px)");
    const onHeroViewportChange = () => {
      if (!heroTrailerAllowed()) stopHeroTrailerPreview();
      syncHeroTrailerPreview(appState.hero);
    };
    if (mobileHeroQuery.addEventListener)
      mobileHeroQuery.addEventListener("change", onHeroViewportChange);
    else if (mobileHeroQuery.addListener)
      mobileHeroQuery.addListener(onHeroViewportChange);
  }
  if ("IntersectionObserver" in window) {
    new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        heroInView = entry ? entry.isIntersecting : true;
        scheduleHeroRotation();
        syncHeroTrailerPreview(appState.hero);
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
  setHero(pool[nextIndex], appState.heroPoolFromTaste, requestId, {
    syncRows: false,
  });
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


async function setHero(item, fromTaste, requestId, options = {}) {
  if (!item || requestId !== appState.heroRequest) return;
  appState.hero = item;
  appState.hero.fromTaste = fromTaste;
  renderHero();
  if (options.syncRows !== false) syncHeroCardVisibility();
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
    syncHeroListBtn(item);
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
  // Keep TMDB's ranking; only drop the low-signal tail when stronger options exist.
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


async function openDetail(item, updateUrl = true, focusEl = null) {
  if (!item) return;
  stopHeroTrailerPreview();
  clearDetailSwipeStyles();
  const requestId = ++uiState.detailRequest;
  if (uiState.detailSwitchTimer) {
    clearTimeout(uiState.detailSwitchTimer);
    uiState.detailSwitchTimer = null;
  }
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

  document.getElementById("detail-hero").style.backgroundImage = item.backdrop
    ? `url(${item.backdrop})`
    : "none";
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

  const trailerBtn = document.getElementById("detail-trailer-btn");
  if (trailerBtn) {
    trailerBtn.style.display = "none";
    trailerBtn.onclick = null;
  }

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
  document.querySelector(".detail-modal")?.scrollTo(0, 0);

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
    if (trailerKey && trailerBtn) {
      trailerBtn.style.display = "";
      trailerBtn.onclick = (e) => {
        e.stopPropagation();
        openTrailer(trailerKey);
      };
    }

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
        closeDetail();
        setTimeout(() => openDetail(si), 350);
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
        '<button type="button" class="btn-hero btn-gray" style="margin-top:10px;" onclick="closeDetail()">Go Back</button>',
        true,
      );
      bindRetry(sg, () => openDetail(item, false));
    }
  }
}


function closeDetail(updateUrl = true) {
  if (uiState.detailSwitchTimer) {
    clearTimeout(uiState.detailSwitchTimer);
    uiState.detailSwitchTimer = null;
  }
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
      history.pushState(null, "", "#" + appState.page);
    }
  }
}


function syncListBtn(item) {
  const btn = document.getElementById("detail-list-btn");
  const yes = isInMyList(item.id, item.type);
  btn.classList.toggle("in-list", yes);
  btn.title = yes ? "Remove from List" : "Add to My List";
  btn.onclick = () => {
    toggleMyList(item);
    syncListBtn(item);
    if (appState.page === "mylist") showMyList();
  };
}


function closeRatingMenu() {
  document.getElementById("detail-rating-control")?.classList.remove("open");
}


function syncRatingBtn(item) {
  const btn = document.getElementById("detail-like-btn");
  const control = document.getElementById("detail-rating-control");
  const menu = document.getElementById("detail-rating-menu");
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
    control.classList.toggle("open");
  };

  menu.querySelectorAll("[data-rating]").forEach((choice) => {
    const choiceValue = choice.dataset.rating;
    choice.classList.toggle("active", choiceValue === ratingChoice);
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
        '<div class="empty-state"><svg width="60" height="60" viewBox="0 0 24 24" fill="none" stroke="#555" stroke-width="1"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg><h3>No episodes</h3><p>Episodes for this season are not available yet.</p><button class="btn-hero btn-gray" style="margin-top: 20px;" onclick="closeDetail()">Go Back</button></div>';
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
      '<button type="button" class="btn-hero btn-gray" style="margin-top:10px;" onclick="closeDetail()">Go Back</button>',
      true,
    );
    bindRetry(list, () => fetchEps(tvId, sNum));
  }
}


function getResumePosition(id, type, season, episode) {
  const exact =
    type === "tv" ? getProgress(id, type, season, episode) : getProgress(id, type);
  const pr = exact || (type === "tv" ? getProgress(id, type) : null);
  if (!pr || !(pr.currentTime > 5) || (pr.progress || 0) >= 95) return 0;
  if (type === "tv" && !exact) {
    // Show-level entry only counts if it points at this same episode
    if (Number(pr.season) !== Number(season) || Number(pr.episode) !== Number(episode))
      return 0;
  }
  return pr.currentTime;
}


function playContent(item, season, episode, updateUrl = true) {
  if (!item) return;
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
  const provider =
    PROVIDERS[playerState.source] || PROVIDERS.vidlink || PROVIDERS.vidy;
  const url = provider.buildUrl({
    type: item.type,
    id: item.id,
    season: s,
    episode: e,
    progress: resumeAt,
    color: "e50914",
  });

  playerState.current = {
    id: String(item.id),
    type: item.type,
    season: s,
    episode: e,
    expectedResume: resumeAt,
    userSeeked: false,
  };
  playerState.isOpen = true;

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
  const mountItem = playerState.current;
  playerState.mountTimer = setTimeout(() => {
    playerState.mountTimer = null;
    if (!playerState.isOpen || playerState.current !== mountItem) return;
    const frame = document.getElementById("player-frame");
    if (!frame) return;
    playerState.ignoreMessages = false;
    frame.innerHTML = `<iframe src="${url}" allow="encrypted-media; autoplay *; fullscreen *; picture-in-picture" allowfullscreen></iframe>`;
    ensureCrossOriginViewportProbe();
    applyCrossOriginFrameFix(frame.querySelector("iframe"));
    syncCrossOriginTheatre();
  }, 150);

  const quickText = document.getElementById("player-quick-source-text");
  if (quickText) quickText.textContent = `Player: ${providerLabel()}`;

  const topActions = document.querySelector(".player-top-actions");
  if (topActions) {
    topActions.classList.remove("faded");
    resetPlayerTipTimer(4000);
  }

  document.getElementById("player-overlay").classList.add("active");
  syncBodyScrollLock();
}


function destroyPlayerFrame() {
  if (playerState.mountTimer) {
    clearTimeout(playerState.mountTimer);
    playerState.mountTimer = null;
  }
  playerState.isOpen = false;
  playerState.ignoreMessages = true;
  playerState.current = null;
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
  if (playerState.tipTimer) clearTimeout(playerState.tipTimer);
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
      history.pushState(null, "", "#" + appState.page);
    }
  }
}


async function applyFilter(genreId, genreName) {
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
  resetResultControls();
  if (loader) loader.classList.remove("active");
  const sentinel = document.getElementById("infinite-scroll-sentinel");
  if (sentinel) sentinel.style.display = "none";
  navTo("filter", false);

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
    // Movie and TV endpoints need their own genre ids (see genreTargets).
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
        '<div class="empty-state" style="grid-column: 1 / -1;"><svg width="60" height="60" viewBox="0 0 24 24" fill="none" stroke="#555" stroke-width="1"><polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3" /></svg><h3>No matches found</h3><p>Try selecting a different genre.</p><button class="btn-hero btn-white" style="margin-top: 20px;" onclick="navTo(\'home\')">Browse Home</button></div>';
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
      '<button type="button" class="btn-hero btn-gray" style="margin-top:10px;" onclick="navTo(\'home\')">Browse Home</button>',
    )}</div>`;
    bindRetry(grid, () => applyFilter(genreId, genreName));
  }
}


function renderResultGrid() {
  const grid = document.getElementById("search-grid");
  if (!grid) return;
  let items = [...searchState.items];
  if (searchState.type !== "all") items = items.filter((i) => i.type === searchState.type);
  if (searchState.sort === "newest")
    items.sort((a, b) =>
      String(b.date || "").localeCompare(String(a.date || "")),
    );
  else if (searchState.sort === "popular")
    items.sort((a, b) => (b.popularity || 0) - (a.popularity || 0));
  else
    items.sort(
      (a, b) => (parseFloat(b.rating) || 0) - (parseFloat(a.rating) || 0),
    );

  grid.innerHTML = "";
  if (!items.length) {
    const label =
      searchState.type === "tv"
        ? "shows"
        : searchState.type === "movie"
          ? "movies"
          : "titles";
    grid.innerHTML = `<div class="empty-state" style="grid-column: 1 / -1;"><h3>No ${label} here</h3><p>Try a different filter or sort.</p></div>`;
    setResultSentinel();
    return;
  }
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
        '<div class="empty-state" style="grid-column: 1 / -1;"><svg width="60" height="60" viewBox="0 0 24 24" fill="none" stroke="#555" stroke-width="1"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg><h3>No results found</h3><p>Try adjusting your search query.</p><button class="btn-hero btn-white" style="margin-top: 20px;" onclick="document.getElementById(\'search-clear\').click()">Clear Search</button></div>';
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
      '<button type="button" class="btn-hero btn-gray" style="margin-top:10px;" onclick="document.getElementById(\'search-clear\').click()">Clear Search</button>',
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
  } catch (e) {
    console.warn("Taste recommendations", e);
  }
}

