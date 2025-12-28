"""
📨 Bulk WhatsApp Marketing Service

Handles bulk WhatsApp campaigns with smart anti-ban features:
- Excel parsing
- Template variable replacement
- Smart rate limiting (2-3s delay)
- Self-message every 10 messages
- Campaign queue management
"""

import logging
import asyncio
import time
from typing import List, Dict, Optional
from datetime import datetime, timedelta
import pandas as pd
import re
from pathlib import Path

from app import database
from app.models.bulk_whatsapp import (
    BulkWhatsAppCampaign,
    BulkWhatsAppRecipient,
    BulkWhatsAppLog,
    CampaignStatus,
    MessageStatus
)
from app.services.whatsapp_web_client import whatsapp_web_client, send_whatsapp_web_message


class BulkWhatsAppService:
    """Service for managing bulk WhatsApp campaigns"""

    def __init__(self):
        self.active_campaigns = {}  # campaign_id -> asyncio.Task
        self.paused_campaigns = set()

    async def parse_excel_file(self, file_path: str) -> List[Dict]:
        """
        Parse Excel file and extract customer data.

        Expected columns: first_name, last_name, phone
        Optional: Any additional columns will be stored in custom_fields

        Returns:
            List of customer dictionaries
        """
        try:
            # Read Excel file
            df = pd.read_excel(file_path)

            # Normalize column names (lowercase, strip spaces)
            df.columns = df.columns.str.lower().str.strip()

            # Validate required columns
            required_cols = ['first_name', 'phone']
            missing_cols = [col for col in required_cols if col not in df.columns]

            if missing_cols:
                raise ValueError(f"Missing required columns: {', '.join(missing_cols)}")

            # Extract customer data
            customers = []
            for idx, row in df.iterrows():
                # Required fields
                customer = {
                    'first_name': str(row['first_name']).strip(),
                    'phone': self._normalize_phone(str(row['phone'])),
                }

                # Optional last name
                if 'last_name' in df.columns and pd.notna(row['last_name']):
                    customer['last_name'] = str(row['last_name']).strip()
                else:
                    customer['last_name'] = ''

                # Additional custom fields
                custom_fields = {}
                for col in df.columns:
                    if col not in ['first_name', 'last_name', 'phone'] and pd.notna(row[col]):
                        custom_fields[col] = str(row[col]).strip()

                customer['custom_fields'] = custom_fields

                # Skip invalid phone numbers
                if not customer['phone']:
                    logging.warning(f"Row {idx + 2}: Invalid phone number, skipping")
                    continue

                customers.append(customer)

            logging.info(f"✅ Parsed {len(customers)} valid customers from Excel")
            return customers

        except Exception as e:
            logging.error(f"❌ Excel parsing error: {e}")
            raise

    def _normalize_phone(self, phone: str) -> str:
        """Normalize phone number to E.164 format"""
        try:
            # Remove all non-digit characters
            phone = re.sub(r'\D', '', phone)

            # Skip empty or too short numbers
            if len(phone) < 10:
                return ''

            # Add +91 if not present (India)
            if not phone.startswith('91'):
                phone = '91' + phone

            # Add + prefix
            if not phone.startswith('+'):
                phone = '+' + phone

            return phone

        except:
            return ''

    def process_message_template(self, template: str, customer: Dict) -> str:
        """
        Replace template variables with customer data.

        Supported variables:
        - {fn} or {first_name}: First name
        - {ln} or {last_name}: Last name
        - {phone}: Phone number
        - {custom_field_name}: Any custom field from Excel

        Example:
            "Hey {fn}, Happy New Year from Navrang Jewellers!"
            → "Hey Rakesh, Happy New Year from Navrang Jewellers!"
        """
        message = template

        # Replace first name
        message = message.replace('{fn}', customer.get('first_name', ''))
        message = message.replace('{first_name}', customer.get('first_name', ''))

        # Replace last name
        message = message.replace('{ln}', customer.get('last_name', ''))
        message = message.replace('{last_name}', customer.get('last_name', ''))

        # Replace phone
        message = message.replace('{phone}', customer.get('phone', ''))

        # Replace custom fields
        for field, value in customer.get('custom_fields', {}).items():
            message = message.replace(f'{{{field}}}', value)

        return message

    async def create_campaign_recipients(
        self,
        campaign_id: str,
        customers: List[Dict],
        message_template: str
    ) -> int:
        """
        Create recipient records for campaign.

        Returns:
            Number of recipients created
        """
        recipients = []

        for customer in customers:
            # Generate personalized message
            message_text = self.process_message_template(message_template, customer)

            recipient = BulkWhatsAppRecipient(
                campaign_id=campaign_id,
                first_name=customer['first_name'],
                last_name=customer.get('last_name', ''),
                phone=customer['phone'],
                custom_fields=customer.get('custom_fields', {}),
                message_text=message_text
            )

            recipients.append(recipient.dict())

        # Bulk insert
        if recipients:
            await database.db.bulk_whatsapp_recipients.insert_many(recipients)

        logging.info(f"✅ Created {len(recipients)} recipients for campaign {campaign_id}")
        return len(recipients)

    async def start_campaign(self, campaign_id: str):
        """
        Start sending messages for campaign.

        Implements smart anti-ban features:
        - 2-3 second delay between messages
        - Self-message every 10 messages
        - Pause/resume support
        """
        try:
            # Get campaign
            campaign_data = await database.db.bulk_whatsapp_campaigns.find_one({"id": campaign_id})
            if not campaign_data:
                raise ValueError(f"Campaign {campaign_id} not found")

            campaign = BulkWhatsAppCampaign(**campaign_data)

            # Check WhatsApp connection
            if not whatsapp_web_client.is_authenticated:
                raise ValueError("WhatsApp not connected. Please scan QR code first.")

            # Get connected WhatsApp number for self-messages
            # This is the number that is currently logged into WhatsApp Web
            whatsapp_number = campaign.whatsapp_number

            if not whatsapp_number:
                # If not set in campaign, try to detect from WhatsApp Web client
                # User should provide this during campaign creation
                raise ValueError(
                    "WhatsApp number not set for self-messages. "
                    "Please set your connected WhatsApp number in campaign settings."
                )

            # Update campaign status
            await database.db.bulk_whatsapp_campaigns.update_one(
                {"id": campaign_id},
                {"$set": {
                    "status": CampaignStatus.RUNNING,
                    "started_at": datetime.utcnow().isoformat()
                }}
            )

            # Log campaign start
            await self._log_event(campaign_id, "campaign_started", f"Campaign '{campaign.name}' started")

            # Get pending recipients
            recipients = await database.db.bulk_whatsapp_recipients.find({
                "campaign_id": campaign_id,
                "message_status": MessageStatus.PENDING
            }).to_list(None)

            total = len(recipients)
            sent_count = 0
            failed_count = 0

            logging.info(f"🚀 Starting campaign {campaign.name} with {total} recipients")

            # Send messages with smart delays
            for idx, recipient_data in enumerate(recipients, 1):
                # Check if campaign is paused
                if campaign_id in self.paused_campaigns:
                    logging.info(f"⏸️ Campaign {campaign_id} paused at message {idx}")
                    await database.db.bulk_whatsapp_campaigns.update_one(
                        {"id": campaign_id},
                        {"$set": {"status": CampaignStatus.PAUSED, "paused_at": datetime.utcnow().isoformat()}}
                    )
                    break

                recipient = BulkWhatsAppRecipient(**recipient_data)

                # Update recipient status
                await database.db.bulk_whatsapp_recipients.update_one(
                    {"id": recipient.id},
                    {"$set": {"message_status": MessageStatus.SENDING}}
                )

                try:
                    # Send message
                    result = await send_whatsapp_web_message(recipient.phone, recipient.message_text)

                    if result.get("success"):
                        # Mark as sent
                        sent_count += 1
                        await database.db.bulk_whatsapp_recipients.update_one(
                            {"id": recipient.id},
                            {"$set": {
                                "message_status": MessageStatus.SENT,
                                "sent_at": datetime.utcnow().isoformat()
                            }}
                        )

                        # Update campaign progress
                        await database.db.bulk_whatsapp_campaigns.update_one(
                            {"id": campaign_id},
                            {"$set": {
                                "messages_sent": sent_count,
                                "messages_pending": total - sent_count - failed_count
                            }}
                        )

                        # Log success
                        await self._log_event(
                            campaign_id,
                            "message_sent",
                            f"Message sent to {recipient.first_name} ({recipient.phone})",
                            {"recipient_id": recipient.id}
                        )

                        logging.info(f"✅ [{idx}/{total}] Sent to {recipient.first_name} {recipient.last_name}")

                    else:
                        # Mark as failed
                        failed_count += 1
                        error_msg = result.get("error", "Unknown error")
                        await database.db.bulk_whatsapp_recipients.update_one(
                            {"id": recipient.id},
                            {"$set": {
                                "message_status": MessageStatus.FAILED,
                                "failed_at": datetime.utcnow().isoformat(),
                                "error_message": error_msg
                            }}
                        )

                        # Update campaign
                        await database.db.bulk_whatsapp_campaigns.update_one(
                            {"id": campaign_id},
                            {"$set": {
                                "messages_failed": failed_count,
                                "messages_pending": total - sent_count - failed_count
                            }}
                        )

                        logging.error(f"❌ [{idx}/{total}] Failed to send to {recipient.phone}: {error_msg}")

                except Exception as e:
                    failed_count += 1
                    logging.error(f"❌ Error sending to {recipient.phone}: {e}")
                    await database.db.bulk_whatsapp_recipients.update_one(
                        {"id": recipient.id},
                        {"$set": {
                            "message_status": MessageStatus.FAILED,
                            "failed_at": datetime.utcnow().isoformat(),
                            "error_message": str(e)
                        }}
                    )

                # 🎯 ANTI-BAN: Send self-message every N messages
                if sent_count > 0 and sent_count % campaign.self_message_interval == 0:
                    await self._send_self_message(campaign, whatsapp_number, sent_count)

                # 🎯 ANTI-BAN: Delay between messages (2-3 seconds)
                delay = campaign.delay_between_messages
                logging.debug(f"⏳ Waiting {delay} seconds before next message...")
                await asyncio.sleep(delay)

            # Campaign complete
            await database.db.bulk_whatsapp_campaigns.update_one(
                {"id": campaign_id},
                {"$set": {
                    "status": CampaignStatus.COMPLETED,
                    "completed_at": datetime.utcnow().isoformat()
                }}
            )

            # Log completion
            await self._log_event(
                campaign_id,
                "campaign_completed",
                f"Campaign completed. Sent: {sent_count}, Failed: {failed_count}",
                {"total": total, "sent": sent_count, "failed": failed_count}
            )

            logging.info(f"🎉 Campaign {campaign.name} completed! Sent: {sent_count}/{total}, Failed: {failed_count}")

        except Exception as e:
            logging.error(f"❌ Campaign {campaign_id} error: {e}")
            await database.db.bulk_whatsapp_campaigns.update_one(
                {"id": campaign_id},
                {"$set": {
                    "status": CampaignStatus.FAILED,
                    "last_error": str(e)
                }}
            )
            await self._log_event(campaign_id, "campaign_failed", f"Campaign failed: {str(e)}")

    async def _send_self_message(self, campaign: BulkWhatsAppCampaign, whatsapp_number: str, count: int):
        """
        Send progress update to self.

        This is the anti-ban mechanism - sends message to your own WhatsApp
        every 10 messages to avoid being flagged as spam bot.
        """
        try:
            # Format self-message
            self_message = campaign.self_message_text.replace('{count}', str(count))
            self_message += f"\nCampaign: {campaign.name}"
            self_message += f"\nProgress: {count}/{campaign.total_recipients}"

            # Send to self
            result = await send_whatsapp_web_message(whatsapp_number, self_message)

            if result.get("success"):
                logging.info(f"📱 Self-message sent after {count} messages (anti-ban)")
                await self._log_event(
                    campaign.id,
                    "self_message_sent",
                    f"Self-message sent after {count} messages",
                    {"count": count}
                )
            else:
                logging.warning(f"⚠️ Self-message failed: {result.get('error')}")

        except Exception as e:
            logging.error(f"❌ Self-message error: {e}")

    async def _log_event(self, campaign_id: str, event_type: str, message: str, details: Optional[Dict] = None):
        """Log campaign event to database"""
        log = BulkWhatsAppLog(
            campaign_id=campaign_id,
            event_type=event_type,
            message=message,
            details=details
        )
        await database.db.bulk_whatsapp_logs.insert_one(log.dict())

    async def pause_campaign(self, campaign_id: str):
        """Pause running campaign"""
        self.paused_campaigns.add(campaign_id)
        await self._log_event(campaign_id, "campaign_paused", "Campaign paused by user")
        logging.info(f"⏸️ Campaign {campaign_id} paused")

    async def resume_campaign(self, campaign_id: str):
        """Resume paused campaign"""
        if campaign_id in self.paused_campaigns:
            self.paused_campaigns.remove(campaign_id)

        # Update status
        await database.db.bulk_whatsapp_campaigns.update_one(
            {"id": campaign_id},
            {"$set": {"status": CampaignStatus.RUNNING}}
        )

        await self._log_event(campaign_id, "campaign_resumed", "Campaign resumed by user")
        logging.info(f"▶️ Campaign {campaign_id} resumed")

        # Restart campaign (will pick up from where it left off)
        asyncio.create_task(self.start_campaign(campaign_id))


# Global service instance
bulk_whatsapp_service = BulkWhatsAppService()
