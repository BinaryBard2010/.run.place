# My website

A static site, served by GitHub Pages. The pages are in `site/`.

- `test`: work here. Each push checks the site but does not publish it.
- `main`: the live site. Each push checks the site, then publishes it.

The site is plain HTML, CSS and JavaScript, with no build step. The mod list in
`site/index.html` is a copy of the one in the Skyengineer repo, so update it by hand.

Run the check and preview locally:

```bash
python3 scripts/check_site.py
python3 -m http.server --directory site
```
