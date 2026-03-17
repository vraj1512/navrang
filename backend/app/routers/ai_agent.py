from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from typing import List, Dict, Any

from app.dependencies import get_current_user
from app.models.user import User

router = APIRouter(tags=["AI Agent"])

class ChatMessage(BaseModel):
    role: str
    content: str

class ChatRequest(BaseModel):
    messages: List[ChatMessage]
    
class ChatResponse(BaseModel):
    response: str

@router.post("/chat", response_model=ChatResponse)
async def ai_agent_chat(
    request: ChatRequest,
    current_user: User = Depends(get_current_user)
):
    """
    Endpoint for the OpenClaw/AI floating widget to communicate.
    In a full implementation, this would route to the AI model with function calling
    capabilities mapped to Navrang ERP backend functions.
    """
    # For now, we mock the AI agent response to demonstrate the loop
    last_message = request.messages[-1].content.lower()
    
    reply = "I am the Navrang AI Assistant. I can help you manage your ERP."
    
    if "pending" in last_message and "settlement" in last_message:
        reply = "I checked the system. You have 3 pending settlements for Ameza Jewels and 1 for Shree Krishna."
    elif "stock" in last_message:
        reply = "Navigating to stock module functions. I can help you print barcodes or tally inventory."
    
    return {"response": reply}
