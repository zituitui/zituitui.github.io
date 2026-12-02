import { geoArea, geoEquirectangular, geoGraticule, geoNaturalEarth1, geoOrthographic, geoPath } from "d3-geo";
import regions from "../data/travel-destinations.json";
import { drawFlatRelief, makeGlobeRelief } from "./travel-relief.js";

const destinations = regions.flatMap((region) => region.places.map((place) => ({ ...place, region })));
const byCode = new Map(destinations.map((place) => [place.code, place]));
const byRegion = new Map(regions.map((region) => [region.id, region]));
const worldGrid = geoGraticule().step([30, 15])();
const regionGrid = geoGraticule().step([10, 5])();
const sphere = { type: "Sphere" };
const globeStart = [49, 28];
const globeZoom = [0.78, 1, 1.28, 1.64, 2.1];
const smallTargetArea = 80;
const radians = Math.PI / 180;
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

function unpackPolygons(polygons, unit = 100) {
  // Natural Earth rings use delta-encoded coordinates at their stored precision.
  const coordinates = polygons.map((polygon) => polygon.map((ring) => {
    let index = 0;
    let longitude = 0;
    let latitude = 0;
    const points = [];
    function delta() {
      let value = 0;
      let shift = 0;
      let part;
      do {
        part = ring.charCodeAt(index++) - 63;
        value |= (part & 31) << shift;
        shift += 5;
      } while (part >= 32);
      return value & 1 ? ~(value >>> 1) : value >>> 1;
    }

    while (index < ring.length) {
      longitude += delta();
      latitude += delta();
      points.push([longitude / unit, latitude / unit]);
    }
    return points;
  }));
  return { type: "MultiPolygon", coordinates };
}

function drawPath(context, path, { fill, stroke, width = 1, glow }) {
  context.fillStyle = fill || "transparent";
  if (fill) context.fill(path);
  if (!stroke) return;
  context.strokeStyle = stroke;
  context.lineWidth = width;
  context.lineJoin = "round";
  context.shadowColor = glow || "transparent";
  context.shadowBlur = glow && glow !== "transparent" ? 7 : 0;
  context.stroke(path);
  context.shadowBlur = 0;
}

function setupCanvas(canvas, width, height, ratio) {
  const pixelWidth = Math.round(width * ratio);
  const pixelHeight = Math.round(height * ratio);
  if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
    canvas.width = pixelWidth;
    canvas.height = pixelHeight;
  }

  const context = canvas.getContext("2d");
  context.setTransform(ratio, 0, 0, ratio, 0, 0);
  context.clearRect(0, 0, width, height);
  return context;
}

function plane(center, width, height, scale) {
  return geoEquirectangular().rotate([-center[0], 0]).center([0, center[1]])
    .translate([width / 2, height / 2]).scale(scale);
}

function makeScene(stage, card, geography, state, callbacks) {
  const base = stage.querySelector("[data-base]");
  const overlay = stage.querySelector("[data-areas]");
  const tooltip = stage.querySelector("[data-map-tooltip]");
  const overview = stage.dataset.surface === "overview";
  const opposite = stage.dataset.surface === "opposite";
  const globe = card.hasAttribute("data-globe");
  const regional = !overview && card.hasAttribute("data-regional");
  const focus = !overview && card.hasAttribute("data-focus");
  const usesRelief = !overview && card.hasAttribute("data-relief");
  let paths = [];
  let globeOutline;
  let paint;
  let size;
  let ratio;
  let hover = "";
  let drag;

  function draw() {
    const width = stage.clientWidth;
    const height = stage.clientHeight;
    if (width < 30 || height < 30) return;

    size = [width, height];
    ratio = Math.min(devicePixelRatio || 1, 2);
    const context = setupCanvas(base, width, height, ratio);
    const color = getComputedStyle(stage);
    const style = (name) => color.getPropertyValue("--" + name).trim();
    paint = {
      area: style("area"), edge: style("edge"), active: style("active"),
      activeEdge: style("active-edge"), halo: style("halo")
    };

    const relief = usesRelief && state.relief;
    const center = opposite ? [state.center[0] + 180, -state.center[1]] : state.center;
    const radius = Math.min(width * .46, height * .438) * globeZoom[state.zoomLevel];
    const midpoint = [width / 2, height / 2];
    let projection;

    if (globe) {
      projection = geoOrthographic().rotate([-center[0], -center[1]]).scale(radius).translate(midpoint);
    } else if (regional) {
      const region = state.region;
      const latSpan = 2 * Math.max(...region.places.map(({ position }) => Math.abs(position[1] - region.center[1]))) + 9;
      const scale = Math.min((width - 26) / region.span, (height - 28) / latSpan) / radians;
      projection = plane(region.center, width, height, scale);
    } else if (focus) {
      const place = byCode.get(state.selected);
      projection = plane([place.position[0], 0], width, height, 1);
      projection.fitExtent([[width * .16, height * .145], [width * .84, height * .855]], geography.areas[place.code]);
      if (projection.scale() > 4500) projection = plane(place.position, width, height, 4500);
    } else if (usesRelief) {
      projection = plane([0, 8], width, height, width / (2 * Math.PI));
    } else {
      const inset = overview ? 6 : 16;
      projection = geoNaturalEarth1().fitExtent([[inset, inset], [width - inset, height - inset]], geography.flatLand);
    }

    if (!globe) projection.clipExtent([[0, 0], [width, height]]);
    projection.precision(.55);
    const geo = geoPath(projection).digits(1);
    const shape = (geometry) => new Path2D(geo(geometry) || "");
    const land = globe || regional || focus || usesRelief ? geography.land : geography.flatLand;
    const coast = shape(land);

    if (globe) {
      const disk = shape(sphere);
      globeOutline = disk;
      if (state.globeRelief && relief) {
        state.globeRelief(context, center, midpoint, radius);
      } else {
        const gloss = context.createRadialGradient(
          width / 2 - radius * .35, height / 2 - radius * .38, 0,
          width / 2 + radius * .14, height / 2 + radius * .15, radius * 1.18
        );
        gloss.addColorStop(0, style("globe-light"));
        gloss.addColorStop(1, style("globe-edge"));
        drawPath(context, disk, { fill: gloss });
        drawPath(context, coast, { fill: style("land"), stroke: style("coast"), width: .55 });
      }
      drawPath(context, disk, { stroke: style("globe-light"), width: .8 });
    } else if (relief) {
      drawFlatRelief(context, relief, projection, width, style("relief-filter"), Number(style("relief-opacity")));
    } else {
      drawPath(context, coast, { fill: style("land"), stroke: style("coast"), width: .65 });
    }

    if (!relief || card.id === "nightfall") {
      drawPath(context, shape(regional || focus ? regionGrid : worldGrid), { stroke: style("grid"), width: .65 });
    }

    paths = destinations.map(({ code }) => ({
      code,
      path: shape(geography.areas[code]),
      smallTarget: globe && geography.areaSizes[code] * radius ** 2 < smallTargetArea
    }));
    drawAreas();
  }

  function drawAreas() {
    if (!size) return;
    const context = setupCanvas(overlay, ...size, ratio);
    const active = hover || state.selected;
    for (const { code, path } of paths) {
      if (code === active) continue;
      const selected = code === state.selected;
      drawPath(context, path, {
        fill: selected ? paint.active : paint.area,
        stroke: selected ? paint.activeEdge : paint.edge,
        width: selected ? 1.65 : overview ? .55 : .88,
        glow: overview ? undefined : paint.halo
      });
    }
    if (active) {
      const path = paths.find(({ code }) => code === active)?.path;
      if (path) drawPath(context, path, {
        fill: paint.active, stroke: paint.activeEdge, width: 1.85, glow: overview ? undefined : paint.halo
      });
    }
  }

  function hit(event) {
    const x = event.offsetX * ratio;
    const y = event.offsetY * ratio;
    const context = overlay.getContext("2d");
    const exact = paths.find(({ path }) => context.isPointInPath(path, x, y));
    if (exact || !globeOutline || !context.isPointInPath(globeOutline, x, y)) return exact?.code ?? "";

    // Use the closest rendered outline when enlarged touch targets overlap.
    let closest = "";
    let distance = event.pointerType === "touch" ? 12 : 6;
    context.save();
    context.lineJoin = "round";
    for (const { code, path, smallTarget } of paths) {
      if (!smallTarget) continue;
      context.lineWidth = distance * 2;
      if (!context.isPointInStroke(path, x, y)) continue;

      let near = 0;
      let far = distance;
      while (far - near > 0.25) {
        const mid = (near + far) / 2;
        context.lineWidth = mid * 2;
        if (context.isPointInStroke(path, x, y)) far = mid;
        else near = mid;
      }
      closest = code;
      distance = far;
    }
    context.restore();
    return closest;
  }

  function clearHover() {
    hover = "";
    tooltip.hidden = true;
    overlay.removeAttribute("data-over-area");
    drawAreas();
  }

  overlay.addEventListener("pointerleave", clearHover);
  overlay.addEventListener("pointermove", (event) => {
    if (!drag) {
      if (event.pointerType === "touch") return;
      const code = hit(event);
      if (hover !== code) {
        hover = code;
        overlay.toggleAttribute("data-over-area", Boolean(code));
        drawAreas();
      }

      tooltip.hidden = !code;
      if (!code) return;
      tooltip.textContent = byCode.get(code).name;
      const margin = tooltip.offsetWidth / 2 + 6;
      const below = event.offsetY < tooltip.offsetHeight + 14;
      tooltip.style.left = clamp(event.offsetX, margin, stage.clientWidth - margin) + "px";
      tooltip.style.top = event.offsetY + (below ? 13 : -12) + "px";
      tooltip.toggleAttribute("data-below", below);
      return;
    }

    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < 5) return;
    drag.moved = true;
    const sensitivity = 126 / (stage.clientHeight * globeZoom[state.zoomLevel]);
    const longitude = drag.center[0] - dx * sensitivity;
    const latitude = drag.center[1] + dy * sensitivity * (opposite ? -1 : 1);
    state.center = [longitude, clamp(latitude, -78, 78)];
    callbacks.queueDraw();
  });

  if (globe) {
    overlay.addEventListener("pointerdown", (event) => {
      if (!event.isPrimary || event.button !== 0) return;
      callbacks.stopTurning();
      clearHover();
      drag = { x: event.clientX, y: event.clientY, center: state.center, moved: false };
      overlay.setPointerCapture(event.pointerId);
      overlay.setAttribute("data-dragging", "");
    });
    overlay.addEventListener("pointerup", (event) => {
      if (drag && !drag.moved) {
        const code = hit(event);
        if (code) callbacks.select(code);
      }
    });
    overlay.addEventListener("lostpointercapture", () => {
      drag = undefined;
      overlay.removeAttribute("data-dragging");
    });
  } else {
    overlay.addEventListener("click", (event) => {
      const code = hit(event);
      if (code) callbacks.select(code);
    });
  }

  new ResizeObserver(callbacks.queueDraw).observe(stage);
  return { draw, drawAreas, clearHover };
}

function mountCard(card, geography, getRelief) {
  const picker = card.querySelector("[data-map-select]");
  const selection = card.querySelector("[data-map-selection]");
  const isGlobe = card.hasAttribute("data-globe");
  const regionButtons = [...card.querySelectorAll("[data-map-region]")];
  const zoomButtons = [...card.querySelectorAll("[data-map-zoom]")];
  const state = {
    center: [...globeStart],
    selected: picker?.value ?? "",
    region: byRegion.get("europe"),
    zoomLevel: globeZoom.indexOf(1)
  };
  let redraw = 0;
  let rotation = 0;
  const stopTurning = () => cancelAnimationFrame(rotation);

  function queueDraw() {
    if (!redraw) redraw = requestAnimationFrame(() => {
      redraw = 0;
      for (const scene of scenes) scene.draw();
    });
  }

  function turnTo([longitude, latitude]) {
    stopTurning();
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
      state.center = [longitude, latitude];
      queueDraw();
      return;
    }

    const start = performance.now();
    const [lon, lat] = state.center;
    const delta = ((longitude - lon) % 360 + 540) % 360 - 180;
    function step(time) {
      const progress = Math.min(1, (time - start) / 350);
      const fraction = 1 - (1 - progress) ** 3;
      state.center = [lon + fraction * delta, lat + fraction * (latitude - lat)];
      queueDraw();
      if (progress < 1) rotation = requestAnimationFrame(step);
    }
    rotation = requestAnimationFrame(step);
  }

  function select(code, center = false) {
    state.selected = code;
    if (picker) picker.value = code;
    const place = byCode.get(code);
    if (selection) selection.textContent = place?.name ?? "";
    if (isGlobe && center) turnTo(place?.position ?? globeStart);
    if (regionButtons.length && place && center) setRegion(place.region);
    for (const scene of scenes) scene.clearHover();
    if (card.hasAttribute("data-focus")) queueDraw();
  }

  function setRegion(region) {
    state.region = region;
    for (const button of regionButtons) {
      button.setAttribute("aria-pressed", String(button.dataset.mapRegion === region.id));
    }
    queueDraw();
  }

  const scenes = [...card.querySelectorAll("[data-surface]")].map((stage) =>
    makeScene(stage, card, geography, state, { queueDraw, select, stopTurning })
  );

  picker?.addEventListener("change", () => select(picker.value, true));
  for (const button of regionButtons) {
    button.addEventListener("click", () => {
      select("");
      setRegion(byRegion.get(button.dataset.mapRegion));
    });
  }
  for (const button of card.querySelectorAll("[data-map-turn]")) {
    button.addEventListener("click", () =>
      turnTo([state.center[0] + Number(button.dataset.mapTurn), state.center[1]])
    );
  }
  for (const button of zoomButtons) {
    button.addEventListener("click", () => {
      const lastLevel = globeZoom.length - 1;
      state.zoomLevel = clamp(state.zoomLevel + Number(button.dataset.mapZoom), 0, lastLevel);
      for (const control of zoomButtons) {
        const nextLevel = state.zoomLevel + Number(control.dataset.mapZoom);
        control.disabled = nextLevel < 0 || nextLevel > lastLevel;
      }
      for (const scene of scenes) scene.clearHover();
      queueDraw();
    });
  }

  queueDraw();
  if (card.hasAttribute("data-relief")) {
    void getRelief().then((image) => {
      state.relief = image;
      if (isGlobe) state.globeRelief = makeGlobeRelief(image);
      queueDraw();
    }).catch(() => {});
  }
  return queueDraw;
}

export function mountTravelMaps(root) {
  let geographyRequest;
  let reliefRequest;
  const getGeography = () => geographyRequest ??= fetch(root.dataset.geography).then(async (response) => {
    if (!response.ok) throw new Error("Travel geography unavailable");
    const packed = await response.json();
    const land = unpackPolygons(packed.land);
    const areas = Object.fromEntries(Object.entries(packed.areas).map(([code, [unit, polygons]]) =>
      [code, unpackPolygons(polygons, unit)]
    ));
    const flatLand = {
      type: "MultiPolygon",
      coordinates: land.coordinates.filter(([ring]) => ring.some(([, latitude]) => latitude > -60))
    };
    const areaSizes = Object.fromEntries(Object.entries(areas).map(([code, area]) => [code, geoArea(area)]));
    return { land, areas, flatLand, areaSizes };
  });

  const getRelief = () => reliefRequest ??= (async () => {
    const image = new Image();
    image.src = root.dataset.reliefUrl;
    await image.decode();
    return image;
  })();

  const refresh = [];
  const observer = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      const card = entry.target;
      observer.unobserve(card);
      void getGeography().then((geography) => {
        refresh.push(mountCard(card, geography, getRelief));
        card.setAttribute("data-map-ready", "");
      }).catch(() => {
        card.querySelector("[data-map-error]").hidden = false;
      });
    }
  }, { rootMargin: "180px" });

  for (const card of root.querySelectorAll("[data-map-card]")) observer.observe(card);
  new MutationObserver(() => refresh.forEach((draw) => draw()))
    .observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
}
