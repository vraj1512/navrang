# Build stage
FROM node:18-alpine AS builder
WORKDIR /app

# Copy package files
COPY package*.json ./

# Install dependencies with legacy peer deps to handle React 19
RUN npm ci --legacy-peer-deps

# Accept build-time env vars (injected from docker-compose build args)
ARG REACT_APP_BACKEND_URL
ARG REACT_APP_SECOND_FIRM_HASH
ENV REACT_APP_BACKEND_URL=$REACT_APP_BACKEND_URL
ENV REACT_APP_SECOND_FIRM_HASH=$REACT_APP_SECOND_FIRM_HASH

# Copy all files (no .env needed — vars injected above)
COPY . .

# Build without source maps (prevents source code exposure in production)
RUN GENERATE_SOURCEMAP=false npm run build

# Production stage
FROM nginx:alpine

# Copy build files
COPY --from=builder /app/build /usr/share/nginx/html

# Copy nginx config
COPY nginx.conf /etc/nginx/conf.d/default.conf

EXPOSE 80

CMD ["nginx", "-g", "daemon off;"]
