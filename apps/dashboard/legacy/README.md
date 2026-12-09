# Previous dashboard (reference only)

Nothing in this folder is read, built or deployed by the current dashboard
(Leaflet static site on Vercel). It is kept for reference and for the
App Runner URL printed on the v3 poster.

| Path | What it was |
|---|---|
| `signals/` | 58 per-county risk signal JSONs read by the old Express server |
| `highways.json` | Old highway corridor geometry (now built from `../data/highways_caltrans.geojson`) |
| `tools/generate_signals.js`, `tools/regenerate_signals.py` | Generated `signals/` from `apps/agent/data/output/data_series.json` |
| `aws-app-runner/deploy.yml` | GitHub Actions workflow that built the Docker image and deployed it to AWS App Runner. It never completed: the repository has no AWS secrets |
| `aws-app-runner/setup-aws.sh` | One-time AWS setup (ECR repository, GitHub OIDC provider, IAM role) |
| `aws-app-runner/cloudshell-deploy.sh` | Manual build and push from AWS CloudShell |
| `architecture/` | Diagrams of the old system: Google Maps front end, App Runner host, signal-file data flow |

The App Runner service at `avtmbfenap.us-east-1.awsapprunner.com` still serves
the old Google Maps version; see *Legacy host: AWS App Runner* in
[`MAINTAINERS.md`](../../../MAINTAINERS.md).

To re-enable automatic App Runner deployment, move `aws-app-runner/deploy.yml`
back to `.github/workflows/deploy.yml` (GitHub only runs workflows from that
folder) and follow *Fixing CI deployment* in `MAINTAINERS.md`.
