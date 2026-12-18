import { useState, useEffect, useRef, useMemo } from "react";
import { DEFAULT_HOME, DEFAULT_HOME_ADDRESS } from "../constants";
import { isGenericViennaCoord } from "../utils/companyLocation";
import { escapeHtml } from "../utils/escape";
import { MAP_STYLES, mapTileConfig } from "../utils/mapTiles";
import { TRACK_BY_ID, resolveCompanyTracks } from "../utils/roleTrack";
import 'leaflet/dist/leaflet.css';
import {
  haversine,
  salaryColor,
  buildPopupHtml,
  computeStackingIndex,
  stemHeight,
  clusterSize,
  clusterAvgSalary,
} from "../utils/mapHelpers";
import { CompassIcon, InfoIcon, PinIcon } from "./Icons";
import styles from './MapView.module.css';

const RADIUS_FILTERS = [
  { value: null, label: "All" },
  { value: 2, label: "≤ 2 km" },
  { value: 5, label: "≤ 5 km" },
  { value: 10, label: "≤ 10 km" },
];

export default function MapView({
  companies,
  profile,
  salaryMap,
  matchMap,
  commuteMap,
  onHomeMove,
  onInspectCompany,
}) {
  const containerRef = useRef(null);
  const mapInstanceRef = useRef(null);
  const tileLayerRef = useRef(null);
  const homeMarkerRef = useRef(null);
  const markersRef = useRef([]);
  const markerByIdRef = useRef(new Map());
  const clusterGroupRef = useRef(null);
  const extraLayersRef = useRef([]);
  const prevHomeRef = useRef(null);
  const prevCompanyKeyRef = useRef(null);
  const reverseControllerRef = useRef(null);

  const [ready, setReady] = useState(false);
  const [loadError, setLoadError] = useState(null);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [mapStyle, setMapStyle] = useState("dark");
  const [radiusKm, setRadiusKm] = useState(null);
  const [showRings, setShowRings] = useState(true);
  const [railTab, setRailTab] = useState("mapped");
  const [selectedId, setSelectedId] = useState(null);

  const tileConfig = useMemo(() => mapTileConfig(undefined, mapStyle), [mapStyle]);

  const home = useMemo(() => {
    if (profile?.home?.lat && profile?.home?.lng) {
      return [profile.home.lat, profile.home.lng];
    }
    return DEFAULT_HOME;
  }, [profile]);

  const homeAddress = useMemo(() => {
    if (profile?.home?.address) return profile.home.address;
    return DEFAULT_HOME_ADDRESS;
  }, [profile]);

  const { mappable, unmappedList, remoteList } = useMemo(() => {
    const mapped = [];
    const unmapped = [];
    const remote = [];
    for (const c of companies) {
      if (c.lat != null && c.lng != null && !isGenericViennaCoord(c.lat, c.lng)) {
        const km = commuteMap?.[c.id]?.distanceKm ?? haversine(home[0], home[1], c.lat, c.lng);
        if (radiusKm == null || km <= radiusKm) {
          mapped.push({ ...c, _distanceKm: km });
        }
      } else if (c.remoteOnly) {
        remote.push(c);
      } else {
        unmapped.push(c);
      }
    }
    mapped.sort((a, b) => a._distanceKm - b._distanceKm);
    return { mappable: mapped, unmappedList: unmapped, remoteList: remote };
  }, [companies, home, radiusKm, commuteMap]);

  const otherList = useMemo(() => [...remoteList, ...unmappedList], [remoteList, unmappedList]);

  useEffect(() => {
    let cancelled = false;
    setLoadError(null);
    if (window.L && window.L.markerClusterGroup) { setReady(true); return; }

    const loadLeaflet = window.L
      ? Promise.resolve(window.L)
      : import("leaflet").then(mod => { window.L = mod.default || mod; return window.L; });

    loadLeaflet.then(() =>
      import("leaflet.markercluster/dist/leaflet.markercluster.js")
    ).then(() => {
      if (!cancelled) setReady(true);
    }).catch(error => {
      if (!cancelled) setLoadError(error.message || "Map assets failed to load");
    });
    return () => { cancelled = true; };
  }, [loadAttempt]);

  useEffect(() => {
    if (!ready) return;
    if (document.getElementById("lf-dark")) return;
    const s = document.createElement("style"); s.id = "lf-dark";
    s.textContent = `
      .leaflet-container{background:#0e0f13!important;font-family:DM Sans,sans-serif!important}
      .dark-popup .leaflet-popup-content-wrapper{background:#111114!important;color:#f4f4f5!important;border-radius:10px!important;border:1px solid #26262e!important;box-shadow:0 12px 32px rgba(0,0,0,.65)!important;padding:0!important}
      .dark-popup .leaflet-popup-content{margin:12px!important;line-height:1.45!important}
      .dark-popup .leaflet-popup-tip{background:#111114!important;border:1px solid #26262e!important;border-top:none!important;border-left:none!important}
      .dark-popup .leaflet-popup-close-button{color:#a1a1aa!important;font-size:18px!important;padding:6px 8px!important}
      .dark-popup .leaflet-popup-close-button:hover{color:#fafafa!important}
      .leaflet-control-zoom a{background:#141418!important;color:#d4d4d8!important;border-color:#26262e!important}
      .leaflet-control-zoom a:hover{background:#222228!important;color:#fafafa!important}
      .leaflet-control-attribution{background:rgba(9,9,11,.85)!important;color:#a1a1aa!important}
      .leaflet-control-attribution a{color:#a5b4fc!important}
      .leaflet-cluster-anim .leaflet-marker-icon,.leaflet-cluster-anim .leaflet-marker-shadow{transition:transform .26s ease-out,opacity .26s ease-in}
      .leaflet-cluster-spider-leg{transition:stroke-dashoffset .26s ease-out,stroke-opacity .26s ease-in}
      .leaflet-cluster-spider-leg .leaflet-cluster-spider-leg-line{stroke:#818cf8;stroke-opacity:.5}
    `;
    document.head.appendChild(s);
  }, [ready]);

  // Swap basemap tiles cleanly when mapStyle changes
  useEffect(() => {
    if (!ready || !mapInstanceRef.current || !window.L) return;
    const map = mapInstanceRef.current;
    if (tileLayerRef.current) {
      map.removeLayer(tileLayerRef.current);
      tileLayerRef.current = null;
    }
    tileLayerRef.current = window.L.tileLayer(tileConfig.url, tileConfig.options).addTo(map);
  }, [ready, tileConfig]);

  useEffect(() => {
    if (!ready || !containerRef.current || !window.L) return;
    const L = window.L;

    if (!mapInstanceRef.current) {
      mapInstanceRef.current = L.map(containerRef.current, {
        center: home, zoom: 13,
        zoomControl: true, attributionControl: true,
      });
      tileLayerRef.current = L.tileLayer(tileConfig.url, tileConfig.options).addTo(mapInstanceRef.current);
      prevHomeRef.current = home;
    }

    const map = mapInstanceRef.current;

    const prev = prevHomeRef.current;
    if (prev && (prev[0] !== home[0] || prev[1] !== home[1])) {
      map.setView(home, 13);
    }
    prevHomeRef.current = home;

    if (homeMarkerRef.current) { map.removeLayer(homeMarkerRef.current); homeMarkerRef.current = null; }
    markersRef.current.forEach(m => {
      if (m._homeLine) { map.removeLayer(m._homeLine); m._homeLine = null; }
    });
    markersRef.current = [];
    markerByIdRef.current = new Map();
    if (clusterGroupRef.current) { map.removeLayer(clusterGroupRef.current); clusterGroupRef.current = null; }
    extraLayersRef.current.forEach(l => map.removeLayer(l));
    extraLayersRef.current = [];

    if (showRings) {
      const circles = [
        { r: 2000, label: "2 km · ~10m bike", color: "#10b981", dash: "5 5" },
        { r: 5000, label: "5 km · ~20m transit", color: "#f59e0b", dash: "8 6" },
        { r: 10000, label: "10 km · ~35m transit", color: "#ef4444", dash: "12 8" },
      ];
      circles.forEach(({ r, label, color, dash }) => {
        const circle = L.circle(home, { radius: r, color, fillColor: color, fillOpacity: 0.03, weight: 1.3, dashArray: dash, interactive: false }).addTo(map);
        extraLayersRef.current.push(circle);
        const angle = -0.35;
        const labelLat = home[0] + (r / 111320) * Math.cos(angle);
        const labelLng = home[1] + (r / (111320 * Math.cos(home[0] * Math.PI / 180))) * Math.sin(angle);
        const lbl = L.marker([labelLat, labelLng], {
          icon: L.divIcon({
            className: "",
            html: `<div style="color:${color};font-size:10px;font-weight:600;font-family:DM Mono,monospace;white-space:nowrap;background:rgba(9,9,11,0.82);padding:2px 6px;border-radius:4px;border:1px solid ${color}40">${label}</div>`,
            iconSize: [0, 0],
          }),
          interactive: false,
          zIndexOffset: -500,
        }).addTo(map);
        extraLayersRef.current.push(lbl);
      });
    }

    const homeIcon = L.divIcon({
      className: "",
      html: `<div style="display:flex;flex-direction:column;align-items:center;cursor:grab">
        <div style="background:#ef4444;color:#fff;font-size:12px;font-weight:700;padding:4px 10px;border-radius:7px;white-space:nowrap;font-family:DM Sans,sans-serif;box-shadow:0 4px 14px rgba(0,0,0,.55);border:1.5px solid #fca5a5">🏠 Home</div>
        <div style="width:0;height:0;border-left:5px solid transparent;border-right:5px solid transparent;border-top:5px solid #ef4444;margin-top:-1px"></div>
        <div style="width:8px;height:8px;border-radius:50%;background:#ef4444;margin-top:2px;border:2px solid #09090b"></div>
      </div>`,
      iconSize: [0, 0], iconAnchor: [0, 38],
    });
    const homeMarker = L.marker(home, { icon: homeIcon, zIndexOffset: 1000, draggable: true })
      .addTo(map)
      .bindPopup(`<div style="font-family:DM Sans,sans-serif;padding:4px"><div style="font-size:14px;font-weight:700;color:#fafafa">Home Base</div><div style="font-size:12px;color:#d4d4d8;margin-top:4px">${escapeHtml(homeAddress)}</div><div style="font-size:11px;color:#a1a1aa;margin-top:4px">Drag pin to recalculate commute distances</div></div>`, { className: "dark-popup", closeButton: true });
    homeMarkerRef.current = homeMarker;

    homeMarker.on("dragend", async () => {
      reverseControllerRef.current?.abort();
      reverseControllerRef.current = new AbortController();
      const pos = homeMarker.getLatLng();
      const lat = Math.round(pos.lat * 10000) / 10000;
      const lng = Math.round(pos.lng * 10000) / 10000;
      let address = `${lat}, ${lng}`;
      try {
        const url = `https://nominatim.openstreetmap.org/reverse?lat=${lat}&lon=${lng}&format=json&zoom=18&addressdetails=1`;
        const signal = typeof AbortSignal.any === "function"
          ? AbortSignal.any([reverseControllerRef.current.signal, AbortSignal.timeout(8000)])
          : reverseControllerRef.current.signal;
        const res = await fetch(url, { signal });
        if (res.ok) {
          const data = await res.json();
          const a = data.address || {};
          const parts = [a.road, a.house_number, a.postcode, a.suburb || a.city_district].filter(Boolean);
          if (parts.length > 0) address = parts.join(", ");
          else if (data.display_name) address = data.display_name.split(",").slice(0, 3).join(",").trim();
        }
      } catch (error) {
        if (error.name === "AbortError") return;
      }
      if (onHomeMove) {
        onHomeMove({ ...profile, home: { ...profile.home, lat, lng, address } });
      }
    });

    const stackIndex = computeStackingIndex(mappable);

    const clusterGroup = L.markerClusterGroup({
      maxClusterRadius: 48,
      disableClusteringAtZoom: 15,
      spiderfyOnMaxZoom: false,
      showCoverageOnHover: false,
      zoomToBoundsOnClick: true,
      iconCreateFunction: (cluster) => {
        const count = cluster.getChildCount();
        const children = cluster.getAllChildMarkers();
        const avgEstimate = clusterAvgSalary(children.map(m => m._companyEstimate));
        const color = salaryColor(avgEstimate);
        const size = clusterSize(count);

        return L.divIcon({
          className: "",
          html: `<div style="
            width:${size}px;height:${size}px;
            display:flex;align-items:center;justify-content:center;
            background:#111114;color:#fafafa;
            font-size:${count < 5 ? 12 : 13}px;font-weight:700;font-family:DM Mono,monospace;
            border-radius:50%;
            border:2.5px solid ${color};
            box-shadow:0 4px 14px rgba(0,0,0,0.6);
            cursor:pointer;
          ">${count}</div>`,
          iconSize: [size, size],
          iconAnchor: [size / 2, size / 2],
        });
      },
    });

    mappable.forEach(c => {
      const km = c._distanceKm;
      const sal = salaryMap?.[c.id];
      const estimate = sal?.best;
      const color = salaryColor(estimate);
      const salaryLabel = estimate ? `€${estimate}k` : "";
      const eName = escapeHtml(c.name);
      const eId = escapeHtml(c.id);

      const si = stackIndex[c.id] || 0;
      const stemH = stemHeight(si);
      const stemHtml = stemH > 0
        ? `<div style="width:1.5px;height:${stemH}px;background:${color}70"></div>`
        : "";
      const icon = L.divIcon({
        className: "",
        html: `<div style="display:flex;flex-direction:column;align-items:center;cursor:pointer" data-company="${eId}">
          <div style="background:#111114;color:#f4f4f5;font-size:11px;font-weight:600;padding:3px 8px;border-radius:6px;white-space:nowrap;font-family:DM Sans,sans-serif;box-shadow:0 3px 12px rgba(0,0,0,0.6);border:1px solid ${color};display:flex;align-items:center;gap:5px"><span style="width:6px;height:6px;border-radius:50%;background:${color};display:inline-block"></span><span>${eName}</span>${salaryLabel ? `<span style="color:${color};font-family:DM Mono,monospace;font-weight:700">${salaryLabel}</span>` : ""}</div>
          <div style="width:0;height:0;border-left:4px solid transparent;border-right:4px solid transparent;border-top:4px solid ${color};margin-top:-1px"></div>
          ${stemHtml}
          <div style="width:7px;height:7px;border-radius:50%;background:${color};margin-top:2px;border:1.5px solid #09090b"></div>
        </div>`,
        iconSize: [0, 0], iconAnchor: [0, 38 + stemH],
      });

      const popup = buildPopupHtml({ company: c, salary: sal, distance: km, color, estimate });
      const baseZ = Math.round((90 - c.lat) * 100);
      const marker = L.marker([c.lat, c.lng], { icon, zIndexOffset: baseZ })
        .bindPopup(popup, { maxWidth: 320, className: "dark-popup", closeButton: true });

      marker._companyEstimate = estimate;

      marker.on("mouseover", () => {
        marker.setZIndexOffset(10000);
        if (marker._homeLine) return;
        marker._homeLine = L.polyline([home, [c.lat, c.lng]], { color, weight: 1.8, dashArray: "5 4", opacity: 0.75 }).addTo(map);
      });
      marker.on("mouseout", () => {
        if (!marker.isPopupOpen()) marker.setZIndexOffset(baseZ);
        if (marker._homeLine && !marker.isPopupOpen()) { map.removeLayer(marker._homeLine); marker._homeLine = null; }
      });
      marker.on("popupopen", () => setSelectedId(c.id));
      marker.on("popupclose", () => {
        marker.setZIndexOffset(baseZ);
        if (marker._homeLine) { map.removeLayer(marker._homeLine); marker._homeLine = null; }
      });

      clusterGroup.addLayer(marker);
      markersRef.current.push(marker);
      markerByIdRef.current.set(c.id, marker);
    });

    map.addLayer(clusterGroup);
    clusterGroupRef.current = clusterGroup;

    const companyKey = mappable.map(c => c.id).sort().join("|") + `|r=${radiusKm ?? "all"}`;
    if (mappable.length > 0 && companyKey !== prevCompanyKeyRef.current) {
      const points = mappable.map(c => [c.lat, c.lng]);
      points.push(home);
      const bounds = L.latLngBounds(points);
      if (bounds.isValid()) {
        map.fitBounds(bounds, { padding: [40, 40], maxZoom: 14 });
      }
      prevCompanyKeyRef.current = companyKey;
    }
  }, [ready, mappable, home, homeAddress, salaryMap, onHomeMove, profile, showRings, radiusKm, tileConfig]);

  useEffect(() => () => {
    reverseControllerRef.current?.abort();
    if (mapInstanceRef.current) { mapInstanceRef.current.remove(); mapInstanceRef.current = null; }
  }, []);

  const handleFocusCompany = (company) => {
    setSelectedId(company.id);
    const map = mapInstanceRef.current;
    const marker = markerByIdRef.current.get(company.id);
    const group = clusterGroupRef.current;
    if (!map || !marker) return;
    if (group && typeof group.zoomToShowLayer === "function") {
      group.zoomToShowLayer(marker, () => {
        marker.openPopup();
      });
    } else {
      map.setView([company.lat, company.lng], 15);
      marker.openPopup();
    }
  };

  const handleCenterHome = () => {
    mapInstanceRef.current?.setView(home, 13);
    homeMarkerRef.current?.openPopup();
  };

  const handleFitAll = () => {
    const map = mapInstanceRef.current;
    if (!map || !window.L || mappable.length === 0) return;
    const bounds = window.L.latLngBounds([...mappable.map(c => [c.lat, c.lng]), home]);
    if (bounds.isValid()) map.fitBounds(bounds, { padding: [40, 40], maxZoom: 14 });
  };

  const legendItems = [
    { label: "€70k+", color: "#10b981" },
    { label: "€60–69k", color: "#f59e0b" },
    { label: "€55–59k", color: "#fb923c" },
    { label: "< €55k", color: "#ef4444" },
  ];

  return (
    <div className={styles.container} data-testid="map-container">
      {/* Single consolidated command bar: legend + basemap + commute controls */}
      <div className={styles.topBar}>
        <div className={styles.legend}>
          {legendItems.map(s => (
            <div key={s.label} className={styles.legendItem}>
              <span className={styles.legendDot} style={{ background: s.color }} />
              <span className={styles.legendLabel}>{s.label}</span>
            </div>
          ))}
        </div>

        <div className={styles.controlsRight}>
          <div className={styles.segGroup} role="group" aria-label="Basemap style">
            {MAP_STYLES.map(st => (
              <button
                key={st.id}
                type="button"
                onClick={() => setMapStyle(st.id)}
                aria-pressed={mapStyle === st.id}
                className={`${styles.segBtn} ${mapStyle === st.id ? styles.segBtnActive : ""}`}
              >
                {st.label}
              </button>
            ))}
          </div>

          <div className={styles.segGroup} role="group" aria-label="Commute radius filter">
            {RADIUS_FILTERS.map(opt => (
              <button
                key={String(opt.value)}
                type="button"
                onClick={() => setRadiusKm(opt.value)}
                aria-pressed={radiusKm === opt.value}
                className={`${styles.segBtn} ${radiusKm === opt.value ? styles.segBtnActive : ""}`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setShowRings(v => !v)}
            aria-pressed={showRings}
            className={`${styles.toolBtn} ${showRings ? styles.toolBtnActive : ""}`}
          >
            Rings
          </button>
          <button type="button" onClick={handleCenterHome} className={styles.toolBtn} title="Center on home base">
            <CompassIcon size={12} />
            <span>Home</span>
          </button>
          <button type="button" onClick={handleFitAll} className={styles.toolBtn} title="Fit all visible markers">
            Fit
          </button>
        </div>
      </div>

      <div className={styles.splitLayout}>
        <aside className={styles.rail} aria-label="Map company list">
          <div className={styles.railTabs}>
            <button
              type="button"
              onClick={() => setRailTab("mapped")}
              aria-pressed={railTab === "mapped"}
              className={`${styles.railTab} ${railTab === "mapped" ? styles.railTabActive : ""}`}
            >
              On map ({mappable.length})
            </button>
            <button
              type="button"
              onClick={() => setRailTab("other")}
              aria-pressed={railTab === "other"}
              className={`${styles.railTab} ${railTab === "other" ? styles.railTabActive : ""}`}
            >
              Remote / other ({otherList.length})
            </button>
          </div>

          <div className={styles.railList}>
            {railTab === "mapped" ? (
              mappable.length === 0 ? (
                <div className={styles.railEmpty}>
                  No offices within this commute radius.
                </div>
              ) : (
                mappable.map(c => {
                  const sal = salaryMap?.[c.id];
                  const match = matchMap?.[c.id];
                  const commute = commuteMap?.[c.id];
                  const color = salaryColor(sal?.best);
                  const trackInfo = TRACK_BY_ID[c.primaryTrack || resolveCompanyTracks(c.openRoles).primary] || TRACK_BY_ID.sdet;
                  return (
                    <div
                      key={c.id}
                      className={`${styles.railItem} ${selectedId === c.id ? styles.railItemSelected : ""}`}
                    >
                      <button
                        type="button"
                        onClick={() => handleFocusCompany(c)}
                        className={styles.railMainBtn}
                      >
                        <div className={styles.railRowTop}>
                          <span className={styles.railDot} style={{ background: trackInfo.color }} title={trackInfo.label} />
                          <span className={styles.railName}>{c.name}</span>
                          {match?.companyValue?.tier && (
                            <span className={styles.railTier} data-tier={match.companyValue.tier}>
                              {match.companyValue.tier === "Avoid" ? "×" : match.companyValue.tier}
                            </span>
                          )}
                          {match && <span className={styles.railFit}>{match.score}</span>}
                        </div>
                        <div className={styles.railRowSub}>
                          <span className={styles.railDist}>
                            <PinIcon size={11} />
                            {commute?.shortLabel || `${c._distanceKm.toFixed(1)} km`}
                          </span>
                          {sal?.bestRange && (
                            <span className={styles.railSal} style={{ color }}>
                              €{sal.bestRange.min}–{sal.bestRange.max}k
                            </span>
                          )}
                        </div>
                      </button>
                      {onInspectCompany && (
                        <button
                          type="button"
                          onClick={() => onInspectCompany(c, "salary")}
                          className={styles.railInspectBtn}
                          aria-label={`Inspect ${c.name} salary and reviews`}
                          title="Inspect details"
                        >
                          <InfoIcon size={13} />
                        </button>
                      )}
                    </div>
                  );
                })
              )
            ) : otherList.length === 0 ? (
              <div className={styles.railEmpty}>
                All matching companies have resolved office coordinates.
              </div>
            ) : (
              otherList.map(c => {
                const sal = salaryMap?.[c.id];
                return (
                  <div key={c.id} className={styles.railItem}>
                    <div className={styles.railStatic}>
                      <div className={styles.railRowTop}>
                        <span className={styles.railName}>{c.name}</span>
                        <span className={styles.railTag}>{c.remoteOnly ? "Remote" : "Unmapped"}</span>
                      </div>
                      <div className={styles.railRowSub}>
                        <span className={styles.railDist}>{c.openRoles?.length || 0} open roles</span>
                        {sal?.bestRange && (
                          <span className={styles.railSal}>€{sal.bestRange.min}–{sal.bestRange.max}k</span>
                        )}
                      </div>
                    </div>
                    {onInspectCompany && (
                      <button
                        type="button"
                        onClick={() => onInspectCompany(c, "salary")}
                        className={styles.railInspectBtn}
                        aria-label={`Inspect ${c.name}`}
                      >
                        <InfoIcon size={13} />
                      </button>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </aside>

        <div className={styles.mapWrapper} data-tile-filter={tileConfig.tileFilter}>
          {loadError ? (
            <div className={styles.loading} role="alert">
              <span>Map unavailable: {loadError}</span>
              <button type="button" onClick={() => setLoadAttempt(value => value + 1)} className={styles.retryButton}>Retry map</button>
            </div>
          ) : !ready ? (
            <div className={styles.loading}>Loading Vienna map…</div>
          ) : (
            <div ref={containerRef} className={styles.mapContainer} />
          )}
        </div>
      </div>
    </div>
  );
}
