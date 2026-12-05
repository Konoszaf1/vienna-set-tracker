import { memo } from "react";
import StarRating from "./StarRating";
import { BookmarkIcon } from "./Icons";
import { formatListingAge, listingDate } from "../utils/listingRecency";
import { TRACK_BY_ID, resolveCompanyTracks } from "../utils/roleTrack";
import styles from './CompanyCard.module.css';

const STATUS_LABEL = {
  saved: "Shortlisted",
  applied: "Applied",
  interview: "Interview",
  dismissed: "Dismissed",
};

const CompanyCard = memo(function CompanyCard({
  company,
  salary,
  feedHealth,
  reviews,
  match,
  commute,
  pipelineStatus = "none",
  onToggleSave,
  onInspect,
}) {
  const primaryJobUrl = company.openRoles?.[0]?.url || company.jobUrl;
  const roles = company.openRoles || [];
  const verificationStatuses = roles.map(role => role.verificationStatus).filter(Boolean);
  const allAlive = verificationStatuses.length > 0 && verificationStatuses.every(status => status === "alive");
  const hasProbation = verificationStatuses.some(status => status === "probation");
  const listingLabel = feedHealth?.stale
    ? "Stale — verify before applying"
    : hasProbation
      ? "Verification pending"
      : allAlive
        ? "Verified listing"
        : "Recently discovered";

  const newestRole = roles.reduce((newest, role) => {
    if (!newest) return role;
    return String(listingDate(role).timestamp || "") > String(listingDate(newest).timestamp || "") ? role : newest;
  }, null);

  const bestRange = salary?.bestRange;
  const kununuScore = reviews?.kununu ?? company.kununuRating ?? null;
  const glassdoorScore = reviews?.glassdoor ?? null;
  const isSaved = pipelineStatus && pipelineStatus !== "none" && pipelineStatus !== "dismissed";

  const trackInfo = TRACK_BY_ID[company.primaryTrack || resolveCompanyTracks(roles).primary] || TRACK_BY_ID.sdet;
  const langLabel = company.langReq === "de-fluent"
    ? "Fluent German Required"
    : company.langReq === "unknown"
      ? "Language not stated"
      : company.langReq === "en"
        ? "English Only"
        : "No Fluent German Needed";

  const salaryTier = !bestRange
    ? "none"
    : bestRange.target >= 70
      ? "high"
      : bestRange.target >= 60
        ? "midhi"
        : bestRange.target >= 55
          ? "mid"
          : "low";

  const companyTier = match?.companyValue?.tier || null;
  const relationship = match?.companyValue?.relationship || "none";
  const isMutedRow = pipelineStatus === "dismissed" || companyTier === "Avoid";

  return (
    <article
      className={`${styles.row} ${isMutedRow ? styles.rowDismissed : ""}`}
      data-testid="company-card"
    >
      <div className={styles.mainGrid}>
        {/* Col 1: Company identity, verdict, location, commute, reviews */}
        <div className={styles.identityCol}>
          <div className={styles.nameLine}>
            <span
              className={styles.trackDot}
              style={{ background: trackInfo.color }}
              title={trackInfo.label}
              aria-hidden="true"
            />
            <h3 className={styles.name}>{company.name}</h3>
            {relationship !== "none" && (
              <span className={styles.relTag}>
                {relationship === "current" ? "Current" : "Alumni"}
              </span>
            )}
            {STATUS_LABEL[pipelineStatus] && (
              <span className={styles.pipelineTag} data-status={pipelineStatus}>
                {STATUS_LABEL[pipelineStatus]}
              </span>
            )}
          </div>

          <div className={styles.metaLine}>
            <span>{company.district}</span>
            {commute?.shortLabel && (
              <>
                <span className={styles.sep} aria-hidden="true">·</span>
                <span className={styles.commuteText} data-tier={commute.tier}>{commute.shortLabel}</span>
              </>
            )}
            {newestRole && listingDate(newestRole).timestamp && (
              <>
                <span className={styles.sep} aria-hidden="true">·</span>
                <span>{formatListingAge(newestRole)}</span>
              </>
            )}
          </div>

          {match?.verdict && (
            <div className={styles.verdictLine} data-tier={companyTier || "B"}>
              {match.verdict}
            </div>
          )}

          {(kununuScore != null || glassdoorScore != null) && (
            <div className={styles.ratingLine}>
              {kununuScore != null && (
                <span className={styles.ratingItem}>
                  <span className={styles.ratingSource}>Kununu</span>
                  <StarRating rating={kununuScore} size={11} />
                </span>
              )}
              {glassdoorScore != null && (
                <span className={styles.ratingItem}>
                  <span className={styles.ratingSource}>Glassdoor</span>
                  <StarRating rating={glassdoorScore} size={11} />
                </span>
              )}
            </div>
          )}
        </div>

        {/* Col 2: Track, language, verification, tech stack */}
        <div className={styles.stackCol}>
          <div className={styles.signalLine}>
            <span className={styles.trackLabel} style={{ color: trackInfo.color }}>
              {trackInfo.shortLabel}
            </span>
            <span className={styles.sep} aria-hidden="true">·</span>
            <span className={styles.langText} data-lang={company.langReq}>
              {langLabel}
            </span>
            <span className={styles.sep} aria-hidden="true">·</span>
            <span className={styles.verifyText} data-stale={feedHealth?.stale ? "true" : "false"}>
              {listingLabel}
            </span>
          </div>

          {company.techStack.length > 0 && (
            <div className={styles.techLine}>
              {company.techStack.slice(0, 5).map((t, i) => (
                <span key={i} className={styles.techItem}>{t}</span>
              ))}
              {company.techStack.length > 5 && (
                <span className={styles.techOverflow}>+{company.techStack.length - 5}</span>
              )}
            </div>
          )}
        </div>

        {/* Col 3: Salary & 14x Austrian net */}
        <div className={styles.salaryCol}>
          {bestRange ? (
            <>
              {bestRange.evidence === "advertised-minimum" && bestRange.statedFloor != null ? (
                <div
                  className={styles.salaryPair}
                  title={`${bestRange.label}; ${(bestRange.reasons || []).join(", ")}`}
                >
                  <span className={styles.salaryFloor}>Floor €{bestRange.statedFloor}k</span>
                  <span className={styles.sep} aria-hidden="true">·</span>
                  <span className={styles.salaryAmount} data-tier={salaryTier}>
                    Est. €{bestRange.min}–{bestRange.max}k
                  </span>
                </div>
              ) : (
                <span
                  title={`${bestRange.label}; ${(bestRange.reasons || []).join(", ")}`}
                  className={styles.salaryAmount}
                  data-tier={salaryTier}
                >
                  {bestRange.evidence === "advertised-range" ? "" : "Est. "}€{bestRange.min}–{bestRange.max}k
                </span>
              )}
              <span className={styles.salarySub}>
                {bestRange.taxExempt
                  ? "UN tax-exempt · no AT tax"
                  : bestRange.netEstimate
                    ? `~€${(bestRange.netEstimate.regularMonthNet / 1000).toFixed(1)}k net ×14`
                    : `${bestRange.confidence} confidence`}
              </span>
              <span className={styles.salaryLabel}>
                {bestRange.evidence === "advertised-minimum" ? "Legal floor stated" : bestRange.label}
              </span>
            </>
          ) : (
            <span className={styles.muted}>—</span>
          )}
        </div>

        {/* Col 4: Two-axis Tier + Move Score & quiet actions */}
        <div className={styles.actionCol}>
          {match && (
            <button
              type="button"
              className={styles.evalBtn}
              data-tier={companyTier || "B"}
              onClick={() => onInspect?.(company, "match")}
              title={`Tier ${companyTier || "B"} (${match.companyValue?.archetypeLabel || "Org"}) · Move Score ${match.score}/100 — inspect evaluation`}
              aria-label={`Company tier ${companyTier || "B"}, move score ${match.score} out of 100`}
            >
              {companyTier && (
                <span className={styles.tierMark} data-tier={companyTier}>
                  {companyTier === "Avoid" ? "×" : companyTier}
                </span>
              )}
              <span className={styles.moveNum}>{match.score}</span>
            </button>
          )}

          {onInspect && (
            <button
              type="button"
              onClick={() => onInspect(company, "salary")}
              className={styles.textBtn}
              data-testid="inspect-company-btn"
            >
              Details
            </button>
          )}

          {primaryJobUrl && (
            <a
              href={primaryJobUrl}
              target="_blank"
              rel="noopener noreferrer"
              className={styles.viewJobLink}
            >
              View listing ↗
            </a>
          )}

          {onToggleSave && (
            <button
              type="button"
              onClick={() => onToggleSave(company.id)}
              className={`${styles.saveBtn} ${isSaved ? styles.saveBtnActive : ""}`}
              aria-pressed={isSaved}
              aria-label={isSaved ? `Remove ${company.name} from shortlist` : `Shortlist ${company.name}`}
              title={isSaved ? "Shortlisted" : "Shortlist"}
              data-testid="shortlist-btn"
            >
              <BookmarkIcon size={14} filled={isSaved} />
            </button>
          )}
        </div>
      </div>

      {/* Compact hairline-guided open role sub-rows */}
      {roles.length > 0 && (
        <div className={styles.rolesList}>
          {roles.map((role, i) => (
            <a
              key={i}
              href={role.url}
              target="_blank"
              rel="noopener noreferrer"
              className={styles.roleRow}
            >
              <span className={styles.roleTitle}>{role.title}</span>
              <span className={styles.roleRight}>
                {role.source && <span className={styles.roleSource}>{role.source}</span>}
                <span className={styles.roleDate}>{formatListingAge(role)}</span>
                {salary?.roles?.[i] && (
                  <span
                    className={styles.roleEstimate}
                    title={`${salary.roles[i].label}; target €${salary.roles[i].target}k`}
                  >
                    {salary.roles[i].evidence === "advertised-minimum" && salary.roles[i].statedFloor != null
                      ? `Floor €${salary.roles[i].statedFloor}k · Est. €${salary.roles[i].min}–${salary.roles[i].max}k`
                      : `${salary.roles[i].evidence === "advertised-range" ? "" : "Est. "}€${salary.roles[i].min}–${salary.roles[i].max}k`}
                  </span>
                )}
              </span>
            </a>
          ))}
        </div>
      )}
    </article>
  );
});

export default CompanyCard;
