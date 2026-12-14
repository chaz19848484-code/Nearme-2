const statusEl = document.getElementById('locationStatus');
const listEl = document.getElementById('placesList');
const countEl = document.getElementById('resultCount');
const permissionPanel = document.getElementById('permissionPanel');
const radiusSelect = document.getElementById('radiusSelect');

let map, userMarker, placesLayer;
let userPosition = null;
let places = [];
let activeFilter = 'all';
let requestController = null;

const overpassEndpoints = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter'
];

function initMap(lat = 52.9129, lon = -0.643) {
  if (map) {
    map.setView([lat, lon], 15);
    return;
  }

  map = L.map('map', { zoomControl: true }).setView([lat, lon], 14);

  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '&copy; OpenStreetMap contributors'
  }).addTo(map);

  placesLayer = L.layerGroup().addTo(map);
}

function setStatus(message) {
  if (statusEl) statusEl.textContent = message;
}

function requestLocation() {
  if (!('geolocation' in navigator)) {
    setStatus('Location unavailable. You can still use the map.');
    if (permissionPanel) permissionPanel.hidden = false;
    initMap();
    return;
  }

  setStatus('Finding your location…');

  navigator.geolocation.getCurrentPosition(pos => {
    userPosition = {
      lat: pos.coords.latitude,
      lon: pos.coords.longitude
    };

    if (permissionPanel) permissionPanel.hidden = true;

    initMap(userPosition.lat, userPosition.lon);

    if (userMarker) userMarker.remove();

    userMarker = L.circleMarker(
      [userPosition.lat, userPosition.lon],
      {
        radius: 9,
        color: '#fff',
        weight: 3,
        fillColor: '#168b60',
        fillOpacity: 1
      }
    ).addTo(map).bindPopup('You are here');

    setStatus('Showing places near you');
    loadPlaces();

  }, err => {
    setStatus('Map ready. Allow location access to find nearby places.');
    initMap();
    if (permissionPanel) permissionPanel.hidden = false;

  }, {
    enableHighAccuracy: true,
    timeout: 15000,
    maximumAge: 60000
  });
}

function queryFor(lat, lon, radius) {
  return `[out:json][timeout:25];(
    node(around:${radius},${lat},${lon})[amenity~"^(pub|bar|fast_food|biergarten)$"];
    way(around:${radius},${lat},${lon})[amenity~"^(pub|bar|fast_food|biergarten)$"];
    relation(around:${radius},${lat},${lon})[amenity~"^(pub|bar|fast_food|biergarten)$"];
    node(around:${radius},${lat},${lon})[takeaway];
    way(around:${radius},${lat},${lon})[takeaway];
    relation(around:${radius},${lat},${lon})[takeaway];
  );out center tags;`;
}

function category(tags) {
  const amenity = tags.amenity || '';

  if (tags.takeaway === 'yes') return 'takeaway';
  if (['pub', 'bar', 'biergarten'].includes(amenity)) return 'pub';
  if (amenity === 'fast_food') return 'food';

  return null;
}

function categoryName(type) {
  return type === 'pub' ? 'Pub or bar' :
         type === 'food' ? 'Fast food' : 'Takeaway';
}

function emoji(type) {
  return type === 'pub' ? '🍻' :
         type === 'food' ? '🍔' : '🥡';
}

function distanceMetres(a, b) {
  const R = 6371000;
  const rad = x => x * Math.PI / 180;
  const dLat = rad(b.lat - a.lat);
  const dLon = rad(b.lon - a.lon);
  const q =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) *
    Math.sin(dLon / 2) ** 2;

  return 2 * R * Math.atan2(Math.sqrt(q), Math.sqrt(1 - q));
}

function prettyDistance(m) {
  return m < 1000 ? `${Math.round(m)} m` :
    `${(m / 1000).toFixed(1)} km`;
}

function placePosition(el) {
  return el.type === 'node'
    ? { lat: el.lat, lon: el.lon }
    : { lat: el.center?.lat, lon: el.center?.lon };
}async function loadPlaces() {
  if (!userPosition) {
    setStatus('Map ready. Allow location to find nearby places.');
    return;
  }

  if (requestController) requestController.abort();
  requestController = new AbortController();

  const radius = Number(radiusSelect?.value || 3000);

  if (listEl) {
    listEl.innerHTML = '<div class="empty"><strong>Looking nearby…</strong><p>Checking local map data.</p></div>';
  }
  if (countEl) countEl.textContent = 'Loading nearby places…';

  const body = queryFor(userPosition.lat, userPosition.lon, radius);
  let data = null;

  for (const endpoint of overpassEndpoints) {
    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        body,
        signal: requestController.signal,
        headers: { 'Content-Type': 'text/plain;charset=UTF-8' }
      });

      if (!response.ok) throw new Error('Service unavailable');

      data = await response.json();
      break;
    } catch (error) {
      if (error.name === 'AbortError') return;
    }
  }

  if (!data) {
    places = [];
    if (placesLayer) placesLayer.clearLayers();

    if (listEl) {
      listEl.innerHTML = '<div class="empty"><strong>Your map is ready!</strong><p>Nearby places could not be loaded just now. Tap refresh to try again.</p></div>';
    }

    if (countEl) countEl.textContent = 'Map ready — places unavailable';
    setStatus('Map ready. Nearby places service is temporarily unavailable.');
    return;
  }

  const seen = new Set();

  places = (data.elements || []).map(el => {
    const tags = el.tags || {};
    const type = category(tags);
    const p = placePosition(el);

    if (!type || !Number.isFinite(p.lat) || !Number.isFinite(p.lon)) return null;

    const name = tags.name || tags.brand || tags.operator || categoryName(type);
    const key = `${el.type}-${el.id}`;

    if (seen.has(key)) return null;
    seen.add(key);

    return {
      id: key,
      name,
      type,
      lat: p.lat,
      lon: p.lon,
      tags,
      distance: distanceMetres(userPosition, p)
    };
  }).filter(Boolean).sort((a, b) => a.distance - b.distance);

  renderPlaces();
}

function renderPlaces() {
  if (!placesLayer || !listEl || !countEl) return;

  const visible = places.filter(p =>
    activeFilter === 'all' || p.type === activeFilter
  );

  const radius = Number(radiusSelect?.value || 3000);

  countEl.textContent =
    `${visible.length} ${visible.length === 1 ? 'place' : 'places'} found within ${radius / 1000} km`;

  placesLayer.clearLayers();

  places.forEach(p => {
    const marker = L.marker([p.lat, p.lon]).bindPopup(
      `<strong>${escapeHtml(p.name)}</strong><br>${categoryName(p.type)} · ${prettyDistance(p.distance)}`
    );

    if (activeFilter === 'all' || p.type === activeFilter) {
      marker.addTo(placesLayer);
    }
  });

  if (!visible.length) {
    listEl.innerHTML = '<div class="empty"><strong>No matching places found</strong><p>Try a wider radius or another category.</p></div>';
    return;
  }

  listEl.innerHTML = visible.map(p => {
    const address = [
      p.tags['addr:street'],
      p.tags['addr:city']
    ].filter(Boolean).join(', ');

    const directions =
      `https://www.google.com/maps/dir/?api=1&destination=${p.lat},${p.lon}`;

    return `<article class="place-card">
      <div class="place-icon">${emoji(p.type)}</div>
      <div>
        <h3>${escapeHtml(p.name)}</h3>
        <div class="place-meta">${categoryName(p.type)}${address ? ' · ' + escapeHtml(address) : ''}</div>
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

document.querySelectorAll('.filter').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.filter').forEach(b =>
      b.classList.remove('active')
    );

    btn.classList.add('active');
    activeFilter = btn.dataset.filter;

    if (places.length) renderPlaces();
  });
});

const enableLocationButton = document.getElementById('enableLocation');

if (enableLocationButton) {
  enableLocationButton.addEventListener('click', requestLocation);
}

const refreshButton = document.getElementById('refreshBtn');

if (refreshButton) {
  refreshButton.addEventListener('click', () => {
    if (userPosition) loadPlaces();
    else requestLocation();
  });
}

if (radiusSelect) {
  radiusSelect.addEventListener('change', () => {
    if (userPosition) loadPlaces();
  });
}

// Show the map immediately.
initMap();

// Register the app's offline service worker.
if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
  navigator.serviceWorker.register('./service-worker.js').catch(() => {});
}

// Try location after the map has loaded.
requestLocation();
