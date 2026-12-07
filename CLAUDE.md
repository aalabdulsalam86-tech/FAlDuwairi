# مدرستي (madrisati.com): notes for Claude

Static site, no build step. Served by GitHub Pages on the custom domain in `CNAME`.

## Design system
- All main pages (`index.html`, `about.html`, `assistant.html`, `404.html`) load `assets/site.css` and `assets/site.js`. Change the shared look there, not page by page.
- Arabic, right to left: every page is `<html lang="ar" dir="rtl">`. Use logical CSS properties (`margin-inline-start`, `inset-inline-end`), never left/right for layout.
- Font: Tajawal only (400, 500, 700). No Orbitron or other Latin display faces.
- Light "classic official" look modelled on moe.edu.kw: light grey/white grounds, navy `#14254A` (`--navy`, also `--action`), gold `#C9A227` (`--gold`) for lines, badges and buttons on navy only (never body text on white). Navy footer and hero panel. No violet or purple.
- Header on every main page: dark top strip (`.topbar`), white masthead (`.masthead`, brand + one button), navy sticky menu bar (`.mainnav`, gold underline on the current page). No ministry logo or ministry name as branding.
- Spacing scale `--s-1` to `--s-10`, one card recipe (`.card`), one button pair (`.btn--primary`, `.btn--secondary`), 44px minimum tap targets.
- `school.html` (teachers portal) keeps its own CSS (still the older dark tokens); don't link `site.css` there, its class names clash.
- `games/` and `lessons/` have their own per-subject styles and are not part of the shared system yet.

## taste-skill
The design follows the rules of taste-skill (github.com/Leonxlnx/taste-skill, MIT). To install it for this project in Claude Code:

```
npx -y skills add leonxlnx/taste-skill --skill design-taste-frontend --agent claude-code
```

When using it here: keep Tajawal and RTL, keep the existing brand colours (navy and gold on light), and treat its photo-sourcing and contact rules as not applicable (this is a school platform, not a company site).
