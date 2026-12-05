import { listingDate, matchesRecency } from "./listingRecency";
import { resolveCompanyTracks, resolveRoleTrack } from "./roleTrack";

function roleSalary(salaryMap, companyId, role, index) {
  const salary = salaryMap?.[companyId];
  const match = salary?.roles?.find(item =>
    (role.id && item.id === role.id) || (role.url && item.url === role.url)
  );
  return match ?? salary?.roles?.[index] ?? (salary?.best != null ? { estimate: salary.best, target: salary.best } : null);
}

function roleEstimate(salaryMap, companyId, role, index) {
  const salary = roleSalary(salaryMap, companyId, role, index);
  return salary?.target ?? salary?.estimate ?? null;
}

function languageSummary(roles, fallback) {
  if (!roles?.length) return fallback || "unknown";
  const counts = {};
  for (const role of roles) {
    const language = role.langReq || "unknown";
    counts[language] = (counts[language] || 0) + 1;
  }
  const order = ["de-fluent", "de-basic", "en", "unknown"];
  return order.reduce((best, language) => {
    if ((counts[language] || 0) > (counts[best] || 0)) return language;
    return best;
  }, "unknown");
}

function roleMatches({ role, companyMatchesSearch, query, language, estimate, salaryMin, salaryMax, recency, techFilter, trackFilter, now }) {
  if (trackFilter && trackFilter !== "all" && resolveRoleTrack(role) !== trackFilter) {
    return false;
  }
  if (query && !companyMatchesSearch) {
    const text = [
      role.title,
      role.company,
      role.source,
      role.city,
      role.address,
      ...(role.techStack || []),
    ].filter(Boolean).join(" ").toLowerCase();
    if (!text.includes(query)) return false;
  }

  if (techFilter) {
    const lowerTech = techFilter.toLowerCase();
    const roleStack = (role.techStack || []).map(t => String(t).toLowerCase());
    if (!roleStack.includes(lowerTech) && !String(role.title || "").toLowerCase().includes(lowerTech)) {
      return false;
    }
  }

  const roleLanguage = role.langReq || "unknown";
  if (language === "de-fluent" && roleLanguage !== "de-fluent") return false;
  if (language === "accessible" && !["en", "de-basic"].includes(roleLanguage)) return false;
  if (language === "unknown" && roleLanguage !== "unknown") return false;
  if (salaryMin != null && (estimate == null || estimate < salaryMin)) return false;
  if (salaryMax != null && (estimate == null || estimate > salaryMax)) return false;
  if (!matchesRecency(role, recency, now)) return false;
  return true;
}

export function filterAndSort({
  companies,
  salaryMap,
  search,
  filterLang,
  sortBy,
  salaryMin,
  salaryMax,
  recency = "all",
  trackFilter = "all",
  tierFilter = "all",
  techFilter = null,
  maxCommuteKm = null,
  pipelineFilter = "all",
  pipelineMap = null,
  commuteMap = null,
  matchMap = null,
  reviewsMap = null,
  now = new Date(),
}) {
  const query = String(search || "").trim().toLowerCase();
  salaryMap ||= {};
  const filtered = [];

  for (const company of companies) {
    const status = pipelineMap?.[company.id]?.status || "none";
    if (pipelineFilter === "shortlisted" && !["saved", "applied", "interview"].includes(status)) continue;
    if (pipelineFilter === "saved" && status !== "saved") continue;
    if (pipelineFilter === "applied" && status !== "applied") continue;
    if (pipelineFilter === "interview" && status !== "interview") continue;
    if (pipelineFilter === "active" && status === "dismissed") continue;

    if (tierFilter && tierFilter !== "all") {
      const tier = matchMap?.[company.id]?.companyValue?.tier;
      const rel = matchMap?.[company.id]?.companyValue?.relationship;
      if (tierFilter === "top" && tier !== "S" && tier !== "A") continue;
      if (tierFilter === "hide-avoid" && (tier === "Avoid" || rel === "current" || rel === "alumni")) continue;
    }

    if (maxCommuteKm != null) {
      const commute = commuteMap?.[company.id];
      const isRemote = company.remoteOnly || commute?.tier === "remote";
      if (!isRemote && (commute?.distanceKm == null || commute.distanceKm > maxCommuteKm)) {
        continue;
      }
    }

    const companyText = [company.name, company.district, ...(company.techStack || [])].filter(Boolean).join(" ").toLowerCase();
    const companyMatchesSearch = !query || companyText.includes(query);
    const companyMatchesTech = !techFilter || (company.techStack || []).some(t => String(t).toLowerCase() === techFilter.toLowerCase());
    const roles = Array.isArray(company.openRoles) ? company.openRoles : null;

    if (roles) {
      const matchingRoles = roles.filter((role, index) => roleMatches({
        role,
        companyMatchesSearch,
        query,
        language: filterLang,
        estimate: roleEstimate(salaryMap, company.id, role, index),
        salaryMin,
        salaryMax,
        recency,
        techFilter: companyMatchesTech ? null : techFilter,
        trackFilter,
        now,
      }));
      if (matchingRoles.length === 0) continue;

      const estimates = matchingRoles
        .map(role => roleEstimate(salaryMap, company.id, role, roles.indexOf(role)))
        .filter(value => value != null);
      const dates = matchingRoles.map(role => listingDate(role).timestamp).filter(Boolean).sort();
      const tracks = resolveCompanyTracks(matchingRoles);
      filtered.push({
        ...company,
        openRoles: matchingRoles,
        primaryTrack: tracks.primary,
        tracks: tracks.all,
        matchingRoleCount: matchingRoles.length,
        totalRoleCount: roles.length,
        matchingSalaryBest: estimates.length ? Math.max(...estimates) : null,
        firstSeen: dates.at(-1) || company.firstSeen || null,
        langReq: languageSummary(matchingRoles, company.langReq),
      });
      continue;
    }

    if (trackFilter && trackFilter !== "all") {
      const companyTrack = company.primaryTrack || resolveRoleTrack({ title: company.name });
      if (companyTrack !== trackFilter) continue;
    }

    if (query && !companyMatchesSearch) continue;
    if (techFilter && !companyMatchesTech) continue;
    if (filterLang === "de-fluent" && company.langReq !== "de-fluent") continue;
    if (filterLang === "accessible" && !["en", "de-basic"].includes(company.langReq)) continue;
    if (filterLang === "unknown" && company.langReq !== "unknown") continue;
    const estimate = salaryMap[company.id]?.best;
    if (salaryMin != null && (estimate == null || estimate < salaryMin)) continue;
    if (salaryMax != null && (estimate == null || estimate > salaryMax)) continue;
    if (recency !== "all") continue;
    filtered.push(company);
  }

  return filtered.sort((a, b) => {
    if (sortBy === "name") return a.name.localeCompare(b.name);
    if (sortBy === "newest") return String(b.firstSeen || "").localeCompare(String(a.firstSeen || ""));
    if (sortBy === "salary") {
      const salary = company => company.matchingSalaryBest ?? salaryMap[company.id]?.best ?? -1;
      return salary(b) - salary(a);
    }
    if (sortBy === "rating") {
      const rating = company => reviewsMap?.[company.id]?.composite ?? company.kununuRating ?? -1;
      return rating(b) - rating(a);
    }
    if (sortBy === "match") {
      const prioA = matchMap?.[a.id]?.sortPriority ?? matchMap?.[a.id]?.score ?? -1;
      const prioB = matchMap?.[b.id]?.sortPriority ?? matchMap?.[b.id]?.score ?? -1;
      if (prioB !== prioA) return prioB - prioA;
      return a.name.localeCompare(b.name);
    }
    if (sortBy === "commute") {
      const dist = company => {
        const c = commuteMap?.[company.id];
        if (company.remoteOnly || c?.tier === "remote") return 0;
        return c?.distanceKm ?? 9999;
      };
      const diff = dist(a) - dist(b);
      return diff !== 0 ? diff : a.name.localeCompare(b.name);
    }
    return 0;
  });
}
