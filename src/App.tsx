import { useEffect, useRef, useState } from "react";
import { DEFAULTS, Engine, VIEWS, type Settings } from "./scene/engine";
import PlanMap from "./components/PlanMap";

const LOOKS = ["Orientalist", "Natural", "Bleached noon", "Albumen 1852"];
const QUALITY = ["Fast", "Balanced", "Ultra"];

const fmtHour = (h: number) => {
  const m = Math.round(h * 60);
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
};

function Slider(p: { label: string; value: number; min: number; max: number; step: number; show: string; onChange: (v: number) => void }) {
  return (
    <label className="block">
      <span className="mb-1 flex justify-between text-[11px] text-amber-100/70">
        <span>{p.label}</span>
        <span className="tabular-nums text-amber-200">{p.show}</span>
      </span>
      <input type="range" className="w-full accent-amber-500" min={p.min} max={p.max} step={p.step} value={p.value} onChange={(e) => p.onChange(Number(e.target.value))} />
    </label>
  );
}

function Toggle(p: { label: string; on: boolean; onClick: () => void }) {
  return (
    <button
      onClick={p.onClick}
      aria-pressed={p.on}
      className={`rounded-md border px-2 py-1.5 text-[11px] transition ${p.on ? "border-amber-400/70 bg-amber-500/25 text-amber-50" : "border-white/10 bg-white/5 text-white/50 hover:text-white"}`}
    >
      {p.label}
    </button>
  );
}

export default function App() {
  const host = useRef<HTMLDivElement>(null);
  const engine = useRef<Engine | null>(null);
  const marker = useRef<SVGGElement>(null);
  const fpsRef = useRef<HTMLSpanElement>(null);
  const [load, setLoad] = useState({ p: 0, label: "Preparing", done: false, error: "" });
  const [s, setS] = useState<Settings>(DEFAULTS);
  const [view, setView] = useState(0);
  const [tour, setTour] = useState(false);
  const [panel, setPanel] = useState(false);
  const [bigMap, setBigMap] = useState(false);
  const [hud, setHud] = useState(true);

  useEffect(() => {
    let e: Engine;
    try {
      e = new Engine(host.current!);
    } catch {
      setLoad((l) => ({ ...l, error: "WebGL 2 is required to display this scene." }));
      return;
    }
    engine.current = e;
    e.onUserMove = () => setTour(false);
    let last = 0;
    e.onFrame = (en) => {
      const now = performance.now();
      if (now - last < 100) return;
      last = now;
      const { x, z } = en.camera.position;
      const dx = en.controls.target.x - x, dz = en.controls.target.z - z;
      const cx = Math.max(-500, Math.min(500, x)), cz = Math.max(-600, Math.min(480, z));
      marker.current?.setAttribute("transform", `translate(${cx} ${cz}) rotate(${(Math.atan2(dx, -dz) * 180) / Math.PI})`);
      if (fpsRef.current) fpsRef.current.textContent = `${en.stats.fps} fps`;
      if (en.tour) setView(en.tourView);
      else setTour(false);
    };
    e.build((p, label) => setLoad({ p, label, done: false, error: "" }))
      .then(() => setLoad({ p: 1, label: "", done: true, error: "" }))
      .catch((err: Error) => {
        if (err.message !== "disposed") {
          console.error(err);
          setLoad((l) => ({ ...l, error: err.message }));
        }
      });
    return () => e.dispose();
  }, []);

  useEffect(() => {
    engine.current?.apply(s);
  }, [s]);

  useEffect(() => {
    const key = (ev: KeyboardEvent) => {
      if (ev.key.toLowerCase() === "h") setHud((v) => !v);
      if (ev.key === "Escape") setBigMap(false);
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);

  const set = (patch: Partial<Settings>) => setS((v) => ({ ...v, ...patch }));
  const go = (i: number) => {
    setView(i);
    setTour(false);
    engine.current?.setTour(false);
    engine.current?.flyTo(i);
  };
  const toggleTour = () => {
    const next = !tour;
    setTour(next);
    engine.current?.setTour(next);
  };

  return (
    <div className="fixed inset-0 overflow-hidden bg-[#140d07] text-amber-50 select-none">
      <div ref={host} className="absolute inset-0 touch-none" />

      {!load.done && (
        <div className="absolute inset-0 z-30 flex flex-col items-center justify-center bg-gradient-to-b from-[#2a1a0e] to-[#0e0905] px-6 text-center">
          <p className="font-serif text-sm tracking-[0.5em] text-amber-300/70">ALGERIA · 1852</p>
          <h1 className="mt-3 font-serif text-5xl text-amber-50 sm:text-7xl">El-Aghouat</h1>
          <p className="mt-2 font-serif text-lg italic text-amber-200/60">الأغواط</p>
          {load.error ? (
            <p className="mt-8 max-w-md text-red-300">{load.error}</p>
          ) : (
            <>
              <div className="mt-10 h-px w-72 bg-amber-100/15">
                <div className="h-px bg-amber-400 transition-all duration-500" style={{ width: `${load.p * 100}%` }} />
              </div>
              <p className="mt-4 text-xs text-amber-100/50">{load.label}…</p>
            </>
          )}
        </div>
      )}

      {load.done && !hud && (
        <button onClick={() => setHud(true)} className="absolute right-3 bottom-3 z-10 rounded-full bg-black/30 px-3 py-1 text-[11px] text-white/60">
          Show interface (H)
        </button>
      )}

      {load.done && hud && (
        <>
          <header className="pointer-events-none absolute top-0 left-0 z-10 p-4 [text-shadow:0_1px_8px_rgba(0,0,0,.8)] sm:p-6">
            <p className="text-[10px] tracking-[0.4em] text-amber-200/90">SAHARAN ATLAS · AUTUMN 1852</p>
            <h1 className="font-serif text-3xl sm:text-4xl">El-Aghouat</h1>
            <p className="mt-1 max-w-xs font-serif text-xs italic text-amber-50/80 sm:text-sm">{VIEWS[view].note}</p>
          </header>

          <div className="absolute top-3 right-3 z-10 flex max-h-[calc(100%-6rem)] flex-col items-end gap-2">
            <div className="flex gap-2">
              <button onClick={toggleTour} className="rounded-full border border-white/15 bg-black/45 px-4 py-1.5 text-xs backdrop-blur-md hover:bg-black/60">
                {tour ? "■ Stop tour" : "▶ Cinematic tour"}
              </button>
              <button onClick={() => setPanel((v) => !v)} className="rounded-full border border-white/15 bg-black/45 px-4 py-1.5 text-xs backdrop-blur-md hover:bg-black/60">
                {panel ? "Close" : "⚙ Settings"}
              </button>
            </div>
            {panel && (
              <div className="w-64 space-y-3 overflow-y-auto rounded-xl border border-white/10 bg-[#1a110a]/75 p-4 shadow-2xl backdrop-blur-md">
                <Slider label="Time of day" value={s.hour} min={6.2} max={18.1} step={0.05} show={fmtHour(s.hour)} onChange={(hour) => set({ hour })} />
                <Slider label="Volumetric clouds" value={s.clouds} min={0} max={0.9} step={0.01} show={`${Math.round(s.clouds * 100)}%`} onChange={(clouds) => set({ clouds })} />
                <Slider label="Atmosphere / dust haze" value={s.haze} min={0} max={3} step={0.05} show={s.haze.toFixed(2)} onChange={(haze) => set({ haze })} />
                <Slider label="Motion blur (shutter)" value={s.motionBlur} min={0} max={1} step={0.05} show={s.motionBlur.toFixed(2)} onChange={(motionBlur) => set({ motionBlur })} />
                <Slider label="Exposure" value={s.exposure} min={0.5} max={1.8} step={0.02} show={s.exposure.toFixed(2)} onChange={(exposure) => set({ exposure })} />
                <div>
                  <p className="mb-1 text-[11px] text-amber-100/70">Colour grade</p>
                  <div className="grid grid-cols-2 gap-1">
                    {LOOKS.map((l, i) => (
                      <Toggle key={l} label={l} on={s.grading && s.look === i} onClick={() => set({ look: i, grading: true })} />
                    ))}
                  </div>
                </div>
                <div>
                  <p className="mb-1 text-[11px] text-amber-100/70">Compare layers</p>
                  <div className="grid grid-cols-2 gap-1">
                    <Toggle label="PBR materials" on={s.pbr} onClick={() => set({ pbr: !s.pbr })} />
                    <Toggle label="Grading" on={s.grading} onClick={() => set({ grading: !s.grading })} />
                    <Toggle label="Ambient occl." on={s.ao} onClick={() => set({ ao: !s.ao })} />
                    <Toggle label="Erosion map" on={s.erosionView} onClick={() => set({ erosionView: !s.erosionView })} />
                  </div>
                  {s.erosionView && <p className="mt-1 text-[10px] text-amber-100/50">Red: rock carved away · Blue: sediment laid down</p>}
                </div>
                <div>
                  <p className="mb-1 text-[11px] text-amber-100/70">Quality</p>
                  <div className="grid grid-cols-3 gap-1">
                    {QUALITY.map((q, i) => (
                      <Toggle key={q} label={q} on={s.quality === i} onClick={() => set({ quality: i })} />
                    ))}
                  </div>
                </div>
                <p className="border-t border-white/10 pt-2 text-[10px] leading-relaxed text-amber-100/45">
                  Drag to orbit · right-drag to pan · scroll to zoom · WASD/QE to travel (Shift faster) · H hides the interface ·{" "}
                  <span ref={fpsRef} />
                </p>
              </div>
            )}
          </div>

          <nav className="absolute right-0 bottom-0 left-0 z-10 flex gap-2 overflow-x-auto bg-gradient-to-t from-black/60 to-transparent p-3 pt-8 sm:left-48">
            {VIEWS.map((v, i) => (
              <button
                key={v.name}
                onClick={() => go(i)}
                className={`shrink-0 rounded-full border px-3 py-1.5 font-serif text-xs backdrop-blur-md transition ${view === i ? "border-amber-300 bg-amber-500/30" : "border-white/15 bg-black/35 hover:bg-black/55"}`}
              >
                {v.name}
              </button>
            ))}
          </nav>
        </>
      )}

      <div
        className={
          bigMap
            ? "absolute inset-0 z-20 flex items-center justify-center bg-black/70 p-4"
            : `absolute bottom-16 left-3 z-10 h-32 w-28 sm:bottom-3 sm:h-48 sm:w-44 ${load.done && hud ? "" : "invisible"}`
        }
        onClick={() => setBigMap((v) => !v)}
        role="button"
        aria-label="Toggle town plan"
      >
        <div className={`cursor-pointer overflow-hidden rounded-lg border-2 border-amber-900/80 shadow-2xl ${bigMap ? "aspect-[1040/1120] h-full max-h-[92vh] max-w-full" : "h-full w-full opacity-90"}`}>
          <PlanMap ref={marker} large={bigMap} />
        </div>
      </div>
    </div>
  );
}
