"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { LatLng, Place, ReverseResult } from "@rydo/shared";
import { api } from "@/lib/api";
import { Button } from "@/components/ui";
import { Icon } from "@/components/icons";
import { loadGoogleMaps, mapsAuthFailed, onMapsAuthFailure } from "./google-loader";

const BENGALURU = { lat: 12.9716, lng: 77.5946 };
const MAP_ID = process.env.NEXT_PUBLIC_GOOGLE_MAP_ID || "DEMO_MAP_ID";

/**
 * Pick a spot by moving the map under a fixed pin (like a ride app), or tap the map to jump there.
 * The address of the pinned spot is looked up when the map stops moving. The person can rename it before confirming.
 */
export function MapPicker({ title, start, onPick, onClose }: { title: string; start?: LatLng | null; onPick: (p: Place) => void; onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<google.maps.Map | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [center, setCenter] = useState<LatLng>(start ?? BENGALURU);
  const [found, setFound] = useState<ReverseResult | null>(null);
  const [looking, setLooking] = useState(false);
  const [name, setName] = useState("");
  const [locError, setLocError] = useState<string>();
  const [locating, setLocating] = useState(false);
  const first = useRef(start ?? BENGALURU);

  // Create the map once.
  useEffect(() => {
    let cancelled = false;
    const off = onMapsAuthFailure(() => setState("error"));
    loadGoogleMaps()
      .then(() => google.maps.importLibrary("maps"))
      .then((lib) => {
        if (cancelled || !box.current) return;
        if (mapsAuthFailed()) return setState("error");
        const m = new (lib as google.maps.MapsLibrary).Map(box.current, {
          center: first.current,
          zoom: start ? 17 : 14,
          mapId: MAP_ID,
          disableDefaultUI: true,
          zoomControl: true,
          clickableIcons: false,
          isFractionalZoomEnabled: false,
          gestureHandling: "greedy",
        });
        m.addListener("idle", () => {
          const c = m.getCenter();
          if (c) setCenter({ lat: c.lat(), lng: c.lng() });
        });
        m.addListener("click", (e: google.maps.MapMouseEvent) => {
          if (e.latLng) m.panTo(e.latLng);
        });
        map.current = m;
        setState("ready");
      })
      .catch(() => {
        if (!cancelled) setState("error");
      });
    return () => {
      cancelled = true;
      off();
    };
  }, [start]);

  // Look up the address once the map has stopped moving at a spot.
  useEffect(() => {
    if (state !== "ready") return;
    let cancelled = false;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setLooking(true);
    const t = setTimeout(() => {
      api<ReverseResult>("GET", `/maps/reverse?lat=${center.lat.toFixed(6)}&lng=${center.lng.toFixed(6)}`)
        .then((r) => { if (!cancelled) { setFound(r); setName(""); } })
        .catch(() => { if (!cancelled) { setFound({ label: "Pinned location", address: `${center.lat.toFixed(5)}, ${center.lng.toFixed(5)}` }); setName(""); } })
        .finally(() => { if (!cancelled) setLooking(false); });
    }, 350);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [center, state]);

  // Escape closes.
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);

  function locate() {
    if (!navigator.geolocation) return setLocError("This browser can't share location.");
    setLocating(true);
    setLocError(undefined);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        map.current?.setZoom(17);
        map.current?.panTo({ lat: pos.coords.latitude, lng: pos.coords.longitude });
      },
      () => {
        setLocating(false);
        setLocError("Location is blocked. Move the map to your spot instead.");
      },
      { enableHighAccuracy: true, timeout: 10_000 },
    );
  }

  const label = name.trim() || found?.label || "Pinned location";

  // Portal: the picker must cover the whole screen even when opened inside an animated card.
  return createPortal(
    <div role="dialog" aria-modal="true" aria-label={title} className="fixed inset-0 z-50 flex flex-col bg-white">
      <div className="flex items-center gap-3 border-b border-line p-3">
        <button type="button" onClick={onClose} aria-label="Close map" className="flex h-11 w-11 items-center justify-center rounded-full bg-surface hover:bg-surface-2"><Icon name="x" size={18} /></button>
        <h2 className="min-w-0 flex-1 truncate text-lg font-extrabold">{title}</h2>
        <button type="button" onClick={locate} disabled={locating} className="flex h-10 items-center gap-1.5 rounded-full border border-line-strong bg-white px-3 text-sm font-extrabold hover:border-ink disabled:opacity-60">
          <Icon name="locate" size={15} /> {locating ? "Finding you…" : "My location"}
        </button>
      </div>

      <div className="relative min-h-0 flex-1">
        <div ref={box} className="absolute inset-0" />
        {state === "ready" && (
          <span aria-hidden="true" className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-full">
            <svg width="40" height="52" viewBox="0 0 40 52" className="drop-shadow-lg">
              <path d="M20 51C20 51 38 32 38 19C38 9 30 1 20 1C10 1 2 9 2 19C2 32 20 51 20 51Z" fill="#0B1426" />
              <circle cx="20" cy="19" r="7" fill="#C8F560" />
            </svg>
          </span>
        )}
        {state === "loading" && <div className="absolute inset-0 flex items-center justify-center bg-surface text-muted">Loading the map…</div>}
        {state === "error" && <div className="absolute inset-0 flex items-center justify-center bg-surface p-6 text-center text-muted">The map could not load. Close this and search the address instead.</div>}
      </div>

      <div className="flex flex-col gap-3 border-t border-line bg-white p-4">
        {locError && <p className="text-xs font-semibold text-danger">{locError}</p>}
        <div className="flex items-start gap-3">
          <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-surface-2"><Icon name="locate" size={17} /></span>
          <span className="min-w-0 flex-1">
            <span className="block truncate font-extrabold">{looking ? "Finding the address…" : found?.label ?? "Move the map to your spot"}</span>
            <span className="block truncate text-sm text-muted">{looking ? " " : found?.address ?? "The pin marks the spot."}</span>
          </span>
        </div>
        <label className="flex flex-col gap-1 text-sm font-bold" htmlFor="pin-name">
          Name this spot (optional)
          <input id="pin-name" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} placeholder="For example Gate 2, near the bus stop" className="h-11 rounded-2xl border-[1.5px] border-line-strong bg-white px-3 text-sm font-semibold outline-none focus:border-ink" />
        </label>
        <Button className="h-12" disabled={state !== "ready" || looking} onClick={() => onPick({ label, lat: Number(center.lat.toFixed(6)), lng: Number(center.lng.toFixed(6)) })}>Use this location</Button>
      </div>
    </div>,
    document.body,
  );
}
