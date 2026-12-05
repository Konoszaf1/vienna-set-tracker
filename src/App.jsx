import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import {
  COMPANY_INTEL_STORAGE_KEY,
  DEFAULT_HOME,
  PIPELINE_STORAGE_KEY,
  PROFILE_STORAGE_KEY,
  REVIEWS_STORAGE_KEY,
} from "./constants";
import { filterAndSort } from "./utils/filterSort";
import defaultProfileData from "./data/defaultProfile.json";
import { estimateSalaryRange, evaluateSalaryFit } from "./utils/salaryEstimate";
import { normalizeCompanyName } from "./utils/normalizeCompany";
import { resolveCompanyLocation } from "./utils/companyLocation";
import { deriveJobCompany, isRemoteRole } from "./utils/jobCompany";
import { feedHealth as deriveFeedHealth } from "./utils/feedHealth";
import { canonicalizeTechStack } from "./utils/normalizeTech";
import { listingDate } from "./utils/listingRecency";
import { resolveCompanyReviews } from "./utils/companyReviews";
import { computeCommuteInfo } from "./utils/jobMatch";
import { evaluateCareerMove, mergeCompanyIntelRegistries } from "./utils/careerValueModel";
import { TRACKS, VALID_TRACK_IDS, resolveCompanyTracks, resolveRoleTrack } from "./utils/roleTrack";
import CompanyCard from "./components/CompanyCard";
import CompanyDrawer from "./components/CompanyDrawer";
import MapView from "./components/MapView";
import AnalyticsView from "./components/AnalyticsView";
import SettingsModal from "./components/SettingsModal";
import {
  BookmarkIcon,
  ChartIcon,
  CloseIcon,
  GridIcon,
  MapIcon,
  RefreshIcon,
  SearchIcon,
  SlidersIcon,
} from "./components/Icons";
import styles from './App.module.css';

const VALID_VIEWS = new Set(["grid", "map", "analytics"]);
const VALID_LANG_FILTERS = new Set(["all", "accessible", "de-fluent", "unknown"]);
const VALID_SORTS = new Set(["name", "match", "commute", "newest", "salary", "rating"]);
const VALID_RECENCY = new Set(["all", "1", "3", "7", "14", "30", "unknown"]);
const VALID_PIPELINE = new Set(["all", "shortlisted", "saved", "applied", "interview"]);
const VALID_TIER_FILTERS = new Set(["all", "top", "hide-avoid"]);
const VALID_TRACK_PARAMS = new Set(["all", ...VALID_TRACK_IDS]);

function queryParam(name, fallback, validValues) {
  const value = new URLSearchParams(window.location.search).get(name);
  return value && (!validValues || validValues.has(value)) ? value : fallback;
}

function numericQueryParam(name) {
  const raw = new URLSearchParams(window.location.search).get(name);
  if (raw == null || raw === "") return null;
  const value = Number(raw);
  return Number.isFinite(value) && value >= 0 ? value : null;
}

function safeReadStorage(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function locationLabel(...values) {
  const text = values.filter(Boolean).join(" ");
  const postcode = text.match(/\b(1\d{3})\b/)?.[1];
  if (postcode) {
    const district = (Number(postcode) - 1000) / 10;
    if (Number.isInteger(district) && district >= 1 && district <= 23) return `${district}. Bezirk`;
  }
  if (/\b(?:wien|vienna)\b/i.test(text)) return "Wien";
  return values.find(Boolean) || "Unknown";
}

export default function App() {
  const [view, setView] = useState(() => queryParam("view", "grid", VALID_VIEWS));
  const [search, setSearch] = useState(() => queryParam("q", ""));
  const [trackFilter, setTrackFilter] = useState(() => queryParam("track", "all", VALID_TRACK_PARAMS));
  const [filterLang, setFilterLang] = useState(() => queryParam("lang", "all", VALID_LANG_FILTERS));
  const [sortBy, setSortBy] = useState(() => queryParam("sort", "name", VALID_SORTS));
  const [salaryMin, setSalaryMin] = useState(() => numericQueryParam("min"));
  const [salaryMax, setSalaryMax] = useState(() => numericQueryParam("max"));
  const [recency, setRecency] = useState(() => queryParam("age", "all", VALID_RECENCY));
  const [tierFilter, setTierFilter] = useState(() => queryParam("tier", "all", VALID_TIER_FILTERS));
  const [pipelineFilter, setPipelineFilter] = useState(() => queryParam("list", "all", VALID_PIPELINE));

  const [jobs, setJobs] = useState([]);
  const [jobsMeta, setJobsMeta] = useState({});
  const [jobHistory, setJobHistory] = useState({ snapshots: [] });
  const [locationsCache, setLocationsCache] = useState({});
  const [locationOverrides, setLocationOverrides] = useState({});
  const [ratingsCache, setRatingsCache] = useState({});
  const [manualRatings, setManualRatings] = useState({});
  const [companyIntel, setCompanyIntel] = useState({});
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [inspected, setInspected] = useState(null);
  const [loading, setLoading] = useState(true);
  const [fetchError, setFetchError] = useState(null);
  const [dataWarnings, setDataWarnings] = useState([]);
  const [lastLoadedAt, setLastLoadedAt] = useState(null);
  const fetchControllerRef = useRef(null);
  const searchInputRef = useRef(null);

  const [profile, setProfile] = useState(() => safeReadStorage(PROFILE_STORAGE_KEY, defaultProfileData));
  const [pipeline, setPipeline] = useState(() => safeReadStorage(PIPELINE_STORAGE_KEY, {}));
  const [userReviews, setUserReviews] = useState(() => safeReadStorage(REVIEWS_STORAGE_KEY, {}));
  const [userCompanyIntel, setUserCompanyIntel] = useState(() => safeReadStorage(COMPANY_INTEL_STORAGE_KEY, {}));

  const doFetch = useCallback(async (externalSignal) => {
    const h = Math.floor(Date.now() / 3600000);
    const signal = typeof AbortSignal.any === "function"
      ? AbortSignal.any([externalSignal, AbortSignal.timeout(15000)].filter(Boolean))
      : externalSignal;
    const fetchJson = async (path, fallback, silent = false) => {
      try {
        const response = await fetch(import.meta.env.BASE_URL + path, { signal });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return { value: await response.json(), warning: null };
      } catch (error) {
        if (error.name === "AbortError" && externalSignal?.aborted) throw error;
        return { value: fallback, warning: silent ? null : `${path.split("?")[0]} unavailable` };
      }
    };

    try {
      const response = await fetch(import.meta.env.BASE_URL + `jobs.json?h=${h}`, { signal });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const jobsData = await response.json();
      if (!Array.isArray(jobsData?.jobs)) throw new Error("Malformed jobs.json: jobs must be an array");

      setJobs(jobsData.jobs);
      setJobsMeta({
        lastUpdated: jobsData.lastUpdated || null,
        lastVerified: jobsData.lastVerified || null,
        lastFullySuccessfulAt: jobsData.lastFullySuccessfulAt || null,
        partial: Boolean(jobsData.partial),
        sourceHealth: jobsData.sourceHealth || {},
      });
      setFetchError(null);
      setLoading(false);
      setLastLoadedAt(new Date().toISOString());

      const [history, cache, manual, ratings, ratingsManual, intelAuto, intelManual] = await Promise.all([
        fetchJson(`job-history.json?h=${h}`, { snapshots: [] }),
        fetchJson(`company-locations.json?h=${h}`, {}),
        fetchJson(`company-locations-manual.json?h=${h}`, {}),
        fetchJson(`company-ratings.json?h=${h}`, {}, true),
        fetchJson(`company-ratings-manual.json?h=${h}`, {}, true),
        fetchJson(`company-intel-auto.json?h=${h}`, {}, true),
        fetchJson(`company-intel-manual.json?h=${h}`, {}, true),
      ]);
      setJobHistory(history.value || { snapshots: [] });
      setLocationsCache(cache.value || {});
      setLocationOverrides(manual.value || {});
      setRatingsCache(ratings.value || {});
      setManualRatings(ratingsManual.value || {});
      setCompanyIntel(mergeCompanyIntelRegistries(intelAuto.value || {}, intelManual.value || {}));
      setDataWarnings([history.warning, cache.warning, manual.warning].filter(Boolean));
    } catch (error) {
      if (error.name === "AbortError" && externalSignal?.aborted) return;
      setFetchError(error.message || "Failed to load jobs");
      setLoading(false);
    }
  }, []);

  const runFetch = useCallback(() => {
    fetchControllerRef.current?.abort();
    fetchControllerRef.current = new AbortController();
    return doFetch(fetchControllerRef.current.signal);
  }, [doFetch]);

  function handleRetry() {
    setLoading(true);
    setFetchError(null);
    runFetch();
  }

  useEffect(() => {
    runFetch();
    const refreshWhenVisible = () => {
      if (document.visibilityState !== "visible") return;
      runFetch();
    };
    document.addEventListener("visibilitychange", refreshWhenVisible);
    return () => {
      fetchControllerRef.current?.abort();
      document.removeEventListener("visibilitychange", refreshWhenVisible);
    };
  }, [runFetch]);

  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key !== "/" || e.ctrlKey || e.metaKey || e.altKey) return;
      const tag = document.activeElement?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || settingsOpen || inspected) return;
      e.preventDefault();
      searchInputRef.current?.focus();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [settingsOpen, inspected]);

  useEffect(() => {
    const params = new URLSearchParams();
    if (view !== "grid") params.set("view", view);
    if (search) params.set("q", search);
    if (trackFilter !== "all") params.set("track", trackFilter);
    if (filterLang !== "all") params.set("lang", filterLang);
    if (sortBy !== "name") params.set("sort", sortBy);
    if (salaryMin != null) params.set("min", String(salaryMin));
    if (salaryMax != null) params.set("max", String(salaryMax));
    if (recency !== "all") params.set("age", recency);
    if (tierFilter !== "all") params.set("tier", tierFilter);
    if (pipelineFilter !== "all") params.set("list", pipelineFilter);
    const query = params.toString();
    window.history.replaceState(null, "", `${window.location.pathname}${query ? `?${query}` : ""}${window.location.hash}`);
  }, [view, search, trackFilter, filterLang, sortBy, salaryMin, salaryMax, recency, tierFilter, pipelineFilter]);

  const firstSeenMap = useMemo(() => {
    if (jobs.length === 0) return {};
    const STORAGE_KEY = "sdet-first-seen";
    const stored = safeReadStorage(STORAGE_KEY, {});
    const now = new Date().toISOString();
    const map = { ...stored };
    for (const j of jobs) {
      map[j.url] = j.firstSeenAt || stored[j.url] || now;
    }
    return Object.fromEntries(
      Object.entries(map)
        .sort(([, a], [, b]) => String(b).localeCompare(String(a)))
        .slice(0, 2000)
    );
  }, [jobs]);

  useEffect(() => {
    if (jobs.length === 0) return;
    try { localStorage.setItem("sdet-first-seen", JSON.stringify(firstSeenMap)); } catch {}
  }, [jobs, firstSeenMap]);

  const listingDateMap = useMemo(() => Object.fromEntries(
    jobs
      .map(job => [job.url, listingDate(job).timestamp])
      .filter(([, timestamp]) => Boolean(timestamp))
  ), [jobs]);

  const homeCoords = useMemo(() => {
    if (profile?.home?.lat && profile?.home?.lng) {
      return [profile.home.lat, profile.home.lng];
    }
    return DEFAULT_HOME;
  }, [profile]);

  const entries = useMemo(() => {
    const groups = {};
    for (const j of jobs) {
      const role = {
        ...j,
        company: deriveJobCompany(j),
        sourceCompany: j.company,
        track: resolveRoleTrack(j),
        firstSeenAt: j.firstSeenAt || firstSeenMap[j.url] || null,
      };
      const key = normalizeCompanyName(role.company);
      if (!groups[key]) groups[key] = [];
      groups[key].push(role);
    }

    return Object.entries(groups).map(([key, roles]) => {
      const displayName = roles.reduce((a, b) => b.company.length > a.length ? b.company : a, roles[0].company);
      const first = roles[0];
      const roleDates = roles.map(r => listingDate(r).timestamp).filter(Boolean);
      const firstSeen = roleDates.length > 0
        ? roleDates.reduce((a, b) => a > b ? a : b)
        : null;
      const techStack = canonicalizeTechStack(roles.flatMap(r => r.techStack || []));
      const remoteOnly = roles.length > 0 && roles.every(isRemoteRole);
      const tracks = resolveCompanyTracks(roles);

      const langCounts = {};
      for (const r of roles) {
        const l = r.langReq || "unknown";
        langCounts[l] = (langCounts[l] || 0) + 1;
      }
      const langOrder = ["de-fluent", "de-basic", "en", "unknown"];
      const langReq = langOrder.reduce((best, l) => {
        if ((langCounts[l] || 0) > (langCounts[best] || 0)) return l;
        if ((langCounts[l] || 0) === (langCounts[best] || 0) && langOrder.indexOf(l) < langOrder.indexOf(best)) return l;
        return best;
      }, "unknown");

      const resolved = resolveCompanyLocation(roles, locationsCache, locationOverrides);

      return {
        id: `co-${key.replace(/\s+/g, "-")}`,
        normalizedKey: key,
        name: displayName,
        logo: "\u{1F3E2}",
        district: locationLabel(resolved.address, first.zip, first.address, first.city),
        address: resolved.address || first.address || "",
        lat: resolved.lat,
        lng: resolved.lng,
        locationSource: resolved.source,
        kununuRating: roles.find(r => r.kununuScore)?.kununuScore || null,
        techStack,
        jobUrl: first.url,
        langReq,
        primaryTrack: tracks.primary,
        tracks: tracks.all,
        openRoles: roles,
        firstSeen,
        remoteOnly,
      };
    });
  }, [jobs, firstSeenMap, locationsCache, locationOverrides]);

  const reviewsMap = useMemo(() => {
    const map = {};
    for (const c of entries) {
      map[c.id] = resolveCompanyReviews({
        companyName: c.name,
        roles: c.openRoles,
        ratingsCache,
        manualRatings,
        userOverlay: userReviews[c.normalizedKey] || null,
      });
    }
    return map;
  }, [entries, ratingsCache, manualRatings, userReviews]);

  const salaryMap = useMemo(() => {
    const map = {};
    for (const c of entries) {
      const reviewSalaryAnchor = reviewsMap[c.id]?.reportedSalary ?? null;
      const baseIntel = companyIntel[c.normalizedKey] || null;
      const userIntel = userCompanyIntel[c.normalizedKey] || null;
      const mergedIntel = baseIntel || userIntel ? { ...(baseIntel || {}), ...(userIntel || {}) } : null;
      const companyContext = mergedIntel
        ? {
            archetype: mergedIntel.archetype,
            compTier: mergedIntel.compTier,
            taxExempt: Boolean(mergedIntel.taxExempt),
          }
        : null;
      const estimates = (c.openRoles || []).map(r => {
        const enrichedRole = reviewSalaryAnchor != null && r.reportedSalary == null
          ? { ...r, reportedSalary: reviewSalaryAnchor }
          : r;
        const range = estimateSalaryRange(enrichedRole, companyContext);
        return { id: r.id, url: r.url, title: r.title, ...range, estimate: range.target };
      });
      const bestRange = estimates.length > 0
        ? estimates.reduce((a, b) => a.target > b.target ? a : b)
        : null;
      map[c.id] = { best: bestRange?.target ?? null, bestRange, roles: estimates };
    }
    return map;
  }, [entries, reviewsMap, companyIntel, userCompanyIntel]);

  const commuteMap = useMemo(() => {
    const map = {};
    for (const c of entries) {
      map[c.id] = computeCommuteInfo(c, homeCoords);
    }
    return map;
  }, [entries, homeCoords]);

  const matchMap = useMemo(() => {
    const map = {};
    for (const c of entries) {
      map[c.id] = evaluateCareerMove({
        company: c,
        salary: salaryMap[c.id],
        reviews: reviewsMap[c.id],
        profile,
        commute: commuteMap[c.id],
        companyIntel,
        userIntelOverlay: userCompanyIntel[c.normalizedKey] || null,
      });
    }
    return map;
  }, [entries, salaryMap, reviewsMap, profile, commuteMap, companyIntel, userCompanyIntel]);

  const trackCounts = useMemo(() => {
    const counts = { all: entries.length };
    for (const t of TRACKS) counts[t.id] = 0;
    for (const c of entries) {
      for (const t of c.tracks || [c.primaryTrack]) {
        if (counts[t] != null) counts[t]++;
      }
    }
    return counts;
  }, [entries]);

  const handleSaveProfile = useCallback((newProfile) => {
    setProfile(newProfile);
    try { localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(newProfile)); } catch {}
    const salaryFloor = Number(newProfile.salaryFloor);
    setSalaryMin(salaryFloor > 0 ? salaryFloor : null);
    setFilterLang(newProfile.germanLevel === "fluent" ? "all" : "accessible");
  }, []);

  const handleToggleSave = useCallback((companyId) => {
    setPipeline(prev => {
      const current = prev[companyId]?.status || "none";
      const nextStatus = current === "none" || current === "dismissed" ? "saved" : "none";
      const next = { ...prev };
      if (nextStatus === "none") delete next[companyId];
      else next[companyId] = { status: nextStatus, updatedAt: new Date().toISOString() };
      try { localStorage.setItem(PIPELINE_STORAGE_KEY, JSON.stringify(next)); } catch {}
      return next;
    });
  }, []);

  const handleUpdatePipeline = useCallback((companyId, status) => {
    setPipeline(prev => {
      const next = { ...prev };
      if (!status || status === "none") delete next[companyId];
      else next[companyId] = { status, updatedAt: new Date().toISOString() };
      try { localStorage.setItem(PIPELINE_STORAGE_KEY, JSON.stringify(next)); } catch {}
      return next;
    });
  }, []);

  const handleSaveUserReview = useCallback((companyName, overlay) => {
    const key = normalizeCompanyName(companyName);
    setUserReviews(prev => {
      const next = { ...prev };
      const hasContent = overlay.kununu != null || overlay.glassdoor != null || overlay.reportedSalary != null || overlay.notes;
      if (!hasContent) delete next[key];
      else next[key] = overlay;
      try { localStorage.setItem(REVIEWS_STORAGE_KEY, JSON.stringify(next)); } catch {}
      return next;
    });
  }, []);

  const handleSaveCompanyIntel = useCallback((companyName, intelOverlay) => {
    const key = normalizeCompanyName(companyName);
    setUserCompanyIntel(prev => {
      const next = { ...prev };
      if (!intelOverlay) delete next[key];
      else next[key] = intelOverlay;
      try { localStorage.setItem(COMPANY_INTEL_STORAGE_KEY, JSON.stringify(next)); } catch {}
      return next;
    });
  }, []);

  const handleInspect = useCallback((company, tab = "salary") => {
    setInspected({ id: company.id, tab });
  }, []);

  const filtered = useMemo(() => {
    return filterAndSort({
      companies: entries,
      salaryMap,
      search,
      trackFilter,
      filterLang,
      sortBy,
      salaryMin,
      salaryMax,
      recency,
      tierFilter,
      pipelineFilter,
      pipelineMap: pipeline,
      commuteMap,
      matchMap,
      reviewsMap,
    });
  }, [entries, salaryMap, search, trackFilter, filterLang, sortBy, salaryMin, salaryMax, recency, tierFilter, pipelineFilter, pipeline, commuteMap, matchMap, reviewsMap]);

  const displaySalaryMap = useMemo(() => {
    const map = {};
    for (const company of filtered) {
      const original = salaryMap[company.id]?.roles || [];
      const roles = company.openRoles.map(role => {
        const existing = original.find(item => (role.id && item.id === role.id) || item.url === role.url);
        if (existing) return existing;
        const range = estimateSalaryRange(role);
        return { id: role.id, url: role.url, title: role.title, ...range, estimate: range.target };
      });
      const bestRange = roles.length ? roles.reduce((a, b) => a.target > b.target ? a : b) : null;
      map[company.id] = {
        roles,
        best: bestRange?.target ?? null,
        bestRange,
      };
    }
    return map;
  }, [filtered, salaryMap]);

  const shortlistedCount = useMemo(
    () => Object.values(pipeline).filter(p => ["saved", "applied", "interview"].includes(p?.status)).length,
    [pipeline]
  );

  const health = useMemo(() => deriveFeedHealth(jobsMeta), [jobsMeta]);
  const mappedCompanies = useMemo(
    () => filtered.map(company => ({
      ...company,
      kununuRating: reviewsMap[company.id]?.kununu ?? company.kununuRating,
      feedStatus: health.status,
    })),
    [filtered, health.status, reviewsMap]
  );
  const matchingRoleCount = filtered.reduce((total, company) => total + company.openRoles.length, 0);
  const hasActiveFilters = Boolean(
    search ||
    trackFilter !== "all" ||
    filterLang !== "all" ||
    salaryMin != null ||
    salaryMax != null ||
    recency !== "all" ||
    tierFilter !== "all" ||
    pipelineFilter !== "all"
  );

  const resetFilters = () => {
    setSearch("");
    setTrackFilter("all");
    setFilterLang("all");
    setSalaryMin(null);
    setSalaryMax(null);
    setRecency("all");
    setTierFilter("all");
    setPipelineFilter("all");
  };

  const inspectedCompany = useMemo(
    () => (inspected ? (filtered.find(c => c.id === inspected.id) || entries.find(c => c.id === inspected.id) || null) : null),
    [inspected, filtered, entries]
  );

  const freshnessLabel = health.stale
    ? "Feed is stale"
    : health.partial
      ? "Feed partially refreshed"
      : health.warning
        ? "Feed verified · partial sources"
        : "Feed verified";

  if (loading) {
    return (
      <div className={styles.loadingScreen} role="status" aria-live="polite">
        <div className={styles.container}>
          <div className={styles.loadingText}>Loading Vienna Engineering Radar…</div>
          <div className={styles.skeletonList} aria-hidden="true">
            {[0, 1, 2, 3, 4, 5].map(i => (
              <div key={i} className={styles.skeletonRow} />
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (fetchError) {
    return (
      <div className={styles.errorScreen} data-testid="error-screen">
        <div className={styles.errorBox}>
          <h1 className={styles.errorTitle}>Failed to load job data</h1>
          <p className={styles.errorMessage}>{fetchError}</p>
          <button type="button" onClick={handleRetry} className={styles.primaryAction} data-testid="retry-btn">
            Retry
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className={styles.root}>
      <div className={styles.container}>
        <header className={styles.header}>
          <div className={styles.headerLeft}>
            <h1 className={styles.heading}>Vienna Engineering Radar</h1>
            <div className={styles.metaRow}>
              <span>
                {hasActiveFilters
                  ? `${filtered.length} companies · ${matchingRoleCount} roles`
                  : `${entries.length} companies · ${jobs.length} roles`}
              </span>
              <span className={styles.sep} aria-hidden="true">·</span>
              <span className={styles.freshnessInline} data-status={health.status} role="status" data-testid="feed-freshness">
                <span className={styles.statusDot} aria-hidden="true" />
                <span>{freshnessLabel} {health.ageLabel}</span>
                {lastLoadedAt && (
                  <span className={styles.checkedTime}>
                    · {new Date(lastLoadedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                  </span>
                )}
              </span>
              {dataWarnings.length > 0 && (
                <span className={styles.warningInline}>· {dataWarnings.join(", ")}</span>
              )}
            </div>
          </div>

          <div className={styles.headerActions}>
            <button type="button" onClick={runFetch} className={styles.headerButton} data-testid="refresh-btn">
              <RefreshIcon size={13} />
              <span>Refresh</span>
            </button>
            <button type="button" onClick={() => setSettingsOpen(true)} className={styles.headerButton} data-testid="settings-btn">
              <SlidersIcon size={13} />
              <span>Settings</span>
            </button>
          </div>
        </header>

        {/* Primary career-track navigation bar */}
        <nav className={styles.trackBar} aria-label="Career track filter">
          <div className={styles.trackTabs}>
            <button
              type="button"
              onClick={() => setTrackFilter("all")}
              aria-pressed={trackFilter === "all"}
              className={`${styles.trackTab} ${trackFilter === "all" ? styles.trackTabActive : ""}`}
              data-testid="track-all"
            >
              <span>All</span>
              <span className={styles.trackCount}>{trackCounts.all}</span>
            </button>

            {TRACKS.map(track => (
              <button
                key={track.id}
                type="button"
                onClick={() => setTrackFilter(curr => curr === track.id ? "all" : track.id)}
                aria-pressed={trackFilter === track.id}
                className={`${styles.trackTab} ${trackFilter === track.id ? styles.trackTabActive : ""}`}
                data-testid={`track-${track.id}`}
              >
                <span className={styles.trackDot} style={{ background: track.color }} aria-hidden="true" />
                <span>{track.label}</span>
                <span className={styles.trackCount}>{trackCounts[track.id] || 0}</span>
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setPipelineFilter(p => p === "shortlisted" ? "all" : "shortlisted")}
            aria-pressed={pipelineFilter === "shortlisted"}
            className={`${styles.shortlistTab} ${pipelineFilter === "shortlisted" ? styles.shortlistTabActive : ""}`}
            data-testid="chip-shortlisted"
          >
            <BookmarkIcon size={12} filled={pipelineFilter === "shortlisted"} />
            <span>Shortlisted</span>
            <span className={styles.trackCount}>{shortlistedCount}</span>
          </button>
        </nav>

        {/* Single-row dense filter toolbar */}
        <section className={styles.filterBar} aria-label="Search and filter vacancies">
          <div className={styles.searchWrap}>
            <SearchIcon size={14} className={styles.searchIcon} />
            <input
              ref={searchInputRef}
              placeholder="Search roles, company, tech..."
              value={search}
              onChange={e => setSearch(e.target.value)}
              className={`${styles.input} ${styles.searchInput}`}
              aria-label="Search vacancies"
              data-testid="search-input"
            />
            {search ? (
              <button type="button" onClick={() => setSearch("")} className={styles.clearSearchBtn} aria-label="Clear search">
                <CloseIcon size={12} />
              </button>
            ) : (
              <kbd className={styles.shortcutHint} aria-hidden="true">/</kbd>
            )}
          </div>

          <select value={filterLang} onChange={e => setFilterLang(e.target.value)} className={`${styles.input} ${styles.selectControl}`} data-testid="lang-select" aria-label="Language requirement filter">
            <option value="all">All Languages</option>
            <option value="accessible">No Fluent German</option>
            <option value="de-fluent">Fluent German</option>
            <option value="unknown">Lang Unknown</option>
          </select>

          <select value={sortBy} onChange={e => setSortBy(e.target.value)} className={`${styles.input} ${styles.selectControl}`} data-testid="sort-select" aria-label="Sort order">
            <option value="name">Sort: Name</option>
            <option value="match">Sort: Best Move</option>
            <option value="commute">Sort: Commute</option>
            <option value="newest">Sort: Newest</option>
            <option value="salary">Sort: Salary</option>
            <option value="rating">Sort: Rating</option>
          </select>

          <select value={tierFilter} onChange={e => setTierFilter(e.target.value)} className={`${styles.input} ${styles.selectControl}`} data-testid="tier-select" aria-label="Company value tier filter">
            <option value="all">All Tiers</option>
            <option value="hide-avoid">Hide Avoid & Agencies</option>
            <option value="top">Tier S & A Only</option>
          </select>

          <select value={recency} onChange={e => setRecency(e.target.value)} className={`${styles.input} ${styles.selectControl}`} data-testid="recency-select" aria-label="Listing recency filter">
            <option value="all">Any Age</option>
            <option value="1">24 Hours</option>
            <option value="3">3 Days</option>
            <option value="7">7 Days</option>
            <option value="14">14 Days</option>
            <option value="30">30 Days</option>
            <option value="unknown">Date Unknown</option>
          </select>

          <div className={styles.salaryRange}>
            <input
              type="number"
              placeholder="Min k"
              value={salaryMin ?? ""}
              onChange={e => setSalaryMin(e.target.value === "" ? null : parseInt(e.target.value, 10))}
              min="0"
              max="200"
              step="1"
              className={`${styles.input} ${styles.salaryInput}`}
              aria-label="Minimum salary in thousands EUR"
              data-testid="salary-min"
            />
            <input
              type="number"
              placeholder="Max k"
              value={salaryMax ?? ""}
              onChange={e => setSalaryMax(e.target.value === "" ? null : parseInt(e.target.value, 10))}
              min="0"
              max="200"
              step="1"
              className={`${styles.input} ${styles.salaryInput}`}
              aria-label="Maximum salary in thousands EUR"
              data-testid="salary-max"
            />
          </div>

          {hasActiveFilters && (
            <button type="button" onClick={resetFilters} className={styles.resetButton} data-testid="reset-filters">
              Reset
            </button>
          )}

          <div className={styles.viewToggle} role="group" aria-label="Dashboard view">
            <button type="button" onClick={() => setView("grid")} aria-pressed={view === "grid"} className={`${styles.viewButton} ${view === "grid" ? styles.viewActive : ''}`} data-testid="view-toggle-grid">
              <GridIcon size={13} />
              <span>List</span>
            </button>
            <button type="button" onClick={() => setView("map")} aria-pressed={view === "map"} className={`${styles.viewButton} ${view === "map" ? styles.viewActive : ''}`} data-testid="view-toggle-map">
              <MapIcon size={13} />
              <span>Map</span>
            </button>
            <button type="button" onClick={() => setView("analytics")} aria-pressed={view === "analytics"} className={`${styles.viewButton} ${view === "analytics" ? styles.viewActive : ''}`} data-testid="view-toggle-analytics">
              <ChartIcon size={13} />
              <span>Analytics</span>
            </button>
          </div>
        </section>

        <main>
          {view === "grid" && (
            <div className={styles.listShell} data-testid="card-grid">
              {filtered.length > 0 && (
                <div className={styles.listHeader} aria-hidden="true">
                  <span>Company & location</span>
                  <span>Track, language & stack</span>
                  <span className={styles.alignRight}>Salary (14×)</span>
                  <span className={styles.alignRight}>Fit & actions</span>
                </div>
              )}

              {filtered.map(c => {
                const companySalary = displaySalaryMap[c.id];
                return (
                  <CompanyCard
                    key={c.id}
                    company={c}
                    salary={companySalary}
                    feedHealth={health}
                    reviews={reviewsMap[c.id]}
                    match={matchMap[c.id]}
                    commute={commuteMap[c.id]}
                    pipelineStatus={pipeline[c.id]?.status || "none"}
                    onToggleSave={handleToggleSave}
                    onInspect={handleInspect}
                  />
                );
              })}

              {filtered.length === 0 && (
                <div className={styles.emptyState} data-testid="empty-state">
                  <p className={styles.emptyTitle}>No companies match your filters</p>
                  <p className={styles.emptySubtitle}>
                    Clear a filter or switch career tracks to inspect more Vienna engineering openings.
                  </p>
                  {hasActiveFilters && (
                    <button type="button" onClick={resetFilters} className={styles.primaryAction}>
                      Reset filters
                    </button>
                  )}
                </div>
              )}
            </div>
          )}

          {view === "map" && (
            <MapView
              companies={mappedCompanies}
              profile={profile}
              salaryMap={displaySalaryMap}
              matchMap={matchMap}
              commuteMap={commuteMap}
              onHomeMove={handleSaveProfile}
              onInspectCompany={handleInspect}
            />
          )}

          {view === "analytics" && (
            <AnalyticsView
              entries={entries}
              filteredEntries={filtered}
              hasActiveFilters={hasActiveFilters}
              jobs={jobs}
              salaryMap={salaryMap}
              firstSeenMap={listingDateMap}
              jobHistory={jobHistory}
              jobsMeta={jobsMeta}
              shortlistedCount={shortlistedCount}
            />
          )}
        </main>
      </div>

      <SettingsModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        profile={profile}
        defaultProfile={defaultProfileData}
        onSave={handleSaveProfile}
      />

      <CompanyDrawer
        company={inspectedCompany}
        initialTab={inspected?.tab || "salary"}
        salary={inspectedCompany ? (displaySalaryMap[inspectedCompany.id] || salaryMap[inspectedCompany.id]) : null}
        reviews={inspectedCompany ? reviewsMap[inspectedCompany.id] : null}
        match={inspectedCompany ? matchMap[inspectedCompany.id] : null}
        commute={inspectedCompany ? commuteMap[inspectedCompany.id] : null}
        salaryFit={inspectedCompany ? evaluateSalaryFit((displaySalaryMap[inspectedCompany.id] || salaryMap[inspectedCompany.id])?.bestRange, profile) : null}
        profile={profile}
        pipelineEntry={inspectedCompany ? pipeline[inspectedCompany.id] : null}
        userReviewOverlay={inspectedCompany ? userReviews[inspectedCompany.normalizedKey] : null}
        userIntelOverlay={inspectedCompany ? userCompanyIntel[inspectedCompany.normalizedKey] : null}
        onClose={() => setInspected(null)}
        onUpdatePipeline={handleUpdatePipeline}
        onSaveUserReview={handleSaveUserReview}
        onSaveCompanyIntel={handleSaveCompanyIntel}
      />
    </div>
  );
}
