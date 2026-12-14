
const statusEl = document.getElementById('locationStatus');
const listEl = document.getElementById('placesList');
const countEl = document.getElementById('resultCount');
const radiusSelect = document.getElementById('radiusSelect');

let map;
let userMarker;
let placesLayer;
let userPosition = null;
let places = [];
let activeFilter = 'all';
let requestController = null;

const overpassEndpoints = [
  'https://overpass.private.coffee/api/interpreter',
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter'
];

function setStatus(message) {
  if (statusEl) statusEl.textContent = message;
}

function initMap(lat = 52.9129, lon = -0.643) {
  if (map) {
    map.setView([lat, lon], 15);
    return;
  }

  map = L.map('map').setView([lat, lon], 14);

  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '&copy; OpenStreetMap contributors'
  }).addTo(map);

  placesLayer = L.layerGroup().addTo(map);
}

function requestLocation() {
  if (!navigator.geolocation) {
    setStatus('Location is not supported by your browser.');
    return;
  }

  setStatus('Finding your location…');

  navigator.geolocation.getCurrentPosition(
    position => {
      userPosition = {
        lat: position.coords.latitude,
        lon: position.coords.longitude
      };

      initMap(userPosition.lat, userPosition.lon);

      if (userMarker) userMarker.remove();

      userMarker = L.circleMarker(
        [userPosition.lat, userPosition.lon],
        {
          radius: 9,
          color: '#ffffff',
          weight: 3,
          fillColor: '#168b60',
          fillOpacity: 1
        }
      ).addTo(map).bindPopup('You are here');

      loadPlaces();
    },
    () => {
      initMap();
      setStatus('Please allow location access to find nearby places.');
    },
    {
      enableHighAccuracy: true,
      timeout: 20000,
      maximumAge: 60000
    }
  );
}

function queryFor(lat, lon, radius) {
  return `[out:json][timeout:25];(
    node(around:${radius},${lat},${lon})[amenity~"^(pub|bar|fast_food|biergarten)$"];
    way(around:${radius},${lat},${lon})[amenity~"^(pub|bar|fast_food|biergarten)$"];
    relation(around:${radius},${lat},${lon})[amenity~"^(pub|bar|fast_food|biergarten)$"];
    node(around:${radius},${lat},${lon})[takeaway=yes];
    way(around:${radius},${lat},${lon})[takeaway=yes];
    relation(around:${radius},${lat},${lon})[takeaway=yes];
  );out center tags;`;
}

function category(tags) {
  const amenity = tags.amenity || '';

  if (['pub', 'bar', 'biergarten'].includes(amenity)) {
    return 'pub';
  }

  if (amenity === 'fast_food' && tags.takeaway === 'yes') {
    return 'takeaway';
  }

  if (amenity === 'fast_food') {
    return 'food';
  }

  if (tags.takeaway === 'yes') {
    return 'takeaway';
  }

  return null;
}

function categoryName(type) {
  if (type === 'pub') return 'Pub or bar';
  if (type === 'food') return 'Fast food';
  return 'Takeaway';
}

function emoji(type) {
  if (type === 'pub') return '🍻';
  if (type === 'food') return '🍔';
  return '🥡';
}

function distanceMetres(a, b) {
  const R = 6371000;
  const rad = x => x * Math.PI / 180;

  const dLat = rad(b.lat - a.lat);
  const dLon = rad(b.lon - a.lon);

  const q =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(a.lat)) *
    Math.cos(rad(b.lat)) *
    Math.sin(dLon / 2) ** 2;

  return 2 * R * Math.atan2(
    Math.sqrt(q),
    Math.sqrt(1 - q)
  );
}

function prettyDistance(m) {
  if (m < 1000) return Math.round(m) + ' m';
  return (m / 1000).toFixed(1) + ' km';
}

function placePosition(el) {
  if (el.type === 'node') {
    return { lat: el.lat, lon: el.lon };
  }

  return {
    lat: el.center?.lat,
    lon: el.center?.lon
  };
}

async function askServer(endpoint, query) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 30000);

  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      body: new URLSearchParams({ data: query }),
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
        'Accept': 'application/json'
      },
      signal: controller.signal
    });

    const body = await response.text();

    if (!response.ok) {
      throw new Error('HTTP ' + response.status);
    }

    if (body.trim().startsWith('<')) {
      throw new Error('Server returned XML instead of JSON');
    }

    let result;

    try {
      result = JSON.parse(body);
    } catch (error) {
      throw new Error('Server returned invalid JSON');
    }

    if (!Array.isArray(result.elements)) {
      throw new Error('Server response contained no place data');
    }

    return result;

  } finally {
    clearTimeout(timeout);
  }
}

async function loadPlaces() {
  if (!userPosition) {
    setStatus('Allow location to find nearby places.');
    return;
  }

  if (requestController) requestController.abort();

  requestController = new AbortController();

  const radius = Number(radiusSelect?.value || 3000);

  listEl.innerHTML =
    '<div class="empty"><strong>Searching nearby…</strong><p>Please wait.</p></div>';

  countEl.textContent = 'Searching…';
  setStatus('Searching for nearby places…');

  const query = queryFor(
    userPosition.lat,
    userPosition.lon,
    radius
  );

  let data = null;
  let errors = [];

  for (const endpoint of overpassEndpoints) {
    try {
      data = await askServer(endpoint, query);
      break;
    } catch (error) {
      if (error.name === 'AbortError') return;

      errors.push(error.message || 'Network error');
    }
  }

  if (!data) {
    places = [];
    placesLayer.clearLayers();

    const errorMessage = errors.join(' | ');

    listEl.innerHTML =
      '<div class="empty"><strong>Places could not load</strong><p>' +
      escapeHtml(errorMessage) +
      '</p><p>Please try refresh.</p></div>';

    countEl.textContent = 'Places unavailable';
    setStatus('Search failed: ' + (errors[errors.length - 1] || 'Unknown error'));
    return;
  }

  const seen = new Set();

  places = (data.elements || []).map(el => {
    const tags = el.tags || {};
    const type = category(tags);
    const p = placePosition(el);

    if (!type || !Number.isFinite(p.lat) || !Number.isFinite(p.lon)) {
      return null;
    }

    const key = `${el.type}-${el.id}`;

    if (seen.has(key)) return null;
    seen.add(key);

    return {
      id: key,
      name: tags.name || tags.brand || tags.operator || categoryName(type),
      type,
      lat: p.lat,
      lon: p.lon,
      distance: distanceMetres(userPosition, p)
    };
  }).filter(Boolean).sort((a, b) => a.distance - b.distance);

  renderPlaces();
  setStatus('Found ' + places.length + ' nearby places.');
}

function renderPlaces() {
  const visible = places.filter(p =>
    activeFilter === 'all' || p.type === activeFilter
  );

  countEl.textContent = visible.length + ' places found';

  placesLayer.clearLayers();

  visible.forEach(p => {
    L.marker([p.lat, p.lon])
      .bindPopup(
        `<strong>${escapeHtml(p.name)}</strong><br>${categoryName(p.type)} · ${prettyDistance(p.distance)}`
      )
      .addTo(placesLayer);
  });

  if (!visible.length) {
    listEl.innerHTML =
      '<div class="empty"><strong>No places found</strong><p>Try a wider search distance.</p></div>';
    return;
  }

  listEl.innerHTML = visible.map(p => {
    const directions =
      `https://www.google.com/maps/dir/?api=1&destination=${p.lat},${p.lon}`;

    return `<article class="place-card">
      <div class="place-icon">${emoji(p.type)}</div>
      <div>
        <h3>${escapeHtml(p.name)}</h3>
        <div class="place-meta">${categoryName(p.type)}</div>
      </div>
      <div class="place-actions">
        <span class="distance">${prettyDistance(p.distance)}</span>
        <a class="directions" href="${directions}" target="_blank" rel="noopener">Directions ↗</a>
      </div>
    </article>`;
  }).join('');
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, c => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  }[c]));
}

document.querySelectorAll('.filter').forEach(button => {
  button.addEventListener('click', () => {
    document.querySelectorAll('.filter').forEach(b =>
      b.classList.remove('active')
    );

    button.classList.add('active');
    activeFilter = button.dataset.filter;
    renderPlaces();
  });
});

document.getElementById('enableLocation')
  ?.addEventListener('click', requestLocation);

document.getElementById('refreshBtn')
  ?.addEventListener('click', () => {
    if (userPosition) loadPlaces();
    else requestLocation();
  });

radiusSelect?.addEventListener('change', () => {
  if (userPosition) loadPlaces();
});

initMap();
requestLocation();

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('./service-worker.js').catch(() => {});
}
