import sys
import types
import unittest
import json
import tempfile
from datetime import date
from pathlib import Path
from unittest.mock import patch

jobspy_stub = types.ModuleType("jobspy")
jobspy_stub.scrape_jobs = lambda **_kwargs: None
sys.modules.setdefault("jobspy", jobspy_stub)

from scripts.discoverJobs import annualize_salary, jobspy_metadata, normalize_posted_at  # noqa: E402
from scripts import discoverJobs as discovery  # noqa: E402


class SearchResults:
    """Minimal DataFrame boundary; tests do not need JobSpy or pandas installed."""

    def __init__(self, rows=()):
        self.rows = rows
        self.empty = not rows

    def iterrows(self):
        return enumerate(self.rows)


class JobSpyFailureTests(unittest.TestCase):
    def setUp(self):
        self.enterContext(patch.object(discovery.time, "sleep"))
        self.enterContext(patch("builtins.print"))
        self.enterContext(patch.object(discovery, "SEARCHES", ["SDET", "QA engineer", "software tester"]))

    def test_google_failure_preserves_other_board_results_and_stops_repeated_failures(self):
        def scrape(**kwargs):
            site, = kwargs["site_name"]
            if site == "google":
                raise RuntimeError("too many 429 error responses")
            return SearchResults([{"site": site}])

        health = {}
        with patch.object(discovery, "scrape_jobs", side_effect=scrape) as mock:
            results = list(discovery.search_by_site(health))
        self.assertEqual(len(results), 6)
        self.assertEqual(mock.call_count, 8)
        self.assertEqual(health["linkedin"]["status"], "healthy")
        self.assertEqual(health["google"]["status"], "error")
        self.assertEqual(health["google"]["skippedQueries"], ["software tester"])

    def test_transient_failure_allows_later_queries_to_recover(self):
        health = {}
        with patch.object(discovery, "SITES", ["linkedin"]), patch.object(
            discovery, "scrape_jobs", side_effect=[RuntimeError("timeout"), SearchResults(), SearchResults()]
        ):
            self.assertEqual(len(list(discovery.search_by_site(health))), 2)
        self.assertEqual(health["linkedin"]["status"], "partial")
        self.assertEqual(health["linkedin"]["skippedQueries"], [])

    def run_feed(self, scrape, apply=True):
        with tempfile.TemporaryDirectory() as directory:
            jobs_file = Path(directory) / "jobs.json"
            old_time = "2026-09-06T10:00:00+00:00"
            original = {
                "lastUpdated": old_time,
                "contentUpdatedAt": old_time,
                "lastFullySuccessfulAt": old_time,
                "count": 1,
                "jobs": [{
                    "id": "existing-id", "company": "Example", "title": "SDET",
                    "url": "https://www.linkedin.com/jobs/view/123",
                    "source": "jobspy-linkedin", "firstSeenAt": old_time,
                    "lastSeenAt": old_time, "consecutiveMisses": 1,
                }],
            }
            jobs_file.write_text(json.dumps(original))
            with patch.object(discovery, "JOBS_FILE", jobs_file), patch.object(
                discovery, "GEOCACHE_FILE", Path(directory) / "geocache.json"
            ), patch.object(discovery, "scrape_jobs", side_effect=scrape), patch.object(
                sys, "argv", ["discoverJobs.py", "--apply"] if apply else ["discoverJobs.py"]
            ):
                discovery.main()
            return original, json.loads(jobs_file.read_text())

    def test_total_outage_retains_jobs_and_freshness_and_records_error(self):
        before, after = self.run_feed(RuntimeError("blocked"))
        for field in ["lastUpdated", "contentUpdatedAt", "lastFullySuccessfulAt"]:
            self.assertEqual(after[field], before[field])
        for field in ["id", "firstSeenAt", "lastSeenAt", "consecutiveMisses"]:
            self.assertEqual(after["jobs"][0][field], before["jobs"][0][field])
        self.assertTrue(after["partial"])
        self.assertEqual(after["sourceHealth"]["jobspy"]["status"], "error")
        self.assertEqual(after["sourceHealth"]["jobspy"]["retained"], 1)

    def test_only_accepts_vienna_as_a_city_in_the_location(self):
        locations = ["Wiener Neustadt, Austria", "Breitenfurt bei Wien, Austria", "1020 Wien, Austria"]
        rows = [
            {"site": "linkedin", "company": f"Employer {i}", "title": "QA Engineer",
             "job_url": f"https://www.linkedin.com/jobs/view/{i + 700}", "location": location}
            for i, location in enumerate(locations)
        ]
        with patch.object(discovery, "geocode", return_value=(None, None)):
            _, after = self.run_feed(lambda **_: SearchResults(rows))
        observed = [job["company"] for job in after["jobs"] if job["sourceStatus"] == "healthy"]
        self.assertEqual(observed, ["Employer 2"])

    def test_partial_outage_refreshes_observed_job_without_resetting_identity(self):
        def scrape(**kwargs):
            site, = kwargs["site_name"]
            if site == "google":
                raise RuntimeError("429")
            if site == "indeed":
                return SearchResults()
            return SearchResults([{
                "site": "linkedin", "company": "Example", "title": "SDET",
                "job_url": "https://www.linkedin.com/jobs/view/123", "location": "Vienna",
            }])

        before, after = self.run_feed(scrape)
        self.assertEqual(after["count"], 1)
        self.assertEqual(after["jobs"][0]["id"], "existing-id")
        self.assertEqual(after["jobs"][0]["firstSeenAt"], before["jobs"][0]["firstSeenAt"])
        self.assertNotEqual(after["jobs"][0]["lastSeenAt"], before["jobs"][0]["lastSeenAt"])
        self.assertEqual(after["jobs"][0]["consecutiveMisses"], 0)
        self.assertEqual(after["lastFullySuccessfulAt"], before["lastFullySuccessfulAt"])
        self.assertEqual(after["sourceHealth"]["jobspy"]["retained"], 0)
        self.assertEqual(after["sourceHealth"]["jobspy"]["status"], "partial")

    def test_dry_run_never_writes_during_outage(self):
        before, after = self.run_feed(RuntimeError("blocked"), apply=False)
        self.assertEqual(after, before)

    def test_successful_empty_searches_retain_prior_rows_and_flag_count_cliff(self):
        _, after = self.run_feed(lambda **_kwargs: SearchResults())
        self.assertEqual(after["count"], 1)
        self.assertTrue(after["sourceHealth"]["jobspy"]["countCliff"])
        self.assertEqual(after["sourceHealth"]["jobspy"]["boards"]["google"]["status"], "healthy")

    def test_merges_by_stable_id_and_preserves_aliases_across_boards(self):
        with tempfile.TemporaryDirectory() as directory:
            jobs_file = Path(directory) / "jobs.json"
            old_time = "2026-12-09T22:19:39+00:00"
            jobs_file.write_text(json.dumps({
                "lastUpdated": old_time,
                "contentUpdatedAt": old_time,
                "lastFullySuccessfulAt": old_time,
                "count": 1,
                "jobs": [{
                    "id": "job-indeed-690d62986b6bccda",
                    "company": "Tieto",
                    "title": "Test Engineer (m/f/d) - Tieto Tech Consulting",
                    "url": "https://www.linkedin.com/jobs/view/4479025464",
                    "urlAliases": ["https://www.linkedin.com/jobs/view/4479025464"],
                    "source": "jobspy-linkedin",
                    "sources": ["jobspy-linkedin"],
                    "firstSeenAt": old_time,
                    "lastSeenAt": old_time,
                }],
            }))
            rows = [
                {
                    "site": "indeed",
                    "company": "Tietoevry Austria",
                    "title": "Senior QA Automation Engineer",
                    "job_url": "https://at.indeed.com/viewjob?jk=690d62986b6bccda",
                    "location": "Vienna",
                },
                {
                    "site": "google",
                    "company": "Tietoevry",
                    "title": "QA Engineer Python",
                    "job_url": "https://www.indeed.com/viewjob?jk=690d62986b6bccda&from=google",
                    "location": "Vienna",
                },
                {
                    "site": "linkedin",
                    "company": "Tieto",
                    "title": "Test Engineer (m/f/d) - Tieto Tech Consulting",
                    "job_url": "https://www.linkedin.com/jobs/view/4479025464",
                    "location": "Vienna",
                },
            ]
            with patch.object(discovery, "JOBS_FILE", jobs_file), patch.object(
                discovery, "GEOCACHE_FILE", Path(directory) / "geocache.json"
            ), patch.object(discovery, "SITES", ["indeed"]), patch.object(
                discovery, "SEARCHES", ["SDET"]
            ), patch.object(discovery, "scrape_jobs", return_value=SearchResults(rows)), patch.object(
                sys, "argv", ["discoverJobs.py", "--apply"]
            ):
                discovery.main()
            after = json.loads(jobs_file.read_text())

        self.assertEqual(after["count"], 1)
        merged = after["jobs"][0]
        self.assertEqual(merged["id"], "job-indeed-690d62986b6bccda")
        self.assertIn("https://at.indeed.com/viewjob?jk=690d62986b6bccda", merged["urlAliases"])
        self.assertIn("https://www.linkedin.com/jobs/view/4479025464", merged["urlAliases"])
        self.assertEqual(merged["sources"], ["jobspy-linkedin", "jobspy-indeed"])

    def test_deduplicates_against_kept_scraper_jobs_by_id(self):
        with tempfile.TemporaryDirectory() as directory:
            jobs_file = Path(directory) / "jobs.json"
            old_time = "2026-12-09T22:19:39+00:00"
            jobs_file.write_text(json.dumps({
                "lastUpdated": old_time,
                "count": 2,
                "jobs": [
                    {
                        "id": "job-karriere-7914773",
                        "company": "ACP Gruppe",
                        "title": "AI Engineer m, w, d",
                        "url": "https://www.karriere.at/jobs/7914773",
                        "source": "AI Engineer Wien",
                        "firstSeenAt": old_time,
                        "lastSeenAt": old_time,
                    },
                    {
                        "id": "job-karriere-7914773",
                        "company": "ACP IT Solutions",
                        "title": "Applied AI Engineer",
                        "url": "https://www.karriere.at/jobs/7914773",
                        "source": "jobspy-google",
                        "firstSeenAt": old_time,
                        "lastSeenAt": old_time,
                    },
                ],
            }))
            rows = [{
                "site": "google",
                "company": "ACP Holding",
                "title": "Generative AI Engineer",
                "job_url": "https://www.karriere.at/jobs/7914773?utm_source=google",
                "location": "Vienna",
            }]
            with patch.object(discovery, "JOBS_FILE", jobs_file), patch.object(
                discovery, "GEOCACHE_FILE", Path(directory) / "geocache.json"
            ), patch.object(discovery, "SITES", ["google"]), patch.object(
                discovery, "SEARCHES", ["AI engineer"]
            ), patch.object(discovery, "scrape_jobs", return_value=SearchResults(rows)), patch.object(
                sys, "argv", ["discoverJobs.py", "--apply"]
            ):
                discovery.main()
            after = json.loads(jobs_file.read_text())

        self.assertEqual([j["id"] for j in after["jobs"]], ["job-karriere-7914773"])

    def test_clears_stale_salary_max_on_minimum_refresh_and_uses_discovered_baseline(self):
        with tempfile.TemporaryDirectory() as directory:
            jobs_file = Path(directory) / "jobs.json"
            old_time = "2026-12-09T22:19:39+00:00"
            retained_rows = [
                {
                    "id": f"job-linkedin-{i}",
                    "company": f"Retained {i}",
                    "title": "QA Engineer",
                    "url": f"https://www.linkedin.com/jobs/view/{1000 + i}",
                    "source": "jobspy-linkedin",
                    "firstSeenAt": old_time,
                    "lastSeenAt": old_time,
                }
                for i in range(20)
            ]
            retained_rows[0].update({
                "advertisedSalaryMin": 55000,
                "advertisedSalaryMax": 70000,
                "advertisedSalaryCurrency": "EUR",
                "advertisedSalaryPeriod": "year",
                "advertisedSalaryKind": "range",
            })
            jobs_file.write_text(json.dumps({
                "lastUpdated": old_time,
                "lastFullySuccessfulAt": old_time,
                "count": len(retained_rows),
                "jobs": retained_rows,
                "sourceHealth": {"jobspy": {"discovered": 2}},
            }))
            rows = [{
                "site": "linkedin",
                "company": "Retained 0",
                "title": "QA Engineer",
                "job_url": "https://www.linkedin.com/jobs/view/1000",
                "location": "Vienna",
                "min_amount": 75000,
                "max_amount": None,
                "interval": "yearly",
                "currency": "EUR",
            }]
            with patch.object(discovery, "JOBS_FILE", jobs_file), patch.object(
                discovery, "GEOCACHE_FILE", Path(directory) / "geocache.json"
            ), patch.object(discovery, "SITES", ["linkedin"]), patch.object(
                discovery, "SEARCHES", ["QA engineer"]
            ), patch.object(discovery, "scrape_jobs", return_value=SearchResults(rows)), patch.object(
                sys, "argv", ["discoverJobs.py", "--apply"]
            ):
                discovery.main()
            after = json.loads(jobs_file.read_text())

        updated = next(j for j in after["jobs"] if j["id"] == "job-linkedin-0")
        self.assertEqual(updated["advertisedSalaryMin"], 75000)
        self.assertIsNone(updated["advertisedSalaryMax"])
        self.assertEqual(updated["advertisedSalaryKind"], "minimum")
        self.assertFalse(after["sourceHealth"]["jobspy"]["countCliff"])
        self.assertFalse(after["partial"])


class JobSpyMetadataTests(unittest.TestCase):
    def test_normalizes_source_publication_date(self):
        self.assertEqual(normalize_posted_at(date(2026, 8, 3)), "2026-08-03T00:00:00+00:00")
        self.assertIsNone(normalize_posted_at(float("nan")))

    def test_annualizes_austrian_monthly_salary_with_fourteen_payments(self):
        self.assertEqual(annualize_salary(3954, "monthly"), 55356)

    def test_extracts_date_and_advertised_range(self):
        metadata = jobspy_metadata({
            "date_posted": date(2026, 8, 3),
            "interval": "monthly",
            "min_amount": 3888.53,
            "max_amount": 4993.21,
            "currency": "EUR",
            "salary_source": "direct_data",
        }, "indeed")
        self.assertEqual(metadata["publishedAt"], "2026-08-03T00:00:00+00:00")
        self.assertEqual(metadata["advertisedSalaryMin"], 54439)
        self.assertEqual(metadata["advertisedSalaryMax"], 69905)
        self.assertEqual(metadata["advertisedSalaryKind"], "range")


class TrackClassificationTests(unittest.TestCase):
    def test_classifies_four_tracks_and_rejects_noise(self):
        self.assertEqual(discovery.classify_title("Senior SDET (m/w/d)"), "sdet")
        self.assertEqual(discovery.classify_title("Applied AI Engineer"), "ai-eng")
        self.assertEqual(discovery.classify_title("MLOps Engineer"), "ai-eng")
        self.assertEqual(discovery.classify_title("Python Software Engineer"), "swe-python")
        self.assertEqual(discovery.classify_title("Platform Engineer (Kubernetes)"), "swe-platform")
        self.assertEqual(discovery.classify_title("Site Reliability Engineer"), "swe-platform")
        self.assertIsNone(discovery.classify_title("Senior PHP Backend Developer"))
        self.assertIsNone(discovery.classify_title("AI Sales Consultant"))
        self.assertIsNone(discovery.classify_title("Senior Frontend Developer"))
        self.assertEqual(discovery.validate_title("Hardware Test Engineer (w/m/d)")[0], False)
        self.assertEqual(discovery.validate_title("EMC/EMV Test Engineer")[0], False)
        self.assertEqual(discovery.validate_title("QA Engineer - Freelancer")[0], False)
        self.assertEqual(discovery.validate_title("Software Developer - Odoo / Python")[0], False)

    def test_detects_generic_city_only_vienna_addresses(self):
        for addr in ["Wien", "Vienna", "Vienna, Vienna", "Wien, W, AT", "Vienna, Austria", ""]:
            self.assertTrue(discovery.is_generic_vienna_address(addr), addr)
            self.assertEqual(discovery.geocode(addr, {}), (None, None))
        self.assertFalse(discovery.is_generic_vienna_address("Leopoldstadt, 1020 Wien"))
        self.assertFalse(discovery.is_generic_vienna_address("Am Hauptbahnhof 2, 1100 Wien"))


if __name__ == "__main__":
    unittest.main()
