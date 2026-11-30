FROM node:20-alpine

WORKDIR /app

COPY package*.json ./
RUN npm install --omit=dev

COPY src ./src
COPY playbooks ./playbooks
COPY evaluation ./evaluation

EXPOSE 3020
CMD ["npm", "start"]
