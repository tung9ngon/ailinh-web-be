# BE website Ái Linh – Express + TypeScript. DB nằm ngoài container (MONGODB_URI, ví dụ Atlas).
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY tsconfig.json ./
COPY src ./src
RUN npm run build && npm prune --omit=dev

FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production HOST=0.0.0.0 PORT=4000
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY package.json ./
# CV và ảnh tải lên – TẠM lưu đĩa container, mất khi container khởi động lại (chờ chốt S3/R2)
RUN mkdir -p storage/cv storage/uploads && chown -R node:node storage
USER node
EXPOSE 4000
CMD ["node", "dist/server.js"]
