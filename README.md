# Open Analytics Control Tower (OACT)

[![DOI](https://zenodo.org/badge/DOI/10.5281/zenodo.18530095.svg)](https://doi.org/10.5281/zenodo.18530095)
[![License: Apache 2.0](https://img.shields.io/badge/License-Apache_2.0-blue.svg)](https://www.apache.org/licenses/LICENSE-2.0)

**Public-interest decision support for supply-chain disruption risk, built
entirely on open data.**

| | |
|---|---|
| **Live demo** | https://oact-dashboard.vercel.app/ |
| **Project site** | https://resilient-supply-chain.github.io/open-supply-chain-control-tower/ |
| **Preprint** | [SSRN 6256558](https://papers.ssrn.com/sol3/papers.cfm?abstract_id=6256558) |
| **Archive** | [10.5281/zenodo.18530095](https://doi.org/10.5281/zenodo.18530095) |
| **Poster** | [UC Open 2026](docs/posters/OACT_UCOpen_2026_Poster_v4.pdf) |

---

## The problem

Supply-chain disruption is no longer driven mainly by single, discrete events.
It is driven by **compound risk** — storm sequencing, antecedent soil
saturation, hydrologic stress and infrastructure fragility interacting over
days. A single atmospheric river rarely takes down a corridor; the third one in
two weeks, arriving on saturated ground, does.

Forecasting systems and consumer routing tools are not built for this. They
report closures after they happen, and they treat hazards independently.
Operators and public agencies therefore learn about a disruption when it is
already a disruption, which is far too late to reroute freight, pre-position
crews or protect cold-chain inventory.

The January 2023 California atmospheric-river cluster is the reference case:
compounding conditions across weeks drove cascading power and transport failure
that discrete-event monitoring did not anticipate.

## Why this matters at national scale

Supply-chain resilience is a stated U.S. national priority. The **Promoting
Resilient Supply Chains Act** ([S.257, 119th Congress](https://www.congress.gov/bill/119th-congress/senate-bill/257))
directs attention to early-warning capability and vulnerability mapping for
critical supply chains. **Executive Order 14017, *America's Supply Chains***,
sets the broader mandate to strengthen resilience across critical sectors.

The capability gap those instruments describe is concentrated in a specific
place. Large logistics firms build proprietary risk analytics in-house. Federal
agencies have their own modelling capacity. Between them sits what this project
calls the **"Missing Middle"** — mid-sized carriers, regional shippers, county
and municipal emergency planners, and rural utilities. They carry real exposure
and have no access to compound-risk analytics.

That gap is an information asymmetry, not a data availability problem. The
underlying signals are already public: NOAA storm events, USGS hydrology, ERA5
reanalysis, DOE outage records. What is missing is the work of turning them into
decisions that a non-specialist can act on and a public body can audit.

## What OACT contributes

**Open data end to end.** No proprietary feeds, no licensed datasets, no vendor
lock-in. Any agency or operator can run the full stack, inspect every input and
reproduce every score.

**Auditable by construction.** Each risk assessment carries an evidence bundle:
source provenance, timestamps, model versions and a decision ID. The risk
formulation follows the likelihood × consequence structure used in
[NIST SP 800-37](https://csrc.nist.gov/projects/risk-management), so outputs map
onto risk-management practice agencies already use rather than presenting an
opaque score.

**Decisions, not dashboards.** Model output is translated into operator-ready
Go / Monitor / No-Go states with a stated driver and recommended action, backed
by a five-step chain of evidence from detection through analysis to
recommendation.

**Local-first and governance-ready.** The stack is containerized and deployable
on an organization's own infrastructure, which matters for public bodies with
data-residency and auditability obligations.

## How it works

Risk is a likelihood × consequence formulation:

```
Risk = P̂(x) × I(x)
```

**P̂(x) — disruption likelihood.** Predicts the probability of a county-day
power outage from atmospheric-river intensity, precipitation, antecedent
precipitation indices, streamflow and gage-height percentiles, snow water
equivalent and wind extremes. Trained on 7,018 county-days with 36 features and
224 positive cases, using SMOTE for class imbalance.

**I(x) — conditional impact.** Given an outage occurred, predicts customers
affected. Log-transformed target with TimeSeriesSplit validation; XGBoost
(MAE 2,194, RMSLE 1.158) outperforms a Ridge baseline.

Their product is the intended unconditional expected impact. In the current
release I(x) is only estimated for county-days on which an outage was recorded,
so the dashboard ranks counties by P̂(x) alone and does not show I(x). Full methodology, feature list, per-model metrics and stated
limitations: [`risk-model/README.md`](risk-model/README.md).

## What the demonstration covers

The [live demo](https://oact-dashboard.vercel.app/) replays the
January 2023 California atmospheric-river cluster end to end. It includes:

- **County-level power disruption risk** across California, scored daily over
  December 2022 – March 2023
- **A risk map** (Leaflet + OpenStreetMap) with Caltrans highway corridors,
  each coloured by the county it crosses
- **Reroute / Stage / Hold recommendations**, a fixed rule on the model's
  outage likelihood, with the leading observed hazard behind each
- **A chain of evidence** — Detect (ERA5, USGS observations), Analyze (leading
  hazards, model likelihood), Recommend — built from the county-day data, each
  card attributed to its source
- **An audit trail** carrying region, event date, risk level, leading hazard,
  model, data sources and a reproducible decision ID

**In progress:** live data ingestion, coverage beyond one state and one season,
the multi-agent explanation layer in `apps/agent`, corridor-specific route
actions, expanded transportation overlays, and economic consequence modules.

OACT is a research prototype. Scope boundaries, model limitations and what each
roadmap item requires are documented in [`MAINTAINERS.md`](MAINTAINERS.md).

---

## Repository

```
risk-model/         Outage-risk and conditional-impact models: training data, notebooks, outputs
apps/dashboard/     Web UI (TypeScript, Leaflet), static build on Vercel — the deployed demo
apps/agent/         Multi-agent chatbot prototype (Python) — in development
apps/sr99-game/     SR-99 flood serious game (React), static build on Vercel
docs/               Project site (GitHub Pages), posters, architecture diagrams
paper.md            Manuscript draft
```

Each module keeps its own data: model inputs and predictions under
`risk-model/`, highway geometry under `apps/dashboard/data/`, agent inputs and
outputs under `apps/agent/data/`, and the SR-99 source extracts under
`apps/sr99-game/data/raw/`. Files kept only for reference sit in a `legacy/`
folder inside the module that used them.

**Running it locally, the API surface, deployment and repository conventions are
documented in [`MAINTAINERS.md`](MAINTAINERS.md).**

## Contributing

Issues and Discussions are open, and outside contributions are welcome. See
[`CONTRIBUTING.md`](CONTRIBUTING.md) for how to report a bug, propose a change,
or contribute data and model work. For questions about the research direction,
contact the PI below.

## Citation

```bibtex
@software{oact,
  title  = {Open Analytics Control Tower (OACT): A Public-Interest
            Infrastructure Resilience System},
  author = {Sung, Yuan-Jiun and Hu, Yidan and He, Hao and Ma, Laisi and
            Sun, Yu and Jiang, Houyu and Jiang, Xiaochong and Zhang, Yu},
  year   = {2026},
  doi    = {10.5281/zenodo.18530095},
  url    = {https://github.com/Resilient-Supply-Chain/open-supply-chain-control-tower}
}
```

## Contributors

**Principal Investigator:** Yuan-Jiun (David) Sung

**Contributors:** Yidan (Lena) Hu, Hao He, Laisi (Maggie) Ma, Yu (Sebastian) Sun,
Houyu (Harry) Jiang, Xiaochong Jiang, Yu Zhang

Contact: yuanjius@alumni.cmu.edu

## License

Apache License 2.0 — see [`LICENSE`](LICENSE) and [`NOTICE`](NOTICE).
