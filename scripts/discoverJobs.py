#!/usr/bin/env python3
"""Discover test/QA/SDET jobs in Vienna via JobSpy (LinkedIn, Indeed, Google).

Complements the karriere.at + kununu scraping in search-jobs.mjs by searching
additional boards. Each run reconciles discoveries with the prior feed; stale
rows remain until liveness verification confirms that they have closed.

Usage:
  python scripts/discoverJobs.py              # dry-run: show what would change
  python scripts/discoverJobs.py --apply      # merge into jobs.json
"""

import hashlib
import json
import math
import re
import sys
import time
import urllib.parse
import urllib.request
from datetime import date, datetime, time as datetime_time, timedelta, timezone
from pathlib import Path

from jobspy import scrape_jobs

ROOT = Path(__file__).resolve().parent.parent
JOBS_FILE = ROOT / "public" / "jobs.json"
GEOCACHE_FILE = ROOT / "public" / "geocoding-cache.json"

USER_AGENT = (
    "vienna-set-tracker/1.0 "
    "(+https://github.com/Konoszaf1/vienna-set-tracker)"
)

# ---------------------------------------------------------------------------
# Search strategy — covers the full SDET/QA vocabulary in DACH region.
# Each term is searched across all SITES, so keep the list focused to
# avoid rate-limit issues while still casting a wide net.
# ---------------------------------------------------------------------------
SEARCHES = [
    # SDET / QA Automation
    "test automation engineer",
    "SDET",
    "QA engineer",
    "quality assurance engineer",
    "software tester",
    "Testautomatisierung",          # German — catches DACH-only postings
    # AI / LLM / Eval / MLOps
    "AI engineer",
    "LLM engineer",
    "MLOps engineer",
    # Python / Tooling / Backend / Platform SWE
    "Python software engineer",
    "Python developer",
    "Platform engineer",
    "Site Reliability Engineer",
]

SITES = ["indeed", "linkedin", "google"]
RESULTS_PER_SITE = 20              # per search term per site
HOURS_OLD = 720                     # 30 days

# ---------------------------------------------------------------------------
# Validation — mirrors scripts/jobValidator.mjs three-stage filter + 4 tracks
# ---------------------------------------------------------------------------

REJECT_MANAGEMENT = True

# Stage 1: Domain exclusion — non-software "quality" roles
DOMAIN_EXCLUSIONS = [
    (re.compile(r"\bpharma", re.I), "domain-pharma"),
    (re.compile(r"\barzneimittel", re.I), "domain-pharma"),
    (re.compile(r"\bmedikament", re.I), "domain-pharma"),
    (re.compile(r"\bklinisch", re.I), "domain-pharma"),
    (re.compile(r"\bclinical", re.I), "domain-pharma"),
    (re.compile(r"\belectrical\s+qa", re.I), "domain-electrical"),
    (re.compile(r"\bqa\s*/\s*qc", re.I), "domain-electrical"),
    (re.compile(r"quality.*officer.*operations", re.I), "domain-operations"),
    (re.compile(r"\bcustomer\s+care", re.I), "domain-customer-service"),
    (re.compile(r"\bcall\s*cent(?:er|re)", re.I), "domain-customer-service"),
    (re.compile(r"\bquality\s+excellence", re.I), "domain-customer-service"),
    (re.compile(r"\bpayroll", re.I), "domain-payroll"),
    (re.compile(r"\bfood\s+safety", re.I), "domain-food"),
    (re.compile(r"\bgmp\b", re.I), "domain-pharma"),
    (re.compile(r"\biso\s*9001", re.I), "domain-manufacturing"),
    (re.compile(r"\bmanufacturing\s+quality", re.I), "domain-manufacturing"),
    (re.compile(r"\blieferant", re.I), "domain-supply-chain"),
    (re.compile(r"\bhardware\s+test", re.I), "domain-hardware"),
    (re.compile(r"\bemc\b|\bemv\b", re.I), "domain-hardware"),
    (re.compile(r"\bmes\s+deployment", re.I), "domain-manufacturing"),
    (re.compile(r"\bodoo\b", re.I), "domain-erp"),
    (re.compile(r"\bfreelance(?:r)?\b|\bfreiberufler\b|\bwerkvertrag\b", re.I), "domain-freelance"),
]

NON_TARGET_TRANSITION = re.compile(
    r"\bsap\b|\babap\b|\bsalesforce\b|\bwordpress\b|\bphp\b|\bc#|\.net\b"
    r"|\bfrontend\b|\bfront-end\b|\bios\b|\bandroid\b|\bflutter\b"
    r"|\bhelpdesk\b|\bservice\s*desk\b|\b1st\s*level\b|\b2nd\s*level\b"
    r"|\bsharepoint\b|\bwindows\s+admin|\bnetwork\s+admin"
    r"|\bresearch\s+scientist\b|\bcomputer\s+vision\b"
    r"|\bai\s+(?:sales|consultant|berater|strateg)|\bki[-\s]?berater"
    r"|\bsales\s+engineer\b|\baccount\s+executive\b|\brecruiter\b",
    re.IGNORECASE,
)

# Stage 2: 4-track role whitelists
ROLE_WHITELIST = re.compile(
    r"sdet|software\s+engineer.*test|engineer\s+in\s+test"
    r"|test\s+(?:automation\s+)?engineer|automation\s+engineer"
    r"|qa\s+automation\s+engineer|technical\s+qa\s+lead"
    r"|qa\s+engineer|quality\s+(?:assurance\s+)?engineer"
    r"|test\s*automatisier|testautomatisierung(?:sing|seng)"
    r"|software\s+test|software[-\s]?tester"
    r"|testingenieur|test\s+architect|testarchitekt",
    re.IGNORECASE,
)

AI_ENG_ROLE = re.compile(
    r"\b(?:applied\s+|gen(?:erative)?\s+|agentic\s+)?ai\s+(?:software\s+)?(?:engineer|developer|entwickler)\b"
    r"|\b(?:llm|rag|nlp|mlops|ai\s+platform|ai\s+infrastructure)\s*(?:engineer|developer|entwickler|architect)\b"
    r"|\b(?:ai|llm)\s+(?:evaluation|eval|quality|testing|safety|red\s*team)\s*(?:engineer|specialist|developer)\b"
    r"|\bki[-\s]?(?:engineer|entwickler|developer)\b"
    r"|\bmachine\s+learning\s+(?:platform|ops|infrastructure)\s+engineer\b"
    r"|\bmlops\b",
    re.IGNORECASE,
)

PLATFORM_ROLE = re.compile(
    r"\bplatform\s+(?:software\s+)?(?:engineer|developer|entwickler)\b"
    r"|\bsite\s+reliability\s+engineer\b|\bsre\b"
    r"|\bdeveloper\s+(?:productivity|experience|tools?)\s+(?:engineer|developer)\b"
    r"|\bdevex\s+engineer\b"
    r"|\b(?:internal\s+)?tooling\s+(?:software\s+)?(?:engineer|developer|entwickler)\b"
    r"|\b(?:build|release|ci/cd|quality\s+infrastructure|test\s+infrastructure)\s+engineer\b"
    r"|\bkubernetes\s+(?:platform\s+)?engineer\b"
    r"|\bdevops\s+engineer\b",
    re.IGNORECASE,
)

PYTHON_SWE_ROLE = re.compile(
    r"\bpython\s+(?:software\s+|backend\s+|automation\s+|data\s+platform\s+)?(?:engineer|developer|entwickler)\b"
    r"|\b(?:software|backend)\s*(?:engineer|developer|entwickler)\b.*\b(?:python|django|fastapi)\b"
    r"|\bdjango\s+(?:software\s+|backend\s+)?(?:engineer|developer|entwickler)\b"
    r"|\bfastapi\s+(?:engineer|developer|entwickler)\b"
    r"|\bbackend\s+(?:software\s+)?(?:engineer|developer|entwickler)\b"
    r"|\bjava\s+(?:backend\s+|software\s+)?(?:engineer|developer|entwickler)\b"
    r"|\b(?:generalist|product)\s+software\s+engineer\b"
    r"|\bverification\s+(?:and\s+validation\s+)?engineer\b"
    r"|\bv&v\s+(?:software\s+)?engineer\b"
    r"|\bsafety[-\s]critical\s+software\s+engineer\b",
    re.IGNORECASE,
)

# Stage 3: Management filter
MANAGEMENT_PATTERN = re.compile(
    r"\b(?:head\s+of|leiter(?:in)?|leitung|gruppenleit"
    r"|koordinator(?:in)?|coordinator|director)\b"
    r"|manager(?:\*?:?in)?\b",
    re.IGNORECASE,
)
HANDS_ON_SIGNAL = re.compile(
    r"engineer|entwickler|developer|architect|architekt", re.IGNORECASE
)


def classify_title(title: str) -> str | None:
    """Return the matched career track or None."""
    if ROLE_WHITELIST.search(title):
        return "sdet"
    if NON_TARGET_TRANSITION.search(title):
        return None
    if AI_ENG_ROLE.search(title):
        return "ai-eng"
    if PLATFORM_ROLE.search(title):
        return "swe-platform"
    if PYTHON_SWE_ROLE.search(title):
        return "swe-python"
    return None


def validate_title(title: str) -> tuple[bool, str | None]:
    """Apply the three-stage title filter. Returns (valid, reason)."""
    for pattern, reason in DOMAIN_EXCLUSIONS:
        if pattern.search(title):
            return False, reason
    if not classify_title(title):
        return False, "no-positive-match"
    if REJECT_MANAGEMENT and MANAGEMENT_PATTERN.search(title) and not HANDS_ON_SIGNAL.search(title):
        return False, "management-role"
    return True, None

# Corporate suffixes stripped during company-name normalisation
CORP_SUFFIXES = re.compile(
    r"\b(gmbh|ag|kg|gmbh\s*&\s*co\.?\s*kg|austria|österreich|"
    r"international|ltd|e\.?u\.?|inc|corp|se|ges\.?m\.?b\.?h|"
    r"konzern|group|holding)\b",
    re.IGNORECASE,
)

AGGREGATOR_COMPANIES = {"devjobs"}
TRACKING_PARAMS = {"ref", "refid", "trk", "trackingid", "originalsubdomain", "src", "source"}

SALARY_PERIOD_FACTORS = {
    "yearly": 1,
    "annual": 1,
    "monthly": 14,
    "weekly": 52,
    "daily": 260,
    "hourly": 38.5 * 52,
}

# Gender markers stripped from titles during dedup comparison
GENDER_MARKERS = re.compile(
    r"\s*\(m/[wfd](/[xd])?\)\s*|\s*\(all\s+genders?\)\s*",
    re.IGNORECASE,
)


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

def normalize_company(name: str) -> str:
    """Lowercase, strip corporate suffixes, collapse whitespace."""
    result = CORP_SUFFIXES.sub("", name.lower())
    return re.sub(r"\s+", " ", result).strip()


def derive_company(company: str, title: str) -> str:
    """Replace job-board aggregator names with the employer embedded in the title."""
    company = company.strip()
    if company.lower() in AGGREGATOR_COMPANIES:
        match = re.search(r"\s@\s(.+?)\s*$", title)
        if match:
            return match.group(1).strip()
    return company


def clean_title(title: str) -> str:
    """Strip gender markers for comparison."""
    return GENDER_MARKERS.sub(" ", title).strip()


def titles_overlap(a: str, b: str) -> bool:
    """True when >50 % of the shorter title's words appear in the other."""
    wa = set(re.findall(r"\w{2,}", clean_title(a).lower()))
    wb = set(re.findall(r"\w{2,}", clean_title(b).lower()))
    if not wa or not wb:
        return False
    return len(wa & wb) / min(len(wa), len(wb)) > 0.5


def canonicalize_url(value: str) -> str:
    """Remove fragments and known tracking parameters without losing job IDs."""
    try:
        parts = urllib.parse.urlsplit(value.strip())
        query = [
            (key, val)
            for key, val in urllib.parse.parse_qsl(parts.query, keep_blank_values=True)
            if not key.lower().startswith("utm_") and key.lower() not in TRACKING_PARAMS
        ]
        path = parts.path.rstrip("/") or "/"
        return urllib.parse.urlunsplit((
            parts.scheme.lower(),
            parts.netloc.lower(),
            path,
            urllib.parse.urlencode(sorted(query)),
            "",
        ))
    except Exception:
        return value.strip()


def stable_job_id(job: dict) -> str:
    url = canonicalize_url(str(job.get("url", "")))
    parsed = urllib.parse.urlsplit(url)
    host = parsed.netloc.removeprefix("www.")
    patterns = [
        ("linkedin", r"/jobs/view/(\d+)"),
        ("karriere", r"/jobs/(\d+)"),
        ("devjobs", r"/job/([^/]+)"),
    ]
    for board, pattern in patterns:
        match = re.search(pattern, parsed.path)
        if match:
            return f"job-{board}-{match.group(1)}"
    if host.endswith("indeed.com"):
        job_key = dict(urllib.parse.parse_qsl(parsed.query)).get("jk")
        if job_key:
            return f"job-indeed-{job_key}"
    digest = hashlib.sha256((url or f"{job.get('company')}::{job.get('title')}").encode()).hexdigest()[:16]
    return f"job-{digest}"


def job_fingerprint(job: dict) -> str:
    return f"{normalize_company(str(job.get('company', '')))}::{clean_title(str(job.get('title', ''))).lower()}"


def clean_scalar(value):
    """Return a usable scalar while treating pandas/NumPy NaN and NaT as missing."""
    if value is None:
        return None
    try:
        if value != value:
            return None
    except Exception:
        pass
    text = str(value).strip()
    return None if not text or text.lower() in {"nan", "nat", "none", "null"} else value


def normalize_posted_at(value, now: datetime | None = None) -> str | None:
    value = clean_scalar(value)
    if value is None:
        return None
    if hasattr(value, "to_pydatetime"):
        value = value.to_pydatetime()
    if isinstance(value, datetime):
        parsed = value
    elif isinstance(value, date):
        parsed = datetime.combine(value, datetime_time.min)
    else:
        try:
            parsed = datetime.fromisoformat(str(value).strip().replace("Z", "+00:00"))
        except ValueError:
            return None
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=timezone.utc)
    normalized = parsed.astimezone(timezone.utc)
    reference = now or datetime.now(timezone.utc)
    if normalized > reference + timedelta(days=1):
        return None
    return normalized.isoformat()


def annualize_salary(value, interval) -> int | None:
    value = clean_scalar(value)
    if value is None:
        return None
    try:
        amount = float(value)
    except (TypeError, ValueError):
        return None
    if not math.isfinite(amount) or amount <= 0:
        return None
    factor = SALARY_PERIOD_FACTORS.get(str(clean_scalar(interval) or "yearly").lower(), 1)
    return round(amount * factor)


def jobspy_metadata(row, site: str) -> dict:
    """Extract source-owned publication and advertised salary evidence."""
    metadata: dict = {}
    published_at = normalize_posted_at(row.get("date_posted"))
    if published_at:
        metadata.update({
            "publishedAt": published_at,
            "publishedAtSource": f"jobspy-{site}-date-posted",
            "publishedAtConfidence": "high",
        })

    currency = str(clean_scalar(row.get("currency")) or "EUR").upper()
    if currency in {"EUR", "€"}:
        interval = clean_scalar(row.get("interval")) or "yearly"
        salary_min = annualize_salary(row.get("min_amount"), interval)
        salary_max = annualize_salary(row.get("max_amount"), interval)
        if salary_min is not None or salary_max is not None:
            if salary_min is not None and salary_max is not None and salary_min > salary_max:
                salary_min, salary_max = salary_max, salary_min
            kind = "range" if salary_min is not None and salary_max is not None and salary_min != salary_max else "minimum"
            metadata.update({
                "advertisedSalaryMin": salary_min if salary_min is not None else salary_max,
                "advertisedSalaryMax": salary_max if kind == "range" else None,
                "advertisedSalaryCurrency": "EUR",
                "advertisedSalaryPeriod": "year",
                "advertisedSalaryKind": kind,
                "advertisedSalarySource": f"jobspy-{site}-{clean_scalar(row.get('salary_source')) or 'listing'}",
            })

    job_type = clean_scalar(row.get("job_type"))
    if job_type:
        metadata["employmentType"] = str(job_type).lower()
    is_remote = clean_scalar(row.get("is_remote"))
    if isinstance(is_remote, bool):
        metadata["remoteMode"] = "remote" if is_remote else "onsite-or-hybrid"
    company_url = clean_scalar(row.get("company_url_direct") or row.get("company_url"))
    if company_url:
        try:
            parsed = urllib.parse.urlsplit(str(company_url).strip())
            host = (parsed.hostname or "").lower()
            if (
                parsed.scheme == "https"
                and host
                and not parsed.username
                and not parsed.password
                and not re.search(
                    r"(?:^|\.)(?:linkedin\.com|indeed\.com|karriere\.at|kununu\.com|devjobs\.at|glassdoor\.)",
                    host,
                )
            ):
                metadata["companyWebsite"] = f"https://{host}"
        except Exception:
            pass
    company_industry = clean_scalar(row.get("company_industry"))
    if company_industry:
        metadata["companyIndustry"] = str(company_industry).strip()[:120]
    return metadata


def hydrate_job(job: dict, now: str, observed: bool, fallback_first_seen: str | None = None) -> dict:
    result = dict(job)
    raw_url = str(result.get("url", "")).strip()
    canonical_url = canonicalize_url(raw_url)
    result["id"] = result.get("id") or stable_job_id(result)
    result["url"] = canonical_url
    result["urlAliases"] = list(dict.fromkeys([
        *result.get("urlAliases", []), raw_url, canonical_url
    ]))
    result["sources"] = list(dict.fromkeys([
        *result.get("sources", []), result.get("source")
    ]))
    result["techStack"] = result.get("techStack") or []
    result["langReq"] = result.get("langReq") or "unknown"
    first_seen = result.get("firstSeenAt") or fallback_first_seen or now
    result["firstSeenAt"] = first_seen
    result["lastSeenAt"] = now if observed else result.get("lastSeenAt", first_seen)
    result["status"] = "open"
    result["consecutiveMisses"] = 0 if observed else int(result.get("consecutiveMisses", 0))
    return result


def atomic_write_json(path: Path, value) -> None:
    temporary = path.with_name(f"{path.name}.tmp")
    temporary.write_text(json.dumps(value, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    temporary.replace(path)


GENERIC_VIENNA_POINTS = (
    (48.1857192, 16.4221587),
    (48.1822872, 16.3923295),
    (48.2083537, 16.3725042),
)


def is_generic_vienna_address(address: str | None) -> bool:
    """True when an address only names Vienna/Austria without a street or district."""
    if not address:
        return True
    tokens = [
        token for token in re.split(r"[\s,;/|()-]+", str(address).strip().lower())
        if token
    ]
    return not tokens or all(
        token in {"wien", "vienna", "w", "at", "aut", "austria", "österreich", "osterreich"}
        for token in tokens
    )


def is_generic_vienna_coord(lat: float | None, lng: float | None) -> bool:
    if lat is None or lng is None:
        return True
    return any(abs(lat - glat) < 0.001 and abs(lng - glng) < 0.001 for glat, glng in GENERIC_VIENNA_POINTS)


def geocode(address: str, cache: dict):
    """Geocode via Nominatim with cache.  Returns (lat, lng) or (None, None)."""
    if is_generic_vienna_address(address):
        return None, None
    key = address.lower().strip()
    if key in cache:
        lat, lng = cache[key].get("lat"), cache[key].get("lng")
        return (None, None) if is_generic_vienna_coord(lat, lng) else (lat, lng)
    try:
        q = urllib.parse.quote(f"{address}, Vienna, Austria")
        url = (
            f"https://nominatim.openstreetmap.org/search"
            f"?q={q}&format=json&limit=1"
        )
        req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
        with urllib.request.urlopen(req, timeout=10) as resp:
            data = json.loads(resp.read())
        if data:
            lat, lng = float(data[0]["lat"]), float(data[0]["lon"])
            # Vienna bounding-box sanity check (and reject generic city centroids)
            if 48.12 <= lat <= 48.33 and 16.18 <= lng <= 16.58 and not is_generic_vienna_coord(lat, lng):
                cache[key] = {"lat": lat, "lng": lng}
                return lat, lng
    except Exception as e:
        print(f"    Geocode failed for '{address}': {e}", file=sys.stderr)
    return None, None


# ---------------------------------------------------------------------------
# Main
# ---------------------------------------------------------------------------

def search_by_site(source_health: dict):
    """Isolate board failures so one rejected request cannot discard other results."""
    for site in SITES:
        health = {"status": "healthy", "successfulQueries": 0, "failedQueries": [], "skippedQueries": []}
        source_health[site] = health
        consecutive_failures = 0
        for index, term in enumerate(SEARCHES):
            if consecutive_failures >= 2:
                health["skippedQueries"] = SEARCHES[index:]
                print(f"  Skipping remaining {site} searches after repeated failures")
                break
            print(f'  Searching {site}: "{term}" ...', end=" ", flush=True)
            try:
                results = scrape_jobs(
                    site_name=[site],
                    search_term=term,
                    google_search_term=f"{term} Vienna Austria",
                    location="Vienna, Austria",
                    results_wanted=RESULTS_PER_SITE,
                    hours_old=HOURS_OLD,
                    country_indeed="Austria",
                )
            except Exception as error:
                print(f"FAILED ({error})")
                health["failedQueries"].append(term)
                consecutive_failures += 1
            else:
                health["successfulQueries"] += 1
                consecutive_failures = 0
                yield results
            finally:
                time.sleep(2)  # Back off after failed requests as well as successes.
        if health["failedQueries"]:
            health["status"] = "partial" if health["successfulQueries"] else "error"


def main():
    apply = "--apply" in sys.argv

    # --- Load existing feed ------------------------------------------------
    if JOBS_FILE.exists():
        data = json.loads(JOBS_FILE.read_text(encoding="utf-8"))
    else:
        data = {
            "lastUpdated": "",
            "count": 0,
            "jobs": [],
            "searchLinks": [],
            "validation": {},
        }

    # Keep every prior source until its own connector has produced a complete
    # replacement or liveness verification has confirmed closure.
    kept_jobs = [
        j for j in data.get("jobs", [])
        if not j.get("source", "").startswith("jobspy-")
    ]
    previous_jobspy = [
        j for j in data.get("jobs", [])
        if j.get("source", "").startswith("jobspy-")
    ]
    prev_count = len(previous_jobspy)

    # Dedup index from kept (karriere.at + kununu + devjobs.at) entries
    existing_ids = {j.get("id") or stable_job_id(j) for j in kept_jobs}
    existing_urls = {
        canonicalize_url(u)
        for j in kept_jobs
        for u in [j.get("url", ""), *(j.get("urlAliases") or [])]
        if u
    }
    dedup_pairs: list[tuple[str, str]] = [
        (normalize_company(j.get("company", "")), j.get("title", ""))
        for j in kept_jobs
    ]

    # --- Geocoding cache ---------------------------------------------------
    geocache: dict = {}
    if GEOCACHE_FILE.exists():
        try:
            geocache = json.loads(GEOCACHE_FILE.read_text(encoding="utf-8"))
        except Exception:
            pass

    # --- Discover ----------------------------------------------------------
    print(f"Discovering jobs via JobSpy ({', '.join(SITES)}) ...")
    if prev_count:
        print(f"  Reconciling {prev_count} previous jobspy entries with fresh results\n")

    discovered: list[dict] = []
    seen_urls: set[str] = set()
    seen_ids: set[str] = set()
    board_health: dict = {}

    for results in search_by_site(board_health):
        if results.empty:
            print("0 results")
            continue

        added = 0
        for _, row in results.iterrows():
            url = canonicalize_url(str(row.get("job_url", "")).strip())
            title = str(row.get("title", "")).strip()
            company = str(row.get("company", "")).strip()
            location = str(row.get("location", ""))
            site = str(row.get("site", ""))
            company = derive_company(company, title)

            # Basic validation
            parsed_url = urllib.parse.urlsplit(url)
            if parsed_url.scheme != "https" or not parsed_url.netloc or not title or not company:
                continue
            job_id = stable_job_id({"url": url, "company": company, "title": title})
            if url in seen_urls or url in existing_urls or job_id in seen_ids or job_id in existing_ids:
                continue

            # Must be in Vienna
            if not re.search(r"(?:^|,)\s*(?:1\d{3}\s+)?(?:vienna|wien)\s*(?:,|$)", location, re.IGNORECASE):
                continue

            # Three-stage title filter (mirrors jobValidator.mjs)
            ok, reason = validate_title(title)
            if not ok:
                continue

            # Cross-source dedup: same company + similar title already tracked
            norm = normalize_company(company)
            if any(
                norm == ec and titles_overlap(title, et)
                for ec, et in dedup_pairs
            ):
                continue

            seen_urls.add(url)
            seen_ids.add(job_id)
            dedup_pairs.append((norm, title))

            # Normalise address
            addr = location or "Wien"
            addr = re.sub(r",?\s*Austria$", "", addr, flags=re.IGNORECASE)
            if is_generic_vienna_address(addr):
                addr = "Wien"

            discovered.append({
                "url": url,
                "title": title,
                "company": company,
                "source": f"jobspy-{site}",
                "track": classify_title(title) or "sdet",
                "address": addr,
                "city": "Wien",
                "zip": None,
                "lat": None,
                "lng": None,
                "techStack": [],
                "langReq": "unknown",
                **jobspy_metadata(row, site),
            })
            added += 1

        print(f"{added} new")

    # --- Safety check ------------------------------------------------------
    any_succeeded = any(health["successfulQueries"] for health in board_health.values())
    failed_terms = [
        f"{site}: {term}"
        for site, health in board_health.items()
        for term in health["failedQueries"]
    ]
    if not any_succeeded:
        print(
            "\nWARNING: All JobSpy searches failed. "
            "Keeping previous discoveries unchanged."
        )
        # Persist source health and retain prior rows; the final feed validator
        # still rejects stale or invalid data before the workflow can deploy.

    print(f"\n{'─' * 55}")
    print(f"Discovered {len(discovered)} jobs across {', '.join(SITES)}")

    # --- Geocode -----------------------------------------------------------
    to_geocode = [j for j in discovered if not is_generic_vienna_address(j["address"])]
    if to_geocode:
        print(f"\nGeocoding {len(to_geocode)} addresses ...")
        ok = 0
        for job in to_geocode:
            lat, lng = geocode(job["address"], geocache)
            if lat is not None:
                job["lat"], job["lng"] = lat, lng
                ok += 1
            time.sleep(1)  # Nominatim: max 1 req/s
        print(f"  {ok}/{len(to_geocode)} geocoded successfully")

    # --- Report ------------------------------------------------------------
    if discovered:
        print()
        for j in discovered:
            print(f"  [{j['source']:15s}] {j['company']}: {j['title']}")

    # --- Write -------------------------------------------------------------
    if apply:
        now = datetime.now(timezone.utc).isoformat()
        previous_by_id: dict[str, dict] = {}
        previous_by_url: dict[str, dict] = {}
        previous_by_fingerprint: dict[str, dict] = {}
        merged_jobspy: list[dict] = []

        def index_job(job: dict) -> None:
            previous_by_id[job["id"]] = job
            for alias in [job["url"], *job.get("urlAliases", [])]:
                if alias:
                    previous_by_url[canonicalize_url(alias)] = job
            previous_by_fingerprint[job_fingerprint(job)] = job

        def find_existing(job: dict) -> dict | None:
            return (
                previous_by_id.get(job["id"])
                or previous_by_url.get(job["url"])
                or previous_by_fingerprint.get(job_fingerprint(job))
            )

        for old in previous_jobspy:
            hydrated = hydrate_job(old, now, observed=False, fallback_first_seen=data.get("lastUpdated"))
            if hydrated["id"] in existing_ids or hydrated["url"] in existing_urls or find_existing(hydrated):
                continue
            hydrated["sourceStatus"] = "retained-until-verified"
            merged_jobspy.append(hydrated)
            index_job(hydrated)

        for found in discovered:
            incoming = hydrate_job(found, now, observed=True)
            if incoming["id"] in existing_ids or incoming["url"] in existing_urls:
                continue
            existing = find_existing(incoming)
            if existing:
                stable_id = existing["id"]
                first_seen = existing.get("firstSeenAt") or incoming["firstSeenAt"]
                prev_aliases = existing.get("urlAliases", [])
                prev_sources = existing.get("sources", [])
                prev_lat, prev_lng = existing.get("lat"), existing.get("lng")
                existing.update({k: v for k, v in incoming.items() if v not in (None, "", [])})
                if "advertisedSalaryKind" in incoming and incoming.get("advertisedSalaryMax") is None:
                    existing["advertisedSalaryMax"] = None
                if isinstance(incoming.get("lat"), (int, float)) and isinstance(incoming.get("lng"), (int, float)):
                    existing["lat"], existing["lng"] = incoming["lat"], incoming["lng"]
                elif isinstance(prev_lat, (int, float)) and isinstance(prev_lng, (int, float)):
                    existing["lat"], existing["lng"] = prev_lat, prev_lng
                else:
                    existing["lat"], existing["lng"] = None, None
                existing["id"] = stable_id
                existing["firstSeenAt"] = first_seen
                existing["lastSeenAt"] = now
                existing["sourceStatus"] = "healthy"
                existing["urlAliases"] = list(dict.fromkeys([
                    *prev_aliases, *incoming.get("urlAliases", [])
                ]))
                existing["sources"] = list(dict.fromkeys([
                    *prev_sources, *incoming.get("sources", [])
                ]))
                index_job(existing)
            else:
                incoming["sourceStatus"] = "healthy"
                merged_jobspy.append(incoming)
                index_job(incoming)

        data["jobs"] = sorted(
            kept_jobs + merged_jobspy,
            key=lambda job: (
                str(job.get("company", "")).lower(),
                str(job.get("title", "")).lower(),
                str(job.get("id", "")),
            ),
        )
        data["count"] = len(data["jobs"])
        if any_succeeded:
            data["lastUpdated"] = now
            data["contentUpdatedAt"] = now
        prev_discovered = data.get("sourceHealth", {}).get("jobspy", {}).get("discovered") or prev_count
        count_cliff = prev_discovered > 0 and len(discovered) < math.ceil(prev_discovered * 0.25)
        pipeline_partial = bool(data.get("partial")) or bool(failed_terms) or count_cliff
        if not pipeline_partial:
            data["lastFullySuccessfulAt"] = now
        data["partial"] = pipeline_partial
        source_health = data.setdefault("sourceHealth", {})
        source_health["jobspy"] = {
            "status": "error" if not any_succeeded else "partial" if failed_terms or count_cliff else "healthy",
            "checkedAt": now,
            "failedQueries": failed_terms,
            "countCliff": count_cliff,
            "discovered": len(discovered),
            "retained": sum(job["sourceStatus"] == "retained-until-verified" for job in merged_jobspy),
            "boards": board_health,
        }
        atomic_write_json(JOBS_FILE, data)
        atomic_write_json(GEOCACHE_FILE, geocache)
        print(
            f"\nWrote {data['count']} jobs to jobs.json "
            f"({len(merged_jobspy)} jobspy + {len(kept_jobs)} scrapers)"
        )
    else:
        print(f"\nDry run. Use --apply to write {len(discovered)} discoveries.")


if __name__ == "__main__":
    main()
