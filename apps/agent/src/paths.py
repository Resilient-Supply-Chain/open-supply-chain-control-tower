"""Filesystem locations used by the agent.

The agent keeps its own data under apps/agent/data/ and reads the published
model predictions from risk-model/outputs/ at the repository root. Paths are
resolved from this file, so the agent works from any working directory.
"""

from __future__ import annotations

from pathlib import Path

AGENT_ROOT = Path(__file__).resolve().parents[1]  # apps/agent/
REPO_ROOT = AGENT_ROOT.parents[1]

DATA_DIR = AGENT_ROOT / "data"
INPUT_DIR = DATA_DIR / "input"
OUTPUT_DIR = DATA_DIR / "output"
LEGACY_DIR = DATA_DIR / "legacy"
VECTOR_STORE_DIR = AGENT_ROOT / ".vector_store"

# County-day outage likelihood and conditional impact, as shown on the dashboard.
RISK_PREDICTIONS_CSV = REPO_ROOT / "risk-model" / "outputs" / "combined_risk_and_impact_predictions.csv"
DATA_SERIES_JSON = OUTPUT_DIR / "data_series.json"
ALERT_LOG_JSON = OUTPUT_DIR / "alerts.json"
