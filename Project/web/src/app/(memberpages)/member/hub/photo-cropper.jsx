"use client";
// Crop step of the profile photo studio (Dec 2026). The member drags the photo inside a round guide, zooms with the
// slider, the buttons, the mouse wheel, a pinch or the keyboard, then "Crop & use" makes a small square WebP
// (photo.js: at most 150 KB, the API allows 200 KB) and hands it back to the studio.
import React from "react";
import { createPortal } from "react-dom";
import Icon from "./icons.jsx";
import { t } from "./strings";
import { clampOffset, cropRect, shrinkToLimit, zoomTo, ZOOM_MAX, ZOOM_MIN, PHOTO_TARGET_BYTES } from "./photo";

function toBlob(canvas, type, q) {
  return new Promise((r) => canvas.toBlob((b) => r(b), type, q));
}

// Draws the crop at `size` px and encodes it; WebP where the browser can make it, else JPEG.
async function encodeCrop(img, rect, size, q, fmt) {
  const c = document.createElement("canvas");
  c.width = size;
  c.height = size;
  const g = c.getContext("2d");
  g.fillStyle = "#ffffff"; // a transparent PNG becomes white, not black, in JPEG
  g.fillRect(0, 0, size, size);
  g.imageSmoothingEnabled = true;
  g.imageSmoothingQuality = "high";
  g.drawImage(img, rect.sx, rect.sy, rect.side, rect.side, 0, 0, size, size);
  if (fmt.type === "image/webp") {
    const b = await toBlob(c, "image/webp", q);
    if (b && b.type === "image/webp") return b;
    fmt.type = "image/jpeg"; // the browser gave PNG back: it cannot make WebP
  }
  return toBlob(c, "image/jpeg", q);
}

export default function PhotoCropper({ src, onCancel, onDone, onError }) {
  const host = React.useRef(null);
  const stage = React.useRef(null);
  const imgEl = React.useRef(null);
  const pointers = React.useRef(new Map());
  const pinch = React.useRef(null);
  const [target, setTarget] = React.useState(null);
  const [nat, setNat] = React.useState(null); // { w, h }
  const [view, setView] = React.useState(280);
  const [st, setSt] = React.useState({ zoom: 1, x: 0, y: 0 });
  const [busy, setBusy] = React.useState(false);

  // render inside the member hub (its colours) but outside any animated card
  React.useEffect(() => { setTarget(host.current?.closest(".hub") || document.body); }, []);
  React.useEffect(() => {
    const el = stage.current;
    if (!el) return undefined;
    const measure = () => setView(Math.round(el.clientWidth) || 280);
    measure();
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(measure) : null;
    ro?.observe(el);
    return () => ro?.disconnect();
  }, [target]);
  React.useEffect(() => {
    const k = (e) => e.key === "Escape" && !busy && onCancel();
    document.addEventListener("keydown", k);
    return () => document.removeEventListener("keydown", k);
  }, [busy, onCancel]);
  // keep the photo covering the circle when the view size changes
  React.useEffect(() => { if (nat) setSt((s) => ({ ...s, ...clampOffset({ ...nat, view, ...s }) })); }, [view, nat]);

  const geo = nat ? { ...nat, view, ...st } : null;
  const move = (dx, dy) => setSt((s) => (nat ? { ...s, ...clampOffset({ ...nat, view, zoom: s.zoom, x: s.x + dx, y: s.y + dy }) } : s));
  const zoom = (z) => setSt((s) => (nat ? zoomTo({ ...nat, view, ...s }, z) : s));

  function down(e) {
    if (busy) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      pinch.current = { d: Math.hypot(a.x - b.x, a.y - b.y), zoom: st.zoom };
    }
  }
  function drag(e) {
    const prev = pointers.current.get(e.pointerId);
    if (!prev) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 2 && pinch.current) {
      const [a, b] = [...pointers.current.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (pinch.current.d > 0) zoom(pinch.current.zoom * (d / pinch.current.d));
      return;
    }
    move(e.clientX - prev.x, e.clientY - prev.y);
  }
  function up(e) {
    pointers.current.delete(e.pointerId);
    if (pointers.current.size < 2) pinch.current = null;
  }
  function key(e) {
    const step = e.shiftKey ? 24 : 8;
    const map = { ArrowLeft: [step, 0], ArrowRight: [-step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] };
    if (map[e.key]) { e.preventDefault(); move(...map[e.key]); }
    else if (e.key === "+" || e.key === "=") { e.preventDefault(); zoom(st.zoom + 0.1); }
    else if (e.key === "-" || e.key === "_") { e.preventDefault(); zoom(st.zoom - 0.1); }
  }

  async function done() {
    if (!geo || busy) return;
    setBusy(true);
    try {
      const rect = cropRect(geo);
      const fmt = { type: "image/webp" };
      const blob = await shrinkToLimit((size, q) => encodeCrop(imgEl.current, rect, Math.min(size, Math.max(64, Math.round(rect.side))), q, fmt), { limit: PHOTO_TARGET_BYTES });
      if (!blob) throw new Error("too-big");
      onDone(blob);
    } catch (e) {
      setBusy(false);
      onError?.(t("av.cropFail"));
    }
  }

  const s = geo ? view / Math.min(nat.w, nat.h) * st.zoom : 1;
  const box = (
    <div className="hh-modal avc" role="dialog" aria-modal="true" aria-labelledby="avc-title" onClick={(e) => e.target === e.currentTarget && !busy && onCancel()}>
      <div className="avc-box">
        <div className="hh-modal-head">
          <b id="avc-title">{t("av.cropTitle")}</b>
          <button type="button" className="hh-icon" onClick={onCancel} disabled={busy} aria-label={t("c.cancel")}><span aria-hidden="true" className="avc-x">×</span></button>
        </div>
        <div className="avc-body">
          <div
            ref={stage}
            className={`avc-stage${nat ? "" : " is-loading"}`}
            tabIndex={0}
            role="application"
            aria-label={t("av.cropHint")}
            onPointerDown={down}
            onPointerMove={drag}
            onPointerUp={up}
            onPointerCancel={up}
            onWheel={(e) => zoom(st.zoom * (e.deltaY < 0 ? 1.08 : 1 / 1.08))}
            onKeyDown={key}
          >
            <img
              ref={imgEl}
              src={src}
              alt=""
              draggable={false}
              onLoad={(e) => { const i = e.currentTarget; setNat({ w: i.naturalWidth, h: i.naturalHeight }); }}
              onError={() => onError?.(t("av.cantRead"))}
              style={nat ? { width: nat.w * s, height: nat.h * s, left: `calc(50% + ${st.x - (nat.w * s) / 2}px)`, top: `calc(50% + ${st.y - (nat.h * s) / 2}px)` } : { opacity: 0 }}
            />
            <span className="avc-guide" aria-hidden="true" />
            {busy ? <span className="av-spin" aria-hidden="true" /> : null}
          </div>
          <div className="avc-zoom">
            <button type="button" className="avc-zb" onClick={() => zoom(st.zoom - 0.2)} disabled={busy || st.zoom <= ZOOM_MIN} aria-label={t("av.zoomOut")}>−</button>
            <input type="range" min={ZOOM_MIN} max={ZOOM_MAX} step="0.01" value={st.zoom} onChange={(e) => zoom(Number(e.target.value))} disabled={busy || !nat} aria-label={t("av.zoom")} />
            <button type="button" className="avc-zb" onClick={() => zoom(st.zoom + 0.2)} disabled={busy || st.zoom >= ZOOM_MAX} aria-label={t("av.zoomIn")}>+</button>
          </div>
          <p className="avc-hint">{t("av.cropHint")}</p>
        </div>
        <div className="avc-foot">
          <span className="avc-note"><Icon name="shield" size={14} /> {t("av.sizeNote")}</span>
          <div className="avc-btns">
            <button type="button" className="h-btn h-btn-ghost" onClick={onCancel} disabled={busy}>{t("c.cancel")}</button>
            <button type="button" className="h-btn h-btn-primary" onClick={done} disabled={busy || !nat}><Icon name="check" size={16} /> {busy ? t("av.optimising") : t("av.cropUse")}</button>
          </div>
        </div>
      </div>
    </div>
  );
  return <span ref={host} hidden>{target ? createPortal(box, target) : null}</span>;
}
