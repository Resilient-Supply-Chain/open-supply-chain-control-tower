# Maintainer notes

Operational detail, repository conventions and the open issue list. The
[`README`](README.md) is the front door for people arriving at the project;
this file is for the people working on it.

> This repository is public. Nothing here is private — it is separated from the
> README for prominence and tone, not for confidentiality. Credentials,
> unpublished data and anything genuinely sensitive do not belong in this
> repository at all.

---

## Status

| Component | State |
|---|---|
| Dashboard (`apps/dashboard`) | Working — static build on Vercel at https://oact-dashboard.vercel.app/ |
| Risk + impact models (`risk-model`) | Working — trained, evaluated, predictions committed |
| Project site (`docs/`) | Working — auto-publishes to GitHub Pages from `main` |
| Manuscript (`paper.md`) | Draft, not yet submitted |
| Agent / chatbot (`apps/agent`) | Unfinished — demo mode only |
| Deployment | Vercel deploys from Git; the legacy App Runner workflow is archived in `apps/dashboard/legacy/aws-app-runner/` |
| Map rendering | Working — Leaflet + OpenStreetMap tiles, no API key |
| Precipitation inputs | Under review — ERA5 totals look too low (see *Known issues*) |

---

## Scope and limitations

**What is deployed is a demonstration, not an operating system.** It replays one
historical event — the January 2023 California atmospheric-river cluster. The
specifics below are verifiable from the code, and the README deliberately keeps
them out of the front page.

**A fixed window.** `data/dates.json` lists 121 days, December 2022 through March
2023. There is nothing outside that range to select.

**Precomputed, not live.** The dashboard is a static site.
`apps/dashboard/scripts/build-site.mjs` joins the committed model predictions
with the model's input features at build time and writes one JSON file per
day. Nothing runs inference at request time, and nothing connects to a live
weather, hydrology or outage feed. The model scores shown are mostly in-sample:
the risk model was trained on 80% of the same county-days.

**One state, one season.** Both models are trained on California, December 2022
– March 2023, on 224 positive cases out of 7,018 county-days. Generalization to
other geographies or seasons is untested.

**The risk model is not probability-calibrated.** Scores are usable for ranking
counties against each other, not as absolute probabilities.

**The dashboard ranks by P̂(x) only.** The conditional-impact model's
predictions (`pred_total_customers_xgb`) exist only for the 224 county-days on
which an outage was recorded, so `P̂(x) × I(x)` cannot be formed ahead of time
for every county-day. The dashboard therefore shows likelihood and the
observed hazards, and does not display I(x).

**The agent is not part of the demo.** `apps/agent` does not run in the deployed
service. See *Known issues* for what is unfinished in it.

**No test suite**, and no CI running one.

### Why a replay

The replay is a deliberate choice at this stage rather than a shortcut. It
exercises the entire path — ingestion, scoring, explanation, interface —
against an event whose actual outcome is known, without requiring production
data agreements or real-time integrations. What it establishes is that the
method runs end to end and that its outputs are auditable. What it does not
establish is behaviour under live conditions, which is a separate claim this
project does not make.

### What each roadmap item requires

| Item | Requires |
|---|---|
| Live data ingestion | Scheduled ETL against NOAA, USGS and ERA5; a feature store; inference at request time rather than committed predictions |
| Coverage beyond CA / one season | Retraining on more states and seasons; EAGLE-I outage labels for those regions |
| Trustworthy absolute risk numbers | Probability calibration on the risk model |
| Multi-agent explanation layer | Finishing `apps/agent` — see *Known issues* |
| Corridor route actions, transport overlays, economic modules | Not started |

---

## Running it locally

The dashboard runs from a clean checkout in two commands. **The build context is
the repository root** — the build stage needs both the app and the data files
`build-site.mjs` reads.

```bash
docker build -f apps/dashboard/Dockerfile -t osct-web .
docker run --rm -p 3000:3000 osct-web
```

Open http://localhost:3000.

Without Docker (Node 20):

```bash
cd apps/dashboard && npm ci && npm run build && npm start
```

`npm run build` compiles the TypeScript and assembles `apps/dashboard/site/`, a
plain static folder. `npm start` serves it with Express; any static file server
works too.

The agent, which is unfinished, runs from the repository root:

```bash
pip install -r apps/agent/requirements.txt
cp apps/agent/.env.example apps/agent/.env    # then fill in keys
python apps/agent/main.py
```

### API

The page fetches static files; the Express server also exposes them under
`/api` for backward compatibility.

| Static file | `/api` route | Built from |
|---|---|---|
| `data/dates.json` | `/api/dates` | Replay dates, default day, display thresholds |
| `data/risks/<date>.json` | `/api/risks?date=` | `risk-model/outputs/combined_risk_and_impact_predictions.csv` joined with `risk-model/data/features/california_risk_model_data_dec2022_mar2023.csv` |
| `data/highways.json` | `/api/highways` | `apps/dashboard/data/highways_caltrans.geojson`, split by county |

### Regenerating highway geometry

```bash
python apps/dashboard/tools/fetch_caltrans_highways.py
```

Downloads Caltrans State Highway Network postmiles for the eight corridors and
rewrites `apps/dashboard/data/highways_caltrans.geojson` (committed, so builds
never need the network). `apps/dashboard/legacy/` holds the previous dashboard's
county signal files, `highways.json` and the two tools that generated them; the
current dashboard no longer reads any of it.

---

## Repository conventions

**Layout.** The repository is split by module, and each module keeps its own data:

| Module | Code | Data |
|---|---|---|
| Risk models | `risk-model/outage-risk/`, `risk-model/conditional-impact/` (notebooks) | `risk-model/data/` (features, EAGLE-I, OE-417), `risk-model/outputs/` (predictions) |
| Dashboard | `apps/dashboard/` | `apps/dashboard/data/` (highway geometry); reads `risk-model/outputs/` and `risk-model/data/features/` at build time |
| Agent | `apps/agent/` | `apps/agent/data/input/`, `apps/agent/data/output/`; reads `risk-model/outputs/` |
| SR-99 game | `apps/sr99-game/` | `apps/sr99-game/data/raw/sr99_jan2023/`; reads `risk-model/data/features/` |
| Project site | `docs/` | `docs/posters/`, `docs/architecture/` |

Files kept only for reference live in a `legacy/` folder inside the module that
used them: `apps/dashboard/legacy/` (old Google Maps dashboard, its signal files,
the AWS App Runner workflow and scripts, old architecture diagrams) and
`apps/agent/data/legacy/` (old Monterey demo inputs and outputs).

**Cross-module reads are by path.** `apps/dashboard/scripts/build-site.mjs` reads
the risk-model files by repository-relative path (or from `OACT_REPO_ROOT` in the
Docker build); the agent resolves its paths in `apps/agent/src/paths.py`; the
game's build and validation scripts resolve them from the repository root.
Moving a file under `risk-model/outputs/` or `risk-model/data/features/` means
updating those readers and the Dockerfile `COPY` lines.

**`docs/` must stay at `docs/`.** GitHub Pages publishes from `main:/docs`.

**The Docker build context is the repository root**, not `apps/dashboard/`.
Building from inside `apps/dashboard/` fails — the Dockerfile references
`apps/dashboard/` and `risk-model/` by repository-relative path.

**Agent paths live in one place.** `apps/agent/src/paths.py` resolves the
agent's `config/`, `data/` and the risk-model predictions from its own file
location, so the agent can be started from any directory.

---

## Deployment

The live demo is a static site on **Vercel** (project `oact-dashboard`, team
"Lena's projects", Hobby plan): https://oact-dashboard.vercel.app/

- Root directory `apps/dashboard`; build settings come from
  `apps/dashboard/vercel.json` (`npm ci`, `npm run build`, output `site`).
- *Include files outside the root directory* must stay enabled: the build
  reads data files under `risk-model/`.
- Pushes to the production branch deploy automatically; other branches and
  pull requests get preview URLs.

### Legacy host: AWS App Runner

The previous demo URL, `avtmbfenap.us-east-1.awsapprunner.com`, still serves the
old Google Maps version. Printed copies of the UC Open 2026 poster (v3) carry
that URL, so it is left running rather than removed. The poster in `docs/posters/` is
now v4, identical except for the demo URL; its QR code points to the project
site, whose Live Demo link goes to Vercel. The Dockerfile still builds an image of the
current dashboard if App Runner, or any container host, is wanted again.

#### Current state: App Runner deployment is manual, workflow archived

The GitHub Actions workflow **never completed successfully.** The repository has
no Actions secrets, so every run failed at *Configure AWS credentials* before
reaching the build step (2026-04-22 on `open-demo`, 2026-09-20 on `main`). The
currently deployed image was built and pushed by hand. The workflow is archived
at `apps/dashboard/legacy/aws-app-runner/deploy.yml`, where GitHub does not run it.

#### Fixing CI deployment

Requires **admin** on this repository and access to the AWS account:

0. Move `apps/dashboard/legacy/aws-app-runner/deploy.yml` back to
   `.github/workflows/deploy.yml`.
1. Run [`setup-aws.sh`](apps/dashboard/legacy/aws-app-runner/setup-aws.sh). It creates the ECR
   repository, the GitHub OIDC provider and an IAM role scoped to this
   repository, then prints the values needed below. It reads the account ID from
   `aws sts get-caller-identity`, so it works against any account and hardcodes
   nothing.
2. Add two repository secrets under *Settings → Secrets and variables → Actions*:
   `AWS_ROLE_ARN` and `APP_RUNNER_SERVICE_ARN`.
3. Trigger *Deploy to AWS App Runner* from the Actions tab. The workflow accepts
   `workflow_dispatch`, so no new commit is needed.

The workflow then deploys automatically on pushes to `main` and `open-demo`.

#### Manual deployment

[`cloudshell-deploy.sh`](apps/dashboard/legacy/aws-app-runner/cloudshell-deploy.sh) runs in AWS
CloudShell, which already provides Docker and the AWS CLI — no local install
needed.

#### Account binding

The App Runner service URL is tied to one specific AWS account. The random
service ID in `avtmbfenap.us-east-1.awsapprunner.com` cannot be transferred or
recreated. Deploying from a different account produces a **different URL**,
which would orphan the link on printed copies of the v3 poster.

Whoever owns the account also pays for it. App Runner bills for a long-running
service, so a project or institutional account is a better long-term host than a
member's personal one.

---

## Known issues

### ERA5 precipitation totals look too low

`Precip_24h` in `risk-model/data/features/california_risk_model_data_dec2022_mar2023.csv`
is documented as the ERA5 `total_precipitation` daily sum in mm, but its values
are far below gauge totals for the same storms. San Francisco County on
2022-12-31 reads 9.9 mm, while the downtown San Francisco gauge recorded about
139 mm (5.46 in) that day; the largest county-day value in the whole file is
24 mm. Grid and county averaging explain some of the gap, not an order of
magnitude. The extraction script is not in this repository, so the cause is
unconfirmed. Until it is checked, the dashboard shows rainfall only as a
percentile of the replay period, never in mm.

### Rolling features reset on 2023-01-01

`Precip_72h`, `Wet_days_10`, `API_7d` and similar rolling features restart at
the year boundary. San Francisco's `Precip_72h` on 2023-01-01 equals that day's
`Precip_24h` (2.99 mm) instead of the three-day sum (14.2 mm). This looks like
the 2022 and 2023 data being processed separately, and it affects both the
risk-model inputs and the dashboard for the first days of January 2023.

### The agent is unfinished

`apps/agent` holds a controller chatbot with demo-mode routing, a TF-IDF RAG
engine over legislative text, geodesic SME-radius filtering, an AWS SES alert
mailer, a Gradio UI and a CSV→JSON data bridge. It does not work end to end:

- `src/tools/data_bridge.py` ships placeholder paths. `DEFAULT_CSV_SOURCE` is
  the literal string `"file_path/..."` and `DEFAULT_JSON_OUTPUT` points outside
  the repository. Only the `run_demo_conversion()` call path supplies real paths.
- Live model inference is not wired up; the chatbot returns deterministic demo
  responses.
- Real functionality needs API keys (see `apps/agent/.env.example`) that are not
  provisioned anywhere shared.

### Unmerged branches

Two branches carry work on the agent and have been untouched since 2026-01-28:

- `v2.4.0/react_mode`
- `v2.4.1/model_explanation`

Both edit `src/` heavily, which moved to `apps/agent/src/` in the restructure.
Git recorded those moves as renames so the branches can follow them, but content
conflicts are likely. **Decide whether this work is still wanted** — if it is
abandoned, deleting the branches is cheaper than resolving conflicts later.

### Versioning is inconsistent

Four different version claims describe the same repository:

| Source | Claims |
|---|---|
| `paper.md` | v0.1 reference implementation |
| Earlier README revisions | v2.3.0 release |
| Zenodo record 10.5281/zenodo.18530096 | v2.1.1 |
| Git tags | `v2.1.1`, `reorg_v210`, `v2_route`, `v1_geo`, `v0.1-data`, `agent_v0.0.1` |

The tags mix whole-project releases with per-component markers, so they do not
form a sequence. A single scheme should be agreed before submission, and
`CITATION.cff` deliberately carries no `version` field until then.

### Zenodo metadata is wrong

The published record lists five creators, two of them as raw GitHub handles:

> Sebastian (Yu) Sun, davidsung-tech, Jxcup, Lena Hu, Maggie Ma

Three contributors are missing and the Principal Investigator appears third.
Zenodo derived this from GitHub contributor data because no `CITATION.cff`
existed when the release was archived. That file now exists, so future releases
will pick up the intended metadata — but the published record does not update
itself.

**Metadata on a published Zenodo record can be edited without affecting the
DOI.** Files cannot be changed without contacting Zenodo support, but only the
metadata is wrong here. The record owner — whoever connected this repository to
Zenodo — opens the record, clicks *Edit*, corrects the creator list, and clicks
*Publish*.

The record has two DOIs. **10.5281/zenodo.18530095** is the concept DOI, which
always resolves to the latest version; **10.5281/zenodo.18530096** is the v2.1.1
version specifically. The README, `CITATION.cff`, `paper.bib` and the project
site all cite the concept DOI, so a citation keeps pointing at the current
release rather than freezing on v2.1.1. Cite the version DOI only when a
specific release matters, such as reproducing a published result.

---

## Manuscript readiness

Gaps that reviewers check for:

- [ ] Test suite — none exists
- [ ] CI running those tests — none exists
- [x] `CONTRIBUTING.md`
- [x] `CITATION.cff`
- [ ] API documentation
- [ ] Single agreed version number
- [x] Open license with `LICENSE` and `NOTICE`
- [x] Archived release with a DOI
- [x] Contributor list consistent across `README`, `paper.md` and `NOTICE`

Note that `docs/index.html` lists the three co-contributors printed on the UC
Open 2026 poster. That is a statement about a published artifact, not a general
attribution list, so it intentionally differs from the full contributor list.
