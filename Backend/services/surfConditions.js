const CACHE_TTL_MS = 15 * 60 * 1000;
const cache = new Map();

function httpError(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

function parseCoordinate(value, min, max) {
  if (value === undefined || value === null || String(value).trim() === '') {
    return null;
  }
  const num = Number(value);
  if (!Number.isFinite(num) || num < min || num > max) {
    return null;
  }
  return num;
}

async function resolveLocation({ place, lat, lon }) {
  const trimmedPlace = typeof place === 'string' ? place.trim() : '';

  if (trimmedPlace) {
    const geoUrl = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(trimmedPlace)}&count=1&language=fr`;
    const geoRes = await fetch(geoUrl, { signal: AbortSignal.timeout(10000) });
    if (!geoRes.ok) {
      throw httpError(502, `Erreur du service de géocodage (${geoRes.status})`);
    }
    const geo = await geoRes.json();
    if (!geo.results?.length) {
      throw httpError(404, `Lieu introuvable : ${trimmedPlace}`);
    }

    const match = geo.results[0];
    return {
      name: match.name ?? trimmedPlace,
      country: match.country ?? null,
      admin1: match.admin1 ?? null,
      latitude: match.latitude,
      longitude: match.longitude,
      timezone: match.timezone ?? null,
    };
  }

  const parsedLat = parseCoordinate(lat, -90, 90);
  const parsedLon = parseCoordinate(lon, -180, 180);

  if (parsedLat !== null && parsedLon !== null) {
    return {
      name: null,
      country: null,
      admin1: null,
      latitude: parsedLat,
      longitude: parsedLon,
      timezone: null,
    };
  }

  throw httpError(
    400,
    'Paramètre "place" (ex: ?place=Biarritz) ou coordonnées "lat" et "lon" requis'
  );
}

/**
 * Fetch normalized marine and weather conditions from Open-Meteo for a place or coordinates.
 *
 * @param {{ place?: string, lat?: string | number, lon?: string | number }} query
 * @returns {Promise<object>} Normalized surf conditions payload.
 */
export async function getSurfConditions({ place, lat, lon }) {
  const resolvedPlace = await resolveLocation({ place, lat, lon });
  const { latitude, longitude } = resolvedPlace;
  const cacheKey = `${latitude.toFixed(3)},${longitude.toFixed(3)}`;

  const entry = cache.get(cacheKey);
  if (entry && Date.now() - entry.timestamp < CACHE_TTL_MS) {
    return { ...entry.data, cached: true };
  }

  const marineUrl =
    `https://marine-api.open-meteo.com/v1/marine` +
    `?latitude=${latitude}&longitude=${longitude}` +
    `&current=wave_height,wave_direction,wave_period,swell_wave_height,swell_wave_direction,swell_wave_period,wind_wave_height,sea_surface_temperature` +
    `&timezone=auto`;

  const forecastUrl =
    `https://api.open-meteo.com/v1/forecast` +
    `?latitude=${latitude}&longitude=${longitude}` +
    `&current=temperature_2m,weather_code,wind_speed_10m,wind_direction_10m,wind_gusts_10m` +
    `&timezone=auto`;

  const [marineRes, weatherRes] = await Promise.all([
    fetch(marineUrl, { signal: AbortSignal.timeout(10000) }),
    fetch(forecastUrl, { signal: AbortSignal.timeout(10000) }),
  ]);

  if (!marineRes.ok || !weatherRes.ok) {
    throw httpError(
      502,
      `Erreur Open-Meteo (marine: ${marineRes.status}, météo: ${weatherRes.status})`
    );
  }

  const [marineData, weatherData] = await Promise.all([
    marineRes.json(),
    weatherRes.json(),
  ]);

  const marine = marineData.current ?? {};
  const weather = weatherData.current ?? {};

  const result = {
    place: {
      name: resolvedPlace.name,
      country: resolvedPlace.country,
      admin1: resolvedPlace.admin1,
      latitude,
      longitude,
      timezone:
        weatherData.timezone ?? marineData.timezone ?? resolvedPlace.timezone ?? null,
    },
    sea: {
      waveHeightM: marine.wave_height ?? null,
      waveDirectionDeg: marine.wave_direction ?? null,
      wavePeriodS: marine.wave_period ?? null,
      swellHeightM: marine.swell_wave_height ?? null,
      swellDirectionDeg: marine.swell_wave_direction ?? null,
      swellPeriodS: marine.swell_wave_period ?? null,
      windWaveHeightM: marine.wind_wave_height ?? null,
      waterTempC: marine.sea_surface_temperature ?? null,
    },
    weather: {
      airTempC: weather.temperature_2m ?? null,
      windSpeedKmh: weather.wind_speed_10m ?? null,
      windDirectionDeg: weather.wind_direction_10m ?? null,
      windGustsKmh: weather.wind_gusts_10m ?? null,
      weatherCode: weather.weather_code ?? null,
    },
    fetchedAt: new Date().toISOString(),
    cached: false,
  };

  cache.set(cacheKey, { timestamp: Date.now(), data: result });
  return result;
}

/**
 * Clear the in-memory Open-Meteo response cache.
 */
export function clearSurfCache() {
  cache.clear();
}
