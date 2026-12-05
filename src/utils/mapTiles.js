const OSM_ATTRIBUTION = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';

export const MAP_STYLES = [
  { id: "dark", label: "Dark" },
  { id: "basemap-at", label: "Vienna Gray" },
  { id: "street", label: "Light" },
];

export function mapTileConfig(apiKey = import.meta.env.VITE_CARTO_API_KEY, style = "dark") {
  const key = apiKey?.trim();

  if (style === "basemap-at") {
    return {
      url: "https://mapsneu.wien.gv.at/basemap/bmapgrau/normal/google3857/{z}/{y}/{x}.png",
      tileFilter: "dark-ogd",
      options: {
        attribution: `Basemap: <a href="https://basemap.at">basemap.at</a> · ${OSM_ATTRIBUTION}`,
        maxZoom: 19,
      },
    };
  }

  if (key) {
    const variant = style === "street" ? "rastertiles/voyager" : "dark_all";
    return {
      url: `https://{s}.basemaps.cartocdn.com/${variant}/{z}/{x}/{y}{r}.png?key=${encodeURIComponent(key)}`,
      tileFilter: "none",
      options: {
        attribution: `${OSM_ATTRIBUTION} &copy; <a href="https://carto.com/attributions">CARTO</a>`,
        subdomains: "abcd",
        maxZoom: 19,
      },
    };
  }

  return {
    url: "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
    tileFilter: style === "street" ? "none" : "dark-osm",
    options: { attribution: OSM_ATTRIBUTION, maxZoom: 19 },
  };
}
