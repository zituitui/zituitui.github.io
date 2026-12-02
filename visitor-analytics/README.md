# Visitor analytics

The homepage stores its imported MapMyVisitors totals in
[src/data/visitor-history.json](../src/data/visitor-history.json). The import
preserves the reported total, regional counts, and available city and country
map points. Refresh it with the following command.

```sh
python3 scripts/import-visitor-history.py
```

The Worker stores daily regional totals and city aggregates in D1. Each city
uses an approximate location rounded to two decimal places. The homepage
combines the available city points with the historical snapshot for its map.
Historical points without a city display the country name.
The world outlines use [Natural Earth](https://www.naturalearthdata.com/downloads/50m-cultural-vectors/).

## Local preview

```sh
cd visitor-analytics
npx wrangler d1 migrations apply VISITORS --local
npx wrangler dev --port 8787 --var SITE_ORIGIN:http://127.0.0.1:4322
```

From the repository root, build and serve the site.

```sh
PUBLIC_VISITOR_API_URL=http://127.0.0.1:8787/api/visitors npm run build
npm run preview -- --host 127.0.0.1 --port 4322
```

Browser previews read the city points. Browser recording is restricted to the
configured public homepage origin.

## Public rollout

1. In the site's Cloudflare account, create the D1 database. Put its ID in
   `wrangler.toml` in place of the local placeholder.
2. Apply the D1 migration with `--remote` and deploy the Worker.
3. Refresh the historical snapshot and set the GitHub Actions repository
   variable `PUBLIC_VISITOR_API_URL` to the deployed URL including
   `/api/visitors`. The next Pages build uses the new collector.
4. Refresh the historical snapshot after the Pages cutover to pick up any
   last legacy pageviews. The import replaces the previous snapshot and leaves
   the D1 counts intact.

Until the cutover, the public homepage uses MapMyVisitors' image request to
keep recording pageviews and renders the map from the saved aggregate data.
GitHub Pages attempts to refresh the data on each build and runs a daily
refresh while the API URL is empty. If the import fails, the build uses the
snapshot in the repository. Local previews use the stored snapshot and do
not record visits.
