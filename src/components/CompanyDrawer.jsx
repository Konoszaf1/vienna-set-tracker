import { useEffect, useId, useRef, useState } from "react";
import { PIPELINE_STATUSES } from "../constants";
import { ARCHETYPE_LIST } from "../utils/careerValueModel";
import StarRating from "./StarRating";
import Badge from "./Badge";
import { CloseIcon, ExternalLinkIcon, PinIcon, companyMonogram, companyTone } from "./Icons";
import { formatListingAge } from "../utils/listingRecency";
import styles from "./CompanyDrawer.module.css";

const SCALE_MIN = 30;
const SCALE_MAX = 120;

function pct(val) {
  return Math.max(0, Math.min(100, ((val - SCALE_MIN) / (SCALE_MAX - SCALE_MIN)) * 100));
}

function fmtEur(amount) {
  if (amount == null || !Number.isFinite(amount)) return "—";
  return `€${Math.round(amount).toLocaleString("en-US")}`;
}

export default function CompanyDrawer(props) {
  if (!props.company) return null;
  return (
    <CompanyDrawerPanel
      key={`${props.company.id}-${props.initialTab || "salary"}`}
      {...props}
    />
  );
}

function CompanyDrawerPanel({
  company,
  initialTab = "salary",
  salary,
  reviews,
  match,
  commute,
  salaryFit,
  profile,
  pipelineEntry,
  userReviewOverlay,
  userIntelOverlay,
  onClose,
  onUpdatePipeline,
  onSaveUserReview,
  onSaveCompanyIntel,
}) {
  const [tab, setTab] = useState(initialTab || "salary");
  const [kununuInput, setKununuInput] = useState(
    userReviewOverlay?.kununu != null ? String(userReviewOverlay.kununu) : ""
  );
  const [glassdoorInput, setGlassdoorInput] = useState(
    userReviewOverlay?.glassdoor != null ? String(userReviewOverlay.glassdoor) : ""
  );
  const [reportedSalaryInput, setReportedSalaryInput] = useState(
    userReviewOverlay?.reportedSalary != null ? String(userReviewOverlay.reportedSalary) : ""
  );
  const [notesInput, setNotesInput] = useState(userReviewOverlay?.notes || "");
  const [savedNotice, setSavedNotice] = useState(false);

  const cvIntel = match?.companyValue;
  const [editingIntel, setEditingIntel] = useState(false);
  const [intelArchetype, setIntelArchetype] = useState(userIntelOverlay?.archetype || cvIntel?.archetype || "product-tech");
  const [intelEng, setIntelEng] = useState(String(userIntelOverlay?.engineeringBar ?? cvIntel?.dimensions?.engineeringBar ?? 3.5));
  const [intelBrand, setIntelBrand] = useState(String(userIntelOverlay?.brandSignal ?? cvIntel?.dimensions?.brandSignal ?? 3.5));
  const [intelMobility, setIntelMobility] = useState(String(userIntelOverlay?.mobilityIntoSweAi ?? cvIntel?.dimensions?.mobilityIntoSweAi ?? 3.5));
  const [intelComp, setIntelComp] = useState(String(userIntelOverlay?.compTier ?? cvIntel?.dimensions?.compTier ?? 3.5));
  const [intelRelationship, setIntelRelationship] = useState(userIntelOverlay?.relationship || cvIntel?.relationship || "none");
  const [intelSummary, setIntelSummary] = useState(userIntelOverlay?.summary || cvIntel?.summary || "");
  const [intelSaved, setIntelSaved] = useState(false);

  const panelRef = useRef(null);
  const prevFocusRef = useRef(null);
  const titleId = useId();

  useEffect(() => {
    prevFocusRef.current = document.activeElement;
    panelRef.current?.focus();

    const handleKeyDown = (e) => {
      if (e.key === "Escape") {
        onClose();
        return;
      }
      if (e.key === "Tab" && panelRef.current) {
        const focusable = panelRef.current.querySelectorAll(
          'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
        );
        if (focusable.length === 0) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      prevFocusRef.current?.focus?.();
    };
  }, [onClose]);

  const bestRange = salary?.bestRange;
  const net = bestRange?.netEstimate;
  const tone = companyTone(company.name);
  const currentStatus = pipelineEntry?.status || "none";
  const userTarget = Number(profile?.salaryTarget) || 70;

  const handleSaveOverlay = (e) => {
    e.preventDefault();
    const parseScore = (val) => {
      if (val === "") return null;
      const n = parseFloat(val);
      return Number.isFinite(n) && n >= 1 && n <= 5 ? Math.round(n * 10) / 10 : null;
    };
    const parseSalary = (val) => {
      if (val === "") return null;
      const n = parseInt(val, 10);
      return Number.isFinite(n) && n >= 20 && n <= 250 ? n : null;
    };

    onSaveUserReview?.(company.name, {
      kununu: parseScore(kununuInput),
      glassdoor: parseScore(glassdoorInput),
      reportedSalary: parseSalary(reportedSalaryInput),
      notes: notesInput.trim(),
    });
    setSavedNotice(true);
  };

  const handleSaveIntel = (e) => {
    e.preventDefault();
    const clampDim = (v) => {
      const n = parseFloat(v);
      return Number.isFinite(n) ? Math.max(1, Math.min(5, Math.round(n * 2) / 2)) : 3.5;
    };
    onSaveCompanyIntel?.(company.name, {
      archetype: intelArchetype,
      engineeringBar: clampDim(intelEng),
      brandSignal: clampDim(intelBrand),
      mobilityIntoSweAi: clampDim(intelMobility),
      compTier: clampDim(intelComp),
      relationship: intelRelationship,
      summary: intelSummary.trim(),
    });
    setIntelSaved(true);
    setEditingIntel(false);
  };

  const handleResetIntel = () => {
    onSaveCompanyIntel?.(company.name, null);
    setIntelSaved(false);
    setEditingIntel(false);
  };

  return (
    <div className={styles.overlay} onClick={onClose} data-testid="company-drawer-overlay">
      <div
        ref={panelRef}
        className={styles.panel}
        onClick={e => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        data-testid="company-drawer"
      >
        <div className={styles.header}>
          <div className={styles.headerLeft}>
            <div
              className={styles.monogram}
              style={{ background: tone.bg, borderColor: tone.border, color: tone.fg }}
              aria-hidden="true"
            >
              {companyMonogram(company.name)}
            </div>
            <div>
              <h2 id={titleId} className={styles.title}>{company.name}</h2>
              <div className={styles.subtitle}>
                <PinIcon size={12} />
                <span>{company.address || company.district}</span>
                {commute?.shortLabel && <span className={styles.dotSep}>·</span>}
                {commute?.shortLabel && <span>{commute.shortLabel}</span>}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className={styles.closeBtn}
            aria-label="Close company breakdown"
          >
            <CloseIcon size={18} />
          </button>
        </div>

        <div className={styles.tabs} role="tablist" aria-label="Company analysis sections">
          {[
            { id: "salary", label: "Salary & AT Net" },
            { id: "reviews", label: "Reviews & Research" },
            { id: "match", label: `Match (${match?.score ?? "—"}) & Pipeline` },
          ].map(t => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={tab === t.id}
              className={`${styles.tabBtn} ${tab === t.id ? styles.tabActive : ""}`}
              onClick={() => setTab(t.id)}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className={styles.body}>
          {tab === "salary" && (
            <div className={styles.stack}>
              {bestRange ? (
                <>
                  <div className={styles.heroCard}>
                    <div className={styles.heroTop}>
                      <div>
                        <div className={styles.kickerLabel}>
                          {bestRange.evidence === "advertised-minimum" && bestRange.statedFloor != null
                            ? `Stated floor €${bestRange.statedFloor}k · Calibrated Vienna estimate`
                            : bestRange.label}
                        </div>
                        <div className={styles.heroValue}>
                          {bestRange.evidence === "advertised-range" ? "" : "Est. "}€{bestRange.min}–{bestRange.max}k
                          <span className={styles.heroTarget}>target €{bestRange.target}k</span>
                        </div>
                      </div>
                      {salaryFit && (
                        <Badge
                          color={salaryFit.status === "below-floor" ? "#fca5a5" : "#34d399"}
                          bg={salaryFit.status === "below-floor" ? "rgba(239,68,68,0.14)" : "rgba(16,185,129,0.14)"}
                        >
                          {salaryFit.label}
                        </Badge>
                      )}
                    </div>

                    <div className={styles.scaleWrap}>
                      <div className={styles.scaleTrack}>
                        <div
                          className={styles.scaleSpan}
                          style={{
                            left: `${pct(bestRange.min)}%`,
                            width: `${Math.max(5, pct(bestRange.max) - pct(bestRange.min))}%`,
                          }}
                        />
                        {bestRange.benchmarkFloor && (
                          <div
                            className={styles.scaleMarkerFloor}
                            style={{ left: `${pct(bestRange.benchmarkFloor)}%` }}
                            title={`2026 IT-KV floor: €${bestRange.benchmarkFloor}k`}
                          />
                        )}
                        <div
                          className={styles.scaleMarkerTarget}
                          style={{ left: `${pct(userTarget)}%` }}
                          title={`Your target: €${userTarget}k`}
                        />
                      </div>
                      <div className={styles.scaleLegend}>
                        <span>IT-KV floor €{bestRange.benchmarkFloor}k</span>
                        <span>Your goal €{userTarget}k</span>
                        <span>Confidence: {bestRange.confidence}</span>
                      </div>
                    </div>
                  </div>

                  {bestRange.taxExempt ? (
                    <div className={styles.heroCard}>
                      <div className={styles.kickerLabel}>UN / International Organization Tax Status</div>
                      <p className={styles.disclaimer}>
                        Exempt from Austrian national income tax and social security deductions. UN P-grade net base + post adjustment is roughly equivalent to a significantly higher Austrian gross salary.
                      </p>
                    </div>
                  ) : net && (
                    <div>
                      <h3 className={styles.sectionHeading}>Austrian 14-payment estimate (2026)</h3>
                      <div className={styles.netGrid}>
                        <div className={styles.metricTile}>
                          <span className={styles.metricLabel}>Monthly gross (×14)</span>
                          <span className={styles.metricVal}>{fmtEur(net.monthlyGross14)}</span>
                        </div>
                        <div className={styles.metricTile}>
                          <span className={styles.metricLabel}>Regular month net</span>
                          <span className={styles.metricValAccent}>{fmtEur(net.regularMonthNet)}</span>
                        </div>
                        <div className={styles.metricTile}>
                          <span className={styles.metricLabel}>13th & 14th net each</span>
                          <span className={styles.metricValAccent}>{fmtEur(net.sonderzahlungNet)}</span>
                        </div>
                        <div className={styles.metricTile}>
                          <span className={styles.metricLabel}>Est. annual net</span>
                          <span className={styles.metricVal}>{fmtEur(net.annualNet)}</span>
                        </div>
                      </div>
                      <p className={styles.disclaimer}>
                        Planning approximation using 2026 Austrian progressive income tax brackets, ~18.07% employee SV, and preferential 6% taxation on holiday/Christmas pay (~{net.effectiveDeductionPct}% effective deduction).
                      </p>
                    </div>
                  )}

                  {Array.isArray(bestRange.factors) && bestRange.factors.length > 0 && (
                    <div>
                      <h3 className={styles.sectionHeading}>Model factors</h3>
                      <div className={styles.factorList}>
                        {bestRange.factors.map((f, idx) => (
                          <div key={idx} className={styles.factorRow}>
                            <span className={styles.factorName}>{f.label}</span>
                            <span className={styles.factorDelta}>
                              {f.category === "baseline" || f.category === "advertised"
                                ? `€${f.deltaTarget}k`
                                : `${f.deltaTarget >= 0 ? "+€" : "-€"}${Math.abs(f.deltaTarget)}k`}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </>
              ) : (
                <p className={styles.emptyNote}>No salary estimate available for this company.</p>
              )}

              {company.openRoles?.length > 0 && (
                <div>
                  <h3 className={styles.sectionHeading}>Open roles ({company.openRoles.length})</h3>
                  <div className={styles.roleList}>
                    {company.openRoles.map((role, idx) => {
                      const roleSal = salary?.roles?.[idx];
                      return (
                        <a
                          key={idx}
                          href={role.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className={styles.roleItem}
                        >
                          <div>
                            <div className={styles.roleItemTitle}>{role.title}</div>
                            <div className={styles.roleItemMeta}>
                              {role.source && <span>{role.source}</span>}
                              <span>{formatListingAge(role)}</span>
                              {roleSal && <span>{roleSal.label}</span>}
                            </div>
                          </div>
                          {roleSal && (
                            <span className={styles.roleItemSalary}>
                              €{roleSal.min}–{roleSal.max}k
                            </span>
                          )}
                        </a>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}

          {tab === "reviews" && (
            <div className={styles.stack}>
              <div className={styles.heroCard}>
                <div className={styles.heroTop}>
                  <div>
                    <div className={styles.kickerLabel}>Employer reputation</div>
                    <div className={styles.heroValue}>
                      {reviews?.composite != null ? `${reviews.composite.toFixed(1)} / 5.0` : "Unrated"}
                      <span className={styles.heroTarget}>{reviews?.confidence}</span>
                    </div>
                  </div>
                  <Badge
                    color={reviews?.tier === "strong" ? "#34d399" : reviews?.tier === "mixed" ? "#fca5a5" : "#fbbf24"}
                    bg={reviews?.tier === "strong" ? "rgba(16,185,129,0.14)" : reviews?.tier === "mixed" ? "rgba(239,68,68,0.14)" : "rgba(245,158,11,0.14)"}
                  >
                    {reviews?.tierLabel || "Unrated"}
                  </Badge>
                </div>

                <div className={styles.sourceGrid}>
                  <div className={styles.sourceTile}>
                    <span className={styles.metricLabel}>Kununu</span>
                    {reviews?.kununu != null ? <StarRating rating={reviews.kununu} size={13} /> : <span className={styles.mutedVal}>Not cached</span>}
                  </div>
                  <div className={styles.sourceTile}>
                    <span className={styles.metricLabel}>Glassdoor</span>
                    {reviews?.glassdoor != null ? <StarRating rating={reviews.glassdoor} size={13} /> : <span className={styles.mutedVal}>Not cached</span>}
                  </div>
                </div>

                {reviews?.links && (
                  <div className={styles.researchLinks}>
                    <a href={reviews.links.kununuSearch} target="_blank" rel="noopener noreferrer" className={styles.researchLink}>
                      <span>Check Kununu</span>
                      <ExternalLinkIcon size={12} />
                    </a>
                    <a href={reviews.links.glassdoorSearch} target="_blank" rel="noopener noreferrer" className={styles.researchLink}>
                      <span>Check Glassdoor</span>
                      <ExternalLinkIcon size={12} />
                    </a>
                    <a href={reviews.links.levelsSearch} target="_blank" rel="noopener noreferrer" className={styles.researchLink}>
                      <span>Check Levels.fyi</span>
                      <ExternalLinkIcon size={12} />
                    </a>
                  </div>
                )}
              </div>

              <form onSubmit={handleSaveOverlay} className={styles.researchForm}>
                <h3 className={styles.sectionHeading}>Log your local review & salary research</h3>
                <p className={styles.disclaimer}>
                  Saved in your browser only. Reported salary immediately anchors this company’s salary range model.
                </p>
                <div className={styles.formGrid3}>
                  <label className={styles.field}>
                    <span className={styles.fieldLabel}>Kununu (1–5)</span>
                    <input
                      type="number"
                      min="1"
                      max="5"
                      step="0.1"
                      placeholder="e.g. 4.2"
                      value={kununuInput}
                      onChange={e => { setKununuInput(e.target.value); setSavedNotice(false); }}
                      className={styles.input}
                    />
                  </label>
                  <label className={styles.field}>
                    <span className={styles.fieldLabel}>Glassdoor (1–5)</span>
                    <input
                      type="number"
                      min="1"
                      max="5"
                      step="0.1"
                      placeholder="e.g. 4.0"
                      value={glassdoorInput}
                      onChange={e => { setGlassdoorInput(e.target.value); setSavedNotice(false); }}
                      className={styles.input}
                    />
                  </label>
                  <label className={styles.field}>
                    <span className={styles.fieldLabel}>Reported €k/yr</span>
                    <input
                      type="number"
                      min="25"
                      max="200"
                      step="1"
                      placeholder="e.g. 74"
                      value={reportedSalaryInput}
                      onChange={e => { setReportedSalaryInput(e.target.value); setSavedNotice(false); }}
                      className={styles.input}
                    />
                  </label>
                </div>
                <label className={styles.field}>
                  <span className={styles.fieldLabel}>Personal notes (team, stack, interview impressions)</span>
                  <textarea
                    rows={3}
                    placeholder="Hybrid 2 days/week, strong Playwright team, recruiter replied..."
                    value={notesInput}
                    onChange={e => { setNotesInput(e.target.value); setSavedNotice(false); }}
                    className={styles.textarea}
                  />
                </label>
                <div className={styles.formActions}>
                  {savedNotice && <span className={styles.savedNotice}>Saved locally</span>}
                  <button type="submit" className={styles.primaryBtn}>
                    Save research
                  </button>
                </div>
              </form>
            </div>
          )}

          {tab === "match" && (
            <div className={styles.stack}>
              <div>
                <h3 className={styles.sectionHeading}>Application status</h3>
                <div className={styles.statusGroup}>
                  {PIPELINE_STATUSES.map(st => (
                    <button
                      key={st.id}
                      type="button"
                      onClick={() => onUpdatePipeline?.(company.id, st.id)}
                      aria-pressed={currentStatus === st.id}
                      className={`${styles.statusChoice} ${currentStatus === st.id ? styles.statusChoiceActive : ""}`}
                    >
                      {st.label}
                    </button>
                  ))}
                </div>
              </div>

              {cvIntel && (
                <div className={styles.evalAxisCard}>
                  <div className={styles.heroTop}>
                    <div>
                      <div className={styles.kickerLabel}>
                        Axis 1 · Company Strategic Value ({
                          cvIntel.confidence === "auto-high" ? "Auto · High"
                            : cvIntel.confidence === "auto-medium" ? "Auto · Med"
                              : cvIntel.confidence === "auto-low" ? "Auto · Low"
                                : cvIntel.confidence === "personal" ? "Personal override"
                                  : cvIntel.confidence === "inferred" ? "Live-inferred"
                                    : cvIntel.confidence
                        })
                      </div>
                      <div className={styles.heroValue}>
                        Tier {cvIntel.tier}
                        <span className={styles.heroTarget}>
                          {cvIntel.archetypeLabel} · {cvIntel.score}/100
                        </span>
                      </div>
                    </div>
                    {onSaveCompanyIntel && (
                      <button
                        type="button"
                        onClick={() => setEditingIntel(v => !v)}
                        className={styles.inlineEditBtn}
                        data-testid="edit-intel-btn"
                      >
                        {editingIntel ? "Cancel" : "Edit intel"}
                      </button>
                    )}
                  </div>
                  <p className={styles.disclaimer}>{cvIntel.summary}</p>
                  {(cvIntel.sources?.length > 0 || cvIntel.website) && (
                    <div className={styles.provenanceRow}>
                      {cvIntel.sources?.length > 0 && (
                        <span>
                          Signals: {cvIntel.sources.map(s => (
                            s === "wikidata" && cvIntel.sitelinks != null
                              ? `Wikidata (${cvIntel.sitelinks} wiki)`
                              : s === "website" ? "Employer site"
                                : s === "jd-signals" ? "JD depth"
                                  : s === "kununu" ? "Kununu"
                                    : s
                          )).join(" · ")}
                        </span>
                      )}
                      {cvIntel.website && (
                        <a
                          href={cvIntel.website}
                          target="_blank"
                          rel="noopener noreferrer"
                          className={styles.provenanceLink}
                        >
                          Official site ↗
                        </a>
                      )}
                    </div>
                  )}

                  {!editingIntel ? (
                    <div className={styles.dimGrid}>
                      {[
                        { label: "Engineering bar", val: cvIntel.dimensions.engineeringBar },
                        { label: "CV brand", val: cvIntel.dimensions.brandSignal },
                        { label: "SWE / AI mobility", val: cvIntel.dimensions.mobilityIntoSweAi },
                        { label: "Comp tier", val: cvIntel.dimensions.compTier },
                      ].map(d => (
                        <div key={d.label} className={styles.dimTile}>
                          <div className={styles.dimTop}>
                            <span>{d.label}</span>
                            <span className={styles.dimVal}>{d.val.toFixed(1)}/5</span>
                          </div>
                          <div className={styles.pillarBar}>
                            <div className={styles.pillarFill} style={{ width: `${Math.round((d.val / 5) * 100)}%` }} />
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <form onSubmit={handleSaveIntel} className={styles.intelForm} data-testid="intel-editor-form">
                      <div className={styles.formGrid2}>
                        <label className={styles.field}>
                          <span className={styles.fieldLabel}>Archetype</span>
                          <select value={intelArchetype} onChange={e => setIntelArchetype(e.target.value)} className={styles.input}>
                            {ARCHETYPE_LIST.map(a => <option key={a.id} value={a.id}>{a.label}</option>)}
                          </select>
                        </label>
                        <label className={styles.field}>
                          <span className={styles.fieldLabel}>Relationship</span>
                          <select value={intelRelationship} onChange={e => setIntelRelationship(e.target.value)} className={styles.input}>
                            <option value="none">New opportunity</option>
                            <option value="current">Current employer</option>
                            <option value="alumni">Alumni employer</option>
                          </select>
                        </label>
                      </div>
                      <div className={styles.formGrid4}>
                        <label className={styles.field}>
                          <span className={styles.fieldLabel}>Eng (1–5)</span>
                          <input type="number" min="1" max="5" step="0.5" value={intelEng} onChange={e => setIntelEng(e.target.value)} className={styles.input} />
                        </label>
                        <label className={styles.field}>
                          <span className={styles.fieldLabel}>Brand (1–5)</span>
                          <input type="number" min="1" max="5" step="0.5" value={intelBrand} onChange={e => setIntelBrand(e.target.value)} className={styles.input} />
                        </label>
                        <label className={styles.field}>
                          <span className={styles.fieldLabel}>Mobility</span>
                          <input type="number" min="1" max="5" step="0.5" value={intelMobility} onChange={e => setIntelMobility(e.target.value)} className={styles.input} />
                        </label>
                        <label className={styles.field}>
                          <span className={styles.fieldLabel}>Comp</span>
                          <input type="number" min="1" max="5" step="0.5" value={intelComp} onChange={e => setIntelComp(e.target.value)} className={styles.input} />
                        </label>
                      </div>
                      <label className={styles.field}>
                        <span className={styles.fieldLabel}>1-line rationale</span>
                        <input type="text" value={intelSummary} onChange={e => setIntelSummary(e.target.value)} className={styles.input} placeholder="Why this org is or isn't a strong move" />
                      </label>
                      <div className={styles.formActions}>
                        {userIntelOverlay && (
                          <button type="button" onClick={handleResetIntel} className={styles.inlineEditBtn}>Reset override</button>
                        )}
                        <button type="submit" className={styles.primaryBtn}>Save company intel</button>
                      </div>
                    </form>
                  )}
                  {intelSaved && !editingIntel && <span className={styles.savedNotice}>Company intel override saved</span>}
                </div>
              )}

              {match?.capsApplied?.length > 0 && (
                <div className={styles.capAlert} role="note">
                  <div className={styles.capTitle}>Red-flag caps applied</div>
                  <ul className={styles.capList}>
                    {match.capsApplied.map((c, idx) => <li key={idx}>{c}</li>)}
                  </ul>
                </div>
              )}

              {match?.transitionBridge && (
                <div className={styles.bridgeBox}>
                  <div className={styles.kickerLabel}>CV Transition Bridge</div>
                  <div className={styles.bridgeHeadline}>{match.transitionBridge.headline}</div>
                  {match.transitionBridge.transfers?.length > 0 && (
                    <div className={styles.bridgeSection}>
                      <div className={styles.bridgeSub}>Directly transfers from your CV</div>
                      <ul className={styles.bridgeList}>
                        {match.transitionBridge.transfers.map((item, idx) => (
                          <li key={idx}>{item}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                  {match.transitionBridge.prepFocus?.length > 0 && (
                    <div className={styles.bridgeSection}>
                      <div className={styles.bridgeSub}>Prep focus</div>
                      <div className={styles.prepTags}>
                        {match.transitionBridge.prepFocus.map((item, idx) => (
                          <span key={idx} className={styles.prepTag}>{item}</span>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {match && (
                <div>
                  <div className={styles.matchSummary}>
                    <div>
                      <div className={styles.kickerLabel}>Axis 2 · Personal Move Score</div>
                      <div className={styles.heroValue}>
                        {match.score} / 100
                        <span className={styles.heroTarget}>
                          {match.verdict || `Grade ${match.grade}`}
                        </span>
                      </div>
                    </div>
                  </div>
                  <div className={styles.pillarList}>
                    {match.breakdown.map(pillar => {
                      const ratio = Math.round((pillar.earned / pillar.max) * 100);
                      return (
                        <div key={pillar.key} className={styles.pillarRow}>
                          <div className={styles.pillarTop}>
                            <span className={styles.pillarLabel}>{pillar.label}</span>
                            <span className={styles.pillarPts}>{pillar.earned} / {pillar.max}</span>
                          </div>
                          <div className={styles.pillarBar}>
                            <div className={styles.pillarFill} style={{ width: `${ratio}%` }} />
                          </div>
                          <div className={styles.pillarDetail}>{pillar.detail}</div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
