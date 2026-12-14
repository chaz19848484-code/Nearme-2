const statusEl=document.getElementById('locationStatus');
const listEl=document.getElementById('placesList');
const countEl=document.getElementById('resultCount');
const permissionPanel=document.getElementById('permissionPanel');
const radiusSelect=document.getElementById('radiusSelect');
let map, userMarker, placesLayer, userPosition=null, places=[], activeFilter='all', requestController=null;
const overpassEndpoints=['https://overpass-api.de/api/interpreter','https://overpass.kumi.systems/api/interpreter'];

function initMap(lat=52.9129,lon=-0.643){
  if(map){map.setView([lat,lon],15);return;}
  map=L.map('map',{zoomControl:true}).setView([lat,lon],14);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:'&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'}).addTo(map);
  placesLayer=L.layerGroup().addTo(map);
}
function setStatus(message){statusEl.textContent=message;}
function requestLocation(){
  if(!('geolocation' in navigator)){setStatus('Location is not supported by this browser.');permissionPanel.hidden=false;return;}
  setStatus('Finding your location…');
  navigator.geolocation.getCurrentPosition(pos=>{
    userPosition={lat:pos.coords.latitude,lon:pos.coords.longitude};
    permissionPanel.hidden=true;
    initMap(userPosition.lat,userPosition.lon);
    if(userMarker)userMarker.remove();
    userMarker=L.circleMarker([userPosition.lat,userPosition.lon],{radius:9,color:'#fff',weight:3,fillColor:'#168b60',fillOpacity:1}).addTo(map).bindPopup('You are here');
    setStatus('Showing places close to your current location');
    loadPlaces();
  },err=>{
    const messages={1:'Location permission was blocked. Allow it in your browser settings.',2:'Your location could not be found. Try again somewhere with a better signal.',3:'Finding your location took too long. Please try again.'};
    setStatus(messages[err.code]||'Could not access your location.');
    permissionPanel.hidden=false;
    initMap();
  },{enableHighAccuracy:true,timeout:15000,maximumAge:60000});
}
function queryFor(lat,lon,radius){
  return `[out:json][timeout:25];(\n node(around:${radius},${lat},${lon})[amenity~"^(pub|bar|fast_food|biergarten)$"];\n way(around:${radius},${lat},${lon})[amenity~"^(pub|bar|fast_food|biergarten)$"];\n relation(around:${radius},${lat},${lon})[amenity~"^(pub|bar|fast_food|biergarten)$"];\n node(around:${radius},${lat},${lon})[takeaway];\n way(around:${radius},${lat},${lon})[takeaway];\n relation(around:${radius},${lat},${lon})[takeaway];\n);out center tags;`;
}
function category(tags){
  const amenity=tags.amenity||'';
  if(tags.takeaway==='yes'||amenity==='fast_food'&&tags.takeaway==='only')return 'takeaway';
  if(['pub','bar','biergarten'].includes(amenity))return 'pub';
  if(amenity==='fast_food')return 'food';
  return null;
}
function categoryName(type){return type==='pub'?'Pub or bar':type==='food'?'Fast food':'Takeaway';}
function emoji(type){return type==='pub'?'🍻':type==='food'?'🍔':'🥡';}
function distanceMetres(a,b){const R=6371000,rad=x=>x*Math.PI/180;const dLat=rad(b.lat-a.lat),dLon=rad(b.lon-a.lon);const q=Math.sin(dLat/2)**2+Math.cos(rad(a.lat))*Math.cos(rad(b.lat))*Math.sin(dLon/2)**2;return 2*R*Math.atan2(Math.sqrt(q),Math.sqrt(1-q));}
function prettyDistance(m){return m<1000?`${Math.round(m)} m`:`${(m/1000).toFixed(1)} km`;}
function placePosition(el){return el.type==='node'?{lat:el.lat,lon:el.lon}:{lat:el.center?.lat,lon:el.center?.lon};}
async function loadPlaces(){
  if(!userPosition)return;
  if(requestController)requestController.abort();
  requestController=new AbortController();
  const radius=Number(radiusSelect.value);
  listEl.innerHTML='<div class="empty"><span class="loader"></span><strong>Looking nearby…</strong><p>Checking local map data.</p></div>';
  countEl.textContent='Loading nearby places…';
  const body=queryFor(userPosition.lat,userPosition.lon,radius);
  let data=null,lastError=null;
  for(const endpoint of overpassEndpoints){
    try{
      const response=await fetch(endpoint,{method:'POST',body,signal:requestController.signal,headers:{'Content-Type':'text/plain;charset=UTF-8'}});
      if(!response.ok)throw new Error(`Service returned ${response.status}`);
      data=await response.json();break;
    }catch(e){if(e.name==='AbortError')return;lastError=e;}
  }
  if(!data){listEl.innerHTML='<div class="empty"><strong>Nearby places are temporarily unavailable</strong><p>Please wait a moment and tap refresh. The free community map service can occasionally be busy.</p></div>';countEl.textContent='Could not load places';setStatus('Your location is ready, but the place-data service is busy.');return;}
  const seen=new Set();
  places=(data.elements||[]).map(el=>{
    const tags=el.tags||{},type=category(tags),p=placePosition(el);
    if(!type||!p.lat||!p.lon)return null;
    const name=tags.name||tags.brand||tags.operator||categoryName(type);
    const key=`${el.type}-${el.id}`;if(seen.has(key))return null;seen.add(key);
    return {id:key,name,type,lat:p.lat,lon:p.lon,tags,distance:distanceMetres(userPosition,p)};
  }).filter(Boolean).sort((a,b)=>a.distance-b.distance);
  renderPlaces();
}
function renderPlaces(){
  const visible=places.filter(p=>activeFilter==='all'||p.type===activeFilter);
  countEl.textContent=`${visible.length} ${visible.length===1?'place':'places'} found within ${Number(radiusSelect.value)/1000} km`;
  placesLayer.clearLayers();
  places.forEach(p=>{
    const marker=L.marker([p.lat,p.lon]).bindPopup(`<strong>${escapeHtml(p.name)}</strong><br>${categoryName(p.type)} · ${prettyDistance(p.distance)}`);
    if(activeFilter==='all'||p.type===activeFilter)marker.addTo(placesLayer);
  });
  if(!visible.length){listEl.innerHTML='<div class="empty"><strong>No matching places found</strong><p>Try a wider radius or another category.</p></div>';return;}
  listEl.innerHTML=visible.map(p=>{
    const address=[p.tags['addr:street'],p.tags['addr:city']].filter(Boolean).join(', ');
    const detail=address||categoryName(p.type);
    const directions=`https://www.google.com/maps/dir/?api=1&destination=${p.lat},${p.lon}`;
    return `<article class="place-card"><div class="place-icon">${emoji(p.type)}</div><div><h3>${escapeHtml(p.name)}</h3><div class="place-meta">${categoryName(p.type)}${address?` · ${escapeHtml(detail)}`:''}</div></div><div class="place-actions"><span class="distance">${prettyDistance(p.distance)}</span><a class="directions" href="${directions}" target="_blank" rel="noopener">Directions ↗</a></div></article>`;
  }).join('');
}
function escapeHtml(value){return String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
document.querySelectorAll('.filter').forEach(btn=>btn.addEventListener('click',()=>{document.querySelectorAll('.filter').forEach(b=>b.classList.remove('active'));btn.classList.add('active');activeFilter=btn.dataset.filter;if(places.length)renderPlaces();}));
document.getElementById('enableLocation').addEventListener('click',requestLocation);
document.getElementById('refreshBtn').addEventListener('click',()=>userPosition?loadPlaces():requestLocation());
radiusSelect.addEventListener('change',loadPlaces);
initMap();
if('serviceWorker' in navigator && location.protocol.startsWith('http'))navigator.serviceWorker.register('./service-worker.js').catch(()=>{});
// Ask for location as soon as the app opens; the browser controls the permission prompt.
requestLocation();
