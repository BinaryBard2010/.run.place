"""Check that every HTML page has a title and that its local links exist."""
import sys
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import unquote, urlsplit

SITE = Path(__file__).resolve().parent.parent / "site"


class Page(HTMLParser):
    def __init__(self):
        super().__init__()
        self.links = []
        self.has_title = False

    def handle_starttag(self, tag, attrs):
        if tag == "title":
            self.has_title = True
        self.links += [v for k, v in attrs if k in ("href", "src") and v]


errors = []
if not (SITE / "index.html").is_file():
    errors.append("site/index.html is missing")

for path in sorted(SITE.rglob("*.html")):
    name = path.relative_to(SITE)
    page = Page()
    page.feed(path.read_text(encoding="utf-8"))
    if not page.has_title:
        errors.append(f"{name}: no <title>")
    for link in page.links:
        url = urlsplit(link)
        if url.scheme or url.netloc or not url.path:
            continue
        base = SITE if url.path.startswith("/") else path.parent
        target = base / unquote(url.path).lstrip("/")
        if target.is_dir():
            target /= "index.html"
        if not target.is_file():
            errors.append(f"{name}: broken link {link}")

print("\n".join(errors) or "Site OK")
sys.exit(bool(errors))
