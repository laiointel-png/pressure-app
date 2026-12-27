FROM node:22-alpine
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts
COPY server.mjs room.mjs ./
ENV PRESSURE_BIND=0.0.0.0
USER node
EXPOSE 18745
CMD ["node", "server.mjs"]
