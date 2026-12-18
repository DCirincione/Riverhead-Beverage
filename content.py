import json
import logging
import re
from pathlib import Path
from typing import Annotated, Literal
from urllib.parse import urlsplit

import httpx
from pydantic import BaseModel, ConfigDict, Field, StringConstraints, ValidationError, field_validator, model_validator
from supabase import PostgrestAPIError

ROOT = Path(__file__).resolve().parent
SPANISH = json.loads((ROOT / "translations" / "es.json").read_text(encoding="utf-8"))
BUCKET = "site-media"
TABLE = "site_content"
logger = logging.getLogger(__name__)

ShortText = Annotated[str, StringConstraints(strip_whitespace=True, max_length=200)]
LongText = Annotated[str, StringConstraints(strip_whitespace=True, max_length=2000)]
Count = Annotated[int, Field(strict=True, ge=1, le=10000)]
Cents = Annotated[int, Field(strict=True, ge=0, le=10000)]
MEDIA_KEY = re.compile(r"[0-9a-f]{32}\.webp")
BUNDLED_IMAGES = {f"images/{path.name}" for path in (ROOT / "static" / "images").iterdir() if path.is_file()}
MATERIALS = {"plastic": "Plastic bottles", "cans": "Cans", "glass": "Glass bottles"}


class ContentModel(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Text(ContentModel):
    en: LongText
    es: LongText

    @model_validator(mode="after")
    def both_languages(self):
        if bool(self.en) != bool(self.es):
            raise ValueError("Both languages are required.")
        return self


class RequiredText(Text):
    @model_validator(mode="after")
    def has_text(self):
        if not self.en:
            raise ValueError("Text is required.")
        return self


class Photo(ContentModel):
    src: ShortText
    alt: Text

    @field_validator("src")
    @classmethod
    def valid_source(cls, src):
        if src and src not in BUNDLED_IMAGES and not MEDIA_KEY.fullmatch(src):
            raise ValueError("Invalid image.")
        return src


class DescribedPhoto(Photo):
    @model_validator(mode="after")
    def describe_image(self):
        if self.src and not self.alt.en:
            raise ValueError("Image descriptions are required.")
        return self


class Photos(ContentModel):
    logo: Photo
    favicon: Photo
    hero: DescribedPhoto
    home_kegs: DescribedPhoto
    home_delivery: DescribedPhoto
    storefront: DescribedPhoto
    wholesale_deliveries: Annotated[list[DescribedPhoto], Field(max_length=24)]
    stock_before: DescribedPhoto
    stock_after: DescribedPhoto
    redemption_donation: DescribedPhoto
    plastic_poster: DescribedPhoto
    cans_poster: DescribedPhoto
    glass_poster: DescribedPhoto
    instagram_icon: Photo
    facebook_icon: Photo


class Slide(ContentModel):
    photo: DescribedPhoto
    caption: Text

    @model_validator(mode="after")
    def has_content(self):
        if not (self.photo.src or self.photo.alt.en or self.caption.en):
            raise ValueError("A slide requires content.")
        return self


class Seasonal(ContentModel):
    title: RequiredText
    description: Text
    slides: Annotated[list[Slide], Field(max_length=24)]


class Card(ContentModel):
    title: RequiredText
    description: Text
    photo: DescribedPhoto


class Catalog(ContentModel):
    title: RequiredText
    cards: Annotated[list[Card], Field(max_length=30)]


class Hours(ContentModel):
    days: RequiredText
    time: RequiredText


class SocialLink(ContentModel):
    name: Annotated[ShortText, Field(min_length=1)]
    url: Annotated[str, StringConstraints(strip_whitespace=True, max_length=1000)]

    @field_validator("url")
    @classmethod
    def valid_url(cls, value):
        url = urlsplit(value)
        if not value or url.scheme not in {"https", "http"} or not url.hostname or url.username or url.password:
            raise ValueError("Invalid social link.")
        if "\\" in value or any(ord(char) < 33 for char in value):
            raise ValueError("Invalid social link.")
        return value


class Business(ContentModel):
    street: Annotated[ShortText, Field(min_length=1)]
    locality: Annotated[ShortText, Field(min_length=1)]
    phone: ShortText
    email: ShortText
    hours: Annotated[list[Hours], Field(max_length=14)]
    redemption_hours: Annotated[list[Hours], Field(max_length=14)]
    social_links: Annotated[list[SocialLink], Field(max_length=15)]

    @field_validator("phone")
    @classmethod
    def valid_phone(cls, value):
        if not re.fullmatch(r"[+0-9(). -]{7,30}", value) or len(re.findall(r"[0-9]", value)) < 7:
            raise ValueError("Invalid phone number.")
        return value

    @field_validator("email")
    @classmethod
    def valid_email(cls, value):
        if not re.fullmatch(r"[A-Za-z0-9._+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}", value):
            raise ValueError("Invalid email.")
        return value


class BrandGroup(ContentModel):
    name: Annotated[ShortText, Field(min_length=1)]
    brands: Annotated[list[Annotated[ShortText, Field(min_length=1)]], Field(max_length=600)]


class Limit(ContentModel):
    label: RequiredText
    count: Count
    cents: Cents | None


class SortingGuide(ContentModel):
    label: RequiredText
    rule: Text
    plan: Literal["size", "brand", "box"]
    limits: Annotated[list[Limit], Field(max_length=40)]
    separate: Annotated[list[Annotated[ShortText, Field(min_length=1)]], Field(max_length=200)]


class Redemption(ContentModel):
    plastic: SortingGuide
    cans: SortingGuide
    glass: SortingGuide
    groups: Annotated[list[BrandGroup], Field(max_length=120)]

    @model_validator(mode="before")
    @classmethod
    def merge_legacy_groups(cls, value):
        if not isinstance(value, dict) or "groups" in value:
            return value
        if not all(isinstance(value.get(key), dict) and "groups" in value[key] for key in MATERIALS):
            return value

        # Existing sites stored one list per material. Combine assignments for each group.
        result = value.copy()
        group_names = {}
        group_brands = {}
        for key in MATERIALS:
            guide = value[key].copy()
            groups = guide.pop("groups")
            if not isinstance(groups, list):
                raise ValueError("Expected a list of sorting groups.")
            for entry in groups:
                group = BrandGroup.model_validate(entry)
                name = group.name.casefold()
                group_names.setdefault(name, group.name)
                brands = group_brands.setdefault(name, {})
                for brand in group.brands:
                    brands.setdefault(brand.casefold(), brand)
            result[key] = guide
        result["groups"] = [
            {"name": title, "brands": list(group_brands[name].values())}
            for name, title in group_names.items()
        ]
        return result

    @model_validator(mode="after")
    def unique_groups(self):
        names = [group.name.casefold() for group in self.groups]
        if len(names) != len(set(names)):
            raise ValueError("Group names must be unique.")
        return self


SECTIONS = {
    "photos": Photos,
    "seasonal": Seasonal,
    "catalog": Catalog,
    "business": Business,
    "redemption": Redemption,
}


def pair(english=""):
    return {"en": english, "es": SPANISH.get(english, english)}


def photo(filename="", alt=""):
    return {"src": f"images/{filename}" if filename else "", "alt": pair(alt)}


def hours(days, time):
    return {"days": pair(days), "time": pair(time)}


def card(title, description, alt):
    return {"title": pair(title), "description": pair(description), "photo": photo(alt=alt)}


DEFAULTS = {
    "photos": {
        "logo": photo("riverhead-beverage.png"),
        "favicon": photo("riverhead-beverage.png"),
        "hero": photo("beverages-on-ice.webp", "Chilled bottles and a can nestled in ice"),
        "home_kegs": photo("wholesale-kegs.webp", "Beer kegs strapped inside the delivery van beside cases of beer."),
        "home_delivery": photo("wholesale-cases.webp", "Cases of beer and soda loaded inside the delivery van."),
        "storefront": photo("riverhead-storefront.jpg", "Riverhead Beverage storefront with a blue roof, the store sign, and the front entrance."),
        "wholesale_deliveries": [
            photo("wholesale-kegs.webp", "Beer kegs strapped inside the delivery van beside cases of beer."),
            photo("wholesale-cases.webp", "Cases of beer and soda loaded inside the delivery van."),
            photo("wholesale-delivery-van.webp", "Cases of beer, soda, and water stacked beside the open delivery van."),
        ],
        "stock_before": photo("wholesale-stock-before.webp", "Beverage cases on the stockroom floor and shelves before the delivery."),
        "stock_after": photo("wholesale-stock-after.webp", "The same stockroom with beverage cases organized on the shelves."),
        "redemption_donation": photo("hannah-cans-for-cancer-logo.jpg", "Hannah’s Cans for Cancer logo"),
        **{
            f"{material}_poster": photo(
                f"redemption-{material}-guide.webp",
                "Illustrated sorting guide with brand labels inside each bag or box.",
            )
            for material in MATERIALS
        },
        "instagram_icon": photo("instagram.svg"),
        "facebook_icon": photo("facebook.svg"),
    },
    "seasonal": {
        "title": pair("Seasonal Picks"),
        "description": pair("Keep an eye on the seasonal cooler for returning favorites and new releases. Stop in to see what’s on the shelf now."),
        "slides": [
            {"photo": photo("seasonal-pumpkin-beers.jpg", "Pumpkin ales and other fall beers displayed on store shelves."), "caption": pair()},
            {"photo": photo(alt="A close-up of Oktoberfest beer bottles or cans on the shelf."), "caption": pair()},
            {"photo": photo(alt="A photo of the winter beer display with the product labels visible."), "caption": pair()},
            {"photo": photo(alt="A photo of summer seasonal beers in the cooler, with the labels facing forward."), "caption": pair()},
        ],
    },
    "catalog": {
        "title": pair("What We Carry"),
        "cards": [
            card("Craft Beer & IPAs", "", "A wide shot of the craft beer cooler with IPAs and a mix of other craft styles."),
            card("Domestic & Imported Beer", "", "A wide shot of the domestic and imported beer shelves with the labels facing forward."),
            card("Ciders", "", "A close-up of a few ciders with their labels visible."),
            card("Soda, Water & More", "Gatorade, energy drinks, and more.", "A wide shot of the soda, water, sports drink, and energy drink shelves or coolers."),
        ],
    },
    "business": {
        "street": "998 Osborn Ave",
        "locality": "Riverhead, NY 11901",
        "phone": "631-727-0440",
        "email": "Riverheadbeverage@gmail.com",
        "hours": [hours("Monday–Saturday", "9 AM–7 PM"), hours("Sunday", "10 AM–5 PM")],
        "redemption_hours": [hours("Monday–Saturday", "9 AM–5 PM"), hours("Sunday", "10 AM–4 PM")],
        "social_links": [
            {"name": "Instagram", "url": "https://www.instagram.com/riverheadbeverage/"},
            {"name": "Facebook", "url": "https://www.facebook.com/RiverheadBeverage/"},
        ],
    },
}

BEER_GROUPS = {
    'Claire Rose': [
        'Amstel', 'Blue Point', 'Breckenridge', 'Bud Ice', 'Bud Light Seltzer', 'Bud Light',
        'Budweiser', 'Busch', 'Colt 45', 'Franziskaner', 'Goose Island', 'Great South Bay',
        'Greenport', 'Harpoon', 'Kona', 'Landshark', 'Long Ireland', 'Michelob', 'Natty Daddy',
        'Natural Ice', 'Natural Light', 'Odouls', 'Old Milwaukee', 'Omission', 'Redbridge',
        'Spatan', 'Stella Artois',
    ],
    'Manhattan': ['Arnold Palmer', 'Blue Moon', 'Capt Lawrence', 'Carib', 'Coors', 'Corona', 'Genesee', 'Grolsch', 'Ithaca', 'Keystone', 'Heineken', 'Labatt', 'Mikes Hard', 'Modelo', 'New Belgium', 'Oyster Bay Brewing', 'Pacifico', 'Redds Apple Ale', 'Sam Adams', 'San Pelligrino', 'Saranac', 'Shiner Bock', 'Sweet Water', 'Truly', 'Twisted Tea', 'Two Roads', 'White Claw', 'Yuengling', '21st Amendment Brewing'],
    'Boening': ['Bass', 'Becks', 'Brooklyn', 'Fosters', 'Guiness', 'Harp', 'Jack Daniels', 'Leinenkugels', 'Miller', 'Molson', 'Montauk', 'Peconic County', 'Peroni', 'Presidente', 'Pilsner Urquell', 'Red Stripe', 'Seagrams', 'Sierra Nevada', 'Smirnoff', 'Smithwicks', "St Pauli Girl"],
    'Union': ['Athletic N/A', 'Barrier', 'Bells', 'Bitburger', 'Bronx Brewery', 'Carlsberg', 'Dales Pale Ale', 'Five Boroughs', 'Flying Dog', 'Kentucky Bourbon', 'Lagunitas', 'Left Hand', 'Long Trail', 'North Fork', 'Okocim', 'Ommnegang', 'Oskar Blues', 'Sixpoint', 'Southern Tier', 'Stone', 'Troegs', 'Two Robbers', 'Victory'],
}

SODA_GROUPS = {
    'Coke': ['Coke', 'Sprite', 'Barqs', 'Dasani', 'Dr. Pepper', 'Fanta', 'Fresca', 'Seagrams', 'Vitamin Water'],
    'Pepsi': ['Aquafina', 'Crush', 'Evion', 'Mtn Dew', 'Mug', 'Pepsi', 'Propel', 'Schweppes', 'Sierra Mist', 'Starry'],
    'Canada Dry': ['7up', 'A&W Rootbeer', 'Canada Dry', 'Dr Brown', 'Sunkist', 'Welchs'],
}


def guide(label, rule, plan, limits, separate=()):
    return {
        "label": pair(label),
        "rule": pair(rule),
        "plan": plan,
        "limits": [{"label": pair(label), "count": count, "cents": None} for label, count in limits],
        "separate": list(separate),
    }


DEFAULTS["redemption"] = {
    "plastic": guide(
        "Plastic bottles",
        "All bottles in a bag must be the same size.",
        "size",
        [("Water bottles", 144), ("2-liter bottles", 40), ("8 oz bottles", 350), ("1-liter bottles", 65)],
        ["Hal’s", "Kirkland", "Wesley Farms", "Smart Water", "Polar"],
    ),
    "cans": guide(
        "Cans",
        "All cans in a bag must be the same size and the same brand.",
        "brand",
        [("Standard cans", 240), ("Tallboy cans", 120)],
        ["Red Bull", "Monster", "Polar"],
    ),
    "glass": guide(
        "Glass bottles",
        "Place glass bottles in boxes, grouped by who takes them back.",
        "box",
        [("Glass bottles", 24)],
    ),
    "groups": [
        {"name": name, "brands": brands}
        for name, brands in {
            "Poland Spring": ["Poland Spring", "Deer Park", "Pure Life"],
            **SODA_GROUPS,
            **BEER_GROUPS,
            "SKI": ["Cigar City", "Clausthaler", "Founders", "Gaffel", "Hofbrau", "Schofferhofer", "Weihenstephaner"],
        }.items()
    ],
}


async def read_content(client, *, allow_fallback=True):
    data = DEFAULTS.copy()
    revisions = {}
    if client is None:
        return data, revisions
    try:
        result = await client.table(TABLE).select("section, content, revision").execute()
        for row in result.data:
            section = row["section"]
            if section not in SECTIONS:
                continue
            revisions[section] = row["revision"]
            if row["content"] is not None:
                data[section] = SECTIONS[section].model_validate(row["content"]).model_dump()
    except (PostgrestAPIError, httpx.HTTPError, ValidationError) as exc:
        if not allow_fallback:
            raise
        logger.warning("Could not load all site content (%s)", type(exc).__name__)
    return data, revisions


def media_context(request):
    client = getattr(request.app.state, "supabase", None)
    prefix = f"{client.supabase_url}storage/v1/object/public/{BUCKET}/" if client else ""
    static_prefix = request.url_for("static", path="images/").path.removesuffix("images/")

    def image_url(src):
        if src in BUNDLED_IMAGES:
            return f"{static_prefix}{src}"
        if prefix and MEDIA_KEY.fullmatch(src):
            return f"{prefix}{src}"
        return ""

    return {"image_url": image_url, "media_prefix": prefix, "static_prefix": static_prefix}
