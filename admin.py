import io
import json
import os
from datetime import datetime, timezone
from typing import Literal
from uuid import UUID, uuid4

import httpx
from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.responses import JSONResponse
from PIL import Image, ImageOps
from pydantic import BaseModel, Field, StrictBool, ValidationError
from starlette.concurrency import run_in_threadpool
from supabase import PostgrestAPIError, StorageException

from content import BUCKET, SECTIONS, TABLE, read_content
from inquiries import TABLE as INBOX_TABLE, Topic
from request_utils import PRIVATE_HEADERS, bounded_body, same_origin

router = APIRouter(prefix="/admin/api", include_in_schema=False)
COOKIE = "riverhead_admin"
MAX_IMAGE_BYTES = 8 * 1024 * 1024
INBOX_PAGE_SIZE = 25


class Credentials(BaseModel):
    email: str = Field(min_length=3, max_length=254)
    password: str = Field(min_length=1, max_length=1024)


class MessageStatus(BaseModel):
    is_read: StrictBool


def get_backend(request):
    client = getattr(request.app.state, "supabase", None)
    allowed = {value.strip().lower() for value in os.getenv("ADMIN_USER_IDS", "").split(",") if value.strip()}
    if not client or not allowed:
        raise HTTPException(503, "setup", headers=PRIVATE_HEADERS)
    return client, allowed


async def require_admin(request: Request):
    token = request.cookies.get(COOKIE)
    if not token:
        raise HTTPException(401, "sign_in", headers=PRIVATE_HEADERS)

    client, allowed = get_backend(request)
    try:
        response = await request.app.state.supabase_http.get(
            str(client.supabase_url.joinpath("auth", "v1", "user")),
            headers={"apikey": client.supabase_key, "Authorization": f"Bearer {token}"},
        )
    except httpx.HTTPError:
        raise HTTPException(503, "unavailable", headers=PRIVATE_HEADERS) from None
    if response.status_code in {401, 403}:
        raise HTTPException(401, "sign_in", headers=PRIVATE_HEADERS)
    if not response.is_success:
        raise HTTPException(503, "unavailable", headers=PRIVATE_HEADERS)
    if response.json().get("id", "").lower() not in allowed:
        raise HTTPException(403, "forbidden", headers=PRIVATE_HEADERS)
    return client


@router.post("/session", dependencies=[Depends(same_origin)])
async def sign_in(request: Request):
    client, allowed = get_backend(request)
    try:
        credentials = Credentials.model_validate_json(await bounded_body(request, 4096))
    except ValidationError:
        raise HTTPException(400, "credentials", headers=PRIVATE_HEADERS) from None

    try:
        response = await request.app.state.supabase_http.post(
            str(client.supabase_url.joinpath("auth", "v1", "token")),
            params={"grant_type": "password"},
            headers={"apikey": client.supabase_key},
            json=credentials.model_dump(),
        )
    except httpx.HTTPError:
        raise HTTPException(503, "unavailable", headers=PRIVATE_HEADERS) from None

    if response.status_code == 429:
        raise HTTPException(429, "rate_limited", headers=PRIVATE_HEADERS)
    if response.status_code in {400, 401, 403, 422}:
        raise HTTPException(401, "credentials", headers=PRIVATE_HEADERS)
    if not response.is_success:
        raise HTTPException(503, "unavailable", headers=PRIVATE_HEADERS)

    session = response.json()
    if session.get("user", {}).get("id", "").lower() not in allowed:
        raise HTTPException(401, "credentials", headers=PRIVATE_HEADERS)

    result = JSONResponse({"signed_in": True}, headers=PRIVATE_HEADERS)
    result.set_cookie(
        COOKIE, session["access_token"], max_age=min(session["expires_in"], 3600),
        path="/admin/api", httponly=True, samesite="strict", secure=request.url.scheme == "https",
    )
    return result


@router.delete("/session", dependencies=[Depends(same_origin)])
async def sign_out(request: Request):
    client = getattr(request.app.state, "supabase", None)
    token = request.cookies.get(COOKIE)
    if client and token:
        try:
            await request.app.state.supabase_http.post(
                str(client.supabase_url.joinpath("auth", "v1", "logout")),
                params={"scope": "local"},
                headers={"apikey": client.supabase_key, "Authorization": f"Bearer {token}"},
            )
        except httpx.HTTPError:
            pass

    result = JSONResponse({"signed_in": False}, headers=PRIVATE_HEADERS)
    result.delete_cookie(COOKIE, path="/admin/api", httponly=True, samesite="strict", secure=request.url.scheme == "https")
    return result


@router.get("/content")
async def dashboard_content(client=Depends(require_admin)):
    try:
        data, revisions = await read_content(client, allow_fallback=False)
    except (PostgrestAPIError, httpx.HTTPError, ValidationError):
        raise HTTPException(503, "database", headers=PRIVATE_HEADERS) from None
    if revisions.keys() != SECTIONS.keys():
        raise HTTPException(503, "database", headers=PRIVATE_HEADERS)
    return JSONResponse({"content": data, "revisions": revisions}, headers=PRIVATE_HEADERS)


@router.get("/messages")
async def inbox(
    topic: Topic | Literal["all", "none"] = "all",
    status: Literal["all", "read", "unread"] = "all",
    page: int = Query(0, ge=0),
    client=Depends(require_admin),
):
    query = client.table(INBOX_TABLE).select(
        "id,first_name,last_name,email,phone,topic,message,language,is_read,created_at"
    )
    if topic == "none":
        query = query.is_("topic", "null")
    elif topic != "all":
        query = query.eq("topic", topic)
    if status != "all":
        query = query.eq("is_read", "true" if status == "read" else "false")
    offset = page * INBOX_PAGE_SIZE
    try:
        result = await query.order("created_at", desc=True).order("id", desc=True).range(
            offset, offset + INBOX_PAGE_SIZE,
        ).execute()
    except (PostgrestAPIError, httpx.HTTPError):
        raise HTTPException(503, "inbox_database", headers=PRIVATE_HEADERS) from None
    return JSONResponse({
        "messages": result.data[:INBOX_PAGE_SIZE], "has_next": len(result.data) > INBOX_PAGE_SIZE,
    }, headers=PRIVATE_HEADERS)


@router.patch("/messages/{message_id}", dependencies=[Depends(same_origin)])
async def mark_message(message_id: UUID, status: MessageStatus, client=Depends(require_admin)):
    try:
        result = await client.table(INBOX_TABLE).update(status.model_dump()).eq(
            "id", str(message_id),
        ).select("is_read").execute()
    except (PostgrestAPIError, httpx.HTTPError):
        raise HTTPException(503, "inbox_database", headers=PRIVATE_HEADERS) from None
    if not result.data:
        raise HTTPException(404, "message_missing", headers=PRIVATE_HEADERS)
    return JSONResponse(result.data[0], headers=PRIVATE_HEADERS)


@router.put("/content/{section}", dependencies=[Depends(same_origin)])
async def save_section(section: str, request: Request, client=Depends(require_admin)):
    if section not in SECTIONS:
        raise HTTPException(404, "invalid", headers=PRIVATE_HEADERS)
    try:
        payload = json.loads(await bounded_body(request, 512 * 1024))
        revision = payload["revision"]
        if type(revision) is not int or not 0 <= revision < 2**53 - 1:
            raise ValueError
        value = SECTIONS[section].model_validate(payload["content"]).model_dump()
    except (KeyError, TypeError, ValueError):
        raise HTTPException(422, "invalid", headers=PRIVATE_HEADERS) from None

    try:
        result = await client.table(TABLE).update({
            "content": value,
            "revision": revision + 1,
            "updated_at": datetime.now(timezone.utc).isoformat(),
        }).eq("section", section).eq("revision", revision).execute()
    except (PostgrestAPIError, httpx.HTTPError):
        raise HTTPException(503, "database", headers=PRIVATE_HEADERS) from None
    if not result.data:
        raise HTTPException(409, "conflict", headers=PRIVATE_HEADERS)
    return JSONResponse({"revision": revision + 1}, headers=PRIVATE_HEADERS)


def prepare_photo(raw):
    with Image.open(io.BytesIO(raw), formats=["JPEG", "PNG", "WEBP", "AVIF"]) as image:
        if image.width * image.height > 30_000_000 or getattr(image, "is_animated", False):
            raise ValueError
        image = ImageOps.exif_transpose(image)
        image.thumbnail((3000, 3000), Image.Resampling.LANCZOS)
        photo = image.convert("RGBA" if image.has_transparency_data else "RGB")
        buffer = io.BytesIO()
        photo.save(buffer, "WEBP", quality=86)
        return buffer.getvalue()


@router.post("/photo", dependencies=[Depends(same_origin)])
async def upload_photo(request: Request, client=Depends(require_admin)):
    raw = await bounded_body(request, MAX_IMAGE_BYTES)
    try:
        photo = await run_in_threadpool(prepare_photo, raw)
    except (OSError, ValueError, Image.DecompressionBombError):
        raise HTTPException(422, "invalid_image", headers=PRIVATE_HEADERS) from None
    if len(photo) > MAX_IMAGE_BYTES:
        raise HTTPException(413, "too_large", headers=PRIVATE_HEADERS)
    key = f"{uuid4().hex}.webp"
    try:
        await client.storage.from_(BUCKET).upload(
            key, photo, {"content-type": "image/webp", "cache-control": "31536000", "upsert": "false"},
        )
    except (StorageException, httpx.HTTPError):
        raise HTTPException(503, "storage", headers=PRIVATE_HEADERS) from None
    return JSONResponse({"src": key}, headers=PRIVATE_HEADERS)
