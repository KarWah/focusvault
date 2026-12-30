import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Minus, Plus, Maximize2, TriangleAlert } from 'lucide-react';
import { promptDialog } from './Dialogs';

// In-app PDF reader (pdf.js). Works the same in phone browsers (Android Chrome has no built-in
// PDF viewer), the Electron shell and desktop browsers, and the decrypted file never leaves the
// app as a download. pdf.js is a separate chunk, loaded the first time a PDF is opened. The PDF
// is fetched with Range requests, and only pages near the viewport keep a rendered canvas.

let pdfjsPromise = null;
function loadPdfjs() {
  if (!pdfjsPromise) {
    pdfjsPromise = import(/* webpackChunkName: "pdfjs" */ 'pdfjs-dist/build/pdf.min.mjs').then((lib) => {
      lib.GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).toString();
      return lib;
    }).catch((err) => {
      pdfjsPromise = null; // allow a retry after e.g. a network blip
      throw err;
    });
  }
  return pdfjsPromise;
}

const ZOOMS = [0.5, 0.75, 1, 1.25, 1.5, 2, 3];
const MAX_FIT_WIDTH = 920; // "fit width" never makes pages wider than this
const GAP = 12;

export default function PdfViewer({ src, name, onSessionExpired }) {
  const scrollRef = useRef(null);
  const [doc, setDoc] = useState(null);
  const [base, setBase] = useState(null); // first page size at scale 1: { w, h }
  const [width, setWidth] = useState(0); // container width
  const [zoom, setZoom] = useState(1); // relative to "fit width"
  const [page, setPage] = useState(1);
  const [error, setError] = useState('');
  const expiredRef = useRef(onSessionExpired);
  expiredRef.current = onSessionExpired;

  // ---- load the document ----
  useEffect(() => {
    let cancelled = false;
    let task = null;
    setDoc(null); setBase(null); setError(''); setPage(1); setZoom(1);
    loadPdfjs().then((pdfjs) => {
      if (cancelled) return;
      task = pdfjs.getDocument({
        url: src,
        withCredentials: true,
        disableAutoFetch: true, // only fetch the byte ranges needed for visible pages
        rangeChunkSize: 256 * 1024,
        isEvalSupported: false,
      });
      task.onPassword = (update, reason) => {
        promptDialog({
          title: 'Password-protected PDF',
          message: reason === pdfjs.PasswordResponses.INCORRECT_PASSWORD ? 'That password is wrong. Try again.' : `“${name}” needs a password to open.`,
          label: 'PDF password',
          confirmLabel: 'Open',
        }).then((pw) => {
          if (pw == null) { task.destroy(); if (!cancelled) setError('This PDF is password protected.'); }
          else update(pw);
        });
      };
      return task.promise.then(async (pdf) => {
        const first = await pdf.getPage(1);
        const vp = first.getViewport({ scale: 1 });
        if (cancelled) return;
        setBase({ w: vp.width, h: vp.height });
        setDoc(pdf);
      });
    }).catch((err) => {
      if (cancelled || err?.name === 'AbortException') return;
      if (/401/.test(String(err?.status || err?.message))) { expiredRef.current?.(); return; }
      if (err?.name === 'PasswordException') return;
      setError(err?.name === 'InvalidPDFException' ? 'This file is not a valid PDF.' : 'Could not open this PDF.');
    });
    return () => {
      cancelled = true;
      if (task) task.destroy();
    };
  }, [src, name]);

  useEffect(() => () => { if (doc) doc.destroy(); }, [doc]);

  // ---- container width (fit-to-width) ----
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return undefined;
    const ro = new ResizeObserver(([entry]) => setWidth(Math.floor(entry.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const fitScale = base && width ? Math.min(width - 16, MAX_FIT_WIDTH) / base.w : 1;
  const scale = fitScale * zoom;

  // ---- current page indicator ----
  const onScroll = useCallback(() => {
    const el = scrollRef.current;
    if (!el || !base) return;
    const pageH = base.h * scale + GAP;
    setPage(Math.min(doc?.numPages || 1, Math.max(1, Math.floor((el.scrollTop + el.clientHeight / 3) / pageH) + 1)));
  }, [base, scale, doc]);

  const changeZoom = (dir) => {
    const el = scrollRef.current;
    const ratio = el && el.scrollHeight ? el.scrollTop / el.scrollHeight : 0;
    setZoom((z) => {
      const i = ZOOMS.findIndex((v) => v >= z - 0.001);
      const next = dir === 0 ? 1 : ZOOMS[Math.max(0, Math.min(ZOOMS.length - 1, (i < 0 ? 2 : i) + dir))];
      requestAnimationFrame(() => { if (el) el.scrollTop = ratio * el.scrollHeight; });
      return next;
    });
  };

  if (error) {
    return (
      <div className="vv-status">
        <TriangleAlert className="vv-big-icon" strokeWidth={1.3} />
        <p>{error}</p>
      </div>
    );
  }

  return (
    <div className="vv-pdf-wrap">
      <div className="vv-pdf-scroll" ref={scrollRef} onScroll={onScroll}>
        {!doc || !base ? (
          <div className="vv-status"><span className="vv-spinner" /></div>
        ) : (
          Array.from({ length: doc.numPages }, (_, i) => (
            <PdfPage key={i} doc={doc} number={i + 1} scale={scale} base={base} root={scrollRef} />
          ))
        )}
      </div>
      {doc && (
        <div className="vv-pdf-bar" onClick={(e) => e.stopPropagation()}>
          <span className="vv-pdf-page">{page} / {doc.numPages}</span>
          <button type="button" onClick={() => changeZoom(-1)} disabled={zoom <= ZOOMS[0]} aria-label="Zoom out"><Minus /></button>
          <button type="button" onClick={() => changeZoom(0)} aria-label="Fit width" title="Fit width"><Maximize2 /></button>
          <button type="button" onClick={() => changeZoom(1)} disabled={zoom >= ZOOMS[ZOOMS.length - 1]} aria-label="Zoom in"><Plus /></button>
        </div>
      )}
    </div>
  );
}

// One page: a correctly sized placeholder; renders into a canvas when near the viewport and
// drops the canvas again when it scrolls far away (keeps memory flat for long documents).
function PdfPage({ doc, number, scale, base, root }) {
  const holder = useRef(null);
  const canvasRef = useRef(null);
  const [near, setNear] = useState(number <= 2);
  const [size, setSize] = useState(null); // this page's own size at scale 1 (pages can differ)

  useEffect(() => {
    const el = holder.current;
    const io = new IntersectionObserver(([e]) => setNear(e.isIntersecting), {
      root: root.current,
      rootMargin: '150% 0px',
    });
    io.observe(el);
    return () => io.disconnect();
  }, [root]);

  useEffect(() => {
    if (!near) {
      const c = canvasRef.current;
      if (c) { c.width = 0; c.height = 0; } // release the bitmap
      return undefined;
    }
    let cancelled = false;
    let renderTask = null;
    doc.getPage(number).then((pg) => {
      if (cancelled) return;
      const vp1 = pg.getViewport({ scale: 1 });
      setSize({ w: vp1.width, h: vp1.height });
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const vp = pg.getViewport({ scale: scale * dpr });
      const c = canvasRef.current;
      if (!c) return;
      c.width = Math.floor(vp.width);
      c.height = Math.floor(vp.height);
      renderTask = pg.render({ canvas: c, canvasContext: c.getContext('2d'), viewport: vp });
      renderTask.promise.catch(() => { /* cancelled or failed page: leave it blank */ });
    });
    return () => {
      cancelled = true;
      if (renderTask) renderTask.cancel();
    };
  }, [near, doc, number, scale]);

  const w = (size || base).w * scale;
  const h = (size || base).h * scale;
  return (
    <div className="vv-pdf-page-box" ref={holder} style={{ width: w, height: h }} aria-label={`Page ${number}`}>
      <canvas ref={canvasRef} style={{ width: w, height: h }} />
    </div>
  );
}
