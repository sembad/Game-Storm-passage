import re
from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import HTMLResponse

TEMPLATE_PATH = Path(__file__).with_name("storm-passage-inline-template.xml")

app = FastAPI(
    title="Storm Passage",
    description="Storm Passage sailing game, with mobile landscape controls.",
    docs_url=None,
    redoc_url=None,
    openapi_url=None,
)
app.add_middleware(GZipMiddleware, minimum_size=1000)


@app.middleware("http")
async def security_headers(request: Request, call_next):
    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    response.headers["Strict-Transport-Security"] = "max-age=63072000"
    response.headers["Permissions-Policy"] = "camera=(), microphone=(), geolocation=()"
    return response


def render_game() -> str:
    html = TEMPLATE_PATH.read_text(encoding="utf-8")
    html = re.sub(r"<\?xml[^>]*\?>\s*", "", html, count=1)
    html = re.sub(r"<html\b[^>]*>", '<html lang="en" class="game-page">', html, count=1)
    html = re.sub(r"\s*<b:include\b[^>]*/>", "", html)
    html = html.replace("<b:skin><![CDATA[", "<style>", 1)
    html = html.replace("]]></b:skin>", "</style>", 1)
    html = re.sub(
        r"\s*<div class='blogger-hidden'>.*?</div>",
        "",
        html,
        count=1,
        flags=re.DOTALL,
    )
    return html


@app.api_route("/", methods=["GET", "HEAD"], response_class=HTMLResponse)
def game() -> HTMLResponse:
    return HTMLResponse(render_game(), headers={"Cache-Control": "no-cache"})


@app.get("/healthz")
def health() -> dict[str, str]:
    return {"status": "ok"}
