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
ARG REACT_APP_CASHFREE_ENABLED=false
# Build stamp for the in-app "New version" prompt. The repo's .git is NOT in this
# build context (context is ./frontend), so `git rev-parse` inside the container
# cannot work — it always wrote "unknown", so /VERSION never changed and the
# update prompt never fired. We stamp build/VERSION AFTER the build instead:
# the GIT_SHA passed from compose if present, else a build timestamp (always
# unique per build, so every deploy is detectable).
ARG GIT_SHA=
ENV REACT_APP_BACKEND_URL=$REACT_APP_BACKEND_URL
ENV REACT_APP_SECOND_FIRM_HASH=$REACT_APP_SECOND_FIRM_HASH
ENV REACT_APP_CASHFREE_ENABLED=$REACT_APP_CASHFREE_ENABLED

# Copy all files (no .env needed — vars injected above)
COPY . .

# Build without source maps (prevents source code exposure in production)
RUN GENERATE_SOURCEMAP=false npm run build \
 && if [ -n "$GIT_SHA" ]; then printf '%s' "$GIT_SHA" > build/VERSION; \
    else date -u +%Y%m%d%H%M%S > build/VERSION; fi \
 && echo "VERSION stamped: $(cat build/VERSION)"

# Production stage
FROM nginx:alpine

# Copy build files
COPY --from=builder /app/build /usr/share/nginx/html

# Copy nginx config
COPY nginx.conf /etc/nginx/conf.d/default.conf

EXPOSE 80

CMD ["nginx", "-g", "daemon off;"]
