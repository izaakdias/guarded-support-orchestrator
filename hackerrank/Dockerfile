FROM node:22-alpine

WORKDIR /app

# The practice agent has no runtime npm dependency. Copy only the source and
# synthetic corpus required by the terminal entry point.
COPY src/knowledge ./src/knowledge
COPY src/policies ./src/policies
COPY hackerrank ./hackerrank

ENTRYPOINT ["node", "hackerrank/agent/main.js"]
