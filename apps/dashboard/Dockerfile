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
# Data inputs read by scripts/build-site.mjs, at their repository paths.
ENV OACT_REPO_ROOT=/repo
COPY data/input/registered_provider/OSCCT_risk_model/power_outage/dec2022_mar2023/OSCCT_risk_predict_model.csv \
     /repo/data/input/registered_provider/OSCCT_risk_model/power_outage/dec2022_mar2023/
COPY Asset_Data_Team/risk_model/california_risk_model_data_dec2022_mar2023.csv /repo/Asset_Data_Team/risk_model/
COPY data/input/highways_caltrans.geojson /repo/data/input/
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
