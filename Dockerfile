FROM node:24-bookworm-slim
WORKDIR /app
COPY package.json solver.js server.js ./
COPY public/ ./public/
RUN mkdir -p /data && chown node:node /data
USER node
ENV HOST=0.0.0.0 PORT=3000 DB_FILE=/data/thirds.sqlite
EXPOSE 3000
CMD ["node", "server.js"]
