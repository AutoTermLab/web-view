// Hash routes: #/ (overview map), #/list (glacier table) and
// #/glacier/GID278?trace=…&scene=…&sensor=S1&season=JJA&color=season&others=1&lon=…&lat=…&zoom=…
// (shareable, and safe from Pages 404s).

export type Route = { view: "overview" } | { view: "list" }
  | { view: "glacier"; id: string; trace?: string; scene?: string; sensors?: string[]; seasons?: string[]; color?: "season";
      others?: true; at?: [lon: number, lat: number, zoom: number] };

export function parseRoute(hash: string): Route {
  const [path, query = ""] = hash.replace(/^#/, "").split("?");
  if (path === "/list") return { view: "list" };
  const match = path.match(/^\/glacier\/(GID\w+)$/);
  if (!match) return { view: "overview" };
  const params = new URLSearchParams(query);
  const route: Route = { view: "glacier", id: match[1] };
  for (const key of ["trace", "scene"] as const) {
    const value = params.get(key);
    if (value) route[key] = value;
  }
  const sensors = params.getAll("sensor");
  if (sensors.length) route.sensors = sensors;
  const seasons = params.getAll("season");
  if (seasons.length) route.seasons = seasons;
  if (params.get("color") === "season") route.color = "season"; // coloring by sensor is the default
  if (params.get("others") === "1" || route.color) route.others = true; // the season colors are the other traces' colors
  const at = ["lon", "lat", "zoom"].map((key) => params.get(key));
  if (at.every((v) => v && Number.isFinite(+v))) route.at = at.map(Number) as [number, number, number];
  return route;
}

export function formatRoute(route: Route): string {
  if (route.view === "overview") return "#/";
  if (route.view === "list") return "#/list";
  const params = new URLSearchParams();
  if (route.trace) params.set("trace", route.trace);
  if (route.scene) params.set("scene", route.scene);
  for (const sensor of route.sensors ?? []) params.append("sensor", sensor);
  for (const season of route.seasons ?? []) params.append("season", season);
  if (route.color) params.set("color", route.color);
  if (route.others) params.set("others", "1");
  if (route.at) { // about 1 m, and a hundredth of a zoom level
    const [lon, lat, zoom] = route.at;
    params.set("lon", String(+lon.toFixed(5)));
    params.set("lat", String(+lat.toFixed(5)));
    params.set("zoom", String(+zoom.toFixed(2)));
  }
  const query = params.toString();
  return `#/glacier/${route.id}${query ? `?${query}` : ""}`;
}
