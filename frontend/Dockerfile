FROM node:24.14.0-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY frontend/package.json frontend/package.json
COPY backend/package.json backend/package.json
RUN npm ci --workspace @vip-manager/frontend --include-workspace-root
COPY frontend frontend
COPY shared shared
ARG VITE_API_BASE_URL=/api
ARG VITE_APP_TITLE="VIP Manager"
ARG VITE_TIME_ZONE=Asia/Taipei
ENV VITE_API_BASE_URL=${VITE_API_BASE_URL} VITE_APP_TITLE=${VITE_APP_TITLE} VITE_TIME_ZONE=${VITE_TIME_ZONE}
RUN npm run build --workspace @vip-manager/frontend

FROM nginx:1.28-alpine
COPY frontend/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/frontend/dist /usr/share/nginx/html
EXPOSE 80
