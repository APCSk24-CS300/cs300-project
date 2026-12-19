FROM node:22
WORKDIR /app

VOLUME ["/app/data/avatars"]

COPY package*.json ./
RUN npm ci --omit=dev

COPY . .

ENV BACKEND_PORT=8080
EXPOSE 8080

CMD ["npm", "start"]
