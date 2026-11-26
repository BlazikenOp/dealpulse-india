"""Live data ingestion pipelines and fallback seed dataset for DealPulse India."""

from __future__ import annotations

import logging
import os
import re
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import feedparser
import requests
from dotenv import load_dotenv

from backend.database import add_signal, get_connection, init_db, upsert_startup, utc_now_iso
from backend.scoring import score_all_startups

load_dotenv()

logger = logging.getLogger(__name__)

REQUEST_TIMEOUT = 12
BROWSER_USER_AGENT = (
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) "
    "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36"
)

INDIAN_CITIES = {
    "bengaluru": "Bengaluru",
    "bangalore": "Bengaluru",
    "mumbai": "Mumbai",
    "delhi": "Delhi",
    "new delhi": "Delhi",
    "ncr": "Delhi NCR",
    "gurugram": "Gurugram",
    "gurgaon": "Gurugram",
    "noida": "Noida",
    "hyderabad": "Hyderabad",
    "chennai": "Chennai",
    "pune": "Pune",
    "ahmedabad": "Ahmedabad",
    "jaipur": "Jaipur",
    "kochi": "Kochi",
}

NON_STARTUP_REPO_KEYWORDS = (
    "awesome-",
    "interview",
    "roadmap",
    "leetcode",
    "cheatsheet",
    "tutorial",
    "course",
    "dotfiles",
    "homework",
    "boilerplate",
    "clone",
    "study-guide",
    "100-days",
    "academy",
    "bootcamp",
    "university",
    "college",
    "cse-notes",
    "gtfs",
    "ridership",
    "restaurants",
)

STOPWORD_NAMES = {
    "india",
    "indian",
    "startups",
    "startup",
    "exclusive",
    "breaking",
    "inc42",
    "entrackr",
    "fintech",
    "saas",
    "deeptech",
    "funding",
    "bengaluru",
    "mumbai",
    "delhi",
    "how",
    "why",
    "what",
    "top",
    "this",
    "these",
    "report",
    "govt",
    "sebi",
    "rbi",
    "npci",
}

RSS_FEEDS = [
    ("Inc42", ["https://inc42.com/feed/"]),
    ("Entrackr", ["https://entrackr.com/rss", "https://entrackr.com/feed/"]),
]

SEED_STARTUPS: List[Dict[str, Any]] = [
    {
        "name": "Krutrim Flow",
        "description": "Multilingual enterprise agent orchestration and voice AI stack tuned for 12 Indic languages and low-latency telephony.",
        "website": "https://krutrimflow.in",
        "city": "Bengaluru",
        "sector": "AI / ML",
        "stage": "Seed",
        "source": "GitHub, Hacker News, Seed Dataset",
        "github_stars": 1480,
        "github_forks": 215,
        "hn_points": 142,
        "news_mentions": 2,
        "signals": [
            {
                "signal_type": "github_repo",
                "title": "krutrim-flow/indic-voice-agents: Low-latency Indic speech-to-action SDK",
                "url": "https://github.com/krutrim-flow/indic-voice-agents",
                "metric_value": 1480,
            },
            {
                "signal_type": "hn_post",
                "title": "Show HN: Indic Voice Agents – Sub-350ms Hindi/Tamil enterprise voice AI",
                "url": "https://news.ycombinator.com/item?id=40120001",
                "metric_value": 142,
            },
        ],
    },
    {
        "name": "SetuLedger",
        "description": "Real-time UPI, ONDC, and BBPS automated ledger reconciliation API for Indian B2B marketplaces and NBFCs.",
        "website": "https://setuledger.io",
        "city": "Bengaluru",
        "sector": "Fintech Infra",
        "stage": "Pre-Series A",
        "source": "GitHub, Inc42, Seed Dataset",
        "github_stars": 620,
        "github_forks": 94,
        "hn_points": 68,
        "news_mentions": 2,
        "signals": [
            {
                "signal_type": "rss_news",
                "title": "SetuLedger Raises $2.4M Pre-Series A to Automate UPI & ONDC Settlement Reconciliation",
                "url": "https://inc42.com/buzz/setuledger-pre-series-a",
                "metric_value": 2400000,
            },
            {
                "signal_type": "github_repo",
                "title": "setuledger/upi-recon-engine: High-throughput NPCI settlement parser",
                "url": "https://github.com/setuledger/upi-recon-engine",
                "metric_value": 620,
            },
        ],
    },
    {
        "name": "VajraCompute",
        "description": "GPU inference compiler and spot-cluster scheduler cutting LLM serving costs by 55% for Indian SaaS teams.",
        "website": "https://vajracompute.ai",
        "city": "Hyderabad",
        "sector": "DeepTech",
        "stage": "Seed",
        "source": "GitHub, Hacker News, Seed Dataset",
        "github_stars": 2150,
        "github_forks": 310,
        "hn_points": 195,
        "news_mentions": 1,
        "signals": [
            {
                "signal_type": "github_repo",
                "title": "vajracompute/vajra-infer: TensorRT-compatible quantization runtime",
                "url": "https://github.com/vajracompute/vajra-infer",
                "metric_value": 2150,
            },
            {
                "signal_type": "hn_post",
                "title": "Launch HN: VajraCompute (YC W25) – Spot-aware GPU inference router",
                "url": "https://news.ycombinator.com/item?id=40120002",
                "metric_value": 195,
            },
        ],
    },
    {
        "name": "Zentriq Compliance",
        "description": "Automated DPDP Act privacy governance, RBI audit readiness, and SOC2 evidence collection for Indian fintechs.",
        "website": "https://zentriq.in",
        "city": "Mumbai",
        "sector": "B2B SaaS",
        "stage": "Seed",
        "source": "Entrackr, GitHub, Seed Dataset",
        "github_stars": 340,
        "github_forks": 48,
        "hn_points": 32,
        "news_mentions": 2,
        "signals": [
            {
                "signal_type": "rss_news",
                "title": "Zentriq Compliance Bags $1.8M Seed Round for DPDP & RBI Tech Audit Automation",
                "url": "https://entrackr.com/2025/02/zentriq-compliance-seed",
                "metric_value": 1800000,
            }
        ],
    },
    {
        "name": "NadiOps",
        "description": "Open-source eBPF observability and Kubernetes cost attribution agent built for high-scale consumer apps.",
        "website": "https://nadiops.dev",
        "city": "Bengaluru",
        "sector": "DevTools",
        "stage": "Pre-Seed",
        "source": "GitHub, Hacker News, Seed Dataset",
        "github_stars": 1120,
        "github_forks": 135,
        "hn_points": 114,
        "news_mentions": 0,
        "signals": [
            {
                "signal_type": "github_repo",
                "title": "nadiops/nadi-ebpf: Zero-instrumentation service topology mapper",
                "url": "https://github.com/nadiops/nadi-ebpf",
                "metric_value": 1120,
            }
        ],
    },
    {
        "name": "PranaGrid",
        "description": "AI-driven battery swapping telemetry and commercial EV fleet dispatch SaaS for Tier-1/Tier-2 logistics.",
        "website": "https://pranagrid.com",
        "city": "Gurugram",
        "sector": "ClimateTech",
        "stage": "Seed",
        "source": "Inc42, Seed Dataset",
        "github_stars": 145,
        "github_forks": 22,
        "hn_points": 0,
        "news_mentions": 2,
        "signals": [
            {
                "signal_type": "rss_news",
                "title": "PranaGrid Secures $3.1M Seed Funding to Scale Commercial EV Fleet Telemetry",
                "url": "https://inc42.com/buzz/pranagrid-seed-ev-telemetry",
                "metric_value": 3100000,
            }
        ],
    },
    {
        "name": "KavachAuth",
        "description": "Device-bound passkey and SIM-swap fraud prevention SDK engineered for Indian UPI & wealth-tech apps.",
        "website": "https://kavachauth.dev",
        "city": "Mumbai",
        "sector": "Fintech Infra",
        "stage": "Pre-Seed",
        "source": "GitHub, Hacker News, Seed Dataset",
        "github_stars": 780,
        "github_forks": 92,
        "hn_points": 88,
        "news_mentions": 1,
        "signals": [
            {
                "signal_type": "hn_post",
                "title": "Show HN: KavachAuth – Open-source WebAuthn + SIM-integrity SDK for Indian fintech",
                "url": "https://news.ycombinator.com/item?id=40120003",
                "metric_value": 88,
            }
        ],
    },
    {
        "name": "SutraDB",
        "description": "Serverless hybrid vector-and-SQLite embedded engine for edge AI applications and local-first B2B tools.",
        "website": "https://sutradb.com",
        "city": "Chennai",
        "sector": "DevTools",
        "stage": "Pre-Seed",
        "source": "GitHub, Hacker News, Seed Dataset",
        "github_stars": 1690,
        "github_forks": 188,
        "hn_points": 164,
        "news_mentions": 0,
        "signals": [
            {
                "signal_type": "github_repo",
                "title": "sutradb/sutradb: Embedded HNSW vector index inside SQLite WAL",
                "url": "https://github.com/sutradb/sutradb",
                "metric_value": 1690,
            }
        ],
    },
    {
        "name": "ArogyaScribe",
        "description": "ABDM-compliant clinical copilot converting doctor-patient consultations into structured EHR & insurance codes.",
        "website": "https://arogyascribe.ai",
        "city": "Bengaluru",
        "sector": "HealthTech",
        "stage": "Seed",
        "source": "Entrackr, Seed Dataset",
        "github_stars": 95,
        "github_forks": 14,
        "hn_points": 24,
        "news_mentions": 2,
        "signals": [
            {
                "signal_type": "rss_news",
                "title": "ArogyaScribe Nets $2M Seed to Expand ABDM-Compliant Clinical AI Across 400 Clinics",
                "url": "https://entrackr.com/2025/03/arogyascribe-seed",
                "metric_value": 2000000,
            }
        ],
    },
    {
        "name": "DhvaniOps",
        "description": "Autonomous QA and regression testing platform for GST, ERP, and enterprise fintech workflows.",
        "website": "https://dhvaniops.ai",
        "city": "Pune",
        "sector": "B2B SaaS",
        "stage": "Pre-Series A",
        "source": "GitHub, Inc42, Seed Dataset",
        "github_stars": 510,
        "github_forks": 67,
        "hn_points": 45,
        "news_mentions": 1,
        "signals": [
            {
                "signal_type": "github_repo",
                "title": "dhvaniops/gst-flow-tester: Deterministic API contract verifier for Indian ERPs",
                "url": "https://github.com/dhvaniops/gst-flow-tester",
                "metric_value": 510,
            }
        ],
    },
]


def infer_city(text: str, default: str = "Bengaluru") -> str:
    """Detect an Indian tech hub city from free text."""
    lower = (text or "").lower()
    for token, canonical in INDIAN_CITIES.items():
        if re.search(rf"\b{re.escape(token)}\b", lower):
            return canonical
    return default


def infer_sector(text: str, topics: Optional[List[str]] = None) -> str:
    """Classify startup sector using keyword/topic heuristics."""
    combined = f"{text or ''} {' '.join(topics or [])}".lower()

    if any(k in combined for k in ("fintech infra", "upi", "npci", "ondc", "bbps", "payment infra", "account aggregator", "kyc", "reconciliation", "ledger")):
        return "Fintech Infra"
    if any(k in combined for k in ("agent", "llm", "genai", "generative ai", "voice ai", "machine learning", "artificial intelligence", " ai ", "rag", "mlops")):
        return "AI / ML"
    if any(k in combined for k in ("devtools", "developer tool", "cli", "sdk", "observability", "ebpf", "kubernetes", "compiler", "open-source", "database", "testing")):
        return "DevTools"
    if any(k in combined for k in ("deeptech", "robotics", "quantum", "semiconductor", "space", "drone", "hardware", "gpu", "chip", "biotech")):
        return "DeepTech"
    if any(k in combined for k in ("b2b saas", "saas", "erp", "crm", "workflow", "compliance", "hrtech", "automation", "enterprise software")):
        return "B2B SaaS"
    if any(k in combined for k in ("fintech", "lending", "nbfc", "wealthtech", "insurtech", "neobank", "credit", "payments")):
        return "Fintech"
    if any(k in combined for k in ("climate", "ev ", "electric vehicle", "solar", "battery", "clean energy", "carbon")):
        return "ClimateTech"
    if any(k in combined for k in ("health", "clinical", "medtech", "abdm", "pharma", "diagnostics")):
        return "HealthTech"
    if any(k in combined for k in ("logistics", "supply chain", "fleet", "freight", "warehousing")):
        return "LogisticsTech"
    if any(k in combined for k in ("edtech", "skilling", "learning")):
        return "EdTech"
    if any(k in combined for k in ("d2c", "ecommerce", "e-commerce", "quick commerce", "consumer")):
        return "D2C"
    return "B2B SaaS"


def infer_stage(text: str, default: str = "Seed") -> str:
    """Detect funding stage from headline/description keywords."""
    lower = (text or "").lower()
    if "pre-series a" in lower or "pre series a" in lower:
        return "Pre-Series A"
    if "pre-seed" in lower or "pre seed" in lower:
        return "Pre-Seed"
    if "series b" in lower:
        return "Series B"
    if "series a" in lower:
        return "Series A"
    if "seed" in lower:
        return "Seed"
    if "angel" in lower:
        return "Angel"
    if "yc " in lower or "y combinator" in lower or "show hn" in lower:
        return "Pre-Seed"
    return default


def _clean_repo_startup_name(repo_full_name: str, owner_login: str, owner_type: str) -> str:
    """Derive a clean startup name from GitHub owner/repo."""
    repo_name = repo_full_name.split("/")[-1]
    base = owner_login if owner_type == "Organization" else repo_name
    cleaned = re.sub(r"[-_]+", " ", base).strip()
    # Preserve PascalCase / acronyms if already mixed case, otherwise title-case
    if cleaned.islower() or cleaned.isupper():
        return cleaned.title()
    return cleaned


def _is_startup_candidate_repo(repo: Dict[str, Any]) -> bool:
    """Filter out tutorials, awesome lists, and personal dotfiles."""
    name = (repo.get("name") or "").lower()
    desc = (repo.get("description") or "").lower()
    if repo.get("fork"):
        return False
    if any(bad in name or bad in desc for bad in NON_STARTUP_REPO_KEYWORDS):
        return False
    return bool(desc.strip())


def fetch_github_startups(max_items: int = 12) -> Tuple[List[Dict[str, Any]], Optional[str]]:
    """Fetch active repositories and orgs linked to Indian tech hubs via GitHub REST API."""
    token = os.getenv("GITHUB_TOKEN", "").strip()
    headers = {
        "Accept": "application/vnd.github+json",
        "User-Agent": "DealPulse-India-Tracker/1.0",
    }
    if token:
        headers["Authorization"] = f"Bearer {token}"

    results: List[Dict[str, Any]] = []
    seen_names: set = set()

    queries = [
        ("upi fintech stars:>20", "Bengaluru"),
        ("topic:ai india stars:>40", "Bengaluru"),
        ("topic:fintech india stars:>20", "Mumbai"),
        ("topic:devtools india stars:>30", "Bengaluru"),
    ]

    org_hubs = [
        ("location:Bengaluru type:org", "Bengaluru"),
        ("location:Mumbai type:org", "Mumbai"),
        ("location:Hyderabad type:org", "Hyderabad"),
        ("location:Gurugram type:org", "Gurugram"),
    ]

    try:
        # 1. Query GitHub orgs explicitly headquartered in Indian tech hubs (highest signal)
        for org_query, hub_city in org_hubs:
            if len(results) >= max_items:
                break
            org_resp = requests.get(
                "https://api.github.com/search/users",
                params={"q": org_query, "sort": "repositories", "per_page": 6},
                headers=headers,
                timeout=REQUEST_TIMEOUT,
            )
            if org_resp.status_code in (403, 429):
                return results, f"GitHub rate limit reached ({org_resp.status_code})"
            if org_resp.status_code != 200:
                continue

            for org in org_resp.json().get("items", [])[:3]:
                login = org.get("login")
                if not login or any(bad in login.lower() for bad in NON_STARTUP_REPO_KEYWORDS):
                    continue
                repos_resp = requests.get(
                    f"https://api.github.com/orgs/{login}/repos",
                    params={"sort": "updated", "per_page": 4},
                    headers=headers,
                    timeout=REQUEST_TIMEOUT,
                )
                if repos_resp.status_code in (403, 429):
                    return results, f"GitHub rate limit reached ({repos_resp.status_code})"
                if repos_resp.status_code != 200:
                    continue
                org_repos = sorted(
                    repos_resp.json(),
                    key=lambda r: int(r.get("stargazers_count") or 0),
                    reverse=True,
                )
                for repo in org_repos:
                    if not _is_startup_candidate_repo(repo) or int(repo.get("stargazers_count") or 0) < 20:
                        continue
                    startup_name = _clean_repo_startup_name(repo.get("full_name", login), login, "Organization")
                    if startup_name.lower() in seen_names:
                        continue
                    seen_names.add(startup_name.lower())
                    desc = (repo.get("description") or "").strip()
                    topics = repo.get("topics") or []
                    stars = int(repo.get("stargazers_count") or 0)
                    forks = int(repo.get("forks_count") or 0)
                    results.append(
                        {
                            "name": startup_name,
                            "description": desc[:400],
                            "website": (repo.get("homepage") or "").strip() or repo.get("html_url", ""),
                            "city": infer_city(desc, default=hub_city),
                            "sector": infer_sector(desc, topics=topics),
                            "stage": "Seed" if stars >= 300 else "Pre-Seed",
                            "source": "GitHub",
                            "github_stars": stars,
                            "github_forks": forks,
                            "hn_points": 0,
                            "news_mentions": 0,
                            "signals": [
                                {
                                    "signal_type": "github_repo",
                                    "title": f"{repo.get('full_name')}: {desc[:120]}",
                                    "url": repo.get("html_url", ""),
                                    "metric_value": stars,
                                    "detected_at": repo.get("pushed_at") or utc_now_iso(),
                                }
                            ],
                        }
                    )
                    break

        # 2. Supplement with topic-focused repository search
        for query, default_city in queries:
            if len(results) >= max_items:
                break
            resp = requests.get(
                "https://api.github.com/search/repositories",
                params={"q": query, "sort": "stars", "order": "desc", "per_page": 10},
                headers=headers,
                timeout=REQUEST_TIMEOUT,
            )
            if resp.status_code in (403, 429):
                return results, f"GitHub rate limit reached ({resp.status_code})"
            if resp.status_code != 200:
                continue
            items = resp.json().get("items", [])

            for repo in items:
                if not _is_startup_candidate_repo(repo):
                    continue
                owner = repo.get("owner") or {}
                owner_login = owner.get("login", "")
                owner_type = owner.get("type", "User")
                full_name = repo.get("full_name", "")
                startup_name = _clean_repo_startup_name(full_name, owner_login, owner_type)
                key = startup_name.lower()
                if not startup_name or key in seen_names:
                    continue
                seen_names.add(key)

                desc = (repo.get("description") or "").strip()
                topics = repo.get("topics") or []
                combined_text = f"{full_name} {desc} {' '.join(topics)}"
                city = infer_city(combined_text, default=default_city)
                sector = infer_sector(combined_text, topics=topics)
                stars = int(repo.get("stargazers_count") or 0)
                forks = int(repo.get("forks_count") or 0)
                homepage = (repo.get("homepage") or "").strip()
                repo_url = repo.get("html_url") or ""

                results.append(
                    {
                        "name": startup_name,
                        "description": desc[:400],
                        "website": homepage if homepage.startswith("http") else repo_url,
                        "city": city,
                        "sector": sector,
                        "stage": "Seed" if stars >= 300 else "Pre-Seed",
                        "source": "GitHub",
                        "github_stars": stars,
                        "github_forks": forks,
                        "hn_points": 0,
                        "news_mentions": 0,
                        "signals": [
                            {
                                "signal_type": "github_repo",
                                "title": f"{full_name}: {desc[:120]}",
                                "url": repo_url,
                                "metric_value": stars,
                                "detected_at": repo.get("pushed_at") or utc_now_iso(),
                            }
                        ],
                    }
                )
                if len(results) >= max_items:
                    return results, None

        return results, None
    except requests.RequestException as exc:
        logger.warning("GitHub ingestion failed: %s", exc)
        return results, f"GitHub fetch error: {exc}"


def _extract_hn_startup_name(title: str) -> Optional[str]:
    """Extract startup/product name from Show HN / Launch HN titles."""
    match = re.match(
        r"^(?:Show HN|Launch HN)\s*:\s*([^(–—\-:|]+?)(?:\s*\([^)]*\))?\s*(?:[–—\-:|]|$)",
        title.strip(),
        flags=re.IGNORECASE,
    )
    if match:
        candidate = match.group(1).strip(" .,:;")
        if 2 <= len(candidate) <= 45 and candidate.lower() not in STOPWORD_NAMES:
            return candidate
    return None


def fetch_hackernews_startups(max_items: int = 12) -> Tuple[List[Dict[str, Any]], Optional[str]]:
    """Fetch Show HN / Launch HN posts relevant to India, UPI, SaaS, AI, or YC."""
    queries = [
        ("Show HN India", "(show_hn,story)"),
        ("Launch HN India", "story"),
        ("Show HN UPI", "(show_hn,story)"),
        ("Launch HN YC AI", "story"),
    ]
    results: List[Dict[str, Any]] = []
    seen_ids: set = set()
    seen_names: set = set()

    try:
        for query_text, tags in queries:
            resp = requests.get(
                "https://hn.algolia.com/api/v1/search",
                params={"query": query_text, "tags": tags, "hitsPerPage": 15},
                headers={"User-Agent": BROWSER_USER_AGENT},
                timeout=REQUEST_TIMEOUT,
            )
            resp.raise_for_status()
            hits = resp.json().get("hits", [])

            for hit in hits:
                obj_id = hit.get("objectID")
                if not obj_id or obj_id in seen_ids:
                    continue
                seen_ids.add(obj_id)

                title = (hit.get("title") or "").strip()
                points = int(hit.get("points") or 0)
                if points < 5 or not title:
                    continue

                # Ensure it's a product launch or India-relevant startup post
                lower_title = title.lower()
                is_launch = lower_title.startswith("show hn:") or lower_title.startswith("launch hn:")
                if not is_launch:
                    continue

                startup_name = _extract_hn_startup_name(title)
                if not startup_name or startup_name.lower() in seen_names:
                    continue

                story_url = (hit.get("url") or "").strip()
                hn_url = f"https://news.ycombinator.com/item?id={obj_id}"
                combined = f"{title} {story_url}"
                if not any(
                    kw in combined.lower()
                    for kw in ("india", "bengaluru", "bangalore", "mumbai", "delhi", "hyderabad", "upi", "indic", "yc ")
                ):
                    continue

                seen_names.add(startup_name.lower())
                results.append(
                    {
                        "name": startup_name,
                        "description": title,
                        "website": story_url or hn_url,
                        "city": infer_city(combined, default="Bengaluru"),
                        "sector": infer_sector(combined),
                        "stage": infer_stage(combined, default="Pre-Seed"),
                        "source": "Hacker News",
                        "github_stars": 0,
                        "github_forks": 0,
                        "hn_points": points,
                        "news_mentions": 0,
                        "signals": [
                            {
                                "signal_type": "hn_post",
                                "title": title,
                                "url": hn_url,
                                "metric_value": points,
                                "detected_at": hit.get("created_at") or utc_now_iso(),
                            }
                        ],
                    }
                )
                if len(results) >= max_items:
                    return results, None

        return results, None
    except requests.RequestException as exc:
        logger.warning("Hacker News ingestion failed: %s", exc)
        return results, f"Hacker News fetch error: {exc}"


def _extract_rss_company_name(headline: str) -> Optional[str]:
    """Extract startup company name from funding/launch news headlines using regex."""
    cleaned = re.sub(r"^(?:Exclusive|Breaking|Watch|Report)\s*:\s*", "", headline.strip(), flags=re.IGNORECASE)
    patterns = [
        r"^([A-Z][A-Za-z0-9&.\-]+(?:\s+[A-Z][A-Za-z0-9&.\-]+){0,2})\s+(?:Raises|Secures|Bags|Closes|Nets|Scoops|Mops Up|Picks Up|Launches|Unveils|Rolls Out|Introduces)\b",
        r"^(?:Fintech|AI|SaaS|Deeptech|Healthtech|Edtech|EV)\s+Startup\s+([A-Z][A-Za-z0-9&.\-]+(?:\s+[A-Z][A-Za-z0-9&.\-]+){0,2})\b",
    ]
    for pattern in patterns:
        match = re.search(pattern, cleaned)
        if match:
            candidate = match.group(1).strip(" ,.:;-'\"")
            words = [w.lower() for w in candidate.split()]
            if 2 <= len(candidate) <= 40 and not any(w in STOPWORD_NAMES for w in words):
                return candidate
    return None


def fetch_rss_startups(max_items_per_feed: int = 10) -> Tuple[List[Dict[str, Any]], List[str]]:
    """Fetch recent startup & funding mentions from Inc42 and Entrackr RSS feeds."""
    results: List[Dict[str, Any]] = []
    errors: List[str] = []
    seen_names: Dict[str, Dict[str, Any]] = {}

    funding_or_launch_re = re.compile(
        r"\b(raises|secures|bags|closes|nets|scoops|seed|pre-seed|series a|funding|launches|ai|saas|fintech|deeptech|startup)\b",
        flags=re.IGNORECASE,
    )

    for source_name, feed_urls in RSS_FEEDS:
        try:
            resp = None
            last_exc: Optional[Exception] = None
            for feed_url in feed_urls:
                try:
                    candidate_resp = requests.get(
                        feed_url,
                        headers={"User-Agent": BROWSER_USER_AGENT, "Accept": "application/rss+xml, application/xml, text/xml"},
                        timeout=REQUEST_TIMEOUT,
                    )
                    candidate_resp.raise_for_status()
                    resp = candidate_resp
                    break
                except Exception as exc:
                    last_exc = exc
            if resp is None:
                raise last_exc or RuntimeError(f"Failed to fetch {source_name} RSS feed")

            parsed = feedparser.parse(resp.content)
            count = 0

            for entry in parsed.entries:
                title = (entry.get("title") or "").strip()
                link = (entry.get("link") or "").strip()
                summary = re.sub(r"<[^>]+>", " ", entry.get("summary") or "").strip()
                summary = re.sub(r"\s+", " ", summary)
                combined = f"{title} {summary}"

                if not title or not funding_or_launch_re.search(combined):
                    continue

                company = _extract_rss_company_name(title)
                if not company:
                    continue

                key = company.lower()
                signal = {
                    "signal_type": "rss_news",
                    "title": f"[{source_name}] {title}",
                    "url": link,
                    "metric_value": 1,
                    "detected_at": utc_now_iso(),
                }

                if key in seen_names:
                    seen_names[key]["news_mentions"] += 1
                    seen_names[key]["signals"].append(signal)
                    continue

                item = {
                    "name": company,
                    "description": (summary or title)[:360],
                    "website": link,
                    "city": infer_city(combined, default="Bengaluru"),
                    "sector": infer_sector(combined),
                    "stage": infer_stage(combined, default="Seed"),
                    "source": source_name,
                    "github_stars": 0,
                    "github_forks": 0,
                    "hn_points": 0,
                    "news_mentions": 1,
                    "signals": [signal],
                }
                seen_names[key] = item
                results.append(item)
                count += 1
                if count >= max_items_per_feed:
                    break
        except Exception as exc:
            logger.warning("RSS ingestion failed for %s: %s", source_name, exc)
            errors.append(f"{source_name} RSS error: {exc}")

    return results, errors


def _persist_batch(conn: Any, items: List[Dict[str, Any]]) -> Tuple[int, int, int]:
    """Upsert a batch of startup dicts and their signals into SQLite."""
    created_count = 0
    updated_count = 0
    signals_added = 0

    for item in items:
        startup_id, created = upsert_startup(conn, item)
        if created:
            created_count += 1
        else:
            updated_count += 1

        for sig in item.get("signals", []):
            inserted = add_signal(
                conn,
                startup_id=startup_id,
                signal_type=sig.get("signal_type", "external_signal"),
                title=sig.get("title", item["name"]),
                url=sig.get("url", ""),
                metric_value=float(sig.get("metric_value") or 0),
                detected_at=sig.get("detected_at"),
            )
            if inserted:
                signals_added += 1

    return created_count, updated_count, signals_added


def run_ingestion_pipeline(db_path: Optional[Path] = None, include_seed_fallback: bool = True) -> Dict[str, Any]:
    """Run all live fetchers, apply seed fallback if needed, and re-score all startups."""
    init_db(db_path)

    warnings: List[str] = []
    gh_items, gh_err = fetch_github_startups()
    if gh_err:
        warnings.append(gh_err)

    hn_items, hn_err = fetch_hackernews_startups()
    if hn_err:
        warnings.append(hn_err)

    rss_items, rss_errs = fetch_rss_startups()
    warnings.extend(rss_errs)

    live_items = gh_items + hn_items + rss_items

    with get_connection(db_path) as conn:
        created_total, updated_total, signals_total = _persist_batch(conn, live_items)

        existing_count = conn.execute("SELECT COUNT(*) AS cnt FROM startups").fetchone()["cnt"]
        seed_used = False
        if include_seed_fallback and (existing_count < 10 or len(live_items) < 5):
            seed_created, seed_updated, seed_signals = _persist_batch(conn, SEED_STARTUPS)
            created_total += seed_created
            updated_total += seed_updated
            signals_total += seed_signals
            seed_used = True

        scored_total = score_all_startups(conn)
        final_count = conn.execute("SELECT COUNT(*) AS cnt FROM startups").fetchone()["cnt"]

    return {
        "status": "ok",
        "sources": {
            "github_fetched": len(gh_items),
            "hackernews_fetched": len(hn_items),
            "rss_fetched": len(rss_items),
            "seed_fallback_applied": seed_used,
        },
        "startups_created": created_total,
        "startups_updated": updated_total,
        "signals_added": signals_total,
        "startups_scored": scored_total,
        "total_startups": final_count,
        "warnings": warnings,
    }


if __name__ == "__main__":
    summary = run_ingestion_pipeline()
    print("DealPulse India ingestion complete:")
    for k, v in summary.items():
        print(f"  {k}: {v}")
