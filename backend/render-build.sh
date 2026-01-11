#!/bin/bash
set -e

# 🔧 Generate VERSION file from git commit hash
echo "📝 Generating VERSION file from git commit..."
git rev-parse --short HEAD > VERSION || echo "unknown" > VERSION
echo "✅ VERSION: $(cat VERSION)"

echo "🔧 Installing Chrome for WhatsApp Web..."

# Update package list
apt-get update

# Install dependencies
apt-get install -y wget gnupg unzip

# Add Google Chrome repository
wget -q -O - https://dl-ssl.google.com/linux/linux_signing_key.pub | apt-key add -
sh -c 'echo "deb [arch=amd64] http://dl.google.com/linux/chrome/deb/ stable main" >> /etc/apt/sources.list.d/google.list'

# Install Chrome
apt-get update
apt-get install -y google-chrome-stable

# Install ChromeDriver
CHROME_DRIVER_VERSION=$(curl -sS chromedriver.storage.googleapis.com/LATEST_RELEASE)
wget -O /tmp/chromedriver.zip https://chromedriver.storage.googleapis.com/$CHROME_DRIVER_VERSION/chromedriver_linux64.zip
unzip /tmp/chromedriver.zip -d /usr/local/bin/
rm /tmp/chromedriver.zip
chmod +x /usr/local/bin/chromedriver

echo "✅ Chrome and ChromeDriver installed successfully"

# Install Python dependencies
pip install -r requirements.txt

echo "✅ Build complete!"

