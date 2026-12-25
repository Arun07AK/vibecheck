# VibeCheck

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
[![Author: Arun AK](https://img.shields.io/badge/Author-Arun%20AK-00F0FF)](https://github.com/Arun07AK)
[![Eclipse 6.0](https://img.shields.io/badge/Eclipse%206.0-Top%2027%2F258-FF4ECD)](https://github.com/Arun07AK/vibecheck)

**AI-Powered Code Auditor for Vibe-Coded Apps**

Scan. Simulate. Learn. Fix.

> **Created and engineered by [Arun AK](https://github.com/Arun07AK)** — sole engineer of the technical product. Built end-to-end at Eclipse 6.0 (ACM Thapar, April 2026). See [CONTRIBUTORS.md](CONTRIBUTORS.md) for full team credits.

VibeCheck is a security audit platform that scans AI-generated codebases for vulnerabilities, simulates real user attacks using an AI-driven browser, and generates actionable fix prompts.

## Problem

AI writes 80% of new code. 24.7% of it has security flaws. 19.7% of AI-suggested packages don't even exist on npm. Tools like Cursor and Copilot let anyone build apps in minutes — but nobody's checking if that code is safe to ship.

## What VibeCheck Does

1. **4 Static Scanners** — Secrets (20+ patterns; stored and shown shortened, like `sk-proj-****wxyz`), Dependencies (OSV.dev CVEs + hallucinated packages), PII (email, phone, Aadhaar, SSN), Code Smells (eval, empty catch, XSS, SQL injection)
2. **AI Simulation** — Playwright MCP gives Claude Sonnet 4.6 direct browser control (21 tools). The AI navigates the app, types XSS payloads, clicks buttons, and verifies vulnerabilities in real-time. Simulation installs and runs the scanned repo's own code on your machine, so only turn it on for repos you trust.
3. **Scoring** — 0-100 score with letter grade (A+ to F) and verdict (GO / WARNING / NO-GO)
4. **5 AI Agents** — Security, UX, Performance, Scalability, Production Readiness — each generates copy-paste fix prompts
5. **Knowledge Base** — Learns from every scan. 34 repos scanned, 50 patterns, 11,540+ issues tracked.
6. **GitHub Action** — Auto-generated CI config. One file, every commit audited.

## Tech Stack

| Layer | Technology |
|-------|-----------|
| Frontend | React, Tailwind CSS, Vite, Lucide Icons |
| Backend | Node.js, Express |
| AI Simulation | Playwright MCP, Claude Sonnet 4.6 (Anthropic API) |
| AI Agents | Claude Haiku 4.5 (Anthropic API) |
| Database | SQLite (better-sqlite3) |
| CVE Data | OSV.dev API |
| CI/CD | GitHub Actions |

## Setup

```bash
# Install
cd server && npm install && cd ../client && npm install && cd ..

# Run (requires ANTHROPIC_API_KEY for AI features)
ANTHROPIC_API_KEY=your-key npm run dev

# Frontend: http://localhost:5173
# Backend: http://localhost:3001
```

The server listens on `127.0.0.1` only and answers only its own page and command-line tools. To run it for others, set:

| Variable | Default | Meaning |
|----------|---------|---------|
| `VIBECHECK_HOST` | `127.0.0.1` | Address to listen on, e.g. `0.0.0.0` |
| `VIBECHECK_CLIENT_ORIGIN` | `http://localhost:5173` | Address people open the page at, e.g. `https://vibecheck.example.com`. Separate several with commas |

There is no login: anyone who can open the page can scan and read folders on that machine.

> **Note:** The AI Simulation and AI Agents features require your own Anthropic API key. The static scanners (secrets, dependencies, PII, code smells), scoring, and knowledge base work without it. Without a key, the agents show generic checklists that are marked as templates. Get a key at [console.anthropic.com](https://console.anthropic.com).

## API Endpoints

| Endpoint | Method | Description |
|----------|--------|-------------|
| `/api/scan` | POST | Scan a public GitHub, GitLab or Bitbucket repo by its `https://` address |
| `/api/scan-local` | POST | Scan local directory |
| `/api/scan/:id` | GET | Load saved scan |
| `/api/scan/:id/files` | GET | Heatmap file data |
| `/api/agents/analyze` | POST | Run 5 AI agents |
| `/api/badge/:id` | GET | SVG badge |
| `/api/history` | GET | Past scans |
| `/api/patterns` | GET | Knowledge base |
| `/api/stats` | GET | Total scans, issues and patterns |
| `/api/health` | GET | Health check |

## What Makes Us Different

| Feature | SonarQube | Snyk | ESLint | VibeCheck |
|---------|-----------|------|--------|-----------|
| Static scanning | Yes | Yes | Yes | Yes |
| Runtime simulation | No | No | No | Yes — AI drives a real browser |
| AI-guided testing | No | No | No | Yes — Claude Sonnet 4.6 via MCP |
| Knowledge base | No | No | No | Yes — learns from every scan |
| Fix generation | No | Partial | No | Yes — 5 AI agents |
| CI/CD integration | Yes | Yes | Yes | Yes — auto-generated GitHub Action |
| Hallucinated package detection | No | No | No | Yes |

## Team

**Pipped Pipers** — Eclipse 6.0, ACM Thapar Student Chapter

Arun AK | Dev Ariwala | Yash Jag | Abhijay | Adaa
