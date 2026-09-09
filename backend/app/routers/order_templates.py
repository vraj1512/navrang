"""
Order Templates Router - Phase 16

Save and reuse common order configurations:
- Create templates from frequently ordered items
- Quick order creation using templates
- Template management (CRUD)
- Usage tracking

Endpoints:
- POST   /api/order-templates - Create template
- GET    /api/order-templates - List templates
- GET    /api/order-templates/:id - Get template
- PATCH  /api/order-templates/:id - Update template
- DELETE /api/order-templates/:id - Delete template (soft)
- POST   /api/order-templates/:id/use - Increment usage count
"""

from fastapi import APIRouter, HTTPException, Depends
from typing import List, Optional
from app import database
from app.dependencies import get_current_user, require_role
from app.models.user import UserRole
from app.models.order_template import (
    OrderTemplate,
    CreateOrderTemplateRequest,
    UpdateOrderTemplateRequest,
    OrderTemplateListItem,
    TemplateCategory
)
from app.utils.datetime_utils import get_ist_now_isoformat
import logging
import re
# SECURITY FIX: per-router rate limiter to prevent brute-force / scraping
from slowapi import Limiter
from slowapi.util import get_remote_address
def _safe_remote_address(request=None):
    """Return client IP when a Request is available, otherwise a safe fallback."""
    try:
        return get_remote_address(request)
    except Exception:
        return "no-request"

limiter = Limiter(key_func=_safe_remote_address)


router = APIRouter(tags=["Order Templates"])



@limiter.limit("60/minute")



@router.post("/order-templates", status_code=201)
async def create_template(
    request: CreateOrderTemplateRequest,
    current_user: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF]))
):
    """
    Create a new order template

    Allows saving common order configurations for quick reuse.
    Staff can create templates for their own use or share publicly.
    """
    try:
        # Build template object
        template_data = OrderTemplate(
            template_name=request.template_name,
            template_name_english=request.template_name_english,
            category=request.category,
            description=request.description,
            items=request.items,
            is_public=request.is_public,
            created_by_id=current_user["id"],
            created_by_name=current_user["full_name"]
        )

        # Use model_dump for Pydantic v2
        template_dict = template_data.model_dump() if hasattr(template_data, 'model_dump') else template_data.dict()

        # Insert into database
        await database.db.order_templates.insert_one(template_dict)

        logging.info(f"Order template created: {template_data.id} by {current_user['full_name']}")

        return {
            "success": True,
            "message": "Order template created successfully",
            "template": template_dict
        }

    except Exception as e:
        logging.error(f"Error creating order template: {str(e)}")
        raise HTTPException(status_code=500, detail=f"Failed to create template: {str(e)}")


@limiter.limit("60/minute")


@router.get("/order-templates")
async def list_templates(
    category: Optional[TemplateCategory] = None,
    search: Optional[str] = None,
    current_user: dict = Depends(get_current_user)
):
    """
    List order templates

    Returns templates visible to the user:
    - Public templates
    - User's own private templates
    """
    try:
        # Build filter
        filter_query = {"deleted_at": None}

        # Category filter
        if category:
            filter_query["category"] = category

        # Show public templates + user's own private templates
        access_conditions = [
            {"is_public": True},
            {"created_by_id": current_user["id"]}
        ]

        # Search filter
        if search:
            # 🔒 P0 FIX: Escape regex special characters to prevent NoSQL injection
            escaped_search = re.escape(search)
            search_conditions = [
                {"template_name": {"$regex": escaped_search, "$options": "i"}},
                {"template_name_english": {"$regex": escaped_search, "$options": "i"}},
                {"description": {"$regex": escaped_search, "$options": "i"}}
            ]
            
            # Combine access control AND search (intersection)
            filter_query["$and"] = [
                {"$or": access_conditions},
                {"$or": search_conditions}
            ]
        else:
            # Only access control
            filter_query["$or"] = access_conditions

        # Fetch templates
        templates = await database.db.order_templates.find(filter_query).sort("created_at", -1).to_list(None)

        # Convert to list items
        template_list = []
        for t in templates:
            template_list.append(OrderTemplateListItem(
                id=t["id"],
                template_name=t["template_name"],
                template_name_english=t.get("template_name_english"),
                category=t["category"],
                description=t.get("description"),
                item_count=len(t.get("items", [])),
                usage_count=t.get("usage_count", 0),
                is_active=t.get("is_active", True),
                is_public=t.get("is_public", True),
                created_by_name=t.get("created_by_name", "Unknown"),
                created_at=t["created_at"]
            ))

        return {
            "success": True,
            "templates": [t.dict() if hasattr(t, 'dict') else t.model_dump() for t in template_list],
            "total": len(template_list)
        }

    except Exception as e:
        logging.error(f"Error listing templates: {str(e)}")
        raise HTTPException(status_code=500, detail=f"Failed to fetch templates: {str(e)}")


@limiter.limit("60/minute")


@router.get("/order-templates/{template_id}")
async def get_template(
    template_id: str,
    current_user: dict = Depends(get_current_user)
):
    """Get a specific order template"""
    try:
        template = await database.db.order_templates.find_one({
            "id": template_id,
            "deleted_at": None
        })

        if not template:
            raise HTTPException(status_code=404, detail="Template not found")

        # Check access (public or owner)
        if not template.get("is_public") and template.get("created_by_id") != current_user["id"]:
            raise HTTPException(status_code=403, detail="Access denied to private template")

        return {
            "success": True,
            "template": template
        }

    except HTTPException:
        raise
    except Exception as e:
        logging.error(f"Error fetching template: {str(e)}")
        raise HTTPException(status_code=500, detail=f"Failed to fetch template: {str(e)}")


@limiter.limit("60/minute")


@router.patch("/order-templates/{template_id}")
async def update_template(
    template_id: str,
    request: UpdateOrderTemplateRequest,
    current_user: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF]))
):
    """Update an order template (owner or admin only)"""
    try:
        # Find template
        template = await database.db.order_templates.find_one({
            "id": template_id,
            "deleted_at": None
        })

        if not template:
            raise HTTPException(status_code=404, detail="Template not found")

        # Check ownership (only creator or admin can update)
        if template.get("created_by_id") != current_user["id"] and current_user["role"] != UserRole.ADMIN.value:
            raise HTTPException(status_code=403, detail="Only template creator or admin can update")

        # Build update data
        update_data = {}
        if request.template_name is not None:
            update_data["template_name"] = request.template_name
        if request.template_name_english is not None:
            update_data["template_name_english"] = request.template_name_english
        if request.category is not None:
            update_data["category"] = request.category
        if request.description is not None:
            update_data["description"] = request.description
        if request.items is not None:
            # Convert to dict
            update_data["items"] = [
                item.model_dump() if hasattr(item, 'model_dump') else item.dict()
                for item in request.items
            ]
        if request.is_active is not None:
            update_data["is_active"] = request.is_active
        if request.is_public is not None:
            update_data["is_public"] = request.is_public

        update_data["updated_at"] = get_ist_now_isoformat()

        # Update database
        await database.db.order_templates.update_one(
            {"id": template_id},
            {"$set": update_data}
        )

        # Fetch updated template
        updated_template = await database.db.order_templates.find_one({"id": template_id})

        logging.info(f"Template updated: {template_id} by {current_user['full_name']}")

        return {
            "success": True,
            "message": "Template updated successfully",
            "template": updated_template
        }

    except HTTPException:
        raise
    except Exception as e:
        logging.error(f"Error updating template: {str(e)}")
        raise HTTPException(status_code=500, detail=f"Failed to update template: {str(e)}")


@limiter.limit("60/minute")


@router.delete("/order-templates/{template_id}")
async def delete_template(
    template_id: str,
    current_user: dict = Depends(require_role([UserRole.ADMIN, UserRole.STAFF]))
):
    """Delete an order template (soft delete, owner or admin only)"""
    try:
        # Find template
        template = await database.db.order_templates.find_one({
            "id": template_id,
            "deleted_at": None
        })

        if not template:
            raise HTTPException(status_code=404, detail="Template not found")

        # Check ownership
        if template.get("created_by_id") != current_user["id"] and current_user["role"] != UserRole.ADMIN.value:
            raise HTTPException(status_code=403, detail="Only template creator or admin can delete")

        # Soft delete
        await database.db.order_templates.update_one(
            {"id": template_id},
            {"$set": {
                "deleted_at": get_ist_now_isoformat(),
                "updated_at": get_ist_now_isoformat()
            }}
        )

        logging.info(f"Template deleted: {template_id} by {current_user['full_name']}")

        return {
            "success": True,
            "message": "Template deleted successfully"
        }

    except HTTPException:
        raise
    except Exception as e:
        logging.error(f"Error deleting template: {str(e)}")
        raise HTTPException(status_code=500, detail=f"Failed to delete template: {str(e)}")


@limiter.limit("60/minute")


@router.post("/order-templates/{template_id}/use")
async def increment_usage(
    template_id: str,
    current_user: dict = Depends(get_current_user)
):
    """
    Increment usage count when template is used to create an order

    Called automatically when user creates order from template.
    """
    try:
        # Increment usage count
        result = await database.db.order_templates.update_one(
            {"id": template_id, "deleted_at": None},
            {"$inc": {"usage_count": 1}}
        )

        if result.modified_count == 0:
            raise HTTPException(status_code=404, detail="Template not found")

        return {
            "success": True,
            "message": "Usage count incremented"
        }

    except HTTPException:
        raise
    except Exception as e:
        logging.error(f"Error incrementing usage: {str(e)}")
        raise HTTPException(status_code=500, detail=str(e))