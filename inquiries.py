import re
from typing import Literal
from uuid import UUID, uuid4, uuid5

import httpx
from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, Field, ValidationError, field_validator
from supabase import PostgrestAPIError

from request_utils import PRIVATE_HEADERS, bounded_body, same_origin

TABLE = "contact_messages"
TOPICS = {
    "keg": "Keg and Special Orders",
    "wholesale": "Wholesale and Delivery",
    "other": "Other",
}
Topic = Literal["keg", "wholesale", "other"]
router = APIRouter(include_in_schema=False)


class ContactMessage(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")

    id: UUID
    first_name: str = Field(min_length=1, max_length=100)
    last_name: str = Field(min_length=1, max_length=100)
    email: str = Field(min_length=3, max_length=254)
    phone: str = Field(default="", max_length=50)
    topic: Topic | None = None
    message: str = Field(min_length=1, max_length=5000)
    language: Literal["en", "es"]
    website: str = Field(default="", max_length=254, exclude=True)

    @field_validator("email")
    @classmethod
    def valid_email(cls, value):
        if not re.fullmatch(r"[^\s@<>]+@[^\s@<>]+", value) or any(ord(char) < 32 for char in value):
            raise ValueError("Invalid email.")
        return value

    @field_validator("first_name", "last_name", "phone", "message")
    @classmethod
    def reject_null(cls, value):
        if "\0" in value:
            raise ValueError("Invalid text.")
        return value


@router.post("/contact/send", name="submit_contact", dependencies=[Depends(same_origin)])
async def submit_contact(request: Request):
    try:
        submission = ContactMessage.model_validate_json(await bounded_body(request, 32768))
    except ValidationError:
        raise HTTPException(422, "invalid", headers=PRIVATE_HEADERS) from None
    if not submission.website:
        client = getattr(request.app.state, "supabase", None)
        if client is None:
            raise HTTPException(503, "unavailable", headers=PRIVATE_HEADERS)
        # Keep a retry of the same form submission from creating a second inbox entry.
        message_id = uuid5(submission.id, submission.model_dump_json(exclude={"id"}))
        values = {**submission.model_dump(mode="json"), "id": str(message_id)}
        try:
            await client.table(TABLE).upsert(
                values, on_conflict="id", ignore_duplicates=True, returning="minimal",
            ).execute()
        except (PostgrestAPIError, httpx.HTTPError):
            raise HTTPException(503, "unavailable", headers=PRIVATE_HEADERS) from None
    return JSONResponse({"next_id": str(uuid4())}, status_code=201, headers=PRIVATE_HEADERS)
