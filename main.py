import os
import re
from contextlib import asynccontextmanager
from pathlib import Path
from urllib.parse import urlencode
from uuid import uuid4

import httpx
from dotenv import load_dotenv
from fastapi import FastAPI, Request
from fastapi.responses import HTMLResponse, RedirectResponse
from fastapi.staticfiles import StaticFiles
from fastapi.templating import Jinja2Templates
from supabase import AsyncClientOptions, acreate_client

from admin import router as admin_router
from content import MATERIALS, SPANISH, media_context, read_content
from inquiries import TOPICS, router as contact_router


ROOT = Path(__file__).resolve().parent


@asynccontextmanager
async def lifespan(app: FastAPI):
    load_dotenv(ROOT / ".env")
    supabase_url = os.getenv("SUPABASE_URL")
    supabase_key = os.getenv("SUPABASE_SECRET_KEY")
    app.state.supabase = None
    app.state.supabase_http = None
    if not (supabase_url and supabase_key):
        yield
        return

    async with httpx.AsyncClient() as http_client:
        app.state.supabase_http = http_client
        app.state.supabase = await acreate_client(
            supabase_url,
            supabase_key,
            options=AsyncClientOptions(
                auto_refresh_token=False,
                persist_session=False,
                httpx_client=http_client,
            ),
        )
        yield


app = FastAPI(title="Riverhead Beverage", lifespan=lifespan)
app.mount("/static", StaticFiles(directory=ROOT / "static"), name="static")
app.include_router(admin_router)
app.include_router(contact_router)
templates = Jinja2Templates(directory=str(ROOT / "templates"))
LANGUAGES = {"en", "es"}
LANGUAGE_COOKIE = "riverhead_language"


def browser_language(accept_language: str) -> str:
    preferred, best_quality = "en", 0.0
    for entry in accept_language.split(","):
        tag, separator, parameter = entry.partition(";")
        language = tag.strip().lower().split("-", 1)[0]
        if language not in LANGUAGES:
            continue

        quality = 1.0
        if separator:
            key, _, value = parameter.partition("=")
            if key.strip().lower() != "q":
                continue
            try:
                quality = float(value)
            except ValueError:
                continue

        if best_quality < quality <= 1.0:
            preferred, best_quality = language, quality

    return preferred


async def render_page(request: Request, template: str, *, private=False):
    route = request.scope["route"].name
    language = "es" if route.endswith("_es") else "en"
    page = route.removesuffix("_es")
    requested = request.query_params.get("lang")
    selected = requested if requested in LANGUAGES else None
    saved = request.cookies.get(LANGUAGE_COOKIE)
    preferred = selected or language
    headers = {"Vary": "Accept-Language, Cookie", "Cache-Control": "private"}
    if private:
        headers.update({"Cache-Control": "private, no-store", "X-Robots-Tag": "noindex", "Referrer-Policy": "same-origin"})

    if selected is None and language == "en":
        preferred = saved if saved in LANGUAGES else browser_language(request.headers.get("accept-language", ""))

    if preferred != language:
        target_name = f"{page}_es" if preferred == "es" else page
        target = request.url_for(target_name).path
        if request.url.query:
            target = f"{target}?{request.url.query}"
        return RedirectResponse(target, headers={**headers, "Cache-Control": "private, no-store"})

    def page_url(name: str, locale: str = language, **query_params: str):
        path = request.url_for(f"{name}_es" if locale == "es" else name).path
        if locale != language or (locale == "en" and selected == "en" and saved != "en"):
            query_params["lang"] = locale
        return f"{path}?{urlencode(query_params)}" if query_params else path

    def translate(message: str):
        return SPANISH.get(message, message) if language == "es" else message

    client = None if private else getattr(request.app.state, "supabase", None)
    site, _ = await read_content(client)
    phone = site["business"]["phone"]
    digits = re.sub(r"[^0-9]", "", phone)
    phone_prefix = "+1" if len(digits) == 10 and not phone.startswith("+") else "+"

    response = templates.TemplateResponse(
        request=request,
        name=template,
        context={
            "language": language, "page": page, "page_url": page_url, "t": translate,
            "localize": lambda text: text[language], "site": site, "business": site["business"],
            "phone_href": f"tel:{phone_prefix}{digits}",
            "photos": site["photos"], "redemption_materials": MATERIALS, **media_context(request),
            "contact_topics": TOPICS, "submission_id": str(uuid4()) if page == "contact" else None,
        },
        headers={**headers, "Content-Language": language},
    )
    if selected and selected != saved:
        response.set_cookie(
            LANGUAGE_COOKIE,
            selected,
            max_age=365 * 24 * 60 * 60,
            httponly=True,
            secure=request.url.scheme == "https",
            samesite="lax",
        )
        response.headers["Cache-Control"] = "private, no-store"
    return response


@app.get("/es", name="homepage_es", include_in_schema=False, response_class=HTMLResponse)
@app.get("/", response_class=HTMLResponse)
async def homepage(request: Request):
    return await render_page(request, "index.html")


@app.get("/es/venta-al-por-mayor", name="wholesale_es", include_in_schema=False, response_class=HTMLResponse)
@app.get("/wholesale", response_class=HTMLResponse)
async def wholesale(request: Request):
    return await render_page(request, "wholesale.html")


@app.get("/es/nosotros", name="about_es", include_in_schema=False, response_class=HTMLResponse)
@app.get("/about", response_class=HTMLResponse)
async def about(request: Request):
    return await render_page(request, "about.html")


@app.get("/es/devolucion-de-envases", name="redemption_center_es", include_in_schema=False, response_class=HTMLResponse)
@app.get("/redemption-center", response_class=HTMLResponse)
async def redemption_center(request: Request):
    return await render_page(request, "redemption.html")


@app.get("/es/contacto", name="contact_es", include_in_schema=False, response_class=HTMLResponse)
@app.get("/contact", response_class=HTMLResponse)
async def contact(request: Request):
    return await render_page(request, "contact.html")


@app.get("/es/admin", name="admin_es", include_in_schema=False, response_class=HTMLResponse)
@app.get("/admin", name="admin", include_in_schema=False, response_class=HTMLResponse)
async def admin_dashboard(request: Request):
    return await render_page(request, "admin.html", private=True)
