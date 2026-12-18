# مدرستي (madrisati.com): notes for Claude

Static site, no build step. Served by GitHub Pages on the custom domain in `CNAME`.

## Design system
- All main pages (`index.html`, `about.html`, `assistant.html`, `404.html`) load `assets/site.css` and `assets/site.js`. Change the shared look there, not page by page.
- Arabic, right to left: every page is `<html lang="ar" dir="rtl">`. Use logical CSS properties (`margin-inline-start`, `inset-inline-end`), never left/right for layout.
- Font: Tajawal only (400, 500, 700). No Orbitron or other Latin display faces.
- Light "classic official" look modelled on moe.edu.kw: light grey/white grounds, navy `#14254A` (`--navy`, also `--action`), gold `#C9A227` (`--gold`) for lines, badges and buttons on navy only (never body text on white). Navy footer and hero panel. No violet or purple.
- Header on every main page: dark top strip (`.topbar`), white masthead (`.masthead`, brand + one button), navy sticky menu bar (`.mainnav`, gold underline on the current page). No ministry logo or ministry name as branding.
- Spacing scale `--s-1` to `--s-10`, one card recipe (`.card`), one button pair (`.btn--primary`, `.btn--secondary`), 44px minimum tap targets.
- Same look everywhere, from three stylesheets: `assets/site.css` (main pages), `games/game.css` (every game page, used by `games/game.js`), `lessons/lesson.css` (every lesson page, used by `lessons/lesson.js`). `school.html` keeps its own `<style>` with the same tokens (don't link `site.css` there, class names clash). `lessons/sdlc-light.css` overrides the SDLC lesson's own styles.
- Game and lesson pages no longer carry their own `<style>`; edit the shared stylesheet. Subjects no longer get their own accent colour.
- Light/dark switch: `assets/theme.js`, loaded in `<head>` without `defer` on every page. Light is the default; the choice is saved in localStorage (`madrisati-theme`) and sets `data-theme="dark"` on `<html>`. Each stylesheet has a `[data-theme="dark"]` block. Use `--navy`/`--c` for navy text (it turns light in dark mode) and `--navy-bg`/`--cbg` for navy backgrounds.
- Shared CSS/JS links carry a version tag (`?v=20261217`). When you change a shared file, bump the tag on every page that links it (one search-and-replace), or visitors may get the old file with the new page.
- Logo: `assets/logo.svg` (open book with a gold bookmark on navy). `favicon.svg`, `favicon.ico` and `apple-touch-icon.png` are made from it.

## taste-skill
The design follows the rules of taste-skill (github.com/Leonxlnx/taste-skill, MIT). To install it for this project in Claude Code:

```
npx -y skills add leonxlnx/taste-skill --skill design-taste-frontend --agent claude-code
```

When using it here: keep Tajawal and RTL, keep the existing brand colours (navy and gold on light), and treat its photo-sourcing and contact rules as not applicable (this is a school platform, not a company site).

## ui-ux-pro-max
`.claude/skills/` holds the seven skills of the ui-ux-pro-max plugin v2.15.0 (github.com/nextlevelbuilder/ui-ux-pro-max-skill, MIT): `ui-ux-pro-max`, `design`, `design-system`, `ui-styling`, `brand`, `banner-design`, `slides`. Same rule as taste-skill: its palette, font and style suggestions never replace the design system above (Tajawal, RTL, navy and gold on light). Its shadcn/Tailwind advice does not apply to this no-build static site.

## Superpowers and context7
`.claude/skills/` also holds the 15 skills of Superpowers v7.1.0 (github.com/obra/superpowers, MIT), from `brainstorming` to `writing-skills`. Their `superpowers:` name prefixes were removed so the references between them resolve as project skills. The plugin's session-start hook was not copied; open `using-superpowers` to start. `.mcp.json` adds the context7 documentation server (mcp.context7.com), which asks you to sign in to Context7 the first time.

## Ruflo
Ruflo 3.88.0 (github.com/ruvnet/ruflo, MIT) was added with `npx ruflo@latest init --no-codex-detect --no-skills-sh`. It adds agents, commands and skills under `.claude/`, hooks and project plugins in `.claude/settings.json`, its runtime config in `.claude-flow/`, and the `claude-flow` MCP server in `.mcp.json`. Its local memory databases (`.swarm/`) and runtime data stay out of git. Same rule as the other skills: ruflo's agents never override the design system above, and this static site still has no build step.
