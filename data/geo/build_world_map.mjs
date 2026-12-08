import { readFileSync, writeFileSync } from "node:fs";
import { feature } from "topojson-client";
import { geoPath, geoEqualEarth } from "d3-geo";
import iso from "i18n-iso-countries";
const topo = JSON.parse(readFileSync("node_modules/world-atlas/countries-110m.json", "utf8"));
const fc = feature(topo, topo.objects.countries);
const W = 960, H = 470;
const proj = geoEqualEarth().fitExtent([[4, 4], [W - 4, H - 4]], { type: "Sphere" });
const path = geoPath(proj).digits(1);
const out = { width: W, height: H, projection: "Equal Earth", source: "Natural Earth 1:110m (public domain), via world-atlas", outline: path({ type: "Sphere" }), countries: [] };
const missing = [];
for (const f of fc.features) {
  if (f.properties.name === "Antarctica") continue;
  // Kosovo has no ISO numeric code; the World Bank uses XKX.
  const iso3 = f.properties.name === "Kosovo" ? "XKX" : f.id ? iso.numericToAlpha3(String(f.id).padStart(3, "0")) : null;
  const d = path(f);
  if (!d) continue;
  if (!iso3) missing.push(f.properties.name);
  out.countries.push({ iso3: iso3 ?? null, name: f.properties.name, d });
}
writeFileSync(process.argv[2], JSON.stringify(out));
console.log(out.countries.length, "shapes; no ISO code:", missing.join(", "));
