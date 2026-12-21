/* ui.js - skeletons, hero, rows/cards, search, detail, player */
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
  searchState.type = "all";
  searchState.sort = "rating";
  searchState.fetchingMore = false;

  const sortSelect = document.getElementById("result-sort");
  if (sortSelect) sortSelect.value = "rating";
  document.querySelectorAll("#result-type button").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.type === "all");
  });

  const sentinel = document.getElementById("infinite-scroll-sentinel");
  if (sentinel) sentinel.style.display = "";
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
      playerState.ignoreMessages = false;
    }
  }
}


async function loadNextPage() {
  const sp = document.getElementById("search-page");
  if (!sp.classList.contains("active")) return;

  searchState.fetchingMore = true;
  const loader = document.getElementById("search-loading");
  loader.classList.add("active");

  try {
    let results = [];
    if (searchState.filter) {
      searchState.filterPaging++;
      const params = { with_genres: searchState.filter.id, page: searchState.filterPaging };
      if (searchState.filter.name === "Anime") params.with_original_language = "ja";
      const [m, t] = await Promise.all([
        tmdb("/discover/movie", params),
        tmdb("/discover/tv", params),
      ]);
      results = [
        ...(m.results || []).map((r) => norm(r, "movie")),
        ...(t.results || []).map((r) => norm(r, "tv")),
      ];
    } else if (searchState.query) {
      searchState.page++;
      // Page 1 uses /search/multi, so later pages must too. Mixing per-type
      // endpoints here would skip items from the first mixed page.
      const data = await tmdb("/search/multi", {
        query: searchState.query,
        page: searchState.page,
      });
      results = (data.results || []).map((r) => norm(r)).filter(Boolean);
    }

    const items = results.filter((i) => i && i.poster);
    const seen = new Set(searchState.items.map((i) => `${i.type}_${i.id}`));
    searchState.items = searchState.items.concat(
      items.filter((i) => !seen.has(`${i.type}_${i.id}`)),
    );
    renderResultGrid();

    if (results.length === 0) {
      document.getElementById("infinite-scroll-sentinel").style.display =
        "none";
    }
  } catch (e) {
    console.error("Paging error", e);
  } finally {
    searchState.fetchingMore = false;
    loader.classList.remove("active");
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
  ["hero-play-btn", "hero-info-btn"].forEach((id) => {
    const btn = document.getElementById(id);
    if (btn) btn.disabled = true;
  });
}


function clearHeroSkeleton() {
  const hero = document.getElementById("hero");
  if (hero) hero.classList.remove("is-loading");
  ["hero-title", "hero-overview"].forEach((id) => {
    document.getElementById(id)?.classList.remove(
      "skeleton", "skeleton-hero-title", "skeleton-hero-text",
    );
  });
  ["hero-play-btn", "hero-info-btn"].forEach((id) => {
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


async function setHero(item, fromTaste, requestId) {
  if (!item || requestId !== appState.heroRequest) return;
  appState.hero = item;
  appState.hero.fromTaste = fromTaste;
  renderHero();
  syncHeroCardVisibility();
  await enrichHeroItem(item, requestId);
}


async function enrichHeroItem(item, requestId) {
  if (!item || item.logoFetched) return;
  item.logoFetched = true;
  try {
    const data = await tmdb(`/${item.type}/${item.id}`, DETAIL_EXTRA);
    if (appState.hero !== item || requestId !== appState.heroRequest) return;
    item.titleLogo = pickTitleLogo(data);
    item.certification = pickCertification(data, item.type);
    item.trailerKey = pickTrailer(data);
    item.releaseInfo = pickReleaseInfo(data, item.type);
    item.releaseStatus = data.status || item.releaseStatus;
    item.voteCount = Number(data.vote_count) || item.voteCount || 0;
    renderHero();
  } catch (_) {}
}


async function pickHero(pageType = appState.page) {
  const requestId = ++appState.heroRequest;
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
        return setHero(
          use[Math.floor(Math.random() * Math.min(use.length, 5))],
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
    const list = all.filter(
      (i) => (!heroType || i.type === heroType) && isReleased(i),
    );
    if (!list.length) return;
    return setHero(
      list[Math.floor(Math.random() * Math.min(list.length, 6))],
      false,
      requestId,
    );
  };
  if (appState.trending) return use(appState.trending);
  return tmdb("/trending/all/week").then(use).catch(() => {});
}


function renderHero() {
  if (!appState.hero) return;
  clearHeroSkeleton();
  const hero = appState.hero;
  document.getElementById("hero").style.backgroundImage =
    `url(${hero.backdropOriginal || hero.backdrop})`;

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

  // The right-hand pill is a maturity rating, not a duplicate of the year.
  const heroAge = document.getElementById("hero-age");
  if (heroAge) {
    const ageText =
      hero.certification || (hero.type === "tv" ? "TV" : "Film");
    const ageLabel = heroAge.querySelector(".age-text");
    if (ageLabel) ageLabel.textContent = ageText;
    heroAge.setAttribute("aria-label", `Rated ${ageText}`);
  }

  const meta = document.getElementById("hero-metadata");
  meta.innerHTML = "";
  const heroMatch = computeMatch(appState.hero);
  if (heroMatch) {
    const ms = document.createElement("span");
    ms.className = "match-score";
    ms.textContent = `${heroMatch}% Match`;
    meta.appendChild(ms);
  }
  if (appState.hero.rating) {
    const rating = document.createElement("span");
    rating.className = "hero-rating";
    rating.textContent = `★ ${appState.hero.rating}/10`;
    meta.appendChild(rating);
  }
  if (appState.hero.year) {
    const y = document.createElement("span");
    y.className = "meta-year";
    y.textContent = appState.hero.year;
    meta.appendChild(y);
  }
  const mb = document.createElement("span");
  mb.className = "meta-badge";
  mb.textContent = "HD";
  meta.appendChild(mb);

  const newBadge = document.createElement("span");
  newBadge.className = "meta-new-badge";
  newBadge.style.display = "none";
  meta.appendChild(newBadge);

  const showNewBadge = (text) => {
    newBadge.textContent = text;
    newBadge.style.display = "";
  };

  if (appState.hero.type === "movie" && appState.hero.date && isRecent(appState.hero.date, 14)) {
    appState.hero._newBadge = "Recently Added";
    showNewBadge(appState.hero._newBadge);
  } else if (appState.hero.type === "tv") {
    if (appState.hero._newBadge) showNewBadge(appState.hero._newBadge);
    if (!appState.hero._tvBadgeChecked) {
      appState.hero._tvBadgeChecked = true;
      const thisHero = appState.hero;
      tmdb(`/tv/${appState.hero.id}`, DETAIL_EXTRA)
        .then((det) => {
          if (appState.hero !== thisHero) return;
          if (!thisHero.titleLogo) thisHero.titleLogo = pickTitleLogo(det);
          if (!thisHero.certification)
            thisHero.certification = pickCertification(det, "tv");
          if (!thisHero.trailerKey) thisHero.trailerKey = pickTrailer(det);
          if (det.status) thisHero.releaseStatus = det.status;
          if (!thisHero.voteCount)
            thisHero.voteCount = Number(det.vote_count) || 0;
          renderHero();
          const latestSeason = (det.seasons || [])
            .filter((s) => s.season_number > 0 && s.air_date)
            .sort((a, b) => b.air_date.localeCompare(a.air_date))[0];
          if (latestSeason && isRecent(latestSeason.air_date, 14)) {
            appState.hero._newBadge = "New Season";
            showNewBadge(appState.hero._newBadge);
            return;
          }
          const lastEp = det.last_episode_to_air;
          if (lastEp && lastEp.air_date && isRecent(lastEp.air_date, 14)) {
            appState.hero._newBadge = "New Episode";
            showNewBadge(appState.hero._newBadge);
          }
        })
        .catch(() => {});
    }
  }

  const pickLabel = document.getElementById("hero-pick-label");
  if (pickLabel) {
    if (appState.hero.fromTaste && heroMatch) {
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
  document.getElementById("hero-info-btn").onclick = (e) =>
    openDetail(hero, true, e.currentTarget);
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


async function openDetail(item, updateUrl = true, focusEl = null) {
  if (!item) return;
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
  document.body.style.overflow = "hidden";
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
  document.getElementById("detail-overlay").classList.remove("active");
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
  }, 150);

  const quickText = document.getElementById("player-quick-source-text");
  if (quickText) quickText.textContent = `Player: ${providerLabel()}`;

  const topActions = document.querySelector(".player-top-actions");
  if (topActions) {
    topActions.classList.remove("faded");
    resetPlayerTipTimer(4000);
  }

  document.getElementById("player-overlay").classList.add("active");
  document.body.style.overflow = "hidden";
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

  searchState.filter = { id: genreId, name: genreName };
  searchState.filterPaging = 1;
  searchState.query = "";
  document.getElementById("infinite-scroll-sentinel").style.display = "block";
  navTo("filter", false);

  he.style.display = "none";
  mr.style.display = "none";
  ml.classList.remove("active");
  sp.classList.add("active");
  setPageTitle();

  document.getElementById("search-heading").innerHTML =
    `Movies & Shows: <span>${escapeHtml(genreName)}</span>`;
  const grid = document.getElementById("search-grid");
  renderGridSkeleton(grid);

  try {
    const params = { with_genres: genreId };
    if (genreName === "Anime") params.with_original_language = "ja";

    const [m, t] = await Promise.all([
      tmdb("/discover/movie", params),
      tmdb("/discover/tv", params),
    ]);
    const items = [
      ...(m.results || []).map((r) => norm(r, "movie")),
      ...(t.results || []).map((r) => norm(r, "tv")),
    ].filter((i) => i && i.poster);

    if (!items.length) {
      searchState.items = [];
      grid.innerHTML =
        '<div class="empty-state" style="grid-column: 1 / -1;"><svg width="60" height="60" viewBox="0 0 24 24" fill="none" stroke="#555" stroke-width="1"><polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3" /></svg><h3>No matches found</h3><p>Try selecting a different genre.</p><button class="btn-hero btn-white" style="margin-top: 20px;" onclick="navTo(\'home\')">Browse Home</button></div>';
      return;
    }
    searchState.items = items;
    renderResultGrid();
  } catch (e) {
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
    return;
  }
  items.forEach((i) => grid.appendChild(makeCard(i)));
}


async function doSearch(q) {
  const sp = document.getElementById("search-page");
  const mr = document.getElementById("main-rows");
  const he = document.getElementById("hero");
  const ml = document.getElementById("mylist-page");

  if (!q.trim()) {
    sp.classList.remove("active");
    ml.classList.remove("active");
    mr.style.display = "";
    he.style.display = "";
    resetSearchState();
    setPageTitle();
    return;
  }
  searchState.query = q;
  searchState.page = 1;
  searchState.filter = null;
  document.getElementById("infinite-scroll-sentinel").style.display = "block";
  he.style.display = "none";
  mr.style.display = "none";
  ml.classList.remove("active");
  sp.classList.add("active");
  setPageTitle();

  document.getElementById("search-heading").innerHTML =
    `Search results for "<span>${escapeHtml(q)}</span>"`;
  const grid = document.getElementById("search-grid");
  renderGridSkeleton(grid);

  try {
    const data = await tmdb("/search/multi", { query: q });
    const items = (data.results || [])
      .map((r) => norm(r))
      .filter((i) => i && i.poster);
    if (!items.length) {
      searchState.items = [];
      grid.innerHTML =
        '<div class="empty-state" style="grid-column: 1 / -1;"><svg width="60" height="60" viewBox="0 0 24 24" fill="none" stroke="#555" stroke-width="1"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg><h3>No results found</h3><p>Try adjusting your search query.</p><button class="btn-hero btn-white" style="margin-top: 20px;" onclick="document.getElementById(\'search-clear\').click()">Clear Search</button></div>';
      return;
    }
    searchState.items = items;
    renderResultGrid();
  } catch (e) {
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
        box.classList.remove("active");
        box.innerHTML = "";
        openDetail(items[idx]);
      };
    });
    document.getElementById("suggest-see-all").onclick = () => {
      addRecentSearch(q);
      box.classList.remove("active");
      box.innerHTML = "";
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
      ? arr.filter((s) => typeof s === "string" && s.trim()).slice(0, 8)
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
    safeStorageSet("vk_recent_searches", JSON.stringify(list.slice(0, 8)));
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
      const input = document.getElementById("search-input");
      if (input) input.value = val;
      document.getElementById("search-wrapper").classList.add("has-text");
      addRecentSearch(val);
      hideSuggestions();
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

