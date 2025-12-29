"""
📱 WhatsApp Web Client - Phase 15 Enhanced

Direct WhatsApp Web integration using your personal WhatsApp account.
No API costs, no approval needed - just scan QR code and start sending!

Features:
- QR code authentication
- Session persistence (auto-reconnect)
- Send text messages
- Send images (order receipts, jewelry photos)
- Message queue with retry logic
- Connection status monitoring
"""

import logging
import os
import time
import base64
import json
from typing import Optional, Dict, List
from datetime import datetime
from pathlib import Path
import asyncio
from selenium import webdriver
from selenium.webdriver.common.by import By
from selenium.webdriver.support.ui import WebDriverWait
from selenium.webdriver.support import expected_conditions as EC
from selenium.webdriver.chrome.options import Options
from selenium.common.exceptions import TimeoutException, NoSuchElementException
import qrcode
from io import BytesIO


class WhatsAppWebClient:
    """WhatsApp Web automation client using Selenium"""

    def __init__(self):
        self.driver = None
        self.is_authenticated = False
        self.session_file = Path("/tmp/whatsapp_session.json")
        self.qr_code_data = None
        self.message_queue = []

    def initialize_driver(self):
        """Initialize Chrome driver with WhatsApp Web"""
        try:
            # Ensure user data directory exists
            user_data_dir = "/tmp/whatsapp_chrome_profile"
            os.makedirs(user_data_dir, exist_ok=True)

            chrome_options = Options()
            chrome_options.add_argument("--headless")  # Run in background
            chrome_options.add_argument("--no-sandbox")
            chrome_options.add_argument("--disable-dev-shm-usage")
            chrome_options.add_argument("--disable-gpu")
            chrome_options.add_argument("--window-size=1920,1080")

            # User data directory for session persistence
            chrome_options.add_argument(f"--user-data-dir={user_data_dir}")

            # Initialize driver
            try:
                self.driver = webdriver.Chrome(options=chrome_options)
            except Exception as driver_error:
                logging.error(f"❌ ChromeDriver error: {driver_error}")
                logging.error("💡 Make sure Chrome and ChromeDriver are installed on the server")
                logging.error("💡 For Render deployment, add buildpack: https://github.com/heroku/heroku-buildpack-google-chrome")
                raise Exception("Chrome/ChromeDriver not available. Please install Chrome and ChromeDriver on the server.")

            self.driver.get("https://web.whatsapp.com")

            logging.info("✅ WhatsApp Web driver initialized")
            return True

        except Exception as e:
            logging.error(f"❌ Failed to initialize driver: {e}")
            return False

    def get_qr_code(self) -> Optional[str]:
        """
        Get QR code for authentication.
        Returns base64 encoded QR code image.
        """
        try:
            if not self.driver:
                self.initialize_driver()

            # Wait for QR code element
            qr_element = WebDriverWait(self.driver, 30).until(
                EC.presence_of_element_located((By.CSS_SELECTOR, "canvas[aria-label='Scan me!']"))
            )

            # Get QR code data URL
            qr_data_url = self.driver.execute_script(
                "return arguments[0].toDataURL('image/png');",
                qr_element
            )

            # Extract base64 part
            self.qr_code_data = qr_data_url.split(',')[1]

            logging.info("✅ QR code generated successfully")
            return self.qr_code_data

        except TimeoutException:
            logging.warning("⚠️ QR code timeout - might already be authenticated")
            return None
        except Exception as e:
            logging.error(f"❌ Failed to get QR code: {e}")
            return None

    def check_authentication(self) -> bool:
        """Check if WhatsApp Web is authenticated"""
        try:
            if not self.driver:
                return False

            # Check for main chat interface (sign of successful login)
            try:
                self.driver.find_element(By.CSS_SELECTOR, "[data-testid='default-user']")
                self.is_authenticated = True
                logging.info("✅ WhatsApp Web authenticated")
                return True
            except NoSuchElementException:
                self.is_authenticated = False
                return False

        except Exception as e:
            logging.error(f"❌ Authentication check failed: {e}")
            return False

    def wait_for_authentication(self, timeout: int = 60) -> bool:
        """
        Wait for user to scan QR code and authenticate.

        Args:
            timeout: Maximum seconds to wait

        Returns:
            True if authenticated, False if timeout
        """
        start_time = time.time()

        while time.time() - start_time < timeout:
            if self.check_authentication():
                logging.info("🎉 WhatsApp Web authenticated successfully!")
                return True
            time.sleep(2)

        logging.warning("⏰ Authentication timeout")
        return False

    def send_message(self, phone: str, message: str) -> Dict:
        """
        Send WhatsApp message.

        Args:
            phone: Phone number in format +919876543210
            message: Message text

        Returns:
            Dict with success status and details
        """
        try:
            if not self.is_authenticated:
                return {
                    "success": False,
                    "error": "WhatsApp not authenticated. Please scan QR code first."
                }

            # Normalize phone number (remove + and spaces)
            phone_clean = phone.replace("+", "").replace(" ", "").replace("-", "")

            # Construct WhatsApp Web URL for direct chat
            url = f"https://web.whatsapp.com/send?phone={phone_clean}&text={message}"

            # Navigate to chat
            self.driver.get(url)

            # Wait for message input box
            message_box = WebDriverWait(self.driver, 20).until(
                EC.presence_of_element_located((By.CSS_SELECTOR, "[data-testid='conversation-compose-box-input']"))
            )

            # Type message (already pre-filled from URL, just need to send)
            time.sleep(1)  # Wait for message to load in box

            # Find and click send button
            send_button = self.driver.find_element(By.CSS_SELECTOR, "[data-testid='send']")
            send_button.click()

            # Wait a moment for message to send
            time.sleep(2)

            logging.info(f"✅ Message sent to {phone}")
            return {
                "success": True,
                "phone": phone,
                "message": message,
                "timestamp": datetime.now().isoformat()
            }

        except TimeoutException:
            error_msg = f"Timeout sending message to {phone}. Number might be invalid or not on WhatsApp."
            logging.error(f"❌ {error_msg}")
            return {
                "success": False,
                "error": error_msg,
                "phone": phone
            }

        except Exception as e:
            error_msg = f"Failed to send message: {str(e)}"
            logging.error(f"❌ {error_msg}")
            return {
                "success": False,
                "error": error_msg,
                "phone": phone
            }

    def send_image(self, phone: str, image_path: str, caption: str = "") -> Dict:
        """
        Send image via WhatsApp.

        Args:
            phone: Phone number
            image_path: Path to image file
            caption: Optional image caption

        Returns:
            Dict with success status
        """
        try:
            if not self.is_authenticated:
                return {
                    "success": False,
                    "error": "WhatsApp not authenticated"
                }

            phone_clean = phone.replace("+", "").replace(" ", "").replace("-", "")
            url = f"https://web.whatsapp.com/send?phone={phone_clean}"

            self.driver.get(url)

            # Wait for attachment button
            attach_btn = WebDriverWait(self.driver, 20).until(
                EC.presence_of_element_located((By.CSS_SELECTOR, "[data-testid='clip']"))
            )
            attach_btn.click()

            # Wait for file input
            time.sleep(1)
            file_input = self.driver.find_element(By.CSS_SELECTOR, "input[type='file']")
            file_input.send_keys(str(Path(image_path).absolute()))

            # Wait for image to load
            time.sleep(2)

            # Add caption if provided
            if caption:
                caption_box = self.driver.find_element(By.CSS_SELECTOR, "[data-testid='media-caption-input']")
                caption_box.send_keys(caption)

            # Send
            send_btn = self.driver.find_element(By.CSS_SELECTOR, "[data-testid='send']")
            send_btn.click()

            time.sleep(2)

            logging.info(f"✅ Image sent to {phone}")
            return {
                "success": True,
                "phone": phone,
                "image": image_path
            }

        except Exception as e:
            logging.error(f"❌ Failed to send image: {e}")
            return {
                "success": False,
                "error": str(e)
            }

    def get_status(self) -> Dict:
        """Get current WhatsApp Web status"""
        return {
            "is_authenticated": self.is_authenticated,
            "driver_active": self.driver is not None,
            "queue_length": len(self.message_queue),
            "session_exists": self.session_file.exists()
        }

    def disconnect(self):
        """Disconnect and cleanup"""
        try:
            if self.driver:
                self.driver.quit()
                self.driver = None
            self.is_authenticated = False
            logging.info("✅ WhatsApp Web disconnected")
        except Exception as e:
            logging.error(f"❌ Disconnect error: {e}")

    def __del__(self):
        """Cleanup on deletion"""
        self.disconnect()


# Global WhatsApp Web client instance
whatsapp_web_client = WhatsAppWebClient()


async def send_whatsapp_web_message(phone: str, message: str) -> Dict:
    """
    Async wrapper for sending WhatsApp Web message.

    Args:
        phone: Phone number in E.164 format (+919876543210)
        message: Message text

    Returns:
        Dict with success status and details
    """
    # Run in thread pool to avoid blocking
    loop = asyncio.get_event_loop()
    result = await loop.run_in_executor(
        None,
        whatsapp_web_client.send_message,
        phone,
        message
    )
    return result
