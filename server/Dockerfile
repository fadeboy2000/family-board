# 由專案根目錄建置：docker compose build（context 為根目錄）
FROM node:22-alpine
ENV NODE_ENV=production TZ=Asia/Taipei
RUN apk add --no-cache tzdata
WORKDIR /app/server
COPY server/package.json server/package-lock.json* ./
RUN npm install --omit=dev
COPY server/src ./src
COPY board /app/board
VOLUME ["/data"]
EXPOSE 8080
CMD ["node", "src/index.js"]
