      const response = await fetch(endpoint, {
        method: 'POST',
        body: new URLSearchParams({ data: query }),
        signal: requestController.signal,
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8'
        }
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
    placesLayer.clearLayers();
    listEl.innerHTML =
      '<div class="empty"><strong>Map ready!</strong><p>Places are temporarily unavailable. Please try refresh.</p></div>';
    countEl.textContent = 'Places temporarily unavailable';
    setStatus('Map ready. Place search temporarily unavailable.');
    return;
  }

  const seen = new Set();

  places = (data.elements || []).map(el => {
    const tags = el.tags || {};
    const type = category(tags);
    const p = placePosition(el);

    if (!type || !Number.isFinite(p.lat) || !Number.isFinite(p.lon)) return null;

    const key = `${el.type}-${el.id}`;
    if (seen.has(key)) return null;
    seen.add(key);

    return {
      id: key,
      name: tags.name || tags.brand || tags.operator || categoryName(type),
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
  const visible = places.filter(p =>
    activeFilter === 'all' || p.type === activeFilter
  );

  countEl.textContent = `${visible.length} places found`;

  placesLayer.clearLayers();

  places.forEach(p => {
    const marker = L.marker([p.lat, p.lon])
      .bindPopup(`<strong>${escapeHtml(p.name)}</strong><br>${categoryName(p.type)} · ${prettyDistance(p.distance)}`);

    if (activeFilter === 'all' || p.type === activeFilter) {
      marker.addTo(placesLayer);
    }
  });

  if (!visible.length) {
    listEl.innerHTML = '<div class="empty"><strong>No places found</strong><p>Try a wider search distance.</p></div>';
    return;
  }

  listEl.innerHTML = visible.map(p => {
    const directions = `https://www.google.com/maps/dir/?api=1&destination=${p.lat},${p.lon}`;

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
    document.querySelectorAll('.filter').forEach(b => b.classList.remove('active'));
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
} (// First try a correctly encoded POST)
