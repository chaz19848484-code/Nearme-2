# NearMe — first working version

A small installable web app for Android and iPhone. On opening, it asks for location permission, then shows nearby pubs/bars, fast food and takeaways on a map and in a distance-sorted list.

## Run it

Geolocation and service workers require HTTPS (or localhost). The simplest free test is:

1. Create a free account at GitHub if you do not have one.
2. Create a new public repository named `nearme`.
3. Upload every file in this folder to the repository root.
4. In the repository, open **Settings → Pages**.
5. Under **Build and deployment**, choose **Deploy from a branch**, select `main` and `/ (root)`, then Save.
6. Wait for GitHub Pages to publish the site. Open the published HTTPS address on your phone.
7. Allow location access. On Android Chrome use **⋮ → Add to Home screen**. On iPhone Safari use **Share → Add to Home Screen**.

You can also test locally using a local web server, for example `python -m http.server 8000`, then open `http://localhost:8000`.

## What is included

- Automatic browser geolocation (permission is controlled by the phone/browser).
- OpenStreetMap map with the user's location and nearby place pins.
- Nearby place list sorted by distance.
- Filters for pubs & bars, fast food, and takeaways.
- 1 km, 2 km and 5 km radius options.
- Directions link opens Google Maps.
- Basic app-shell caching for repeat visits; live map and place lookup need internet.

## Important prototype limits

- This is a first prototype, not yet a published App Store / Google Play native app.
- Place data comes from public OpenStreetMap data through public Overpass endpoints. Some places may be missing, unnamed or have incomplete opening hours. Opening status is not shown because the source data is not consistently complete.
- Public Overpass services can be busy or rate-limited. This prototype makes one small nearby query when opened/refreshed; do not use this public setup for a large public launch without arranging a suitable data service.
- The standard OpenStreetMap tile server is community-funded and has a fair-use policy. It is suitable for light interactive testing, not guaranteed unlimited production traffic. Review https://operations.osmfoundation.org/policies/tiles/ and arrange an appropriate tile provider before a large launch.
- The app does not store or send the user's GPS coordinates to a NearMe-owned server. The browser sends the nearby query directly to the public Overpass service, which receives the requested coordinates.

## Main files

- `index.html` — app structure
- `styles.css` — mobile-first design
- `app.js` — location, nearby search, map markers and filters
- `manifest.webmanifest` — installable app metadata
- `service-worker.js` — app-shell cache
