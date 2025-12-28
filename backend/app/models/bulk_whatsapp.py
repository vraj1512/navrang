"""
📨 Bulk WhatsApp Marketing Models

Models for bulk WhatsApp campaigns with smart anti-ban features:
- Upload Excel with customer data
- Template messages with variables {fn}, {ln}
- Auto delay between messages (2-3 seconds)
- Self-message every 10 messages (anti-ban)
- Progress tracking & campaign management
"""

from pydantic import BaseModel, Field
from typing import Optional, List, Dict
from datetime import datetime
from enum import Enum
import uuid


class CampaignStatus(str, Enum):
    """Campaign status states"""
    DRAFT = "draft"
    UPLOADING = "uploading"
    READY = "ready"
    RUNNING = "running"
    PAUSED = "paused"
    COMPLETED = "completed"
    FAILED = "failed"


class MessageStatus(str, Enum):
    """Individual message status"""
    PENDING = "pending"
    SENDING = "sending"
    SENT = "sent"
    FAILED = "failed"
    SKIPPED = "skipped"


class BulkWhatsAppCampaign(BaseModel):
    """Bulk WhatsApp Marketing Campaign"""

    id: str = Field(default_factory=lambda: str(uuid.uuid4()))

    # Campaign Info
    name: str = Field(..., description="Campaign name")
    description: Optional[str] = None
    message_template: str = Field(..., description="Message template with {fn}, {ln} variables")

    # Recipients
    total_recipients: int = Field(default=0)
    recipients_uploaded: bool = Field(default=False)

    # Progress Tracking
    status: CampaignStatus = Field(default=CampaignStatus.DRAFT)
    messages_sent: int = Field(default=0)
    messages_failed: int = Field(default=0)
    messages_pending: int = Field(default=0)

    # Anti-Ban Settings
    delay_between_messages: int = Field(default=3, description="Delay in seconds (2-3)")
    self_message_interval: int = Field(default=10, description="Send self message every N messages")
    self_message_text: str = Field(default="✅ Bulk campaign progress: {count} messages sent")

    # WhatsApp Connection
    whatsapp_number: Optional[str] = Field(None, description="Connected WhatsApp number")

    # Schedule
    scheduled_at: Optional[str] = None
    started_at: Optional[str] = None
    completed_at: Optional[str] = None
    paused_at: Optional[str] = None

    # Metadata
    created_by: str
    created_by_name: Optional[str] = None
    created_at: str = Field(default_factory=lambda: datetime.utcnow().isoformat())
    updated_at: str = Field(default_factory=lambda: datetime.utcnow().isoformat())

    # Excel File
    excel_file_url: Optional[str] = None
    excel_file_name: Optional[str] = None

    # Error Handling
    last_error: Optional[str] = None
    retry_count: int = Field(default=0)


class BulkWhatsAppRecipient(BaseModel):
    """Individual recipient in bulk campaign"""

    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    campaign_id: str

    # Customer Data
    first_name: str
    last_name: Optional[str] = None
    phone: str

    # Additional Fields (from Excel)
    custom_fields: Dict[str, str] = Field(default_factory=dict)

    # Message Details
    message_text: str = Field(..., description="Personalized message for this recipient")
    message_status: MessageStatus = Field(default=MessageStatus.PENDING)

    # Sending Details
    sent_at: Optional[str] = None
    failed_at: Optional[str] = None
    error_message: Optional[str] = None
    retry_count: int = Field(default=0)

    # Metadata
    created_at: str = Field(default_factory=lambda: datetime.utcnow().isoformat())
    updated_at: str = Field(default_factory=lambda: datetime.utcnow().isoformat())


class BulkWhatsAppLog(BaseModel):
    """Log entry for bulk campaign events"""

    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    campaign_id: str
    recipient_id: Optional[str] = None

    # Log Details
    event_type: str = Field(..., description="Event type: message_sent, message_failed, self_message, campaign_paused, etc.")
    message: str
    details: Optional[Dict] = None

    # Timestamp
    created_at: str = Field(default_factory=lambda: datetime.utcnow().isoformat())


# ==================== REQUEST/RESPONSE MODELS ====================

class CreateCampaignRequest(BaseModel):
    """Request to create new bulk campaign"""
    name: str
    description: Optional[str] = None
    message_template: str
    whatsapp_number: str = Field(..., description="Your connected WhatsApp number (for self-messages)")
    delay_between_messages: int = Field(default=3, ge=2, le=5)
    self_message_interval: int = Field(default=10, ge=5, le=20)


class UploadRecipientsRequest(BaseModel):
    """Request to upload recipients via Excel"""
    # File will be handled via UploadFile in endpoint
    pass


class StartCampaignRequest(BaseModel):
    """Request to start campaign"""
    scheduled_at: Optional[str] = None  # ISO datetime for scheduled sending


class CampaignProgressResponse(BaseModel):
    """Response with campaign progress"""
    campaign_id: str
    status: CampaignStatus
    total_recipients: int
    messages_sent: int
    messages_failed: int
    messages_pending: int
    progress_percentage: float
    estimated_time_remaining: Optional[str] = None
    last_message_sent_at: Optional[str] = None


class RecipientListResponse(BaseModel):
    """Response with recipient list"""
    campaign_id: str
    total: int
    sent: int
    failed: int
    pending: int
    recipients: List[BulkWhatsAppRecipient]
