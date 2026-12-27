const APP_VERSION = "v1.1.6";
const OLD_SITE_HOST = "dert-movie.vercel.app";
const NEW_SITE_HOST = "watch.dertjustwhy.ca";
const NEW_SITE_URL = "https://watch.dertjustwhy.ca";
const MIGRATE_PREVIEW = new URLSearchParams(location.search).has("migrate");
const MIGRATE_SEEN_KEY = "vk_migrate_seen";
const MIGRATE_DONE_KEY = "vk_migrate_done_v2";
const MIGRATE_READY_TYPE = "dert-migrate-ready";
const MIGRATE_DATA_TYPE = "dert-migrate-data";
const MIGRATE_RESULT_TYPE = "dert-migrate-result";
const MIGRATE_NAVIGATE_TYPE = "dert-migrate-navigate";
// After this date the old site redirects to the new one automatically.
const MIGRATE_DEADLINE = Date.UTC(2027, 0, 20);
let migrateLocked = false;
let migrateTimer = null;
let migrateTransfer = null;
let migrateNoticeTimer = null;
let requestMigrationNotice = null;
let routeRequestId = 0;


// One token guards URL-driven loads: any newer navigation or manual open wins.
function invalidateRouteRequest() {
  return ++routeRequestId;
}

function parseHash(hashStr) {
  if (!hashStr) return { mode: "page", page: "home" };

  let clean = String(hashStr).replace(/^#+/, "").replace(/^\/+/, "");
  if (!clean) return { mode: "page", page: "home" };

  if (["home", "movies", "tv", "mylist"].includes(clean)) {
    return { mode: "page", page: clean };
  }

  if (clean.startsWith("filter/")) {
    const [pathPart, queryPart = ""] = clean.slice(7).split("?");
    const parts = pathPart.split("/").filter(Boolean);
    if (parts.length) {
      const decodePart = (part) => {
        try {
          return decodeURIComponent(part);
        } catch {
          return part;
        }
      };
      const id = decodePart(parts[0]);
      const name =
        decodePart(parts.slice(1).join("/")) ||
        (typeof GENRE_MAP !== "undefined" ? GENRE_MAP[id] || "" : "");
      const params = new URLSearchParams(queryPart);
      const type = params.get("type");
      const sort = params.get("sort");
      return {
        mode: "filter",
        id,
        name,
        type: ["all", "movie", "tv"].includes(type) ? type : "all",
        sort: ["rating", "newest", "popular"].includes(sort)
          ? sort
          : "rating",
      };
    }
  }

  if (clean.startsWith("browse/")) {
    const raw = clean.slice(7).replace(/^#+/, "");
    const parts = raw.split("/").filter(Boolean);
    if (parts.length === 1) {
      return { mode: "browse", type: "movie", id: parts[0] };
    } else if (parts.length >= 2) {
      const type = parts[0] === "tv" ? "tv" : "movie";
      return { mode: "browse", type: type, id: parts[1] };
    }
  }

  if (clean.startsWith("watch/")) {
    const raw = clean.slice(6).replace(/^#+/, "");
    const parts = raw.split("/").filter(Boolean);
    if (parts.length === 1) {
      return { mode: "watch", type: "movie", id: parts[0] };
    } else if (parts.length >= 2) {
      const type = parts[0] === "tv" ? "tv" : "movie";
      return {
        mode: "watch",
        type: type,
        id: parts[1],
        season: parts[2],
        episode: parts[3],
      };
    }
  }

  if (clean.startsWith("movie/") || clean.startsWith("tv/")) {
    const parts = clean.split("/").filter(Boolean);
    return {
      mode: "watch",
      type: parts[0],
      id: parts[1],
      season: parts[2],
      episode: parts[3],
    };
  }

  if (/^\d+$/.test(clean)) {
    return { mode: "browse", type: "movie", id: clean };
  }

  return { mode: "page", page: "home" };
}


const OVERLAY_SELECTOR =
  ".detail-overlay, .player-overlay, .trailer-overlay, .legal-overlay, .sync-overlay";


function isInsideOverlay(el) {
  return Boolean(el && el.closest && el.closest(OVERLAY_SELECTOR));
}


function rememberReturnFocus(slot, explicit = null) {
  const el = explicit || document.activeElement;
  if (
    el &&
    el !== document.body &&
    !isInsideOverlay(el) &&
    typeof el.focus === "function"
  )
    uiState[slot] = el;
}


function restoreReturnFocus(slot) {
  const el = uiState[slot];
  uiState[slot] = null;
  if (el && typeof el.focus === "function" && el.isConnected !== false)
    el.focus();
}

// Rebuilding the Continue Watching row must not yank the user away from the
// carousel item they were looking at when they closed the player.

function preserveViewportDuring(fn) {
  const y = typeof window.scrollY === "number" ? window.scrollY : 0;
  const tracks = Array.from(document.querySelectorAll(".slider-track")).map(
    (track) => [track, track.scrollLeft],
  );
  const continueTrack = document.querySelector(
    '[data-rowid="continue"] .slider-track',
  );
  const continueLeft = continueTrack ? continueTrack.scrollLeft : null;
  const result = fn();
  if (typeof window.scrollTo === "function") window.scrollTo(0, y);
  tracks.forEach(([track, left]) => {
    if (track && track.isConnected !== false) track.scrollLeft = left;
  });
  if (continueLeft !== null) {
    const next = document.querySelector('[data-rowid="continue"] .slider-track');
    if (next) next.scrollLeft = continueLeft;
  }
  return result;
}

// Escape must only ever dismiss one layer: search UI, then nested modals,
// then the player/detail underneath them.

function collapseSearch() {
  const sw = document.getElementById("search-wrapper");
  const si = document.getElementById("search-input");
  if (sw) sw.classList.remove("open", "has-text");
  if (si) {
    si.value = "";
    si.blur();
  }
  clearTimeout(searchState.suggestTimer);
  hideSuggestions();
}

function closeTopmostModal() {
  if (closePlayerSourceMenu()) return true;
  if (uiState.detailSwitchTimer) {
    cancelDetailSwitch();
    return true;
  }
  const ratingControl = document.getElementById("detail-rating-control");
  if (ratingControl && ratingControl.classList.contains("open")) {
    closeRatingMenu();
    return true;
  }
  const suggestions = document.getElementById("search-suggestions");
  const searchWrap = document.getElementById("search-wrapper");
  if (suggestions && suggestions.classList.contains("active")) {
    hideSuggestions();
    return true;
  }
  if (searchWrap && searchWrap.classList.contains("open")) {
    collapseSearch();
    doSearch("");
    return true;
  }
  const layers = [
    ["trailer-overlay", closeTrailer],
    ["legal-overlay", closeLegalModal],
    ["migrate-overlay", closeMigrateModal],
    ["sync-overlay", closeSyncModal],
    ["player-overlay", closePlayer],
    ["detail-overlay", closeDetail],
  ];
  for (const [id, close] of layers) {
    const el = document.getElementById(id);
    if (el && el.classList.contains("active")) {
      close();
      return true;
    }
  }
  return false;
}


const BASE_TITLE = "Dert - Movies & TV Shows";

const PAGE_TITLES = {
  home: "",
  movies: "Movies",
  tv: "TV Shows",
  mylist: "My List",
  filter: "Browse",
};


function setDocumentTitle(label) {
  document.title = label ? `${label} - Dert` : BASE_TITLE;
}


function setPageTitle() {
  const searchPage = document.getElementById("search-page");
  if (searchPage?.classList.contains("active")) {
    if (searchState.filter) {
      setDocumentTitle(searchState.filter.name);
      return;
    }
    if (searchState.query) {
      setDocumentTitle(`Search: ${searchState.query}`);
      return;
    }
  }
  setDocumentTitle(PAGE_TITLES[appState.page]);
}


async function loadHomeData() {
  // Genres and rows are independent, so load them together and render once.
  const [, rowResults] = await Promise.all([loadGenres(), fetchAllRows()]);
  const usable = (rowResults || []).filter(
    (r) => r && r.status === "fulfilled" && (r.value?.items || []).length,
  );
  if (!usable.length) throw new Error("No home rows available");
  renderAllRows(rowResults);
}


async function finishHomeBoot() {
  try {
    await pickHero();
  } catch (e) {
    console.error("Home extra failed: Hero", e);
  }
  for (const [label, run] of [
    ["Continue row", buildContinueRow],
    ["Taste row", buildTasteRow],
    ["Spotlight", buildSpotlight],
    ["Infinite scroll", setupInfiniteScroll],
  ]) {
    try {
      // Start each extra in order, but never hold the route for background work
      // like the taste row fetch.
      Promise.resolve(run()).catch((e) =>
        console.error(`Home extra failed: ${label}`, e),
      );
    } catch (e) {
      console.error(`Home extra failed: ${label}`, e);
    }
  }
}


function renderHomeError() {
  const main = document.getElementById("main-rows");
  const hero = document.getElementById("hero");
  stopHeroRotation();
  if (hero) {
    hero.classList.remove("is-loading");
    hero.style.display = "none";
  }
  if (!main) return;
  main.innerHTML = errorMarkup(
    "Couldn't load titles",
    "We couldn't reach the catalog. Check your connection and try again.",
  );
  bindRetry(main, retryBoot);
}


async function bootHome(logLabel) {
  try {
    await loadHomeData();
  } catch (e) {
    console.error(logLabel, e);
    renderHomeError();
    return;
  }
  await finishHomeBoot();
  try {
    await applyInitialRoute();
  } catch (e) {
    console.error("Initial route", e);
  }
  requestMigrationNotice?.();
}


async function retryBoot() {
  const hero = document.getElementById("hero");
  if (hero) hero.style.display = "";
  renderRowsSkeleton();
  renderHeroSkeleton();
  setPageTitle();
  await bootHome("Boot retry");
}


document.addEventListener("DOMContentLoaded", async () => {
  if (redirectOldSiteIfExpired()) return;
  wireListeners();
  consumeMigratedFlag();
  syncMyListCount();
  setPageTitle();
  const route = parseHash(window.location.hash);
  if (route.mode === "page" && ["movies", "tv", "mylist"].includes(route.page)) {
    appState.page = route.page;
  }

  renderRowsSkeleton();
  renderHeroSkeleton();
  // Skeletons now occupy the real layout, so the full-screen loader can step
  // aside immediately instead of hiding an empty page.
  hideLoader();

  await bootHome("Boot");
});


async function applyInitialRoute() {
  const route = parseHash(window.location.hash);
  // Deep links run only after the home data is ready, so cards/detail have
  // everything they need without a magic timeout race.
  if (route.mode === "browse") {
    await loadDetailFromUrl(route.type, route.id);
  } else if (route.mode === "watch") {
    await loadPlayerFromUrl(route.type, route.id, route.season, route.episode);
  } else if (route.mode === "filter") {
    await applyFilter(route.id, route.name || "Browse", {
      updateUrl: false,
      type: route.type,
      sort: route.sort,
    });
  } else if (route.mode === "page" && route.page !== "home") {
    navTo(route.page, false, false);
  }
}


function setupInfiniteScroll() {
  const sentinel = document.getElementById("infinite-scroll-sentinel");
  if (!sentinel) return;
  if ("IntersectionObserver" in window) {
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) loadNextPage();
      },
      { rootMargin: "500px 0px" },
    );
    observer.observe(sentinel);
  }
  // Scroll fallback keeps paging responsive on mobile momentum scrolls where
  // the observer only fires after the page settles.
  let ticking = false;
  window.addEventListener(
    "scroll",
    () => {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(() => {
        ticking = false;
        maybeLoadNextPage();
      });
    },
    { passive: true },
  );
}


async function fetchItemFromUrl(type, id) {
  const data = await tmdb(`/${type}/${id}`, DETAIL_EXTRA);
  return norm(
    {
      id: data.id,
      title: data.title || data.name || "",
      type,
      media_type: type,
      poster_path: data.poster_path,
      backdrop_path: data.backdrop_path,
      overview: data.overview,
      vote_average: data.vote_average,
      release_date: data.release_date,
      first_air_date: data.first_air_date,
      runtime: data.runtime,
      episode_run_time: data.episode_run_time,
      last_episode_to_air: data.last_episode_to_air,
      next_episode_to_air: data.next_episode_to_air,
      genre_ids: (data.genres || []).map((g) => g.id),
      original_language: data.original_language,
      status: data.status,
      release_status: data.release_status,
      vote_count: data.vote_count,
      images: data.images,
      release_dates: data.release_dates,
      content_ratings: data.content_ratings,
      videos: data.videos,
    },
    type,
  );
}


async function loadDetailFromUrl(type, id) {
  const req = invalidateRouteRequest();
  try {
    const item = await fetchItemFromUrl(type, id);
    if (req === routeRequestId) openDetail(item, false);
  } catch (e) {
    if (req !== routeRequestId) return;
    console.error("Failed to load item from URL", e);
    showToast("Couldn't load that title");
  }
}


async function loadPlayerFromUrl(type, id, season, episode) {
  const req = invalidateRouteRequest();
  try {
    const item = await fetchItemFromUrl(type, id);
    if (req !== routeRequestId) return;
    playContent(
      item,
      season ? parseInt(season, 10) : undefined,
      episode ? parseInt(episode, 10) : undefined,
      false,
    );
  } catch (e) {
    if (req !== routeRequestId) return;
    console.error("Failed to load player item from URL", e);
    showToast("Couldn't load that title");
  }
}

// One place owns the open state so the desktop Filter link, the Browse menu,
// and the mobile Genres tab can never disagree.
function positionFilterDropdown() {
  const drop = document.getElementById("filter-dropdown");
  const desktopBtn = document.getElementById("filter-btn");
  if (!drop || !desktopBtn || window.innerWidth <= 768) return;

  const rect = desktopBtn.getBoundingClientRect();
  const halfWidth = drop.offsetWidth / 2;
  const center = Math.min(
    Math.max(rect.left + rect.width / 2, halfWidth + 8),
    window.innerWidth - halfWidth - 8,
  );
  drop.style.setProperty("--filter-dropdown-left", `${center}px`);
  drop.style.setProperty("--filter-dropdown-top", `${rect.bottom + 12}px`);
}


function setFilterDropdown(open) {
  const drop = document.getElementById("filter-dropdown");
  if (open) positionFilterDropdown();
  if (drop) drop.classList.toggle("open", open);
  const desktopBtn = document.getElementById("filter-btn");
  if (desktopBtn) desktopBtn.classList.toggle("open", open);
  const mobileBtn = document.getElementById("mobile-filter-btn");
  if (mobileBtn) {
    mobileBtn.classList.toggle("active", open);
    mobileBtn.setAttribute("aria-expanded", String(open));
  }
}


window.addEventListener(
  "resize",
  () => {
    const drop = document.getElementById("filter-dropdown");
    if (drop && drop.classList.contains("open")) positionFilterDropdown();
  },
  { passive: true },
);


function closeFilterDropdown() {
  setFilterDropdown(false);
}


function navTo(page, updateUrl = true, refreshHero = true) {
  invalidateRouteRequest();
  cancelDetailSwitch();
  appState.page = page;

  // Switching pages must never leave the detail modal open or the body locked.
  const detailOverlay = document.getElementById("detail-overlay");
  if (detailOverlay && detailOverlay.classList.contains("active"))
    closeDetail(false);
  closeFilterDropdown();
  syncBodyScrollLock();

  if (updateUrl) {
    if (page === "home") {
      history.pushState(
        null,
        "",
        window.location.pathname + window.location.search,
      );
    } else {
      history.pushState(null, "", "#" + page);
    }
  }
  document
    .querySelectorAll(".nav-link")
    .forEach((el) => el.classList.toggle("active", el.dataset.page === page));
  document
    .querySelectorAll(".mobile-dropdown-item")
    .forEach((el) => el.classList.toggle("active", el.dataset.page === page));
  const mobileMenuLabel = document.getElementById("mobile-menu-label");
  if (mobileMenuLabel) {
    const MOBILE_MENU_LABELS = {
      home: "Home",
      movies: "Movies",
      tv: "TV Shows",
      filter: "Genres",
      mylist: "My List",
    };
    mobileMenuLabel.textContent = MOBILE_MENU_LABELS[page] || "Browse";
  }
  document
    .querySelectorAll("#mobile-bottom-nav .mobile-nav-item[data-page]")
    .forEach((el) => el.classList.toggle("active", el.dataset.page === page));

  if (page === "home") resetSearchState();
  else if (page !== "filter") {
    // Leaving results cancels any in-flight paging request.
    searchState.requestId++;
    searchState.fetchingMore = false;
    const loader = document.getElementById("search-loading");
    if (loader) loader.classList.remove("active");
  }

  document.getElementById("mobile-dropdown").classList.remove("open");
  collapseSearch();

  const he = document.getElementById("hero"),
    mr = document.getElementById("main-rows");
  const sp = document.getElementById("search-page"),
    ml = document.getElementById("mylist-page");
  document.getElementById("search-input").value = "";
  sp.classList.remove("active");
  setPageTitle();

  if (page === "mylist") {
    he.style.display = "none";
    mr.style.display = "none";
    ml.classList.add("active");
    showMyList();
    return;
  }
  ml.classList.remove("active");
  he.style.display = "";
  mr.style.display = "";
  const expectedType = heroTypeForPage(page);
  document.querySelectorAll(".content-row").forEach((row) => {
    const t = row.dataset.type;
    if (t === "all") {
      applyTabFilterToRow(row, page);
      return;
    }
    row.classList.toggle(
      "hidden",
      Boolean(expectedType) && t !== expectedType,
    );
  });
  if (refreshHero && ["home", "movies", "tv"].includes(page)) pickHero(page);
  window.scrollTo({ top: 0, behavior: "smooth" });
}


function makeInteractive(el) {
  if (!el) return;
  el.addEventListener("keydown", (e) => {
    // Nested buttons (e.g. account settings) must handle their own keys.
    if (e.target !== el) return;
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      el.click();
    }
  });
}


function wireListeners() {
  wireCardDelegation();
  ensureCrossOriginViewportProbe();
  initPlayerControls();

  function setVh() {
    const vh =
      (window.visualViewport
        ? window.visualViewport.height
        : window.innerHeight) * 0.01;
    document.documentElement.style.setProperty("--vh", vh + "px");
  }
  setVh();
  window.addEventListener("resize", setVh, { passive: true });
  if (window.visualViewport)
    window.visualViewport.addEventListener("resize", setVh, { passive: true });
  window.addEventListener("orientationchange", () => setTimeout(setVh, 150));

  let scrollTicking = false;
  window.addEventListener(
    "scroll",
    () => {
      if (!scrollTicking) {
        requestAnimationFrame(() => {
          const navbar = document.getElementById("navbar");
          navbar.classList.toggle("solid", window.scrollY > 10);
          navbar.classList.toggle("scrolled", window.scrollY > 10);
          const topBtn = document.getElementById("to-top");
          if (topBtn) topBtn.classList.toggle("show", window.scrollY > 600);
          scrollTicking = false;
        });
        scrollTicking = true;
      }
    },
    { passive: true },
  );

  document.querySelectorAll(".nav-link").forEach((el) => {
    el.onclick = () => navTo(el.dataset.page);
    makeInteractive(el);
  });
  document.querySelectorAll(".mobile-dropdown-item").forEach((el) => {
    el.onclick = (e) => {
      if (el.dataset.page === "filter") {
        e.stopPropagation();
        document.getElementById("mobile-dropdown").classList.remove("open");
        const drop = document.getElementById("filter-dropdown");
        setFilterDropdown(!drop.classList.contains("open"));
        return;
      }
      navTo(el.dataset.page);
    };
    makeInteractive(el);
  });
  document.querySelectorAll("#mobile-bottom-nav .mobile-nav-item[data-page]").forEach((el) => {
    el.onclick = () => navTo(el.dataset.page);
    makeInteractive(el);
  });
  const logoBtn = document.getElementById("logo-btn");
  if (logoBtn) {
    logoBtn.onclick = () => navTo("home");
    makeInteractive(logoBtn);
  }

  window.addEventListener("popstate", (e) => {
    invalidateRouteRequest();
    const route = parseHash(window.location.hash);
    const detailOverlay = document.getElementById("detail-overlay");
    const playerOverlay = document.getElementById("player-overlay");
    const isDetailActive =
      detailOverlay && detailOverlay.classList.contains("active");
    const isPlayerActive =
      playerOverlay && playerOverlay.classList.contains("active");

    if (route.mode === "browse") {
      if (isPlayerActive) closePlayer(false);
      loadDetailFromUrl(route.type, route.id);
    } else if (route.mode === "watch") {
      if (isDetailActive) closeDetail(false);
      loadPlayerFromUrl(route.type, route.id, route.season, route.episode);
    } else if (route.mode === "filter") {
      if (isPlayerActive) closePlayer(false);
      if (isDetailActive) closeDetail(false);
      const sameFilter =
        appState.page === "filter" &&
        searchState.filter &&
        String(searchState.filter.id) === String(route.id) &&
        searchState.filter.name === route.name;
      if (!sameFilter) {
        applyFilter(route.id, route.name || "Browse", {
          updateUrl: false,
          type: route.type,
          sort: route.sort,
        });
      }
    } else {
      if (isPlayerActive) closePlayer(false);
      if (isDetailActive) closeDetail(false);
      if (
        ["home", "movies", "tv", "mylist"].includes(route.page) &&
        appState.page !== route.page
      ) {
        navTo(route.page, false);
      }
    }
  });

  const mobileMenuBtn = document.getElementById("mobile-menu-btn");
  if (mobileMenuBtn) {
    mobileMenuBtn.onclick = () =>
      document.getElementById("mobile-dropdown").classList.toggle("open");
    makeInteractive(mobileMenuBtn);
  }

  document.querySelectorAll("#result-type button").forEach((btn) => {
    btn.onclick = () => {
      searchState.type = btn.dataset.type;
      document
        .querySelectorAll("#result-type button")
        .forEach((b) => b.classList.toggle("active", b === btn));
      renderResultGrid();
      syncFilterUrl();
    };
  });
  const sortSel = document.getElementById("result-sort");
  if (sortSel)
    sortSel.onchange = () => {
      searchState.sort = sortSel.value;
      if (
        document.getElementById("search-page").classList.contains("active")
      )
        renderResultGrid();
      syncFilterUrl();
    };

  const listSortSel = document.getElementById("mylist-sort");
  if (listSortSel)
    listSortSel.onchange = () => {
      uiState.listSort = listSortSel.value;
      if (appState.page === "mylist") showMyList();
    };

  const shuffleBtn = document.getElementById("shuffle-btn");
  if (shuffleBtn) {
    shuffleBtn.onclick = () => {
      const go = (data) => {
        const pool = (data.results || [])
          .map((r) => norm(r))
          .filter((i) => i && i.backdrop && !isUnreleased(i));
        const list = pool.length
          ? pool
          : (data.results || []).map((r) => norm(r)).filter(Boolean);
        if (!list.length) {
          showToast("Nothing to shuffle right now");
          return;
        }
        openDetail(list[Math.floor(Math.random() * list.length)]);
      };
      if (appState.trending) go(appState.trending);
      else
        tmdb("/trending/all/week")
          .then(go)
          .catch(() => showToast("Couldn't load a pick. Try again."));
    };
    makeInteractive(shuffleBtn);
  }

  const toTopBtn = document.getElementById("to-top");
  if (toTopBtn)
    toTopBtn.onclick = () =>
      window.scrollTo({ top: 0, behavior: "smooth" });

  const filterBtn = document.getElementById("filter-btn");
  const filterDrop = document.getElementById("filter-dropdown");
  if (filterBtn) {
    filterBtn.onclick = (e) => {
      e.stopPropagation();
      setFilterDropdown(!filterDrop.classList.contains("open"));
    };
  }

  const mobileFilterBtn = document.getElementById("mobile-filter-btn");
  if (mobileFilterBtn) {
    mobileFilterBtn.onclick = (e) => {
      e.stopPropagation();
      setFilterDropdown(!filterDrop.classList.contains("open"));
    };
    makeInteractive(mobileFilterBtn);
  }

  const sw = document.getElementById("search-wrapper"),
    si = document.getElementById("search-input");
  document.getElementById("search-btn").onclick = () => {
    sw.classList.toggle("open");
    if (sw.classList.contains("open")) {
      setTimeout(() => {
        si.focus();
        if (!si.value.trim()) showRecentSearches();
      }, 50);
    } else {
      collapseSearch();
      doSearch("");
    }
  };
  document.getElementById("search-clear").onclick = () => {
    clearTimeout(searchState.suggestTimer);
    si.value = "";
    sw.classList.remove("has-text");
    doSearch("");
    hideSuggestions();
    si.focus();
  };
  si.oninput = () => {
    sw.classList.toggle("has-text", si.value.trim().length > 0);
    clearTimeout(searchState.suggestTimer);
    const val = si.value;
    if (!val.trim()) {
      hideSuggestions();
      showRecentSearches();
      return;
    }
    searchState.suggestTimer = setTimeout(() => fetchSuggestions(val), 250);
  };
  si.onfocus = () => {
    if (!si.value.trim()) showRecentSearches();
  };
  si.onkeydown = (e) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      moveSuggestion(e.key === "ArrowDown" ? 1 : -1);
      return;
    }
    if (e.key === "Escape") {
      // Handle search locally so the global Escape chain doesn't also close
      // a modal that happens to be open behind the search box.
      e.preventDefault();
      e.stopPropagation();
      collapseSearch();
      doSearch("");
    }
    if (e.key === "Enter") {
      e.preventDefault();
      const box = document.getElementById("search-suggestions");
      const hovered =
        box && box.classList.contains("active")
          ? box.querySelector(".suggest-item.hover")
          : null;
      if (hovered) {
        hovered.click();
        return;
      }
      clearTimeout(searchState.suggestTimer);
      const query = si.value.trim();
      collapseSearch();
      if (query) {
        addRecentSearch(query);
        doSearch(query);
      } else {
        doSearch("");
      }
    }
  };

  document.getElementById("detail-close-btn").onclick = closeDetail;
  document.getElementById("detail-overlay").onclick = (e) => {
    if (e.target === e.currentTarget) closeDetail();
  };
  initDetailSwipeDismiss();
  initDetailFocusTrap();

  document.getElementById("player-back-btn").onclick = closePlayer;

  document.onkeydown = (e) => {
    const active = document.activeElement;
    const typing =
      active &&
      (active.tagName === "INPUT" ||
        active.tagName === "TEXTAREA" ||
        active.tagName === "SELECT" ||
        active.isContentEditable);

    if ((e.ctrlKey || e.metaKey) && (e.key === "k" || e.key === "K")) {
      e.preventDefault();
      const wrap = document.getElementById("search-wrapper");
      const input = document.getElementById("search-input");
      wrap.classList.add("open");
      setTimeout(() => {
        input.focus();
        if (!input.value.trim()) showRecentSearches();
      }, 30);
      return;
    }
    if (e.key === "/" && !typing) {
      e.preventDefault();
      const wrap = document.getElementById("search-wrapper");
      const input = document.getElementById("search-input");
      wrap.classList.add("open");
      setTimeout(() => {
        input.focus();
        if (!input.value.trim()) showRecentSearches();
      }, 30);
      return;
    }

    if (e.key !== "Escape") return;
    closeTopmostModal();
  };

  window.addEventListener("beforeunload", (e) => {
    if (playerState.isOpen) {
      e.preventDefault();
      e.returnValue = "";
    }
  });

  const trustedPlayerOrigins = new Set(
    Object.values(PROVIDERS).flatMap((provider) => provider.origins || []),
  );

  window.addEventListener("message", (ev) => {
    if (playerState.ignoreMessages || !trustedPlayerOrigins.has(ev.origin)) return;
    // Only trust messages from the iframe that is currently mounted; a
    // provider being replaced (or a closed player) can still post.
    const mounted = document.querySelector("#player-frame iframe");
    if (!mounted || !ev.source || ev.source !== mounted.contentWindow) return;
    if (
      playerState.current &&
      playerState.source &&
      !providerAcceptsOrigin(playerState.source, ev.origin)
    ) {
      return;
    }

    try {
      const msg = typeof ev.data === "string" ? JSON.parse(ev.data) : ev.data;
      if (!msg || typeof msg !== "object") return;

      if (msg.type === "PLAYER_ERROR" || msg.type === "ERROR") {
        notePlayerPlaybackError(ev.origin);
        return;
      }

      const activeProvider = PROVIDERS[playerState.source];
      const isAnipmSource = Boolean(activeProvider && activeProvider.anipm);

      // ani.pm player protocol: { ns: "anipm.player", v: 1, event, data }.
      if (msg.ns === "anipm.player") {
        if (!isAnipmSource) return;
        handleAnipmPlayerEvent(msg, ev.origin);
        return;
      }

      // ani.pm also sends these progress messages for compatibility.
      if (isAnipmSource) {
        const compatEvent =
          typeof msg.event === "string" ? msg.event.toLowerCase() : "";
        if (msg.channel === "megacloud" && compatEvent === "time") {
          notePlayerPlaybackSignal(ev.origin);
          saveEmbedProgress(msg.time, msg.duration, msg.percent);
          return;
        }
        if (msg.channel === "megacloud" && compatEvent === "complete") {
          notePlayerPlaybackSignal(ev.origin);
          saveEmbedProgress(msg.time ?? msg.duration, msg.duration, 100, false, true);
          return;
        }
        if (msg.type === "watching-log") {
          notePlayerPlaybackSignal(ev.origin);
          saveEmbedProgress(msg.currentTime, msg.duration, null);
          return;
        }
      }

      // mplayer player protocol: { type: "PLAYER_EVENT", data: { player_info,
      // player_status, player_progress, player_duration } }.
      const mplayerData =
        activeProvider && activeProvider.mplayer && msg.type === "PLAYER_EVENT"
          ? typeof msg.data === "string"
            ? JSON.parse(msg.data)
            : msg.data
          : null;
      if (mplayerData && typeof mplayerData.player_status === "string") {
        handleMplayerPlayerEvent(mplayerData, ev.origin);
        return;
      }

      const current = playerState.current || {};
      if (msg.type === "MEDIA_DATA" && msg.data) {
        const history =
          typeof msg.data === "string" ? JSON.parse(msg.data) : msg.data;
        if (!history || typeof history !== "object") return;

        const saveMediaItem = (item, fallbackId) => {
          if (!item || typeof item !== "object") return;
          const id = String(item.id || fallbackId || "");
          const mediaType = item.mediaType || item.type || current.type;
          if (!id || (mediaType !== "movie" && mediaType !== "tv")) return;
          if (current.id && id !== String(current.id)) return;

          const season =
            Number(item.season || item.last_season_watched || current.season) ||
            null;
          const episode =
            Number(item.episode || item.last_episode_watched || current.episode) ||
            null;
          let progress = item.progress || {};
          if (mediaType === "tv" && season && episode && item.show_progress) {
            const episodeKey = `s${season}e${episode}`;
            const episodeProgress = item.show_progress[episodeKey]?.progress;
            if (episodeProgress) progress = episodeProgress;
          }

          const currentTime =
            Number(item.currentTime ?? progress.currentTime ?? progress.watched) ||
            0;
          const duration = Number(item.duration ?? progress.duration) || 0;
          if (currentTime <= 0) return;

          // VidSrc has no PLAYER_EVENT stream. Its periodic MEDIA_DATA
          // progress update (only sent while its video element has a real
          // currentTime/duration) is the only proof that it is actually
          // playing; a playback-error screen sends nothing.
          const provider = PROVIDERS[playerState.source];
          if (
            provider &&
            provider.reportsPlayback === false &&
            current.id &&
            String(current.id) === id
          ) {
            notePlayerPlaybackSignal(ev.origin);
          }

          if (
            mediaType === "tv" &&
            current.id &&
            String(current.id) === id &&
            season &&
            episode &&
            (Number(current.season) !== season ||
              Number(current.episode) !== episode)
          ) {
            setActivePlayerEpisode(season, episode);
          }

          saveProgress({
            id,
            mediaType,
            season,
            episode,
            currentTime,
            duration,
            progress:
              duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0,
          });
        };

        if (
          history.id &&
          (history.type === "movie" ||
            history.type === "tv" ||
            history.mediaType)
        ) {
          saveMediaItem(history);
        } else if (current.id && history[current.id]) {
          saveMediaItem(history[current.id], current.id);
        }
        return;
      }

      const data =
        msg.type === "PLAYER_EVENT" && msg.data
          ? typeof msg.data === "string"
            ? JSON.parse(msg.data)
            : msg.data
          : msg;
      const rawEventName = data.event || msg.event;
      const eventName =
        typeof rawEventName === "string" ? rawEventName.toLowerCase() : "";
      if (
        eventName === "error" ||
        eventName === "playback_error" ||
        eventName === "playbackerror" ||
        eventName === "video_error" ||
        eventName === "videoerror"
      ) {
        notePlayerPlaybackError(ev.origin);
        return;
      }
      if (
        eventName !== "timeupdate" &&
        eventName !== "play" &&
        eventName !== "pause" &&
        eventName !== "seeked" &&
        eventName !== "ended"
      ) {
        return;
      }
      if (
        eventName === "timeupdate" ||
        eventName === "play" ||
        eventName === "seeked"
      ) {
        notePlayerPlaybackSignal(ev.origin);
      }

      const id = current.id || data.tmdbId || data.mtmdbId || data.id;
      const mediaType = current.type || data.mediaType || data.type || "movie";
      const season = Number(data.season || current.season) || null;
      const episode = Number(data.episode || current.episode) || null;
      if (!id || (mediaType !== "movie" && mediaType !== "tv")) return;

      const currentTime = Number(data.currentTime ?? msg.currentTime) || 0;
      const duration = Number(data.duration ?? msg.duration) || 0;
      if (
        currentTime <= 0 &&
        eventName !== "ended" &&
        eventName !== "seeked"
      ) {
        return;
      }

      if (
        mediaType === "tv" &&
        current.id &&
        String(current.id) === String(id) &&
        season &&
        episode &&
        (Number(current.season) !== season ||
          Number(current.episode) !== episode)
      ) {
        setActivePlayerEpisode(season, episode);
      }
      if (eventName === "seeked" && String(current.id) === String(id))
        current.userSeeked = true;

      saveProgress({
        id: String(id),
        mediaType,
        season,
        episode,
        currentTime,
        duration,
        isExplicitSeek: eventName === "seeked",
        progress:
          eventName === "ended"
            ? 100
            : duration > 0
              ? Math.min(100, (currentTime / duration) * 100)
              : 0,
      });
    } catch (error) {
      console.warn("Player message parse error:", error);
    }
  });

  const avatar = document.getElementById("nav-avatar");
  const accDrop = document.getElementById("account-dropdown");
  if (avatar) {
    avatar.onclick = (e) => {
      e.stopPropagation();
      accDrop.classList.toggle("open");
      avatar.classList.toggle("open");
    };
    makeInteractive(avatar);
  }

  wireNotifActions();
  wireMigrationNotice();
  wireSettingsActions();

  document.addEventListener("click", (e) => {
    const searchWrap = document.getElementById("search-wrapper");
    if (searchWrap && !searchWrap.contains(e.target)) {
      if (searchWrap.classList.contains("open")) collapseSearch();
      else hideSuggestions();
    }

    const mobileFilterBtn = document.getElementById("mobile-filter-btn");
    if (
      filterDrop.classList.contains("open") &&
      !filterDrop.contains(e.target) &&
      (!filterBtn || !filterBtn.contains(e.target)) &&
      (!mobileFilterBtn || !mobileFilterBtn.contains(e.target))
    ) {
      closeFilterDropdown();
    }

    const dd = document.getElementById("mobile-dropdown");
    const btn = document.getElementById("mobile-menu-btn");
    if (
      dd.classList.contains("open") &&
      !dd.contains(e.target) &&
      !btn.contains(e.target)
    )
      dd.classList.remove("open");
    if (accDrop.classList.contains("open") && !avatar.contains(e.target)) {
      accDrop.classList.remove("open");
      avatar.classList.remove("open");
      resetConfirmStates();
    }

    const ratingControl = document.getElementById("detail-rating-control");
    if (ratingControl && !ratingControl.contains(e.target)) {
      closeRatingMenu();
    }

    const notifDrop = document.getElementById("notification-dropdown");
    const notifBtn = document.getElementById("notif-btn");
    if (notifDrop && notifBtn && notifDrop.classList.contains("open") && !notifDrop.contains(e.target) && !notifBtn.contains(e.target)) {
      notifDrop.classList.remove("open");
    }
  });
}


function showToast(msg) {
  const t = document.getElementById("account-toast");
  t.textContent = msg;
  t.classList.add("show");
  if (uiState.toastTimer) clearTimeout(uiState.toastTimer);
  uiState.toastTimer = setTimeout(() => {
    t.classList.remove("show");
    uiState.toastTimer = null;
  }, 2500);
}


function resetConfirmStates() {
  document.querySelectorAll(".account-item.confirm").forEach((el) => {
    el.classList.remove("confirm");
    el.querySelector("span").textContent = el.dataset.label;
  });
}


function settingsConfirm(btn, action) {
  if (btn.classList.contains("confirm")) {
    btn.classList.remove("confirm");
    btn.classList.add("done");
    action();
    btn.querySelector("span").textContent = "Done!";
    setTimeout(() => {
      btn.classList.remove("done");
      btn.querySelector("span").textContent = btn.dataset.label;
    }, 1500);
    return;
  }
  resetConfirmStates();
  btn.dataset.label =
    btn.dataset.label || btn.querySelector("span").textContent;
  btn.classList.add("confirm");
  btn.querySelector("span").textContent = "Click again to confirm";
}


function wireNotifActions() {
  const VERS = APP_VERSION;
  const btn = document.getElementById("notif-btn");
  const drop = document.getElementById("notification-dropdown");
  const dot = document.getElementById("notif-dot");
  const seenBtn = document.getElementById("notif-mark-seen");
  if (!btn || !drop || !dot || !seenBtn) return;

  const refreshDot = () => {
    dot.classList.toggle(
      "hidden",
      safeStorageGet("vk_whats_new_seen") === VERS,
    );
  };
  refreshDot();

  btn.onclick = (e) => {
    e.stopPropagation();
    drop.classList.toggle("open");
    if (drop.classList.contains("open")) {
      safeStorageSet("vk_whats_new_seen", VERS);
      refreshDot();
    }
  };
  seenBtn.onclick = () => {
    safeStorageSet("vk_whats_new_seen", VERS);
    refreshDot();
    drop.classList.remove("open");
  };
}


function openMigrateModal(lock = true) {
  const ov = document.getElementById("migrate-overlay");
  if (!ov) return;
  const status = document.getElementById("migrate-status");
  if (status) {
    status.textContent = "";
    status.className = "sync-status";
  }
  const moveBtn = document.getElementById("migrate-move");
  if (moveBtn) {
    moveBtn.disabled = false;
    moveBtn.textContent = "Move my data";
  }
  ov.classList.add("active");
  syncBodyScrollLock();
  if (lock) {
    ov.classList.remove("migrate-unlocked");
    runMigrateLock();
  } else {
    unlockMigrate();
  }
}


function unlockMigrate() {
  if (migrateTimer) {
    clearInterval(migrateTimer);
    migrateTimer = null;
  }
  migrateLocked = false;
  const ov = document.getElementById("migrate-overlay");
  if (ov) ov.classList.add("migrate-unlocked");
  const btn = document.getElementById("migrate-not-now");
  const closeBtn = document.getElementById("migrate-close");
  const bar = document.getElementById("migrate-progress-fill");
  if (btn) {
    btn.disabled = false;
    btn.textContent = "Not now";
  }
  if (closeBtn) closeBtn.disabled = false;
  if (bar) bar.style.width = "0%";
}


function runMigrateLock() {
  const btn = document.getElementById("migrate-not-now");
  const closeBtn = document.getElementById("migrate-close");
  const bar = document.getElementById("migrate-progress-fill");
  if (!btn) return;
  migrateLocked = true;
  btn.disabled = true;
  if (closeBtn) closeBtn.disabled = true;
  btn.textContent = "Not now (5)";
  if (bar) bar.style.width = "100%";
  if (migrateTimer) clearInterval(migrateTimer);
  let remaining = 5;
  migrateTimer = setInterval(() => {
    remaining--;
    if (remaining <= 0) {
      unlockMigrate();
      return;
    }
    btn.textContent = `Not now (${remaining})`;
    if (bar) bar.style.width = `${remaining * 20}%`;
  }, 1000);
}


function closeMigrateModal() {
  const ov = document.getElementById("migrate-overlay");
  if (!ov || migrateLocked) return;
  safeStorageSet(MIGRATE_SEEN_KEY, "1");
  ov.classList.remove("active");
  syncBodyScrollLock();
}


function finishImportedData(parsed) {
  let result;
  try {
    result = applySyncPayload(window.localStorage, parsed);
  } catch (_) {
    result = {
      ok: false,
      error: "Could not access this browser's storage.",
    };
  }
  if (!result.ok) {
    throw new Error(result.error || "Could not save synced data");
  }
  if (parsed.d.vk_mylist !== undefined) {
    appState.myListCache = null;
    if (typeof syncAllListButtons === "function") syncAllListButtons();
  }
  invalidateTasteProfile();
  return result;
}


function applyImportedPlayerSource(source) {
  if (!source || !PROVIDERS[source]) return;
  // Ani.pm belongs to the anime preference, never to the regular default.
  if (PROVIDERS[source].animeOnly) {
    if (!safeStorageGet(ANIME_PLAYER_KEY)) {
      safeStorageSet(ANIME_PLAYER_KEY, source);
    }
    safeStorageSet("vk_player", DEFAULT_PLAYER_SOURCE);
    return;
  }
  playerState.source = source;
  syncPlayerSourceUI();
}


function setActivePlayerEpisode(season, episode) {
  const current = playerState.current;
  if (!current || current.type !== "tv") return;
  const nextSeason = Number(season);
  const nextEpisode = Number(episode);
  if (!nextSeason || !nextEpisode) return;
  if (
    Number(current.season) === nextSeason &&
    Number(current.episode) === nextEpisode
  ) {
    return;
  }
  current.season = nextSeason;
  current.episode = nextEpisode;
  current.expectedResume = 0;
  current.userSeeked = false;
  try {
    const prev = history.state;
    history.replaceState(
      prev && typeof prev === "object"
        ? { ...prev, season: nextSeason, episode: nextEpisode }
        : prev,
      "",
      `#tv/${current.id}/${nextSeason}/${nextEpisode}`,
    );
  } catch (_) {}
  setDocumentTitle(
    `Watching ${current.title} S${nextSeason}E${nextEpisode}`,
  );
}


function syncEmbedEpisode(episode) {
  const current = playerState.current;
  if (!current || current.type !== "tv") return;
  // Ani.pm reports its own episode numbers. Convert them with the resolved
  // target so multi-season entries and split-cour offsets land on the right
  // TMDB season and episode (including auto-next across a season boundary).
  const mapped = mapAnipmEpisodeToTmdb(
    current.anipmTarget,
    episode,
    current.season,
  );
  if (!mapped) return;
  setActivePlayerEpisode(mapped.season, mapped.episode);
}


function saveEmbedProgress(
  currentTime,
  duration,
  percent,
  isExplicitSeek = false,
  force = false,
) {
  const current = playerState.current;
  if (!current || !current.id) return;
  const mediaType = current.type === "tv" ? "tv" : "movie";
  const time = Math.max(0, Number(currentTime) || 0);
  const dur = Math.max(0, Number(duration) || 0);
  const pct = Number(percent);
  const hasPct =
    percent !== null && percent !== undefined && Number.isFinite(pct);
  if (time <= 0 && !(hasPct && pct >= 100)) return;
  // Ani.pm sends timeupdate, megacloud time and watching-log for the same
  // second, so regular progress writes are throttled. Seeks and completion
  // always write at once.
  const now = Date.now();
  if (
    !force &&
    !isExplicitSeek &&
    now - (Number(playerState.lastEmbedSaveAt) || 0) < 3000
  ) {
    return;
  }
  playerState.lastEmbedSaveAt = now;
  saveProgress({
    id: String(current.id),
    mediaType,
    season: mediaType === "tv" ? Number(current.season) || 1 : null,
    episode: mediaType === "tv" ? Number(current.episode) || 1 : null,
    currentTime: time,
    duration: dur,
    isExplicitSeek,
    progress:
      hasPct && pct >= 0
        ? Math.min(100, pct)
        : dur > 0
          ? Math.min(100, (time / dur) * 100)
          : 0,
  });
}


function handleAnipmPlayerEvent(msg, origin) {
  if (typeof msg.event !== "string") return;
  const event = msg.event.toLowerCase();
  const data = msg.data && typeof msg.data === "object" ? msg.data : {};
  if (event === "error") {
    notePlayerPlaybackError(origin);
    return;
  }
  if (event === "autoplayblocked") {
    // The browser wants a click before playing. Do not switch providers; the
    // embed shows its own Play button and the viewer can start it there.
    clearPlayerHealthTimer();
    clearPlayerStatusTimer();
    playerState.status = "waiting";
    setPlayerStatus("hidden");
    return;
  }
  if (event === "episodechange") {
    syncEmbedEpisode(data.episode);
    return;
  }
  if (
    event === "ready" ||
    event === "play" ||
    event === "playing" ||
    event === "timeupdate" ||
    event === "ended"
  ) {
    notePlayerPlaybackSignal(origin);
  }
  if (event === "timeupdate") {
    saveEmbedProgress(data.currentTime, data.duration, null);
    return;
  }
  if (event === "seeked") {
    saveEmbedProgress(data.currentTime, data.duration, null, true);
    return;
  }
  if (event === "ended") {
    saveEmbedProgress(
      data.currentTime ?? data.duration,
      data.duration,
      100,
      false,
      true,
    );
  }
}


function handleMplayerPlayerEvent(data, origin) {
  const status = String(data.player_status || "").toLowerCase();
  const info =
    data.player_info && typeof data.player_info === "object"
      ? data.player_info
      : {};
  const current = playerState.current;
  if (current && current.type === "tv") {
    const season = Number(info.season) || null;
    const episode = Number(info.episode) || null;
    if (
      season &&
      episode &&
      (Number(current.season) !== season || Number(current.episode) !== episode)
    ) {
      setActivePlayerEpisode(season, episode);
    }
  }
  const currentTime = Number(data.player_progress) || 0;
  const duration = Number(data.player_duration) || 0;
  if (status === "playing") {
    notePlayerPlaybackSignal(origin);
    saveEmbedProgress(currentTime, duration, null);
    return;
  }
  if (status === "seeked") {
    notePlayerPlaybackSignal(origin);
    saveEmbedProgress(currentTime, duration, null, true);
    return;
  }
  if (status === "paused") {
    saveEmbedProgress(currentTime, duration, null);
    return;
  }
  if (status === "completed") {
    notePlayerPlaybackSignal(origin);
    saveEmbedProgress(currentTime || duration, duration, 100, false, true);
  }
}


function sanitizeMigrationData(data) {
  const clean = {};
  Object.entries(data).forEach(([key, value]) => {
    if (isValidSyncData({ v: 1, t: 1, d: { [key]: value } })) {
      clean[key] = value;
    }
  });
  return clean;
}


function redirectOldSiteIfExpired() {
  if (location.hostname !== OLD_SITE_HOST || MIGRATE_PREVIEW) return false;
  if (Date.now() < MIGRATE_DEADLINE) return false;
  const rest = location.pathname + location.search + location.hash;
  location.replace(`${NEW_SITE_URL}${rest}`);
  return true;
}


function consumeMigratedFlag() {
  const isNewSite = location.hostname === NEW_SITE_HOST || IS_LOCAL;
  if (!isNewSite) return;
  const params = new URLSearchParams(location.search);
  if (!params.has("migrated")) return;
  params.delete("migrated");
  const query = params.toString();
  history.replaceState(
    null,
    "",
    location.pathname + (query ? `?${query}` : "") + location.hash,
  );
  setTimeout(
    () => showToast("Your data was moved over from the old site"),
    800,
  );
}


function setMigrateStatus(message, isError = false) {
  const status = document.getElementById("migrate-status");
  if (!status) return;
  status.textContent = message;
  status.className = isError ? "sync-status error" : "sync-status";
}


function clearMigrationWatch() {
  if (!migrateTransfer) return;
  if (migrateTransfer.timer) {
    clearTimeout(migrateTransfer.timer);
    migrateTransfer.timer = null;
  }
  if (migrateTransfer.closedTimer) {
    clearInterval(migrateTransfer.closedTimer);
    migrateTransfer.closedTimer = null;
  }
}


function resetMigrateButton() {
  const btn = document.getElementById("migrate-move");
  if (!btn) return;
  btn.disabled = false;
  btn.textContent = "Move my data";
}


function failMigrationTransfer(message) {
  if (!migrateTransfer) return;
  const target = migrateTransfer.target;
  clearMigrationWatch();
  migrateTransfer = null;
  try {
    if (target && !target.closed) target.close();
  } catch (_) {}
  setMigrateStatus(message, true);
  resetMigrateButton();
}


function startMigrationTransfer(btn) {
  if (migrateTransfer) return;
  const data = sanitizeMigrationData(getSyncData());
  if (Object.keys(data).length === 0) {
    setMigrateStatus("No saved data found on this browser.", true);
    return;
  }

  const width = 440;
  const height = 560;
  const left = Math.max(
    0,
    Math.round((window.screenX || 0) + (window.outerWidth - width) / 2),
  );
  const top = Math.max(
    0,
    Math.round((window.screenY || 0) + (window.outerHeight - height) / 2),
  );
  const receiverUrl = `${NEW_SITE_URL}/migrate-receiver.html`;
  const target = window.open(
    receiverUrl,
    "dert-migrate",
    `popup=yes,width=${width},height=${height},left=${left},top=${top}`,
  );
  if (!target) {
    setMigrateStatus(
      "Popup was blocked. Allow popups for this site and try again.",
      true,
    );
    return;
  }

  const receiverOrigin = new URL(NEW_SITE_URL).origin;
  migrateTransfer = {
    target,
    receiverOrigin,
    payload: { v: 1, t: Date.now(), d: data },
    sent: false,
    timer: null,
    closedTimer: null,
  };
  btn.disabled = true;
  btn.textContent = "Moving...";
  setMigrateStatus("Opening the new site...");

  migrateTransfer.closedTimer = setInterval(() => {
    if (!migrateTransfer) return;
    if (migrateTransfer.target.closed) {
      failMigrationTransfer("Transfer window was closed. Try again.");
    }
  }, 500);
  migrateTransfer.timer = setTimeout(() => {
    failMigrationTransfer("Transfer timed out. Try again.");
  }, 30000);
}


function handleMigrationMessage(event) {
  if (!migrateTransfer) return;
  const { target, receiverOrigin } = migrateTransfer;
  if (event.origin !== receiverOrigin || event.source !== target) return;
  const msg = event.data;
  if (!msg || typeof msg !== "object") return;

  if (msg.type === MIGRATE_READY_TYPE) {
    if (migrateTransfer.sent) return;
    migrateTransfer.sent = true;
    setMigrateStatus("Moving your data...");
    target.postMessage(
      { type: MIGRATE_DATA_TYPE, payload: migrateTransfer.payload },
      receiverOrigin,
    );
    return;
  }

  if (msg.type !== MIGRATE_RESULT_TYPE) return;
  if (!msg.ok) {
    const detail =
      typeof msg.error === "string" && msg.error
        ? msg.error.slice(0, 200)
        : "Could not move your data. Try again.";
    failMigrationTransfer(detail);
    return;
  }

  clearMigrationWatch();
  migrateTransfer = null;
  safeStorageSet(MIGRATE_SEEN_KEY, "1");
  safeStorageSet(MIGRATE_DONE_KEY, "1");
  try {
    target.postMessage({ type: MIGRATE_NAVIGATE_TYPE }, receiverOrigin);
  } catch (_) {}
  location.href = `${NEW_SITE_URL}/?migrated=1`;
}


function wireMigrationNotice() {
  const overlay = document.getElementById("migrate-overlay");
  if (!overlay) return;
  const moveBtn = document.getElementById("migrate-move");
  const dismiss = () => {
    if (migrateLocked) return;
    safeStorageSet(MIGRATE_SEEN_KEY, "1");
    closeMigrateModal();
  };
  document.getElementById("migrate-close").onclick = dismiss;
  document.getElementById("migrate-not-now").onclick = dismiss;
  overlay.onclick = (e) => {
    if (e.target === e.currentTarget) dismiss();
  };
  moveBtn.onclick = () => startMigrationTransfer(moveBtn);
  window.addEventListener("message", handleMigrationMessage);

  const canPreview = MIGRATE_PREVIEW && location.hostname !== NEW_SITE_HOST;
  if (location.hostname !== OLD_SITE_HOST && !IS_LOCAL && !canPreview) return;
  if (!MIGRATE_PREVIEW && safeStorageGet(MIGRATE_DONE_KEY) === "1") return;
  const showNotice = () => {
    if (!MIGRATE_PREVIEW && safeStorageGet(MIGRATE_DONE_KEY) === "1") return;
    if (overlay.classList.contains("active")) return;
    const busy = [
      "sync-overlay",
      "legal-overlay",
      "trailer-overlay",
      "player-overlay",
      "detail-overlay",
    ].some((id) =>
      document.getElementById(id)?.classList.contains("active"),
    );
    if (busy) {
      if (!migrateNoticeTimer) {
        migrateNoticeTimer = setTimeout(() => {
          migrateNoticeTimer = null;
          showNotice();
        }, 5000);
      }
      return;
    }
    const seen = safeStorageGet(MIGRATE_SEEN_KEY) === "1";
    openMigrateModal(!seen || MIGRATE_PREVIEW);
  };
  requestMigrationNotice = showNotice;
}
function wireSettingsActions() {
  const discordLink = document.getElementById("feedback-discord");
  if (discordLink) {
    discordLink.onclick = () => {
      document.getElementById("account-dropdown").classList.remove("open");
      document.getElementById("nav-avatar").classList.remove("open");
    };
  }

  document.getElementById("settings-clear-history").onclick = (e) => {
    e.stopPropagation();
    settingsConfirm(e.currentTarget, () => {
      safeStorageRemove("vk_hist");
      invalidateTasteProfile();
      const old = document.querySelector('[data-rowid="continue"]');
      if (old) old.remove();
      buildTasteRow();
      showToast("Watch history cleared");
    });
  };

  document.getElementById("settings-clear-progress").onclick = (e) => {
    e.stopPropagation();
    settingsConfirm(e.currentTarget, () => {
      safeStorageKeys()
        .filter((k) => /^vk_p_(movie|tv)_\d+/.test(k))
        .forEach((k) => safeStorageRemove(k));
      refreshProgressIndicators();
      buildContinueRow();
      showToast("All progress reset");
    });
  };

  document.getElementById("settings-clear-list").onclick = (e) => {
    e.stopPropagation();
    settingsConfirm(e.currentTarget, () => {
      safeStorageRemove("vk_mylist");
      appState.myListCache = [];
      syncMyListCount();
      if (typeof syncAllListButtons === "function") syncAllListButtons();
      if (appState.page === "mylist") showMyList();
      showToast("My List cleared");
    });
  };

  document.getElementById("settings-clear-cache").onclick = (e) => {
    e.stopPropagation();
    settingsConfirm(e.currentTarget, () => {
      try {
        sessionStorage.clear();
      } catch (_) {}
      safeStorageKeys()
        .filter((key) => key.startsWith("vk_anipm_"))
        .forEach((key) => safeStorageRemove(key));
      showToast("Cache cleared");
    });
  };

  document.getElementById("settings-about").onclick = (e) => {
    e.stopPropagation();
    const dd = document.getElementById("account-dropdown");
    dd.classList.remove("open");
    document.getElementById("nav-avatar").classList.remove("open");
          showToast(`Dert ${APP_VERSION} powered by TMDB, VidLink, Vidy, MPlayer, VidSrc & Ani.pm.`);
  };

  document.getElementById("settings-sync").onclick = (e) => {
    e.stopPropagation();
    document.getElementById("account-dropdown").classList.remove("open");
    document.getElementById("nav-avatar").classList.remove("open");
    openSyncModal();
  };

  const playerText = document.getElementById("player-source-text");
  if (playerText) playerText.textContent = `Player: ${providerLabel()}`;

  const playerToggleBtn = document.getElementById("settings-toggle-player");
  if (playerToggleBtn) {
    playerToggleBtn.onclick = (e) => {
      e.stopPropagation();
      cyclePlayerSource(true);
    };
  }
}


function syncBodyScrollLock() {
  const locked = [
    "detail-overlay",
    "player-overlay",
    "trailer-overlay",
    "legal-overlay",
    "migrate-overlay",
    "sync-overlay",
  ].some((id) => {
    const el = document.getElementById(id);
    return el && el.classList.contains("active");
  });
  const root = document.documentElement;
  root.style.overflow = locked ? "hidden" : "";
  document.body.style.overflow = locked ? "hidden" : "";
}


function openSyncModal() {
  const ov = document.getElementById("sync-overlay");
  const pinDisplay = document.getElementById("sync-pin-display");
  pinDisplay.textContent = "------";
  pinDisplay.classList.remove("active", "copied");
  pinDisplay.removeAttribute("title");
  pinDisplay.onclick = null;
  pinDisplay.onkeydown = null;
  document.getElementById("sync-pin-timer").textContent = "";
  document.getElementById("sync-import-code").value = "";
  document.getElementById("sync-code-wrap").classList.remove("has-text");
  document.getElementById("sync-export-status").textContent = "";
  document.getElementById("sync-export-status").className = "sync-status";
  document.getElementById("sync-import-status").textContent = "";
  document.getElementById("sync-import-status").className = "sync-status";
  document.getElementById("sync-generate").disabled = false;
  document.getElementById("sync-generate").textContent = "Generate PIN";
  if (uiState.syncTimer) {
    clearInterval(uiState.syncTimer);
    uiState.syncTimer = null;
  }
  switchSyncTab("export");
  ov.classList.add("active");
  syncBodyScrollLock();
}


function closeSyncModal() {
  document.getElementById("sync-overlay").classList.remove("active");
  syncBodyScrollLock();
  if (uiState.syncTimer) {
    clearInterval(uiState.syncTimer);
    uiState.syncTimer = null;
  }
}


function openTrailer(key) {
  const ov = document.getElementById("trailer-overlay");
  const frame = document.getElementById("trailer-frame");
  if (!ov || !frame || !key) return;
  cancelDetailSwitch();
  stopHeroTrailerPreview();
  const trailerUrl = `https://www.youtube.com/watch?v=${encodeURIComponent(key)}`;
  if (location.protocol === "file:") {
    window.open(trailerUrl, "_blank", "noopener,noreferrer");
    return;
  }
  // Nested popups are allowed here (detail -> trailer), so remember the
  // trigger directly instead of routing through the top-level helper.
  uiState.trailerReturnFocus =
    document.activeElement && document.activeElement !== document.body
      ? document.activeElement
      : null;
  ensureCrossOriginViewportProbe();
  frame.innerHTML = `<iframe src="https://www.youtube-nocookie.com/embed/${encodeURIComponent(
    key,
  )}?autoplay=1&rel=0" title="Trailer" referrerpolicy="strict-origin-when-cross-origin" allow="accelerometer; autoplay; encrypted-media; picture-in-picture" allowfullscreen></iframe>`;
  applyCrossOriginFrameFix(frame.querySelector("iframe"));
  ov.classList.add("active");
  syncBodyScrollLock();
  syncCrossOriginTheatre();
  document.getElementById("trailer-close")?.focus({ preventScroll: true });
}


function closeTrailer() {
  const ov = document.getElementById("trailer-overlay");
  const frame = document.getElementById("trailer-frame");
  if (!ov) return;
  const returnEl = uiState.trailerReturnFocus;
  uiState.trailerReturnFocus = null;
  ov.classList.remove("active");
  if (frame) frame.innerHTML = "";
  syncCrossOriginTheatre();
  syncBodyScrollLock();
  syncHeroTrailerPreview(appState.hero);
  const ownerOverlay = returnEl?.closest?.(".detail-overlay");
  if (
    returnEl &&
    returnEl.isConnected !== false &&
    typeof returnEl.focus === "function" &&
    (!ownerOverlay || ownerOverlay.classList.contains("active"))
  )
    returnEl.focus({ preventScroll: true });
}


(function wireTrailerModal() {
  const ov = document.getElementById("trailer-overlay");
  const closeBtn = document.getElementById("trailer-close");
  if (!ov || !closeBtn) return;
  closeBtn.onclick = closeTrailer;
  ov.onclick = (e) => {
    if (e.target === e.currentTarget) closeTrailer();
  };
  const modal = ov.querySelector(".trailer-modal");
  if (modal) {
    // In mobile full-screen mode the empty letterbox around the video is
    // part of the modal, so tapping it should dismiss like a backdrop.
    modal.onclick = (e) => {
      if (e.target === e.currentTarget) closeTrailer();
    };
  }
})();


function openLegalModal() {
  const ov = document.getElementById("legal-overlay");
  if (!ov) return;
  ov.classList.add("active");
  syncBodyScrollLock();
}


function closeLegalModal() {
  const ov = document.getElementById("legal-overlay");
  if (!ov) return;
  ov.classList.remove("active");
  syncBodyScrollLock();
}


(function wireLegalModal() {
  const ov = document.getElementById("legal-overlay");
  const openBtn = document.getElementById("legal-open");
  if (!ov || !openBtn) return;
  openBtn.onclick = openLegalModal;
  document.getElementById("legal-close").onclick = closeLegalModal;
  document.getElementById("legal-accept").onclick = closeLegalModal;
  ov.onclick = (e) => {
    if (e.target === e.currentTarget) closeLegalModal();
  };
  const menuItem = document.getElementById("settings-legal");
  if (menuItem)
    menuItem.onclick = (e) => {
      e.stopPropagation();
      document.getElementById("account-dropdown").classList.remove("open");
      document.getElementById("nav-avatar").classList.remove("open");
      openLegalModal();
    };
})();


function switchSyncTab(tab) {
  document
    .querySelectorAll(".sync-tab")
    .forEach((t) => t.classList.toggle("active", t.dataset.tab === tab));
  document
    .getElementById("sync-export-panel")
    .classList.toggle("hidden", tab !== "export");
  document
    .getElementById("sync-import-panel")
    .classList.toggle("hidden", tab !== "import");

  if (tab === "import") {
    setTimeout(() => {
      document.getElementById("sync-import-code").focus();
    }, 50);
  }
}


function getSyncData() {
  const data = {};
  const prefixes = ["vk_hist", "vk_mylist", "vk_likes"];
  for (const key of safeStorageKeys()) {
    const isProgress = /^vk_p_(movie|tv)_\d+/.test(key);
    if (
      prefixes.some((p) => key.startsWith(p)) ||
      key === "vk_player" ||
      key === ANIME_PLAYER_KEY ||
      isProgress
    ) {
      try {
        data[key] = JSON.parse(safeStorageGet(key));
      } catch (_) {
        data[key] = safeStorageGet(key);
      }
    }
  }
  return data;
}


async function generateSyncCode() {
  const status = document.getElementById("sync-export-status");
  const pinDisplay = document.getElementById("sync-pin-display");
  const timerEl = document.getElementById("sync-pin-timer");
  const btn = document.getElementById("sync-generate");

  if (IS_LOCAL) {
    status.textContent = "Cloud sync requires deployment to Vercel";
    status.className = "sync-status error";
    return;
  }

  const data = sanitizeMigrationData(getSyncData());
  const keys = Object.keys(data);
  if (keys.length === 0) {
    status.textContent = "No data to export";
    status.className = "sync-status error";
    return;
  }

  btn.disabled = true;
  btn.innerHTML = '<div class="spinner btn-spinner"></div> Uploading...';
  status.textContent = "";
  status.className = "sync-status";

  try {
    const payload = JSON.stringify({ v: 1, t: Date.now(), d: data });
    const r = await fetch("/api/sync", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ data: payload }),
    });
    const result = await r.json();
    if (!r.ok) throw new Error(result.error || "Upload failed");

    pinDisplay.textContent = result.pin;
    pinDisplay.classList.add("active");
    pinDisplay.title = "Click to copy";
    pinDisplay.onclick = () => {
      navigator.clipboard
        .writeText(result.pin)
        .then(() => {
          const orig = pinDisplay.textContent;
          pinDisplay.textContent = "COPIED";
          pinDisplay.classList.add("copied");
          showToast("PIN copied to clipboard!");
          setTimeout(() => {
            if (pinDisplay.classList.contains("active")) {
              pinDisplay.textContent = result.pin;
              pinDisplay.classList.remove("copied");
            }
          }, 1500);
        })
        .catch(() => {
          showToast("Failed to copy PIN");
        });
    };
    pinDisplay.onkeydown = (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        pinDisplay.click();
      }
    };
    status.textContent = `${keys.length} item${keys.length > 1 ? "s" : ""} ready to sync`;
    status.className = "sync-status success";
    btn.textContent = "Generate New PIN";
    btn.disabled = false;

    if (uiState.syncTimer) clearInterval(uiState.syncTimer);
    const deadline = Date.now() + 10 * 60 * 1000;
    const renderPinTimer = () => {
      const remaining = Math.max(
        0,
        Math.ceil((deadline - Date.now()) / 1000),
      );
      if (remaining <= 0) {
        clearInterval(uiState.syncTimer);
        uiState.syncTimer = null;
        timerEl.textContent = "PIN expired";
        pinDisplay.textContent = "------";
        pinDisplay.classList.remove("active", "copied");
        pinDisplay.removeAttribute("title");
        pinDisplay.onclick = null;
        pinDisplay.onkeydown = null;
        status.textContent = "PIN expired - generate a new one";
        status.className = "sync-status error";
        return;
      }
      const m = Math.floor(remaining / 60);
      const s = String(remaining % 60).padStart(2, "0");
      timerEl.textContent = `Expires in ${m}:${s}`;
    };
    timerEl.textContent = "Expires in 10:00";
    renderPinTimer();
    uiState.syncTimer = setInterval(renderPinTimer, 1000);
  } catch (e) {
    status.textContent = e.message || "Failed to upload sync data";
    status.className = "sync-status error";
    btn.textContent = "Generate PIN";
    btn.disabled = false;
  }
}


async function importSyncCode() {
  const code = document.getElementById("sync-import-code").value.trim();
  const status = document.getElementById("sync-import-status");
  const btn = document.getElementById("sync-import-btn");

  if (IS_LOCAL) {
    status.textContent = "Cloud sync requires deployment to Vercel";
    status.className = "sync-status error";
    return;
  }

  if (!code || !/^\d{6}$/.test(code)) {
    status.textContent = "Enter a 6-digit PIN";
    status.className = "sync-status error";
    return;
  }

  btn.disabled = true;
  btn.innerHTML = '<div class="spinner btn-spinner"></div> Syncing...';
  status.textContent = "";

  try {
    const r = await fetch(`/api/sync?code=${code}`);
    const result = await r.json();
    if (!r.ok) throw new Error(result.error || "Sync failed");

    const parsed = JSON.parse(result.data);
    if (!isValidSyncData(parsed))
      throw new Error("Invalid or unsupported sync data");

    const entries = Object.entries(parsed.d);
    finishImportedData(parsed);
    applyImportedPlayerSource(safeStorageGet("vk_player"));

    status.textContent =
      `Synced ${entries.length} item${entries.length > 1 ? "s" : ""} successfully!`;
    status.className = "sync-status success";
    syncMyListCount();
    if (appState.page === "mylist") showMyList();
    showToast("Data synced successfully!");
    setTimeout(() => {
      closeSyncModal();
      invalidateTasteProfile();
      buildContinueRow();
      buildTasteRow();
    }, 1500);
  } catch (e) {
    const msg =
      e.message === "Code not found or expired"
        ? "PIN not found or expired - try again"
        : e.message || "Sync failed";
    status.textContent = msg;
    status.className = "sync-status error";
  } finally {
    btn.disabled = false;
    btn.textContent = "Sync";
  }
}


(function wireSyncModal() {
  document.getElementById("sync-close").onclick = closeSyncModal;
  document.getElementById("sync-overlay").onclick = (e) => {
    if (e.target === e.currentTarget) closeSyncModal();
  };
  document
    .querySelectorAll(".sync-tab")
    .forEach((t) => (t.onclick = () => switchSyncTab(t.dataset.tab)));
  document.getElementById("sync-generate").onclick = generateSyncCode;
  document.getElementById("sync-import-btn").onclick = importSyncCode;
  const codeInput = document.getElementById("sync-import-code");
  const codeWrap = document.getElementById("sync-code-wrap");
  codeInput.oninput = () => {
    codeInput.value = codeInput.value.replace(/\D/g, "").slice(0, 6);
    codeWrap.classList.toggle("has-text", codeInput.value.length > 0);
  };
  document.getElementById("sync-code-clear").onclick = () => {
    codeInput.value = "";
    codeWrap.classList.remove("has-text");
    codeInput.focus();
  };
})();


function hideLoader() {
  document.getElementById("loader-screen")?.classList.add("hidden");
}

