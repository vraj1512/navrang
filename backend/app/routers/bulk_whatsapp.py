"""
📨 Bulk WhatsApp Marketing Router

API endpoints for bulk WhatsApp campaigns:
- Create campaigns
- Upload Excel recipients
- Start/pause/resume campaigns
- Track progress
- View logs
"""

import logging
import os
import asyncio
from fastapi import APIRouter, UploadFile, File, HTTPException, Depends, BackgroundTasks
from typing import List, Optional
from datetime import datetime

from app import database
from app.dependencies import require_role
from app.models.user import UserRole
from app.models.bulk_whatsapp import (
    BulkWhatsAppCampaign,
    BulkWhatsAppRecipient,
    BulkWhatsAppLog,
    CreateCampaignRequest,
    StartCampaignRequest,
    CampaignProgressResponse,
    CampaignStatus,
    MessageStatus
)
from app.services.bulk_whatsapp_service import bulk_whatsapp_service
from app.services.whatsapp_web_client import whatsapp_web_client


router = APIRouter(prefix="/bulk-whatsapp", tags=["Bulk WhatsApp Marketing"])


# ==================== CAMPAIGN MANAGEMENT ====================

@router.post("/campaigns")
async def create_campaign(
    request: CreateCampaignRequest,
    current_user: dict = Depends(require_role([UserRole.ADMIN]))
):
    """
    Create new bulk WhatsApp campaign.

    Example:
    {
        "name": "New Year 2025 Campaign",
        "description": "Send New Year wishes to all customers",
        "message_template": "Hey {fn}, Happy New Year from Navrang Jewellers! 🎉",
        "whatsapp_number": "+917600003038",
        "delay_between_messages": 3,
        "self_message_interval": 10
    }

    Note: whatsapp_number should be YOUR number connected to WhatsApp Web.
    Self-messages will be sent to this number every N messages for anti-ban.
    """
    try:
        # Create campaign
        campaign = BulkWhatsAppCampaign(
            name=request.name,
            description=request.description,
            message_template=request.message_template,
            whatsapp_number=request.whatsapp_number,  # Connected WhatsApp number
            delay_between_messages=request.delay_between_messages,
            self_message_interval=request.self_message_interval,
            created_by=current_user["id"],
            created_by_name=current_user.get("username")
        )

        # Save to database
        await database.db.bulk_whatsapp_campaigns.insert_one(campaign.dict())

        logging.info(f"✅ Campaign '{campaign.name}' created by {current_user.get('username')}")

        return {
            "success": True,
            "message": "Campaign created successfully",
            "campaign": campaign.dict()
        }

    except Exception as e:
        logging.error(f"❌ Create campaign error: {e}")
        raise HTTPException(status_code=500, detail=str(e))


@router.post("/campaigns/{campaign_id}/upload-excel")
async def upload_recipients(
    campaign_id: str,
    file: UploadFile = File(...),
    current_user: dict = Depends(require_role([UserRole.ADMIN]))
):
    """
    Upload Excel file with customer recipients.

    Excel must have columns:
    - first_name (required)
    - last_name (optional)
    - phone (required)
    - Any additional columns will be stored as custom fields

    Example Excel:
    | first_name | last_name | phone        |
    |------------|-----------|--------------|
    | Rakesh     | Patel     | 9876543210   |
    | Priya      | Shah      | +919876543211|
    """
    try:
        # Get campaign
        campaign_data = await database.db.bulk_whatsapp_campaigns.find_one({"id": campaign_id})
        if not campaign_data:
            raise HTTPException(status_code=404, detail="Campaign not found")

        campaign = BulkWhatsAppCampaign(**campaign_data)

        # Validate file type
        if not file.filename.endswith(('.xlsx', '.xls')):
            raise HTTPException(status_code=400, detail="File must be Excel (.xlsx or .xls)")

        # Save file temporarily
        upload_dir = "/tmp/bulk_whatsapp"
        os.makedirs(upload_dir, exist_ok=True)
        file_path = f"{upload_dir}/{campaign_id}_{file.filename}"

        with open(file_path, "wb") as f:
            content = await file.read()
            f.write(content)

        # Update campaign status
        await database.db.bulk_whatsapp_campaigns.update_one(
            {"id": campaign_id},
            {"$set": {
                "status": CampaignStatus.UPLOADING,
                "excel_file_name": file.filename,
                "excel_file_url": file_path
            }}
        )

        # Parse Excel
        customers = await bulk_whatsapp_service.parse_excel_file(file_path)

        if not customers:
            raise HTTPException(status_code=400, detail="No valid customers found in Excel")

        # Create recipient records
        total_recipients = await bulk_whatsapp_service.create_campaign_recipients(
            campaign_id,
            customers,
            campaign.message_template
        )

        # Update campaign
        await database.db.bulk_whatsapp_campaigns.update_one(
            {"id": campaign_id},
            {"$set": {
                "status": CampaignStatus.READY,
                "total_recipients": total_recipients,
                "recipients_uploaded": True,
                "messages_pending": total_recipients
            }}
        )

        logging.info(f"✅ Uploaded {total_recipients} recipients for campaign {campaign.name}")

        return {
            "success": True,
            "message": f"Uploaded {total_recipients} recipients successfully",
            "total_recipients": total_recipients
        }

    except HTTPException:
        raise
    except Exception as e:
        logging.error(f"❌ Upload recipients error: {e}")
        # Rollback campaign status
        await database.db.bulk_whatsapp_campaigns.update_one(
            {"id": campaign_id},
            {"$set": {"status": CampaignStatus.DRAFT, "last_error": str(e)}}
        )
        raise HTTPException(status_code=500, detail=str(e))


@router.post("/campaigns/{campaign_id}/start")
async def start_campaign(
    campaign_id: str,
    background_tasks: BackgroundTasks,
    current_user: dict = Depends(require_role([UserRole.ADMIN]))
):
    """
    Start sending messages for campaign.

    Implements smart anti-ban features:
    - 2-3 second delay between messages
    - Self-message every 10 messages to connected WhatsApp number
    - Pause/resume support
    """
    try:
        # Get campaign
        campaign_data = await database.db.bulk_whatsapp_campaigns.find_one({"id": campaign_id})
        if not campaign_data:
            raise HTTPException(status_code=404, detail="Campaign not found")

        campaign = BulkWhatsAppCampaign(**campaign_data)

        # Validate campaign is ready
        if campaign.status not in [CampaignStatus.READY, CampaignStatus.PAUSED]:
            raise HTTPException(
                status_code=400,
                detail=f"Campaign must be in 'ready' or 'paused' status. Current: {campaign.status}"
            )

        if not campaign.recipients_uploaded:
            raise HTTPException(status_code=400, detail="No recipients uploaded. Upload Excel first.")

        # Check WhatsApp connection
        if not whatsapp_web_client.is_authenticated:
            raise HTTPException(
                status_code=401,
                detail="WhatsApp not connected. Please scan QR code first at /api/whatsapp-web/initialize"
            )

        # Start campaign in background
        background_tasks.add_task(bulk_whatsapp_service.start_campaign, campaign_id)

        logging.info(f"🚀 Campaign '{campaign.name}' started by {current_user.get('username')}")

        return {
            "success": True,
            "message": f"Campaign '{campaign.name}' started successfully",
            "campaign_id": campaign_id,
            "total_recipients": campaign.total_recipients
        }

    except HTTPException:
        raise
    except Exception as e:
        logging.error(f"❌ Start campaign error: {e}")
        raise HTTPException(status_code=500, detail=str(e))


@router.post("/campaigns/{campaign_id}/pause")
async def pause_campaign(
    campaign_id: str,
    current_user: dict = Depends(require_role([UserRole.ADMIN]))
):
    """
    Pause running campaign.

    Campaign can be resumed later from where it left off.
    """
    try:
        # Get campaign
        campaign_data = await database.db.bulk_whatsapp_campaigns.find_one({"id": campaign_id})
        if not campaign_data:
            raise HTTPException(status_code=404, detail="Campaign not found")

        campaign = BulkWhatsAppCampaign(**campaign_data)

        if campaign.status != CampaignStatus.RUNNING:
            raise HTTPException(status_code=400, detail="Campaign is not running")

        # Pause campaign
        await bulk_whatsapp_service.pause_campaign(campaign_id)

        logging.info(f"⏸️ Campaign '{campaign.name}' paused by {current_user.get('username')}")

        return {
            "success": True,
            "message": f"Campaign '{campaign.name}' paused successfully"
        }

    except HTTPException:
        raise
    except Exception as e:
        logging.error(f"❌ Pause campaign error: {e}")
        raise HTTPException(status_code=500, detail=str(e))


@router.post("/campaigns/{campaign_id}/resume")
async def resume_campaign(
    campaign_id: str,
    background_tasks: BackgroundTasks,
    current_user: dict = Depends(require_role([UserRole.ADMIN]))
):
    """
    Resume paused campaign.

    Continues from where it left off.
    """
    try:
        # Get campaign
        campaign_data = await database.db.bulk_whatsapp_campaigns.find_one({"id": campaign_id})
        if not campaign_data:
            raise HTTPException(status_code=404, detail="Campaign not found")

        campaign = BulkWhatsAppCampaign(**campaign_data)

        if campaign.status != CampaignStatus.PAUSED:
            raise HTTPException(status_code=400, detail="Campaign is not paused")

        # Resume campaign in background
        background_tasks.add_task(bulk_whatsapp_service.resume_campaign, campaign_id)

        logging.info(f"▶️ Campaign '{campaign.name}' resumed by {current_user.get('username')}")

        return {
            "success": True,
            "message": f"Campaign '{campaign.name}' resumed successfully"
        }

    except HTTPException:
        raise
    except Exception as e:
        logging.error(f"❌ Resume campaign error: {e}")
        raise HTTPException(status_code=500, detail=str(e))


# ==================== CAMPAIGN INFO & MONITORING ====================

@router.get("/campaigns")
async def list_campaigns(
    status: Optional[CampaignStatus] = None,
    _: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF]))
):
    """
    List all bulk campaigns.

    Optional filter by status: draft, ready, running, paused, completed, failed
    """
    try:
        query = {}
        if status:
            query["status"] = status

        campaigns = await database.db.bulk_whatsapp_campaigns.find(query)\
            .sort("created_at", -1)\
            .to_list(None)

        return {
            "success": True,
            "total": len(campaigns),
            "campaigns": [BulkWhatsAppCampaign(**c).dict() for c in campaigns]
        }

    except Exception as e:
        logging.error(f"❌ List campaigns error: {e}")
        raise HTTPException(status_code=500, detail=str(e))


@router.get("/campaigns/{campaign_id}")
async def get_campaign(
    campaign_id: str,
    _: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF]))
):
    """Get campaign details with progress"""
    try:
        campaign_data = await database.db.bulk_whatsapp_campaigns.find_one({"id": campaign_id})
        if not campaign_data:
            raise HTTPException(status_code=404, detail="Campaign not found")

        campaign = BulkWhatsAppCampaign(**campaign_data)

        # Calculate progress percentage
        if campaign.total_recipients > 0:
            progress = (campaign.messages_sent / campaign.total_recipients) * 100
        else:
            progress = 0

        return {
            "success": True,
            "campaign": campaign.dict(),
            "progress": CampaignProgressResponse(
                campaign_id=campaign_id,
                status=campaign.status,
                total_recipients=campaign.total_recipients,
                messages_sent=campaign.messages_sent,
                messages_failed=campaign.messages_failed,
                messages_pending=campaign.messages_pending,
                progress_percentage=round(progress, 2)
            ).dict()
        }

    except HTTPException:
        raise
    except Exception as e:
        logging.error(f"❌ Get campaign error: {e}")
        raise HTTPException(status_code=500, detail=str(e))


@router.get("/campaigns/{campaign_id}/recipients")
async def get_recipients(
    campaign_id: str,
    status: Optional[MessageStatus] = None,
    limit: int = 100,
    skip: int = 0,
    _: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF]))
):
    """
    Get recipients for campaign.

    Optional filter by message status: pending, sending, sent, failed
    """
    try:
        query = {"campaign_id": campaign_id}
        if status:
            query["message_status"] = status

        # Get total count
        total = await database.db.bulk_whatsapp_recipients.count_documents(query)

        # Get paginated recipients
        recipients = await database.db.bulk_whatsapp_recipients.find(query)\
            .skip(skip)\
            .limit(limit)\
            .to_list(None)

        # Get status counts
        sent = await database.db.bulk_whatsapp_recipients.count_documents({
            "campaign_id": campaign_id,
            "message_status": MessageStatus.SENT
        })

        failed = await database.db.bulk_whatsapp_recipients.count_documents({
            "campaign_id": campaign_id,
            "message_status": MessageStatus.FAILED
        })

        pending = await database.db.bulk_whatsapp_recipients.count_documents({
            "campaign_id": campaign_id,
            "message_status": MessageStatus.PENDING
        })

        return {
            "success": True,
            "total": total,
            "sent": sent,
            "failed": failed,
            "pending": pending,
            "recipients": [BulkWhatsAppRecipient(**r).dict() for r in recipients]
        }

    except Exception as e:
        logging.error(f"❌ Get recipients error: {e}")
        raise HTTPException(status_code=500, detail=str(e))


@router.get("/campaigns/{campaign_id}/logs")
async def get_campaign_logs(
    campaign_id: str,
    limit: int = 100,
    skip: int = 0,
    _: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF]))
):
    """Get campaign activity logs"""
    try:
        logs = await database.db.bulk_whatsapp_logs.find({"campaign_id": campaign_id})\
            .sort("created_at", -1)\
            .skip(skip)\
            .limit(limit)\
            .to_list(None)

        total = await database.db.bulk_whatsapp_logs.count_documents({"campaign_id": campaign_id})

        return {
            "success": True,
            "total": total,
            "logs": [BulkWhatsAppLog(**log).dict() for log in logs]
        }

    except Exception as e:
        logging.error(f"❌ Get logs error: {e}")
        raise HTTPException(status_code=500, detail=str(e))


@router.delete("/campaigns/{campaign_id}")
async def delete_campaign(
    campaign_id: str,
    current_user: dict = Depends(require_role([UserRole.ADMIN]))
):
    """
    Delete campaign and all its data.

    WARNING: This cannot be undone!
    """
    try:
        # Get campaign
        campaign_data = await database.db.bulk_whatsapp_campaigns.find_one({"id": campaign_id})
        if not campaign_data:
            raise HTTPException(status_code=404, detail="Campaign not found")

        campaign = BulkWhatsAppCampaign(**campaign_data)

        # Cannot delete running campaign
        if campaign.status == CampaignStatus.RUNNING:
            raise HTTPException(status_code=400, detail="Cannot delete running campaign. Pause it first.")

        # Delete campaign data
        await database.db.bulk_whatsapp_campaigns.delete_one({"id": campaign_id})
        await database.db.bulk_whatsapp_recipients.delete_many({"campaign_id": campaign_id})
        await database.db.bulk_whatsapp_logs.delete_many({"campaign_id": campaign_id})

        logging.info(f"🗑️ Campaign '{campaign.name}' deleted by {current_user.get('username')}")

        return {
            "success": True,
            "message": f"Campaign '{campaign.name}' deleted successfully"
        }

    except HTTPException:
        raise
    except Exception as e:
        logging.error(f"❌ Delete campaign error: {e}")
        raise HTTPException(status_code=500, detail=str(e))
