const regionPattern = /^[A-Z]{2}$/;
const crawlerPattern = /bot\b|crawler|spider|headlesschrome/i;

function cityCoordinates(cf) {
  const city = cf?.city?.trim();
  const latitude = Number(cf?.latitude);
  const longitude = Number(cf?.longitude);
  if (!city || !cf.latitude || !cf.longitude ||
      !(latitude >= -90 && latitude <= 90 && longitude >= -180 && longitude <= 180)) {
    return null;
  }
  return {
    city,
    subdivision: cf.regionCode ?? "",
    latitude: Math.round(latitude * 100) / 100,
    longitude: Math.round(longitude * 100) / 100
  };
}

export default {
  async fetch(request, env) {
    if (new URL(request.url).pathname !== "/api/visitors") {
      return new Response(null, { status: 404 });
    }

    const origin = request.headers.get("Origin");
    const headers = {
      "Access-Control-Allow-Origin": env.SITE_ORIGIN,
      "Vary": "Origin",
      "Cache-Control": "no-store"
    };
    if (origin && origin !== env.SITE_ORIGIN) {
      return new Response(null, { status: 403 });
    }

    try {
      if (request.method === "GET") {
        const [{ results }, { results: cities }] = await env.VISITORS.batch([
          env.VISITORS.prepare("SELECT region, SUM(pageviews) AS pageviews FROM daily_pageviews GROUP BY region"),
          env.VISITORS.prepare("SELECT region, city, latitude, longitude, pageviews FROM visitor_cities ORDER BY region, city")
        ]);
        const byRegion = Object.fromEntries(results
          .filter(({ region }) => region !== "ZZ")
          .map(({ region, pageviews }) => [region, pageviews]));
        const unassignedPageviews = results.find(({ region }) => region === "ZZ")?.pageviews ?? 0;
        return Response.json({ byRegion, unassignedPageviews, cities }, { headers });
      }

      if (request.method !== "POST") {
        return new Response(null, { status: 405, headers: { ...headers, Allow: "GET, POST" } });
      }
      if (origin !== env.SITE_ORIGIN) return new Response(null, { status: 403 });
      const agent = request.headers.get("User-Agent") ?? "";
      if (!agent || crawlerPattern.test(agent)) return new Response(null, { status: 204, headers });

      const country = request.cf?.country;
      const region = typeof country === "string" && country !== "XX" && regionPattern.test(country)
        ? country
        : "ZZ";
      const day = new Date().toISOString().slice(0, 10);
      const regionCount = env.VISITORS.prepare(
        "INSERT INTO daily_pageviews (day, region, pageviews) VALUES (?, ?, 1) " +
        "ON CONFLICT (day, region) DO UPDATE SET pageviews = pageviews + 1"
      ).bind(day, region);
      const location = region !== "ZZ" ? cityCoordinates(request.cf) : null;
      if (location) {
        const cityCount = env.VISITORS.prepare(
          "INSERT INTO visitor_cities (region, subdivision, city, latitude, longitude, pageviews) VALUES (?, ?, ?, ?, ?, 1) " +
          "ON CONFLICT (region, subdivision, city) DO UPDATE SET pageviews = pageviews + 1"
        ).bind(region, location.subdivision, location.city, location.latitude, location.longitude);
        await env.VISITORS.batch([regionCount, cityCount]);
      } else {
        await regionCount.run();
      }

      return new Response(null, { status: 204, headers });
    } catch {
      return new Response(null, { status: 503, headers });
    }
  }
};
