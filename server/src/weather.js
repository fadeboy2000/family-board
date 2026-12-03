/** 中央氣象署 36 小時天氣預報（F-C0032-001），快取 30 分鐘 */
const URL_BASE = 'https://opendata.cwa.gov.tw/api/v1/rest/datastore/F-C0032-001';

export class Weather {
  constructor({ apiKey, location }, fetchImpl = fetch) {
    this.apiKey = apiKey;
    this.location = location;
    this.fetch = fetchImpl;
    this.cache = null;
    this.cachedAt = 0;
  }

  async get() {
    if (!this.apiKey) return null;
    if (this.cache && Date.now() - this.cachedAt < 30 * 60e3) return this.cache;
    try {
      const url = `${URL_BASE}?Authorization=${encodeURIComponent(this.apiKey)}&locationName=${encodeURIComponent(this.location)}`;
      const res = await this.fetch(url);
      if (!res.ok) throw new Error(`CWA ${res.status}`);
      this.cache = parseCwa(await res.json(), this.location);
      this.cachedAt = Date.now();
    } catch (err) {
      console.warn('[weather]', err.message);
    }
    return this.cache;
  }
}

export function parseCwa(json, location) {
  const loc = json?.records?.location?.[0];
  if (!loc) return null;
  const el = Object.fromEntries(loc.weatherElement.map((e) => [e.elementName, e.time?.[0]?.parameter]));
  const pop = Number(el.PoP?.parameterName ?? 0);
  const minT = Number(el.MinT?.parameterName);
  const maxT = Number(el.MaxT?.parameterName);
  const hints = [];
  if (pop >= 50) hints.push('記得帶傘');
  if (minT <= 16) hints.push('天氣轉涼，多穿一件');
  return {
    location: loc.locationName || location,
    summary: el.Wx?.parameterName || '',
    pop,
    minT,
    maxT,
    hint: hints.join('・'),
  };
}
