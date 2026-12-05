import { useMemo, useState } from "react";
import {
  activeListingsOverTime,
  listingsOverTime,
  topEmployers,
  langReqBreakdown,
  salaryTierBreakdown,
  topTechStack,
  districtBreakdown,
  weeklyNewListings,
  sourceBreakdown,
  trackBreakdown,
  marketPulse,
} from "../utils/analytics";
import LineChart from "./charts/LineChart";
import BarChart from "./charts/BarChart";
import styles from "./AnalyticsView.module.css";

function median(values) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? Math.round((sorted[mid - 1] + sorted[mid]) / 2) : sorted[mid];
}

export default function AnalyticsView({
  entries,
  filteredEntries,
  hasActiveFilters = false,
  jobs,
  salaryMap,
  firstSeenMap,
  jobHistory,
  jobsMeta,
  shortlistedCount = 0,
}) {
  const [scope, setScope] = useState("all");
  const useFiltered = hasActiveFilters && scope === "filtered" && Array.isArray(filteredEntries);

  const activeEntries = useFiltered ? filteredEntries : entries;
  const activeJobs = useMemo(
    () => (useFiltered ? activeEntries.flatMap(e => e.openRoles || []) : jobs),
    [useFiltered, activeEntries, jobs]
  );

  const activeSeries = useMemo(
    () => activeListingsOverTime({
      history: jobHistory,
      jobs: activeJobs,
      firstSeenMap,
      currentSnapshotDate: jobsMeta?.lastVerified || jobsMeta?.lastUpdated,
    }),
    [jobHistory, activeJobs, firstSeenMap, jobsMeta]
  );
  const timeSeries = useMemo(() => listingsOverTime(firstSeenMap), [firstSeenMap]);
  const employers = useMemo(() => topEmployers(activeEntries, 10), [activeEntries]);
  const langs = useMemo(() => langReqBreakdown(activeEntries), [activeEntries]);
  const salary = useMemo(() => salaryTierBreakdown(activeEntries, salaryMap), [activeEntries, salaryMap]);
  const tech = useMemo(() => topTechStack(activeEntries, 10), [activeEntries]);
  const districts = useMemo(() => districtBreakdown(activeEntries), [activeEntries]);
  const weeklyNew = useMemo(() => weeklyNewListings(firstSeenMap), [firstSeenMap]);
  const sources = useMemo(() => sourceBreakdown(activeJobs), [activeJobs]);
  const tracks = useMemo(() => trackBreakdown(activeJobs), [activeJobs]);
  const pulse = useMemo(() => marketPulse(jobHistory), [jobHistory]);

  const activePoints = activeSeries.points.map(p => ({ x: p.date, y: p.active }));
  const cumulativePoints = timeSeries.points.map(p => ({ x: p.date, y: p.total }));

  const totalRoles = activeJobs?.length || 0;
  const trackedDays = timeSeries.points.length;
  const newToday = timeSeries.points.length > 0 ? timeSeries.points[timeSeries.points.length - 1].new : 0;

  const medianSalary = useMemo(() => {
    const vals = activeEntries
      .map(e => salaryMap?.[e.id]?.best)
      .filter(v => v != null && Number.isFinite(v));
    return median(vals);
  }, [activeEntries, salaryMap]);

  return (
    <div className={styles.container} data-testid="analytics-view">
      {hasActiveFilters && Array.isArray(filteredEntries) && (
        <div className={styles.scopeBar}>
          <span className={styles.scopeNote}>
            Scope: <strong>{useFiltered ? `filtered (${activeEntries.length} companies)` : `full market (${entries.length} companies)`}</strong>
          </span>
          <div className={styles.scopeToggle} role="group" aria-label="Analytics data scope">
            <button
              type="button"
              onClick={() => setScope("all")}
              aria-pressed={!useFiltered}
              className={`${styles.scopeBtn} ${!useFiltered ? styles.scopeBtnActive : ""}`}
            >
              Full market
            </button>
            <button
              type="button"
              onClick={() => setScope("filtered")}
              aria-pressed={useFiltered}
              className={`${styles.scopeBtn} ${useFiltered ? styles.scopeBtnActive : ""}`}
            >
              Filtered ({filteredEntries.length})
            </button>
          </div>
        </div>
      )}

      <div className={styles.summary}>
        <Stat label="Companies" value={activeEntries.length} delta={!useFiltered ? pulse.companiesDelta : null} />
        <Stat label="Open roles" value={totalRoles} delta={!useFiltered ? pulse.jobsDelta : null} />
        <Stat label="Median target" value={medianSalary != null ? `€${medianSalary}k` : "—"} accent />
        <Stat label="Dated listings" value={timeSeries.totalUnique} />
        <Stat label="Tracked days" value={trackedDays} muted />
        <Stat label="Posted/found today" value={newToday} />
        {shortlistedCount > 0 && <Stat label="Shortlisted" value={shortlistedCount} accent />}
      </div>

      <Section title="Active job openings over time" subtitle="Daily live listing count after 404 and expired postings are pruned">
        <LineChart points={activePoints} ariaLabel="Active job openings over time" showArea={false} color="#10b981" />
      </Section>

      <Section title="Listings by known opening date" subtitle="Board publication dates with tracker discovery-date fallback">
        <LineChart points={cumulativePoints} ariaLabel="Cumulative unique listings over time" />
      </Section>

      <div className={styles.grid2}>
        <Section title="Listings by career track" subtitle="SDET, AI / LLM, Python & SWE, and Platform / SRE">
          <BarChart data={tracks} ariaLabel="Listings by career track" color="#818cf8" />
        </Section>

        <Section title="Weekly posted/found listings" subtitle="Grouped Monday to Sunday">
          <BarChart data={weeklyNew} ariaLabel="Weekly new listings" />
        </Section>
      </div>

      <div className={styles.grid2}>
        <Section title="Top 10 employers" subtitle="By number of open roles in their group">
          <BarChart data={employers} ariaLabel="Top employers by open roles" />
        </Section>

        <Section title="Top 10 tech tags" subtitle="Across all currently-listed roles">
          <BarChart data={tech} ariaLabel="Most common tech stack" color="#10b981" />
        </Section>
      </div>

      <div className={styles.grid2}>
        <Section title="Language requirement" subtitle="Companies by required German level">
          <BarChart data={langs} ariaLabel="Language requirement distribution" color="#f59e0b" />
        </Section>

        <Section title="Salary tier distribution" subtitle="Buckets match the map palette">
          <BarChart data={salary} ariaLabel="Salary tier distribution" color="#fb923c" />
        </Section>
      </div>

      <div className={styles.grid2}>
        <Section title="Companies by office location" subtitle="Grouped by resolved Vienna district">
          <BarChart data={districts} ariaLabel="Companies by office location" color="#06b6d4" />
        </Section>

        <Section title="Listings by source" subtitle="Distribution across job boards">
          <BarChart data={sources} ariaLabel="Listings by source" color="#3b82f6" />
        </Section>
      </div>
    </div>
  );
}

function Stat({ label, value, muted, accent, delta }) {
  const hasDelta = delta !== undefined && delta !== null;
  const isPositive = delta > 0;
  const isNegative = delta < 0;

  let deltaClass = "";
  let deltaText = "";
  if (hasDelta) {
    if (isPositive) {
      deltaClass = styles.deltaPositive;
      deltaText = `+${delta}`;
    } else if (isNegative) {
      deltaClass = styles.deltaNegative;
      deltaText = `${delta}`;
    } else {
      deltaClass = styles.deltaNeutral;
      deltaText = `0`;
    }
  }

  return (
    <div className={styles.stat}>
      <div className={styles.statLabel}>
        <span>{label}</span>
        {hasDelta && <span className={`${styles.deltaBadge} ${deltaClass}`}>{deltaText}</span>}
      </div>
      <div className={`${styles.statValue} ${muted ? styles.statValueMuted : ""} ${accent ? styles.statValueAccent : ""}`}>
        {value}
      </div>
    </div>
  );
}

function Section({ title, subtitle, children }) {
  return (
    <div className={styles.section}>
      <div className={styles.sectionHeader}>
        <h3 className={styles.title}>{title}</h3>
        {subtitle && <span className={styles.subtitle}>{subtitle}</span>}
      </div>
      {children}
    </div>
  );
}
