import React, { useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { usePlayerStore } from "../store/usePlayerStore";
import type {
  AutoEqProfile,
  CrossfeedLevel,
  DeviceCapabilities,
  FilterKind,
  NightModePreset,
  ParametricFilter,
} from "../lib/types";
import { Icon } from "./Icon";
import { M3Slider } from "./M3Slider";
import { M3ESwitch } from "./m3e/M3ESwitch";
import { M3EConnectedGroup } from "./m3e/M3EConnectedGroup";
import { M3ESegmentedGroup } from "./m3e/M3ESegmentedGroup";
import { M3EMenuSelect } from "./m3e/M3EMenuSelect";

type EqTab = "graphic" | "parametric" | "dsp" | "autoeq";

const BAND_LABELS = ["31", "62", "125", "250", "500", "1k", "2k", "4k", "8k", "16k"];
const MAX_PARAMETRIC = 16;

const SVG_W = 720;
const SVG_H = 188;
const PAD_L = 34;
const PAD_R = 14;
const PAD_T = 16;
const PAD_B = 22;
const PLOT_W = SVG_W - PAD_L - PAD_R;
const PLOT_H = SVG_H - PAD_T - PAD_B;

const LOG_MIN = Math.log10(20);
const LOG_MAX = Math.log10(20_000);

const hzToX = (hz: number) =>
  PAD_L + ((Math.log10(Math.max(20, Math.min(20_000, hz))) - LOG_MIN) / (LOG_MAX - LOG_MIN)) * PLOT_W;

const xToHz = (x: number) => {
  const t = Math.max(0, Math.min(1, (x - PAD_L) / PLOT_W));
  return Math.round(Math.pow(10, LOG_MIN + t * (LOG_MAX - LOG_MIN)));
};

const dbToY = (db: number) => {
  const clamped = Math.max(-18, Math.min(18, db));
  return PAD_T + PLOT_H / 2 - (clamped / 18) * (PLOT_H / 2);
};

const yToDb = (y: number) => {
  const t = (PAD_T + PLOT_H / 2 - y) / (PLOT_H / 2);
  return Math.round(Math.max(-15, Math.min(15, t * 18)) * 2) / 2;
};

const fmtHz = (hz: number) => (hz >= 1000 ? `${(hz / 1000).toFixed(hz >= 10000 ? 1 : 2)} kHz` : `${Math.round(hz)} Hz`);

const FILTER_TYPE_OPTIONS: { value: FilterKind; label: string }[] = [
  { value: "peak", label: "Peak" },
  { value: "low_shelf", label: "Low Shelf" },
  { value: "high_shelf", label: "High Shelf" },
  { value: "low_pass", label: "Low Pass" },
  { value: "high_pass", label: "High Pass" },
];

export const EqualizerView: React.FC = () => {
  const {
    eq,
    builtinEqPresets,
    userEqPresets,
    pinnedEqPresets,
    playlistEqAssignments,
    deviceEqAssignments,
    autoeqTotalCount,
    playlists,
    loadEqPresets,
    updateEq,
    saveUserEqPreset,
    deleteUserEqPreset,
    togglePinnedEqPreset,
    setPlaylistEqAssignment,
    removePlaylistEqAssignment,
    setDeviceEqAssignment,
    removeDeviceEqAssignment,
    showToast,
  } = usePlayerStore();

  const [tab, setTab] = useState<EqTab>("graphic");
  const [curve, setCurve] = useState<[number, number][]>([]);
  const [savingPreset, setSavingPreset] = useState(false);
  const [presetName, setPresetName] = useState("");
  const [selectedBand, setSelectedBand] = useState<number>(0);
  const [draggingBand, setDraggingBand] = useState<number | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);

  const [autoeqQuery, setAutoeqQuery] = useState("");
  const [autoeqRig, setAutoeqRig] = useState("all");
  const [autoeqResults, setAutoeqResults] = useState<AutoEqProfile[]>([]);
  const [showImport, setShowImport] = useState(false);
  const [importText, setImportText] = useState("");

  const [devices, setDevices] = useState<string[]>([]);
  const [bindPlaylistId, setBindPlaylistId] = useState("");
  const [bindDeviceName, setBindDeviceName] = useState("");

  useEffect(() => {
    void loadEqPresets();
    void invoke<DeviceCapabilities>("get_device_capabilities")
      .then((c) => {
        setDevices(c.outputDevices);
        if (c.defaultDevice) setBindDeviceName(c.defaultDevice);
      })
      .catch(() => {});
  }, [loadEqPresets]);

  useEffect(() => {
    if (!bindPlaylistId && playlists.length > 0) {
      setBindPlaylistId(String(playlists[0].id));
    }
  }, [playlists, bindPlaylistId]);

  // Refresh live SVG response curve from Rust biquad math
  useEffect(() => {
    void invoke<[number, number][]>("get_eq_response", { settings: eq })
      .then(setCurve)
      .catch(() => {});
  }, [eq]);

  // Search bundled AutoEQ profiles
  useEffect(() => {
    const t = setTimeout(() => {
      void invoke<AutoEqProfile[]>("search_autoeq", {
        query: autoeqQuery,
        rigFilter: autoeqRig === "all" ? null : autoeqRig,
        limit: 30,
      })
        .then(setAutoeqResults)
        .catch(() => setAutoeqResults([]));
    }, 120);
    return () => clearTimeout(t);
  }, [autoeqQuery, autoeqRig]);

  const setGraphicBand = (index: number, db: number) => {
    const bandsDb = [...eq.bandsDb];
    bandsDb[index] = db;
    updateEq({ ...eq, enabled: true, bandsDb });
  };

  const addParametricBand = () => {
    if (eq.parametricFilters.length >= MAX_PARAMETRIC) {
      showToast("Maximum 16 parametric bands reached");
      return;
    }
    const defaultHzs = [60, 150, 400, 1000, 2500, 6000, 12000, 80, 250, 650, 1600, 4000, 9000, 15000, 35, 18000];
    const hz = defaultHzs[eq.parametricFilters.length % defaultHzs.length];
    const next: ParametricFilter[] = [
      ...eq.parametricFilters,
      { kind: "peak", freqHz: hz, gainDb: 0, q: 1.41, enabled: true },
    ];
    updateEq({ ...eq, parametricEnabled: true, parametricFilters: next });
    setSelectedBand(next.length - 1);
  };

  const updateParametricBand = (idx: number, patch: Partial<ParametricFilter>) => {
    const next = eq.parametricFilters.map((f, i) => (i === idx ? { ...f, ...patch } : f));
    updateEq({ ...eq, parametricEnabled: true, parametricFilters: next });
  };

  const removeParametricBand = (idx: number) => {
    const next = eq.parametricFilters.filter((_, i) => i !== idx);
    updateEq({ ...eq, parametricFilters: next });
    setSelectedBand(Math.max(0, Math.min(idx, next.length - 1)));
  };

  const handleSvgPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (draggingBand == null || !svgRef.current) return;
    const rect = svgRef.current.getBoundingClientRect();
    const sx = ((e.clientX - rect.left) / rect.width) * SVG_W;
    const sy = ((e.clientY - rect.top) / rect.height) * SVG_H;
    const freqHz = xToHz(sx);
    const band = eq.parametricFilters[draggingBand];
    if (!band) return;
    const isPass = band.kind === "low_pass" || band.kind === "high_pass";
    updateParametricBand(draggingBand, isPass ? { freqHz } : { freqHz, gainDb: yToDb(sy) });
  };

  const handleNodeWheel = (idx: number, e: React.WheelEvent<SVGCircleElement>) => {
    e.preventDefault();
    const f = eq.parametricFilters[idx];
    if (!f) return;
    const nextQ = Math.max(0.1, Math.min(10, Number((f.q + (e.deltaY < 0 ? 0.15 : -0.15)).toFixed(2))));
    updateParametricBand(idx, { q: nextQ });
  };

  const handleSavePreset = async () => {
    const name = presetName.trim();
    if (!name) return;
    await saveUserEqPreset(name);
    setPresetName("");
    setSavingPreset(false);
  };

  const applyAutoEq = (p: AutoEqProfile) => {
    updateEq({
      ...eq,
      enabled: true,
      autoeqName: `${p.name} (${p.source})`,
      autoeqPreampDb: p.preampDb,
      autoeqFilters: p.filters.map((f) => ({ ...f, enabled: true })),
    });
    showToast(`Applied AutoEQ: ${p.name}`);
  };

  const handleParseImport = async () => {
    if (!importText.trim()) return;
    try {
      const [preampDb, filters] = await invoke<[number, ParametricFilter[]]>("parse_autoeq_profile", {
        text: importText,
      });
      if (filters.length === 0) {
        showToast("No valid AutoEQ filters found in text");
        return;
      }
      updateEq({
        ...eq,
        enabled: true,
        autoeqName: `Custom AutoEQ (${filters.length} filters)`,
        autoeqPreampDb: preampDb,
        autoeqFilters: filters.map((f) => ({ ...f, enabled: true })),
      });
      setImportText("");
      setShowImport(false);
      showToast(`Imported ${filters.length} parametric filters`);
    } catch (e) {
      showToast(String(e));
    }
  };

  const pathD = useMemo(() => {
    if (curve.length === 0) return `M${PAD_L},${dbToY(0)} L${SVG_W - PAD_R},${dbToY(0)}`;
    return curve
      .map(([hz, db], i) => `${i === 0 ? "M" : "L"}${hzToX(hz).toFixed(1)},${dbToY(db).toFixed(1)}`)
      .join(" ");
  }, [curve]);

  const areaD = `${pathD} L${SVG_W - PAD_R},${dbToY(0)} L${PAD_L},${dbToY(0)} Z`;

  const applyPresetKey = (key: string) => {
    if (key.startsWith("builtin:")) {
      const id = key.slice("builtin:".length);
      const p = builtinEqPresets.find((x) => x.id === id);
      if (p) updateEq({ ...eq, enabled: true, bandsDb: [...p.bandsDb], bassBoostDb: p.bassBoostDb });
    } else if (key.startsWith("user:")) {
      const id = Number(key.slice("user:".length));
      const p = userEqPresets.find((x) => x.id === id);
      if (p) {
        updateEq({
          ...eq,
          enabled: true,
          bandsDb: [...p.bandsDb],
          bassBoostDb: p.bassBoostDb,
          preampDb: p.preampDb,
        });
      }
    }
  };

  const presetLabelForKey = (key: string) => {
    if (key.startsWith("builtin:")) {
      return builtinEqPresets.find((x) => `builtin:${x.id}` === key)?.name ?? key;
    }
    if (key.startsWith("user:")) {
      return userEqPresets.find((x) => `user:${x.id}` === key)?.name ?? key;
    }
    return key;
  };

  const selFilter = eq.parametricFilters[selectedBand] ?? null;
  const activeParamCount = eq.parametricFilters.filter((f) => f.enabled).length;

  return (
    <div className="h-full overflow-y-auto px-7 pt-6 pb-32">
      <div className="max-w-5xl">
        {/* Header + Master Controls */}
        <div className="flex flex-wrap items-center justify-between gap-4 mb-5">
          <div>
            <h1 className="font-display-expressive text-[36px] text-[var(--md-sys-color-on-surface)]">
              Equalizer
            </h1>
            <p className="text-[12px] text-[var(--md-sys-color-on-surface-variant)] mt-0.5">
              f64 biquad DSP · {activeParamCount}/16 Parametric · Crossfeed · Night Mode · Soft Limiter
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => updateEq({ ...eq, comparingOriginal: !eq.comparingOriginal })}
              className={`h-9 px-3.5 rounded-full active:rounded-xl text-[12px] font-semibold transition-all cursor-pointer ${
                eq.comparingOriginal
                  ? "bg-[var(--md-sys-color-tertiary-container)] text-[var(--md-sys-color-on-tertiary-container)]"
                  : "bg-[var(--md-sys-color-surface-container-high)] text-[var(--md-sys-color-on-surface-variant)]"
              }`}
              title="A/B compare against dry original audio"
            >
              {eq.comparingOriginal ? "A/B: Original" : "A/B: Live"}
            </button>
            <button
              onClick={() => updateEq({ ...eq, autoHeadroom: !eq.autoHeadroom })}
              className={`h-9 px-3.5 rounded-full active:rounded-xl text-[12px] font-medium transition-all cursor-pointer ${
                eq.autoHeadroom
                  ? "bg-[var(--md-sys-color-secondary-container)] text-[var(--md-sys-color-on-secondary-container)]"
                  : "bg-[var(--md-sys-color-surface-container-high)] text-[var(--md-sys-color-on-surface-variant)]"
              }`}
            >
              Headroom: {eq.autoHeadroom ? "Auto" : "Off"}
            </button>
            <button
              onClick={() => updateEq({ ...eq, enabled: !eq.enabled })}
              className={`h-10 px-5 rounded-full active:rounded-2xl text-[13px] font-semibold inline-flex items-center gap-2 transition-all cursor-pointer ${
                eq.enabled
                  ? "bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] shadow-md"
                  : "bg-[var(--md-sys-color-surface-container-high)] text-[var(--md-sys-color-on-surface-variant)]"
              }`}
            >
              <Icon name="rounded_surround_sound" className="w-4 h-4" />
              {eq.enabled ? "EQ On" : "EQ Off"}
            </button>
          </div>
        </div>

        {/* Pinned Presets Quick-Access Row */}
        {pinnedEqPresets.length > 0 && (
          <div className="flex items-center gap-1.5 flex-wrap mb-3.5">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--md-sys-color-on-surface-variant)] mr-1">
              Pinned
            </span>
            {pinnedEqPresets.map((k) => (
              <div
                key={k}
                className="h-7 pl-3 pr-1 rounded-full inline-flex items-center gap-1 bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)] text-[12px] font-semibold"
              >
                <button onClick={() => applyPresetKey(k)} className="cursor-pointer">
                  {presetLabelForKey(k)}
                </button>
                <button
                  onClick={() => void togglePinnedEqPreset(k)}
                  className="w-5 h-5 rounded-full flex items-center justify-center hover:bg-black/15 cursor-pointer"
                  title="Unpin"
                >
                  <Icon name="rounded_close" className="w-3 h-3" />
                </button>
              </div>
            ))}
          </div>
        )}

        {/* Mode Switcher */}
        <div className="mb-4 max-w-2xl">
          <M3EConnectedGroup
            value={tab}
            onChange={(v) => setTab(v as EqTab)}
            options={[
              { id: "graphic", label: "10-Band" },
              { id: "parametric", label: `Parametric (${eq.parametricFilters.length})` },
              { id: "dsp", label: "DSP Effects" },
              { id: "autoeq", label: "AutoEq & Bindings" },
            ]}
          />
        </div>

        {/* Interactive Combined Frequency Response SVG */}
        {(tab === "graphic" || tab === "parametric") && (
          <div className="rounded-[24px] p-4 bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)]/20 mb-4 m3-surface-transition">
            <svg
              ref={svgRef}
              viewBox={`0 0 ${SVG_W} ${SVG_H}`}
              className={`w-full h-44 select-none ${draggingBand != null ? "cursor-grabbing" : ""}`}
              onPointerMove={handleSvgPointerMove}
              onPointerUp={() => setDraggingBand(null)}
              onPointerLeave={() => setDraggingBand(null)}
            >
              <defs>
                <linearGradient id="eqFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="var(--md-sys-color-primary)" stopOpacity="0.34" />
                  <stop offset="100%" stopColor="var(--md-sys-color-primary)" stopOpacity="0.02" />
                </linearGradient>
              </defs>

              {/* dB horizontal grid */}
              {[-12, -6, 0, 6, 12].map((db) => (
                <g key={db}>
                  <line
                    x1={PAD_L}
                    x2={SVG_W - PAD_R}
                    y1={dbToY(db)}
                    y2={dbToY(db)}
                    stroke="var(--md-sys-color-outline-variant)"
                    strokeOpacity={db === 0 ? 0.55 : 0.22}
                    strokeDasharray={db === 0 ? undefined : "4 4"}
                  />
                  <text
                    x={2}
                    y={dbToY(db) + 3}
                    fontSize={9}
                    fill="var(--md-sys-color-on-surface-variant)"
                    opacity={0.75}
                  >
                    {db > 0 ? `+${db}` : db}
                  </text>
                </g>
              ))}

              {/* Frequency vertical grid */}
              {[30, 60, 125, 250, 500, 1000, 2000, 4000, 8000, 16000].map((hz) => (
                <g key={hz}>
                  <line
                    x1={hzToX(hz)}
                    x2={hzToX(hz)}
                    y1={PAD_T}
                    y2={SVG_H - PAD_B}
                    stroke="var(--md-sys-color-outline-variant)"
                    strokeOpacity={0.14}
                  />
                  <text
                    x={hzToX(hz)}
                    y={SVG_H - 6}
                    fontSize={9}
                    textAnchor="middle"
                    fill="var(--md-sys-color-on-surface-variant)"
                    opacity={0.7}
                  >
                    {hz >= 1000 ? `${hz / 1000}k` : hz}
                  </text>
                </g>
              ))}

              <path d={areaD} fill="url(#eqFill)" opacity={eq.comparingOriginal ? 0.25 : 1} />
              <path
                d={pathD}
                fill="none"
                stroke={eq.comparingOriginal ? "var(--md-sys-color-outline)" : "var(--md-sys-color-primary)"}
                strokeWidth={2.75}
                strokeLinecap="round"
                strokeLinejoin="round"
              />

              {/* Draggable Parametric Nodes */}
              {tab === "parametric" &&
                eq.parametricFilters.map((f, idx) => {
                  const cx = hzToX(f.freqHz);
                  const isPass = f.kind === "low_pass" || f.kind === "high_pass";
                  const cy = isPass ? dbToY(0) : dbToY(f.gainDb);
                  const isSel = idx === selectedBand;
                  return (
                    <g key={idx} opacity={f.enabled ? 1 : 0.38}>
                      <circle
                        cx={cx}
                        cy={cy}
                        r={isSel ? 12 : 9}
                        fill="var(--md-sys-color-primary)"
                        fillOpacity={isSel ? 0.28 : 0.16}
                      />
                      <circle
                        cx={cx}
                        cy={cy}
                        r={isSel ? 7 : 5.5}
                        fill={isSel ? "var(--md-sys-color-primary)" : "var(--md-sys-color-surface-container-highest)"}
                        stroke="var(--md-sys-color-primary)"
                        strokeWidth={2.2}
                        className="cursor-grab active:cursor-grabbing"
                        onPointerDown={(e) => {
                          e.stopPropagation();
                          (e.target as SVGCircleElement).setPointerCapture(e.pointerId);
                          setSelectedBand(idx);
                          setDraggingBand(idx);
                        }}
                        onWheel={(e) => handleNodeWheel(idx, e)}
                      />
                      <text
                        x={cx}
                        y={cy - 11}
                        textAnchor="middle"
                        fontSize={9}
                        fontWeight={700}
                        fill="var(--md-sys-color-on-surface)"
                      >
                        {idx + 1}
                      </text>
                    </g>
                  );
                })}
            </svg>
            {tab === "parametric" && (
              <div className="text-[11px] text-[var(--md-sys-color-on-surface-variant)] text-center mt-1">
                Drag nodes for Frequency &amp; Gain · Scroll wheel on a node to adjust Q
              </div>
            )}
          </div>
        )}

        {/* TAB 1: 10-Band Graphic EQ */}
        {tab === "graphic" && (
          <>
            <div className="rounded-[24px] p-5 bg-[var(--md-sys-color-surface-container-low)] mb-4">
              <div className="grid grid-cols-10 gap-2 items-end">
                {BAND_LABELS.map((label, i) => {
                  const val = eq.bandsDb[i] ?? 0;
                  return (
                    <div key={label} className="flex flex-col items-center gap-2">
                      <span className="text-[11px] tabular-nums font-semibold text-[var(--md-sys-color-primary)]">
                        {val > 0 ? `+${val.toFixed(1)}` : val.toFixed(1)}
                      </span>
                      <div className="h-40 flex items-center justify-center relative w-full">
                        <M3Slider
                          min={-15}
                          max={15}
                          step={0.5}
                          value={val}
                          onChange={(v) => setGraphicBand(i, v)}
                          style={{ transform: "rotate(-90deg)", width: "140px" }}
                        />
                      </div>
                      <span className="text-[11px] font-semibold text-[var(--md-sys-color-on-surface-variant)]">
                        {label}
                      </span>
                    </div>
                  );
                })}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 mt-6 pt-5 border-t border-[var(--md-sys-color-outline-variant)]/15">
                {[
                  {
                    label: "Bass Boost",
                    pct: Math.round((eq.bassBoostDb / 12) * 100),
                    active: eq.bassBoostDb > 0.05,
                    onToggle: () => updateEq({ ...eq, enabled: true, bassBoostDb: eq.bassBoostDb > 0.05 ? 0 : 4 }),
                    onChange: (p: number) => updateEq({ ...eq, enabled: true, bassBoostDb: Number(((p / 100) * 12).toFixed(1)) }),
                  },
                  {
                    label: "Virtualizer",
                    pct: Math.round(eq.virtualizerStrength * 100),
                    active: eq.virtualizerStrength > 0.01,
                    onToggle: () => updateEq({ ...eq, virtualizerStrength: eq.virtualizerStrength > 0.01 ? 0 : 0.45 }),
                    onChange: (p: number) => updateEq({ ...eq, virtualizerStrength: Number((p / 100).toFixed(2)) }),
                  },
                  {
                    label: "Loudness",
                    pct: Math.round((eq.loudnessGainDb / 10) * 100),
                    active: eq.loudnessGainDb > 0.05,
                    onToggle: () => updateEq({ ...eq, loudnessGainDb: eq.loudnessGainDb > 0.05 ? 0 : 3 }),
                    onChange: (p: number) => updateEq({ ...eq, loudnessGainDb: Number(((p / 100) * 10).toFixed(1)) }),
                  },
                ].map((dial) => {
                  const r = 34;
                  const circ = 2 * Math.PI * r;
                  const dash = (dial.pct / 100) * circ;
                  return (
                    <div
                      key={dial.label}
                      className="rounded-[24px] p-4 bg-[var(--md-sys-color-surface-container)] flex flex-col items-center gap-2.5"
                    >
                      <div className="relative w-20 h-20 flex items-center justify-center">
                        <svg viewBox="0 0 84 84" className="w-full h-full -rotate-90">
                          <circle cx="42" cy="42" r={r} fill="none" stroke="var(--md-sys-color-surface-container-highest)" strokeWidth="7" />
                          <circle
                            cx="42"
                            cy="42"
                            r={r}
                            fill="none"
                            stroke="var(--md-sys-color-primary)"
                            strokeWidth="7"
                            strokeLinecap="round"
                            strokeDasharray={`${dash} ${circ}`}
                            className="transition-[stroke-dasharray] duration-150"
                          />
                        </svg>
                        <span className="absolute text-[15px] font-bold tabular-nums text-[var(--md-sys-color-on-surface)]">
                          {dial.pct}%
                        </span>
                      </div>
                      <span className="text-[12.5px] font-semibold text-[var(--md-sys-color-on-surface)]">
                        {dial.label}
                      </span>
                      <M3Slider
                        min={0}
                        max={100}
                        step={1}
                        value={dial.pct}
                        onChange={dial.onChange}
                        className="w-full"
                      />
                      <M3ESwitch checked={dial.active} onChange={() => dial.onToggle()} ariaLabel={dial.label} />
                    </div>
                  );
                })}
              </div>

              <div className="flex items-center gap-3 mt-4 pt-3 border-t border-[var(--md-sys-color-outline-variant)]/15">
                <span className="text-[12px] font-semibold w-20 shrink-0">Preamp</span>
                <M3Slider
                  min={-12}
                  max={12}
                  step={0.5}
                  value={eq.preampDb}
                  onChange={(v) => updateEq({ ...eq, enabled: true, preampDb: v })}
                  className="flex-1"
                />
                <span className="text-[12px] tabular-nums w-14 text-right text-[var(--md-sys-color-primary)] font-semibold">
                  {eq.preampDb > 0 ? `+${eq.preampDb.toFixed(1)}` : eq.preampDb.toFixed(1)} dB
                </span>
              </div>
            </div>

            {/* Presets with Pin toggle */}
            <div className="rounded-[24px] p-4 bg-[var(--md-sys-color-surface-container-low)]">
              <div className="flex items-center justify-between gap-2 mb-3">
                <h2 className="text-[13px] font-semibold text-[var(--md-sys-color-on-surface)]">
                  Presets <span className="text-[11px] font-normal opacity-60">(click pin to keep on top)</span>
                </h2>
                {savingPreset ? (
                  <div className="flex items-center gap-1.5">
                    <input
                      type="text"
                      value={presetName}
                      onChange={(e) => setPresetName(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") void handleSavePreset();
                      }}
                      placeholder="Preset name…"
                      autoFocus
                      className="h-7 px-3 rounded-full text-[12px] bg-[var(--md-sys-color-surface-container-highest)] text-[var(--md-sys-color-on-surface)] outline-none"
                    />
                    <button
                      onClick={() => void handleSavePreset()}
                      className="h-7 px-3 rounded-full text-[11px] font-semibold bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] cursor-pointer"
                    >
                      Save
                    </button>
                    <button
                      onClick={() => setSavingPreset(false)}
                      className="h-7 px-2 text-[11px] text-[var(--md-sys-color-on-surface-variant)] cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <button
                    onClick={() => setSavingPreset(true)}
                    className="h-7 px-3 rounded-full text-[11px] font-semibold bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)] hover:brightness-110 cursor-pointer"
                  >
                    + Save New
                  </button>
                )}
              </div>

              <div className="flex flex-wrap gap-1.5">
                {builtinEqPresets.map((p) => {
                  const key = `builtin:${p.id}`;
                  const pinned = pinnedEqPresets.includes(key);
                  return (
                    <div
                      key={p.id}
                      className="h-8 pl-3.5 pr-1.5 rounded-full inline-flex items-center gap-1 bg-[var(--md-sys-color-surface-container-high)] text-[var(--md-sys-color-on-surface)] text-[12px] font-medium"
                    >
                      <button
                        onClick={() => applyPresetKey(key)}
                        className="hover:text-[var(--md-sys-color-primary)] cursor-pointer"
                      >
                        {p.name}
                      </button>
                      <button
                        onClick={() => void togglePinnedEqPreset(key)}
                        className={`w-5 h-5 rounded-full flex items-center justify-center cursor-pointer transition-colors ${
                          pinned ? "text-[var(--md-sys-color-primary)]" : "opacity-35 hover:opacity-80"
                        }`}
                        title={pinned ? "Unpin preset" : "Pin preset"}
                      >
                        <Icon name="round_favorite" className="w-3 h-3" />
                      </button>
                    </div>
                  );
                })}
                {userEqPresets.map((p) => {
                  const key = `user:${p.id}`;
                  const pinned = pinnedEqPresets.includes(key);
                  return (
                    <div
                      key={p.id}
                      className="h-8 pl-3.5 pr-1 rounded-full inline-flex items-center gap-1 bg-[var(--md-sys-color-secondary-container)] text-[var(--md-sys-color-on-secondary-container)] text-[12px] font-medium"
                    >
                      <button onClick={() => applyPresetKey(key)} className="cursor-pointer">
                        {p.name}
                      </button>
                      <button
                        onClick={() => void togglePinnedEqPreset(key)}
                        className={`w-5 h-5 rounded-full flex items-center justify-center cursor-pointer ${
                          pinned ? "text-[var(--md-sys-color-primary)]" : "opacity-45 hover:opacity-90"
                        }`}
                        title={pinned ? "Unpin" : "Pin"}
                      >
                        <Icon name="round_favorite" className="w-3 h-3" />
                      </button>
                      <button
                        onClick={() => void deleteUserEqPreset(p.id)}
                        className="w-5 h-5 rounded-full flex items-center justify-center hover:bg-black/15 cursor-pointer"
                        title="Delete preset"
                      >
                        <Icon name="rounded_close" className="w-3 h-3" />
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          </>
        )}

        {/* TAB 2: 16-Band Parametric EQ */}
        {tab === "parametric" && (
          <div className="space-y-4">
            <M3ESegmentedGroup>
              <div className="flex items-center justify-between gap-4">
                <div>
                  <div className="text-[14px] font-semibold">Parametric Equalizer</div>
                  <div className="text-[11px] text-[var(--md-sys-color-on-surface-variant)]">
                    Independent up-to-16-band RBJ biquad layer (Peak, Shelves, Low/High Pass)
                  </div>
                </div>
                <M3ESwitch
                  checked={eq.parametricEnabled}
                  onChange={(v) => updateEq({ ...eq, parametricEnabled: v })}
                />
              </div>
              <div>
                <div className="flex items-center gap-3">
                  <span className="text-[12px] font-semibold w-32 shrink-0">Parametric Preamp</span>
                  <M3Slider
                    min={-24}
                    max={0}
                    step={0.5}
                    value={eq.parametricPreampDb}
                    onChange={(v) => updateEq({ ...eq, parametricPreampDb: v })}
                    className="flex-1"
                  />
                  <span className="text-[12px] tabular-nums w-14 text-right font-semibold text-[var(--md-sys-color-primary)]">
                    {eq.parametricPreampDb.toFixed(1)} dB
                  </span>
                </div>
              </div>
            </M3ESegmentedGroup>

            {/* Selected band editor */}
            {selFilter && (
              <div className="rounded-[24px] p-4 bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-primary)]/25 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)]">
                      Band {selectedBand + 1}
                    </span>
                    <M3EMenuSelect
                      value={selFilter.kind}
                      options={FILTER_TYPE_OPTIONS}
                      onChange={(k) => updateParametricBand(selectedBand, { kind: k as FilterKind })}
                    />
                  </div>
                  <div className="flex items-center gap-2.5">
                    <span className="text-[11px] opacity-70">Enabled</span>
                    <M3ESwitch
                      checked={selFilter.enabled}
                      onChange={(v) => updateParametricBand(selectedBand, { enabled: v })}
                    />
                    <button
                      onClick={() => removeParametricBand(selectedBand)}
                      className="h-8 px-3 rounded-full text-[11px] font-semibold bg-[var(--md-sys-color-error-container)]/40 text-[var(--md-sys-color-error)] cursor-pointer"
                    >
                      Delete
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div className="space-y-1">
                    <div className="flex justify-between text-[11px]">
                      <span>Frequency</span>
                      <span className="font-semibold text-[var(--md-sys-color-primary)]">{fmtHz(selFilter.freqHz)}</span>
                    </div>
                    <M3Slider
                      min={LOG_MIN}
                      max={LOG_MAX}
                      step={0.01}
                      value={Math.log10(Math.max(20, Math.min(20000, selFilter.freqHz)))}
                      onChange={(v) => updateParametricBand(selectedBand, { freqHz: Math.round(Math.pow(10, v)) })}
                    />
                  </div>
                  <div className="space-y-1">
                    <div className="flex justify-between text-[11px]">
                      <span>Gain</span>
                      <span className="font-semibold text-[var(--md-sys-color-primary)]">
                        {selFilter.kind === "low_pass" || selFilter.kind === "high_pass"
                          ? "Pass"
                          : `${selFilter.gainDb >= 0 ? "+" : ""}${selFilter.gainDb.toFixed(1)} dB`}
                      </span>
                    </div>
                    <M3Slider
                      min={-15}
                      max={15}
                      step={0.5}
                      value={selFilter.gainDb}
                      disabled={selFilter.kind === "low_pass" || selFilter.kind === "high_pass"}
                      onChange={(v) => updateParametricBand(selectedBand, { gainDb: v })}
                    />
                  </div>
                  <div className="space-y-1">
                    <div className="flex justify-between text-[11px]">
                      <span>Q Factor</span>
                      <span className="font-semibold text-[var(--md-sys-color-primary)]">{selFilter.q.toFixed(2)}</span>
                    </div>
                    <M3Slider
                      min={0.1}
                      max={10}
                      step={0.05}
                      value={selFilter.q}
                      onChange={(v) => updateParametricBand(selectedBand, { q: Number(v.toFixed(2)) })}
                    />
                  </div>
                </div>
              </div>
            )}

            {/* Band List + Add/Reset */}
            <div className="flex items-center gap-2">
              <button
                onClick={addParametricBand}
                disabled={eq.parametricFilters.length >= MAX_PARAMETRIC}
                className="h-9 px-4 rounded-full text-[12px] font-semibold bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] disabled:opacity-40 cursor-pointer"
              >
                + Add Band ({eq.parametricFilters.length}/16)
              </button>
              {eq.parametricFilters.length > 0 && (
                <button
                  onClick={() => updateEq({ ...eq, parametricFilters: [], parametricPreampDb: 0 })}
                  className="h-9 px-4 rounded-full text-[12px] font-medium bg-[var(--md-sys-color-surface-container-high)] cursor-pointer"
                >
                  Reset Parametric
                </button>
              )}
            </div>

            {eq.parametricFilters.length > 0 && (
              <M3ESegmentedGroup>
                {eq.parametricFilters.map((f, idx) => (
                  <div
                    key={idx}
                    className={`flex items-center justify-between gap-3 cursor-pointer rounded-xl transition-colors ${
                      idx === selectedBand ? "bg-[var(--md-sys-color-primary-container)]/30 -mx-2 px-2 py-1 -my-1" : ""
                    }`}
                  >
                    <button
                      onClick={() => setSelectedBand(idx)}
                      className="flex-1 text-left flex items-center gap-3 cursor-pointer"
                    >
                      <span className="w-6 h-6 rounded-full text-[11px] font-bold flex items-center justify-center bg-[var(--md-sys-color-surface-container-highest)]">
                        {idx + 1}
                      </span>
                      <div>
                        <div className="text-[13px] font-semibold capitalize">
                          {f.kind.replace("_", " ")} · {fmtHz(f.freqHz)}
                        </div>
                        <div className="text-[11px] text-[var(--md-sys-color-on-surface-variant)]">
                          {f.kind === "low_pass" || f.kind === "high_pass"
                            ? `Q ${f.q.toFixed(2)}`
                            : `${f.gainDb >= 0 ? "+" : ""}${f.gainDb.toFixed(1)} dB · Q ${f.q.toFixed(2)}`}
                        </div>
                      </div>
                    </button>
                    <M3ESwitch
                      checked={f.enabled}
                      onChange={(v) => updateParametricBand(idx, { enabled: v })}
                    />
                  </div>
                ))}
              </M3ESegmentedGroup>
            )}
          </div>
        )}

        {/* TAB 3: Pure-Rust DSP Effects */}
        {tab === "dsp" && (
          <div className="space-y-4">
            <M3ESegmentedGroup>
              <div className="flex items-center justify-between gap-4">
                <div>
                  <div className="text-[14px] font-semibold">Headphone Crossfeed (bs2b)</div>
                  <div className="text-[11px] text-[var(--md-sys-color-on-surface-variant)]">
                    Bauer stereophonic-to-binaural staging for natural headphone listening
                  </div>
                </div>
                <M3ESwitch
                  checked={eq.crossfeedEnabled}
                  onChange={(v) => updateEq({ ...eq, crossfeedEnabled: v })}
                />
              </div>
              <div>
                <M3EConnectedGroup
                  value={eq.crossfeedLevel}
                  onChange={(v) =>
                    updateEq({ ...eq, crossfeedEnabled: true, crossfeedLevel: v as CrossfeedLevel })
                  }
                  options={[
                    { id: "light", label: "Gentle (Meier)" },
                    { id: "medium", label: "Medium (Chu Moy)" },
                    { id: "strong", label: "Strong (bs2b)" },
                  ]}
                />
              </div>
            </M3ESegmentedGroup>

            <M3ESegmentedGroup>
              <div className="flex items-center justify-between gap-4">
                <div>
                  <div className="text-[14px] font-semibold">Night Mode Compressor</div>
                  <div className="text-[11px] text-[var(--md-sys-color-on-surface-variant)]">
                    Soft-knee stereo-linked compressor lifts quiet detail and tames loud peaks
                  </div>
                </div>
                <M3ESwitch
                  checked={eq.nightModeEnabled}
                  onChange={(v) => updateEq({ ...eq, nightModeEnabled: v })}
                />
              </div>
              <div>
                <M3EConnectedGroup
                  value={eq.nightModePreset}
                  onChange={(v) =>
                    updateEq({ ...eq, nightModeEnabled: true, nightModePreset: v as NightModePreset })
                  }
                  options={[
                    { id: "light", label: "Gentle (2:1)" },
                    { id: "medium", label: "Balanced (3:1)" },
                    { id: "strong", label: "Late Night (4:1)" },
                  ]}
                />
              </div>
            </M3ESegmentedGroup>

            <M3ESegmentedGroup>
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[13px]">
                  <span className="font-semibold">Loudness Enhancer</span>
                  <span className="tabular-nums font-semibold text-[var(--md-sys-color-primary)]">
                    {eq.loudnessGainDb <= 0.05 ? "Off" : `+${eq.loudnessGainDb.toFixed(1)} dB`}
                  </span>
                </div>
                <M3Slider
                  min={0}
                  max={10}
                  step={0.5}
                  value={eq.loudnessGainDb}
                  onChange={(v) => updateEq({ ...eq, loudnessGainDb: v })}
                />
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[13px]">
                  <span className="font-semibold">Stereo Virtualizer (Mid/Side Width)</span>
                  <span className="tabular-nums font-semibold text-[var(--md-sys-color-primary)]">
                    {eq.virtualizerStrength <= 0.01 ? "Off" : `${Math.round(eq.virtualizerStrength * 100)}%`}
                  </span>
                </div>
                <M3Slider
                  min={0}
                  max={1}
                  step={0.05}
                  value={eq.virtualizerStrength}
                  onChange={(v) => updateEq({ ...eq, virtualizerStrength: v })}
                />
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[13px]">
                  <span className="font-semibold">Stereo Balance</span>
                  <div className="flex items-center gap-2">
                    <span className="tabular-nums font-semibold text-[var(--md-sys-color-primary)]">
                      {Math.abs(eq.balance) < 0.02
                        ? "Center"
                        : eq.balance < 0
                        ? `${Math.round(-eq.balance * 100)}% L`
                        : `${Math.round(eq.balance * 100)}% R`}
                    </span>
                    {Math.abs(eq.balance) >= 0.02 && (
                      <button
                        onClick={() => updateEq({ ...eq, balance: 0 })}
                        className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-[var(--md-sys-color-surface-container-highest)] cursor-pointer"
                      >
                        Center
                      </button>
                    )}
                  </div>
                </div>
                <M3Slider
                  min={-1}
                  max={1}
                  step={0.05}
                  value={eq.balance}
                  onChange={(v) => updateEq({ ...eq, balance: v })}
                />
              </div>
            </M3ESegmentedGroup>
          </div>
        )}

        {/* TAB 4: AutoEq Browser + Per-Playlist & Per-Device Bindings */}
        {tab === "autoeq" && (
          <div className="space-y-4">
            {/* AutoEq Browser */}
            <div className="rounded-[24px] p-4 bg-[var(--md-sys-color-surface-container-low)]">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                <div>
                  <h2 className="text-[14px] font-semibold">
                    AutoEq Headphone Correction{" "}
                    <span className="text-[11px] font-normal opacity-65">
                      ({autoeqTotalCount.toLocaleString()} bundled profiles)
                    </span>
                  </h2>
                  <p className="text-[11px] text-[var(--md-sys-color-on-surface-variant)]">
                    {eq.autoeqName ? (
                      <>
                        Active: <span className="text-[var(--md-sys-color-primary)] font-semibold">{eq.autoeqName}</span>{" "}
                        ({eq.autoeqFilters.length} filters, {eq.autoeqPreampDb.toFixed(1)} dB preamp)
                      </>
                    ) : (
                      "Search headphones/IEMs for 1-click Harman correction or import Equalizer APO .txt"
                    )}
                  </p>
                </div>
                <div className="flex items-center gap-1.5">
                  {eq.autoeqName && (
                    <button
                      onClick={() =>
                        updateEq({ ...eq, autoeqName: null, autoeqPreampDb: 0, autoeqFilters: [] })
                      }
                      className="h-7 px-3 rounded-full text-[11px] bg-[var(--md-sys-color-error-container)]/40 text-[var(--md-sys-color-error)] cursor-pointer"
                    >
                      Clear
                    </button>
                  )}
                  <button
                    onClick={() => setShowImport((s) => !s)}
                    className="h-7 px-3 rounded-full text-[11px] font-medium bg-[var(--md-sys-color-surface-container-high)] cursor-pointer"
                  >
                    Import .txt
                  </button>
                </div>
              </div>

              {showImport && (
                <div className="mb-3 p-3 rounded-[16px] bg-[var(--md-sys-color-surface-container)] flex flex-col gap-2">
                  <textarea
                    value={importText}
                    onChange={(e) => setImportText(e.target.value)}
                    rows={4}
                    placeholder={"Preamp: -5.4 dB\nFilter 1: ON LSC Fc 105 Hz Gain 3.2 dB Q 0.70"}
                    className="w-full rounded-xl p-2.5 text-[11px] font-mono bg-[var(--md-sys-color-surface-container-highest)] text-[var(--md-sys-color-on-surface)] outline-none resize-none"
                  />
                  <div className="flex justify-end gap-2">
                    <button onClick={() => setShowImport(false)} className="h-7 px-3 text-[11px] opacity-70 cursor-pointer">
                      Cancel
                    </button>
                    <button
                      onClick={() => void handleParseImport()}
                      className="h-7 px-4 rounded-full text-[11px] font-semibold bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] cursor-pointer"
                    >
                      Apply Filters
                    </button>
                  </div>
                </div>
              )}

              <div className="flex flex-wrap gap-2 mb-3">
                <input
                  type="text"
                  value={autoeqQuery}
                  onChange={(e) => setAutoeqQuery(e.target.value)}
                  placeholder="Search headphones (HD 600, AirPods Pro, WH-1000XM5, Moondrop)…"
                  className="flex-1 min-w-[220px] h-9 px-3.5 rounded-full text-[12px] bg-[var(--md-sys-color-surface-container-highest)] text-[var(--md-sys-color-on-surface)] outline-none focus:ring-1 focus:ring-[var(--md-sys-color-primary)]"
                />
                <M3EConnectedGroup
                  value={autoeqRig}
                  onChange={setAutoeqRig}
                  options={[
                    { id: "all", label: "All" },
                    { id: "over-ear", label: "Over-Ear" },
                    { id: "in-ear", label: "In-Ear" },
                    { id: "on-ear", label: "On-Ear" },
                  ]}
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-1.5 max-h-60 overflow-y-auto pr-1">
                {autoeqResults.map((p, idx) => (
                  <button
                    key={`${p.name}-${p.source}-${idx}`}
                    onClick={() => applyAutoEq(p)}
                    className="p-2.5 rounded-[14px] text-left bg-[var(--md-sys-color-surface-container)] hover:bg-[var(--md-sys-color-primary-container)] hover:text-[var(--md-sys-color-on-primary-container)] transition-colors cursor-pointer"
                  >
                    <div className="text-[12px] font-semibold truncate flex items-center gap-1.5">
                      <span className="truncate">{p.name}</span>
                      {p.recommended && (
                        <span className="px-1.5 py-0.2 rounded-full text-[9px] bg-[var(--md-sys-color-primary)]/20 text-[var(--md-sys-color-primary)] shrink-0">
                          REC
                        </span>
                      )}
                    </div>
                    <div className="text-[10px] opacity-70 truncate">
                      {p.source} · {p.rig} · {p.filters.length} filters
                    </div>
                  </button>
                ))}
              </div>
            </div>

            {/* Per-Playlist EQ Binding */}
            <M3ESegmentedGroup>
              <div className="space-y-2.5">
                <div className="text-[13px] font-semibold">Per-Playlist EQ Auto-Switching</div>
                <div className="flex flex-wrap items-center gap-2">
                  <M3EMenuSelect
                    value={bindPlaylistId}
                    onChange={setBindPlaylistId}
                    options={
                      playlists.length > 0
                        ? playlists.map((p) => ({ value: String(p.id), label: p.name }))
                        : [{ value: "", label: "No playlists yet" }]
                    }
                  />
                  <button
                    disabled={!bindPlaylistId}
                    onClick={() => {
                      const pl = playlists.find((p) => String(p.id) === bindPlaylistId);
                      if (!pl) return;
                      const label = eq.autoeqName ?? "Current EQ";
                      void setPlaylistEqAssignment(pl.id, label, JSON.stringify(eq));
                    }}
                    className="h-8 px-4 rounded-full text-[11px] font-semibold bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] disabled:opacity-40 cursor-pointer"
                  >
                    Bind Current EQ
                  </button>
                </div>
                {playlistEqAssignments.length > 0 && (
                  <div className="flex flex-col gap-1 pt-1">
                    {playlistEqAssignments.map((a) => {
                      const plName = playlists.find((p) => String(p.id) === a.targetId)?.name ?? `Playlist #${a.targetId}`;
                      return (
                        <div key={a.targetId} className="flex items-center justify-between text-[12px] px-3 py-1.5 rounded-xl bg-[var(--md-sys-color-surface-container-highest)]/50">
                          <span>
                            <strong>{plName}</strong> → {a.presetName}
                          </span>
                          <button
                            onClick={() => void removePlaylistEqAssignment(Number(a.targetId))}
                            className="text-[11px] text-[var(--md-sys-color-error)] cursor-pointer"
                          >
                            Remove
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Per-Device EQ Binding */}
              <div className="space-y-2.5">
                <div className="text-[13px] font-semibold">Per-Output-Device EQ Auto-Switching</div>
                <div className="flex flex-wrap items-center gap-2">
                  <M3EMenuSelect
                    value={bindDeviceName}
                    onChange={setBindDeviceName}
                    options={
                      devices.length > 0
                        ? devices.map((d) => ({ value: d, label: d }))
                        : [{ value: "", label: "No output devices" }]
                    }
                  />
                  <button
                    disabled={!bindDeviceName}
                    onClick={() => {
                      const label = eq.autoeqName ?? "Current EQ";
                      void setDeviceEqAssignment(bindDeviceName, label, JSON.stringify(eq));
                    }}
                    className="h-8 px-4 rounded-full text-[11px] font-semibold bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] disabled:opacity-40 cursor-pointer"
                  >
                    Bind Current EQ
                  </button>
                </div>
                {deviceEqAssignments.length > 0 && (
                  <div className="flex flex-col gap-1 pt-1">
                    {deviceEqAssignments.map((a) => (
                      <div key={a.targetId} className="flex items-center justify-between text-[12px] px-3 py-1.5 rounded-xl bg-[var(--md-sys-color-surface-container-highest)]/50">
                        <span className="truncate mr-2">
                          <strong>{a.targetId}</strong> → {a.presetName}
                        </span>
                        <button
                          onClick={() => void removeDeviceEqAssignment(a.targetId)}
                          className="text-[11px] text-[var(--md-sys-color-error)] shrink-0 cursor-pointer"
                        >
                          Remove
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </M3ESegmentedGroup>
          </div>
        )}
      </div>
    </div>
  );
};
