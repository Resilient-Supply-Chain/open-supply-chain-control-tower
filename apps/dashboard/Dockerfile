# Build context: repository root.
# Build:  docker build -f apps/dashboard/Dockerfile -t osct-web .
# Run:    docker run --rm -p 3000:3000 osct-web
#
# The build stage assembles the static site (apps/dashboard/site) from the
# repository data files; the runtime image only carries that folder and the
# small Express server that serves it. The same site/ folder is what Vercel
# publishes (see vercel.json).

FROM node:20-alpine AS build
WORKDIR /app
COPY apps/dashboard/package*.json ./
RUN npm ci
COPY apps/dashboard/ ./
# Model files read by scripts/build-site.mjs, at their repository paths
# (the highway geometry is already inside apps/dashboard/data/).
ENV OACT_REPO_ROOT=/repo
COPY risk-model/outputs/combined_risk_and_impact_predictions.csv /repo/risk-model/outputs/
COPY risk-model/data/features/california_risk_model_data_dec2022_mar2023.csv /repo/risk-model/data/features/
RUN npm run build

FROM node:20-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY apps/dashboard/package*.json ./
RUN npm ci --omit=dev
COPY --from=build /app/dist ./dist
COPY --from=build /app/site ./site

EXPOSE 3000
CMD ["node", "dist/server.js"]
