# My website

A static site, served by GitHub Pages. The pages are in `site/`.

- `test`: work here. Each push checks the site but does not publish it.
- `main`: the live site. Each push checks the site, then publishes it.

Run the check and preview locally:

```bash
python3 scripts/check_site.py
python3 -m http.server --directory site
```
