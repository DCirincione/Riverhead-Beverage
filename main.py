import json
from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.responses import HTMLResponse, RedirectResponse
from fastapi.staticfiles import StaticFiles
from fastapi.templating import Jinja2Templates


ROOT = Path(__file__).resolve().parent

app = FastAPI(title="Riverhead Beverage")
app.mount("/static", StaticFiles(directory=ROOT / "static"), name="static")
templates = Jinja2Templates(directory=str(ROOT / "templates"))
SPANISH = json.loads((ROOT / "translations" / "es.json").read_text(encoding="utf-8"))
LANGUAGES = {"en", "es"}
LANGUAGE_COOKIE = "riverhead_language"

SITE_PAGES = (
    ("homepage", "Home"),
    ("wholesale", "Wholesale"),
    ("redemption_center", "Redemption Center"),
    ("about", "About Us"),
    ("contact", "Contact"),
)

BUSINESS = {
    "street": "998 Osborn Ave",
    "locality": "Riverhead, NY 11901",
    "phone": "631-727-0440",
    "phone_href": "tel:+16317270440",
    "email": "Riverheadbeverage@gmail.com",
    "hours": {
        "Monday–Saturday": "9 AM–7 PM",
        "Sunday": "10 AM–5 PM",
    },
}

REDEMPTION_HOURS = {
    "Monday–Saturday": "9 AM–5 PM",
    "Sunday": "10 AM–4 PM",
}

GLASS_REDEMPTION_GROUPS = {
    "Claire Rose": ("Bud", "Greenport"),
    "Manhattan": ("Coors", "Sam Adams", "Labatt"),
    "Boening": ("Miller",),
    "Union": (),
}

REDEMPTION_GROUPS = {
    "Plastic bottles": {
        "Poland Spring": ("Poland Spring", "Deer Park", "Pure Life"),
        "Coke": ("Coke", "Sprite"),
        "Pepsi": (),
        "Canada Dry": (),
        "Polar": (),
    },
    "Glass bottles": GLASS_REDEMPTION_GROUPS,
    "Cans": dict.fromkeys(
        (*GLASS_REDEMPTION_GROUPS, "SKI", "Coke", "Pepsi", "Canada Dry", "Polar", "Monster", "Red Bull"),
        (),
    ),
}

PLASTIC_SINGLE_BRANDS = ("Hal’s", "Kirkland", "Wesley Farms", "Smart Water")

SOCIAL_LINKS = {
    "Instagram": "https://www.instagram.com/riverheadbeverage/",
    "Facebook": "https://www.facebook.com/RiverheadBeverage/",
}

templates.env.globals.update(business=BUSINESS, social_links=SOCIAL_LINKS, site_pages=SITE_PAGES)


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


def render_page(request: Request, template: str, **context):
    route = request.scope["route"].name
    language = "es" if route.endswith("_es") else "en"
    page = route.removesuffix("_es")
    requested = request.query_params.get("lang")
    selected = requested if requested in LANGUAGES else None
    saved = request.cookies.get(LANGUAGE_COOKIE)
    preferred = selected or language
    headers = {"Vary": "Accept-Language, Cookie", "Cache-Control": "private"}

    if selected is None and language == "en":
        preferred = saved if saved in LANGUAGES else browser_language(request.headers.get("accept-language", ""))

    if preferred != language:
        target_name = f"{page}_es" if preferred == "es" else page
        target = request.url_for(target_name).path
        if request.url.query:
            target = f"{target}?{request.url.query}"
        return RedirectResponse(target, headers={**headers, "Cache-Control": "private, no-store"})

    def page_url(name: str, locale: str = language):
        path = request.url_for(f"{name}_es" if locale == "es" else name).path
        if locale != language or (locale == "en" and selected == "en" and saved != "en"):
            return f"{path}?lang={locale}"
        return path

    def translate(message: str):
        return SPANISH.get(message, message) if language == "es" else message

    response = templates.TemplateResponse(
        request=request,
        name=template,
        context={"language": language, "page": page, "page_url": page_url, "t": translate, **context},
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
    return render_page(request, "index.html")


@app.get("/es/venta-al-por-mayor", name="wholesale_es", include_in_schema=False, response_class=HTMLResponse)
@app.get("/wholesale", response_class=HTMLResponse)
async def wholesale(request: Request):
    return render_page(request, "wholesale.html")


@app.get("/es/nosotros", name="about_es", include_in_schema=False, response_class=HTMLResponse)
@app.get("/about", response_class=HTMLResponse)
async def about(request: Request):
    return render_page(request, "about.html")


@app.get("/es/devolucion-de-envases", name="redemption_center_es", include_in_schema=False, response_class=HTMLResponse)
@app.get("/redemption-center", response_class=HTMLResponse)
async def redemption_center(request: Request):
    return render_page(
        request,
        "redemption.html",
        redemption_hours=REDEMPTION_HOURS,
        redemption_groups=REDEMPTION_GROUPS,
        plastic_single_brands=PLASTIC_SINGLE_BRANDS,
    )


@app.get("/es/contacto", name="contact_es", include_in_schema=False, response_class=HTMLResponse)
@app.get("/contact", response_class=HTMLResponse)
async def contact(request: Request):
    return render_page(request, "contact.html")
