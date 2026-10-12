FROM python:3.11-slim-bookworm

# Environment variables
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1

# Install system dependencies
# WeasyPrint needs Pango (text layout) + Cairo (rendering) + Liberation fonts (PDF fallback)
RUN apt-get update && apt-get install -y --no-install-recommends \
    curl git gnupg \
    libpango-1.0-0 libpangoft2-1.0-0 libpangocairo-1.0-0 \
    libgdk-pixbuf-2.0-0 libcairo2 libffi8 \
    fonts-liberation fonts-noto-core \
    tesseract-ocr tesseract-ocr-eng \
    && rm -rf /var/lib/apt/lists/*

# Install mongodump (MongoDB Database Tools) for the Backup Now button.
# MongoDB only publishes arm64 .debs for ubuntu (no debian arm64 build at all).
# Ubuntu 22.04 is binary-compatible with Debian 12 (glibc 2.36+), so the
# ubuntu2204 .deb runs fine on python:3.11-slim-bookworm.
# Verified URL existence: see https://downloads.mongodb.org/tools/db/release.json
ARG MONGODB_TOOLS_VERSION=100.17.0
RUN ARCH=$(dpkg --print-architecture) \
    && case "$ARCH" in \
         arm64) TOOLS_DEB="mongodb-database-tools-ubuntu2204-arm64-${MONGODB_TOOLS_VERSION}.deb" ;; \
         amd64) TOOLS_DEB="mongodb-database-tools-debian12-x86_64-${MONGODB_TOOLS_VERSION}.deb" ;; \
         *) echo "Unsupported architecture: $ARCH" && exit 1 ;; \
       esac \
    && curl -fsSL "https://fastdl.mongodb.org/tools/db/${TOOLS_DEB}" -o /tmp/mongo-tools.deb \
    && apt-get update && apt-get install -y --no-install-recommends /tmp/mongo-tools.deb \
    && rm /tmp/mongo-tools.deb \
    && rm -rf /var/lib/apt/lists/*

# Create non-root user
RUN useradd -m -u 1000 appuser

# Set working directory
WORKDIR /app

# Copy and install dependencies
COPY requirements.txt .
RUN pip install --upgrade pip && \
    pip install -r requirements.txt && \
    pip install gunicorn

# Copy application code
COPY . .

# Pre-create backups dir so the named volume inherits appuser ownership
RUN mkdir -p /app/backups

# Set ownership
RUN chown -R appuser:appuser /app

# Switch to non-root user
USER appuser

# Expose port
EXPOSE 8000

# Run with Gunicorn + Uvicorn workers (4 workers for 4 CPU cores)
CMD ["gunicorn", "-k", "uvicorn.workers.UvicornWorker", "-w", "4", "-b", "0.0.0.0:8000", "--timeout", "120", "--keep-alive", "5", "--access-logfile", "-", "--error-logfile", "-", "server:app"]
