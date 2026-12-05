// Regional map forecasts are separate from the contracted planning forecast.
// Each nearby coordinate uses the same hourly fields and existing planner.
export async function getRegionalForecasts(location) {
  const latStep = 0.12;
  const lonStep = Math.min(0.5, latStep / Math.max(0.25, Math.cos(location.latitude_deg * Math.PI / 180)));
  const coordinates = [];
  for (const dy of [-1, 0, 1]) {
    for (const dx of [-1, 0, 1]) {
      coordinates.push({
        latitude_deg: Math.max(-85, Math.min(85, location.latitude_deg + dy * latStep)),
        longitude_deg: Math.max(-180, Math.min(180, location.longitude_deg + dx * lonStep))
      });
    }
  }
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${coordinates.map(x => x.latitude_deg).join(",")}&longitude=${coordinates.map(x => x.longitude_deg).join(",")}&hourly=temperature_2m,relative_humidity_2m,wind_speed_10m,shortwave_radiation&forecast_days=7&timezone=${encodeURIComponent(location.timeZone)}`;
  const response = await fetch(url, {signal: AbortSignal.timeout(10000)});
  if (!response.ok) throw new Error("Regional forecast is unavailable.");
  const body = await response.json();
  // Open-Meteo returns one response object for each requested coordinate.
  const locations = Array.isArray(body) ? body : [body];
  if (locations.length !== coordinates.length) throw new Error("Regional forecast returned incomplete coverage.");
  return locations.map((result, index) => {
    const hourly = result.hourly;
    if (!hourly?.time?.length) throw new Error("Regional forecast returned no hourly data.");
    const point = coordinates[index];
    return {
      location: {...location, latitude_deg: point.latitude_deg, longitude_deg: point.longitude_deg},
      source: "live",
      hours: hourly.time.map((timeLocal, i) => ({
        timeLocal,
        airTemp_C: numberOrNull(hourly.temperature_2m?.[i]),
        relativeHumidity_pct: numberOrNull(hourly.relative_humidity_2m?.[i]),
        windSpeed_m_s: numberOrNull(hourly.wind_speed_10m?.[i] == null ? null : hourly.wind_speed_10m[i] / 3.6),
        shortwaveRadiation_W_m2: numberOrNull(hourly.shortwave_radiation?.[i])
      }))
    };
  });
}

function numberOrNull(value) {
  return Number.isFinite(value) ? value : null;
}

const RISK_COLORS = {
  green: "#8cae6b", yellow: "#e5bc51", orange: "#e58b4d",
  red: "#cf5e4e", black: "#603741", unavailable: "#7e8980"
};

// Lightweight slippy-map view: OpenStreetMap tiles form the geographic base,
// while forecast markers are projected from their real latitude/longitude.
export class HeatMapView {
  constructor(element, onSelect = () => {}) {
    this.element = element;
    this.tilesElement = element.querySelector(".map-tiles");
    this.pointsElement = element.querySelector(".map-points");
    this.onSelect = onSelect;
    this.center = {latitude_deg: 23.81, longitude_deg: 90.41};
    this.locationCenter = {...this.center};
    this.zoom = 10;
    this.points = [];
    this.drag = null;
    this.tileImages = new Map();
    this.tileErrorCount = 0;
    this.lastTileKey = "";
    this.bindInteractions();
    this.resizeObserver = new ResizeObserver(() => { this.renderTiles(); this.renderPoints(); });
    this.resizeObserver.observe(element);
  }

  setLocation(location, reset = true) {
    this.center = {latitude_deg: location.latitude_deg, longitude_deg: location.longitude_deg};
    this.locationCenter = {...this.center};
    if (reset) this.zoom = 10;
    this.lastTileKey = "";
    this.tileErrorCount = 0;
    this.renderTiles();
    this.renderPoints();
  }

  setPoints(points) {
    this.points = points;
    this.renderPoints();
  }

  zoomBy(amount) {
    this.zoom = Math.max(3, Math.min(16, this.zoom + amount));
    this.lastTileKey = "";
    this.renderTiles();
    this.renderPoints();
  }

  reset() {
    this.center = {...this.locationCenter};
    this.zoom = 10;
    this.lastTileKey = "";
    this.renderTiles();
    this.renderPoints();
  }

  bindInteractions() {
    this.element.addEventListener("pointerdown", event => {
      if (event.target.closest(".map-point")) return;
      this.drag = {x: event.clientX, y: event.clientY, moved: false};
      this.element.setPointerCapture(event.pointerId);
      this.element.classList.add("dragging");
    });
    this.element.addEventListener("pointermove", event => {
      if (!this.drag) return;
      const dx = event.clientX - this.drag.x, dy = event.clientY - this.drag.y;
      if (Math.abs(dx) + Math.abs(dy) > 2) this.drag.moved = true;
      this.drag.x = event.clientX; this.drag.y = event.clientY;
      const scale = 256 * 2 ** this.zoom;
      const centerPixel = project(this.center.latitude_deg, this.center.longitude_deg, scale);
      this.center = unproject(centerPixel.x - dx, centerPixel.y - dy, scale);
      this.lastTileKey = "";
      this.renderTiles(); this.renderPoints();
    });
    const finishDrag = () => {
      if (!this.drag) return;
      this.drag = null; this.element.classList.remove("dragging");
    };
    this.element.addEventListener("pointerup", finishDrag);
    this.element.addEventListener("pointercancel", finishDrag);
    this.element.addEventListener("wheel", event => {
      event.preventDefault(); this.zoomBy(event.deltaY < 0 ? 1 : -1);
    }, {passive: false});
  }

  renderTiles() {
    const width = this.element.clientWidth, height = this.element.clientHeight;
    if (!width || !height) return;
    const scale = 256 * 2 ** this.zoom;
    const centerPixel = project(this.center.latitude_deg, this.center.longitude_deg, scale);
    const originX = centerPixel.x - width / 2, originY = centerPixel.y - height / 2;
    const firstX = Math.floor(originX / 256), lastX = Math.floor((originX + width) / 256);
    const firstY = Math.floor(originY / 256), lastY = Math.floor((originY + height) / 256);
    const key = `${this.zoom}:${firstX}:${firstY}:${lastX}:${lastY}`;
    if (key === this.lastTileKey) {
      // Keep panning smooth without clearing the layer or requesting tiles
      // again for every pointer event.
      for (const tile of this.tilesElement.children) {
        tile.style.left = `${Number(tile.dataset.worldX) * 256 - originX}px`;
        tile.style.top = `${Number(tile.dataset.worldY) * 256 - originY}px`;
      }
      return;
    }
    this.lastTileKey = key;
    const visibleTiles = [];
    const worldTiles = 2 ** this.zoom;
    for (let x = firstX; x <= lastX; x++) {
      for (let y = firstY; y <= lastY; y++) {
        if (y < 0 || y >= worldTiles) continue;
        const wrappedX = ((x % worldTiles) + worldTiles) % worldTiles;
        const tileKey = `${this.zoom}/${wrappedX}/${y}`;
        let tile = this.tileImages.get(tileKey);
        if (!tile) {
          tile = document.createElement("img");
          tile.className = "map-tile"; tile.alt = ""; tile.draggable = false;
          tile.addEventListener("error", () => {
            this.tileErrorCount++;
            if (this.tileErrorCount >= 4) setMapMessage("Basemap tiles are offline. Forecast points remain available on the coordinate map.");
          });
          tile.src = `https://tile.openstreetmap.org/${this.zoom}/${wrappedX}/${y}.png`;
          this.tileImages.set(tileKey, tile);
        }
        tile.dataset.tileKey = tileKey;
        tile.dataset.worldX = String(x); tile.dataset.worldY = String(y);
        tile.style.left = `${x * 256 - originX}px`; tile.style.top = `${y * 256 - originY}px`;
        visibleTiles.push(tile);
      }
    }
    this.tilesElement.replaceChildren(...visibleTiles);
    this.tileImages = new Map(visibleTiles.map(tile => [tile.dataset.tileKey, tile]));
  }

  renderPoints() {
    const width = this.element.clientWidth, height = this.element.clientHeight;
    if (!width || !height) return;
    this.pointsElement.replaceChildren();
    const scale = 256 * 2 ** this.zoom;
    const centerPixel = project(this.center.latitude_deg, this.center.longitude_deg, scale);
    for (const point of this.points) {
      const pixel = project(point.latitude_deg, point.longitude_deg, scale);
      // Select the closest wrapped map copy near the antimeridian.
      const worldDelta = pixel.x - centerPixel.x;
      const dx = ((worldDelta + scale / 2) % scale + scale) % scale - scale / 2;
      const x = width / 2 + dx, y = height / 2 + pixel.y - centerPixel.y;
      if (x < -30 || x > width + 30 || y < -30 || y > height + 30) continue;
      const marker = document.createElement("button");
      marker.type = "button"; marker.className = `map-point ${point.riskBand}${point.isCenter ? " center" : ""}`;
      if (point.selected) marker.classList.add("selected");
      marker.style.left = `${x}px`; marker.style.top = `${y}px`;
      marker.style.setProperty("--point-color", RISK_COLORS[point.riskBand] || RISK_COLORS.unavailable);
      marker.dataset.pointKey = point.key;
      marker.title = `${point.label}: ${point.estimatedWbgt_C == null ? "estimate unavailable" : `Estimated WBGT ${point.estimatedWbgt_C.toFixed(1)} °C`} · ${point.riskBand}`;
      marker.setAttribute("aria-label", marker.title);
      marker.addEventListener("click", event => { event.stopPropagation(); this.onSelect(point, marker); });
      this.pointsElement.append(marker);
    }
  }
}

function project(latitude_deg, longitude_deg, scale) {
  const lat = Math.max(-85.0511, Math.min(85.0511, latitude_deg)) * Math.PI / 180;
  return {
    x: (longitude_deg + 180) / 360 * scale,
    y: (0.5 - Math.log((1 + Math.sin(lat)) / (1 - Math.sin(lat))) / (4 * Math.PI)) * scale
  };
}

function unproject(x, y, scale) {
  const longitude_deg = x / scale * 360 - 180;
  const n = Math.PI - 2 * Math.PI * y / scale;
  const latitude_deg = 180 / Math.PI * Math.atan(Math.sinh(n));
  return {latitude_deg, longitude_deg};
}

function setMapMessage(message) {
  const node = document.getElementById("map-message");
  if (node) { node.textContent = message; node.classList.remove("hidden"); }
}
