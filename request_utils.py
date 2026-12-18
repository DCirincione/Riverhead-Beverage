from fastapi import HTTPException, Request

PRIVATE_HEADERS = {"Cache-Control": "no-store", "X-Robots-Tag": "noindex"}


def same_origin(request: Request):
    if request.headers.get("origin") != f"{request.url.scheme}://{request.url.netloc}":
        raise HTTPException(403, "forbidden", headers=PRIVATE_HEADERS)


async def bounded_body(request: Request, maximum: int):
    body = bytearray()
    async for chunk in request.stream():
        if len(body) + len(chunk) > maximum:
            raise HTTPException(413, "too_large", headers=PRIVATE_HEADERS)
        body.extend(chunk)
    return body
