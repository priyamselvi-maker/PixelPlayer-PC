import React, { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { usePlayerStore } from "../store/usePlayerStore";
import { Icon } from "./Icon";
import { M3EConnectedGroup } from "./m3e/M3EConnectedGroup";
import { M3ESegmentedGroup } from "./m3e/M3ESegmentedGroup";
import { M3ESwitch } from "./m3e/M3ESwitch";
import { M3Slider } from "./M3Slider";

interface RadioStation {
  uuid: string;
  name: string;
  streamUrl: string;
  favicon: string;
  country: string;
  tags: string;
  bitrate: number;
}

interface ServerTrack {
  id: string;
  title: string;
  artist: string;
  album: string;
  durationMs: number;
  streamUrl: string;
}

type DiscTab = "mix_composer" | "radio" | "ai" | "servers";

export const DiscoveryView: React.FC = () => {
  const { tracks, prefs, playTrack, createPlaylist, addSongsToPlaylist, showToast } = usePlayerStore();
  const [tab, setTab] = useState<DiscTab>("mix_composer");

  // Mix Composer state
  const [mixGenre, setMixGenre] = useState("");
  const [mixFavOnly, setMixFavOnly] = useState(false);
  const [mixMaxCount, setMixMaxCount] = useState(20);
  const [mixName, setMixName] = useState("My Smart Mix");

  // Radio Browser state
  const [radioQuery, setRadioQuery] = useState("");
  const [radioTag, setRadioTag] = useState("pop");
  const [radioResults, setRadioResults] = useState<RadioStation[]>([]);
  const [radioFavs, setRadioFavs] = useState<RadioStation[]>([]);
  const [radioLoading, setRadioLoading] = useState(false);
  const [radioError, setRadioError] = useState<string | null>(null);

  // AI Companion state
  const [aiPrompt, setAiPrompt] = useState("Late-night chill acoustic and ambient favorites");
  const [aiResult, setAiResult] = useState<string | null>(null);
  const [aiBusy, setAiBusy] = useState(false);

  // Self-Hosted Servers state
  const [navUrl, setNavUrl] = useState("");
  const [navUser, setNavUser] = useState("");
  const [navPass, setNavPass] = useState("");
  const [navStatus, setNavStatus] = useState<string | null>(null);
  const [navQuery, setNavQuery] = useState("");
  const [navTracks, setNavTracks] = useState<ServerTrack[]>([]);
  const [jfUrl, setJfUrl] = useState("");
  const [jfKey, setJfKey] = useState("");
  const [jfStatus, setJfStatus] = useState<string | null>(null);

  useEffect(() => {
    void invoke<RadioStation[]>("list_radio_favorites").then(setRadioFavs).catch(() => {});
  }, []);

  const buildSmartMix = async (saveAsPlaylist: boolean) => {
    const g = mixGenre.trim().toLowerCase();
    let pool = tracks.filter((t) => {
      if (mixFavOnly && !t.isFavorite) return false;
      if (g && !t.genre.toLowerCase().includes(g) && !t.artist.toLowerCase().includes(g)) return false;
      return true;
    });
    pool = [...pool].sort(() => Math.random() - 0.5).slice(0, mixMaxCount);
    if (pool.length === 0) {
      showToast("No tracks matched those mix rules");
      return;
    }
    if (saveAsPlaylist) {
      const pid = await createPlaylist(mixName.trim() || "Smart Mix", `Custom rule mix · ${pool.length} tracks`);
      if (pid != null) await addSongsToPlaylist(pid, pool.map((t) => t.id));
    } else {
      void playTrack(pool[0].id, pool.map((t) => t.id));
      showToast(`Playing ${pool.length} tracks from Mix Composer`);
    }
  };

  const searchRadio = async () => {
    setRadioLoading(true);
    setRadioError(null);
    try {
      const res = await invoke<RadioStation[]>("search_radio_stations", {
        query: radioQuery,
        tag: radioTag,
        country: "",
      });
      setRadioResults(res);
    } catch (e) {
      setRadioError(String(e));
    } finally {
      setRadioLoading(false);
    }
  };

  const toggleFavStation = async (st: RadioStation) => {
    try {
      await invoke("toggle_radio_favorite", { station: st });
      const favs = await invoke<RadioStation[]>("list_radio_favorites");
      setRadioFavs(favs);
    } catch (e) {
      showToast(String(e));
    }
  };

  const runAiAssistant = async () => {
    setAiBusy(true);
    setAiResult(null);
    try {
      if (!prefs.aiConfig.enabled || (!prefs.aiConfig.apiKey && prefs.aiConfig.provider !== "ollama")) {
        // Smart offline fallback matching prompt keywords against local library!
        const kws = aiPrompt.toLowerCase().split(/\s+/).filter((w) => w.length > 2);
        const hits = tracks
          .filter((t) => kws.some((k) => `${t.title} ${t.artist} ${t.album} ${t.genre}`.toLowerCase().includes(k)))
          .slice(0, 8);
        setAiResult(
          hits.length > 0
            ? `Offline Smart Match (${prefs.aiConfig.provider} disabled/no key):\n` +
              hits.map((h, i) => `${i + 1}. ${h.title} — ${h.artist}`).join("\n")
            : "Enable AI Integration in Settings (with your local API key or Ollama) for live AI recommendations, translations, and trivia.",
        );
        return;
      }
      const catalog = tracks
        .slice(0, 40)
        .map((t) => `${t.title} - ${t.artist} (${t.genre || "Unknown"})`)
        .join("\n");
      const out = await invoke<string>("call_ai", {
        req: {
          provider: prefs.aiConfig.provider,
          apiKey: prefs.aiConfig.apiKey,
          baseUrl: prefs.aiConfig.baseUrl,
          model: prefs.aiConfig.model,
          temperature: prefs.aiConfig.temperature,
          maxTokens: prefs.aiConfig.maxTokens,
          systemPrompt: prefs.aiConfig.systemPrompt,
          userPrompt: `Prompt: ${aiPrompt}\n\nLibrary sample:\n${catalog}`,
        },
      });
      setAiResult(out);
    } catch (e) {
      setAiResult(`Error: ${String(e)}`);
    } finally {
      setAiBusy(false);
    }
  };

  const testNavidrome = async () => {
    setNavStatus("Testing…");
    try {
      setNavStatus(await invoke<string>("subsonic_ping", { serverUrl: navUrl, username: navUser, password: navPass }));
    } catch (e) {
      setNavStatus(`Error: ${String(e)}`);
    }
  };

  const searchNavidrome = async () => {
    try {
      const items = await invoke<ServerTrack[]>("subsonic_search", {
        serverUrl: navUrl,
        username: navUser,
        password: navPass,
        query: navQuery,
        transcodeFormat: "mp3",
        maxBitrate: 320,
      });
      setNavTracks(items);
    } catch (e) {
      showToast(String(e));
    }
  };

  const testJellyfin = async () => {
    setJfStatus("Testing…");
    try {
      setJfStatus(await invoke<string>("jellyfin_ping", { serverUrl: jfUrl, apiKey: jfKey }));
    } catch (e) {
      setJfStatus(`Error: ${String(e)}`);
    }
  };

  return (
    <div className="h-full overflow-y-auto px-7 pt-6 pb-32">
      <div className="max-w-5xl">
        <div className="flex flex-wrap items-center justify-between gap-4 mb-5">
          <div>
            <h1 className="font-display-expressive text-[36px] text-[var(--md-sys-color-on-surface)]">
              Discover
            </h1>
            <p className="text-[12px] text-[var(--md-sys-color-on-surface-variant)]">
              Mix Composer · Radio Browser · AI Companion · Self-Hosted Servers
            </p>
          </div>
          <M3EConnectedGroup
            value={tab}
            onChange={(v) => setTab(v as DiscTab)}
            options={[
              { id: "mix_composer", label: "Mix Composer" },
              { id: "radio", label: "Radio" },
              { id: "ai", label: "AI Companion" },
              { id: "servers", label: "Servers" },
            ]}
          />
        </div>

        {/* MIX COMPOSER & QUICK FILL */}
        {tab === "mix_composer" && (
          <M3ESegmentedGroup title="Rule-Based Smart Mix Composer">
            <div className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  type="text"
                  value={mixName}
                  onChange={(e) => setMixName(e.target.value)}
                  placeholder="Mix name…"
                  className="h-10 px-4 rounded-full text-[13px] bg-[var(--md-sys-color-surface-container-highest)] outline-none"
                />
                <input
                  type="text"
                  value={mixGenre}
                  onChange={(e) => setMixGenre(e.target.value)}
                  placeholder="Filter genre or artist (optional)…"
                  className="h-10 px-4 rounded-full text-[13px] bg-[var(--md-sys-color-surface-container-highest)] outline-none"
                />
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[13px]">Favorites only</span>
                <M3ESwitch checked={mixFavOnly} onChange={setMixFavOnly} />
              </div>
              <div className="space-y-1">
                <div className="flex justify-between text-[12px]">
                  <span>Mix Length</span>
                  <span className="font-semibold text-[var(--md-sys-color-primary)]">{mixMaxCount} tracks</span>
                </div>
                <M3Slider min={5} max={100} value={mixMaxCount} onChange={setMixMaxCount} className="w-full" />
              </div>
              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  onClick={() => void buildSmartMix(false)}
                  className="h-10 px-5 rounded-full text-[13px] font-semibold bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] cursor-pointer"
                >
                  Play Mix Now
                </button>
                <button
                  onClick={() => void buildSmartMix(true)}
                  className="h-10 px-5 rounded-full text-[13px] font-semibold bg-[var(--md-sys-color-secondary-container)] text-[var(--md-sys-color-on-secondary-container)] cursor-pointer"
                >
                  Save as Playlist
                </button>
              </div>
            </div>
          </M3ESegmentedGroup>
        )}

        {/* RADIO BROWSER */}
        {tab === "radio" && (
          <div className="space-y-4">
            <div className="flex flex-wrap gap-2">
              <input
                type="text"
                value={radioQuery}
                onChange={(e) => setRadioQuery(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && void searchRadio()}
                placeholder="Search station name…"
                className="flex-1 min-w-[180px] h-10 px-4 rounded-full text-[13px] bg-[var(--md-sys-color-surface-container-highest)] outline-none"
              />
              <input
                type="text"
                value={radioTag}
                onChange={(e) => setRadioTag(e.target.value)}
                placeholder="Tag (pop, jazz, lofi)"
                className="w-36 h-10 px-4 rounded-full text-[13px] bg-[var(--md-sys-color-surface-container-highest)] outline-none"
              />
              <button
                onClick={() => void searchRadio()}
                className="h-10 px-5 rounded-full text-[13px] font-semibold bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] cursor-pointer"
              >
                {radioLoading ? "Searching…" : "Browse"}
              </button>
            </div>
            {radioError && <div className="text-[12px] text-[var(--md-sys-color-error)]">{radioError}</div>}
            {radioFavs.length > 0 && (
              <M3ESegmentedGroup title="Favorite Stations">
                {radioFavs.map((s) => (
                  <div key={s.uuid} className="flex items-center justify-between gap-2 text-[13px]">
                    <div className="min-w-0">
                      <div className="font-semibold truncate">{s.name}</div>
                      <div className="text-[11px] opacity-70 truncate">{s.country} · {s.bitrate} kbps</div>
                    </div>
                    <div className="flex gap-1.5">
                      <button onClick={() => void navigator.clipboard?.writeText(s.streamUrl).then(() => showToast("Copied stream URL"))} className="h-7 px-3 rounded-full text-[11px] bg-[var(--md-sys-color-surface-container-highest)] cursor-pointer">Stream URL</button>
                      <button onClick={() => void toggleFavStation(s)} className="h-7 px-2.5 rounded-full text-[var(--md-sys-color-primary)] cursor-pointer"><Icon name="round_favorite" className="w-4 h-4" /></button>
                    </div>
                  </div>
                ))}
              </M3ESegmentedGroup>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
              {radioResults.map((s) => {
                const fav = radioFavs.some((f) => f.uuid === s.uuid);
                return (
                  <div key={s.uuid} className="p-3 rounded-[18px] bg-[var(--md-sys-color-surface-container)] flex flex-col gap-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-[13px] font-semibold truncate">{s.name}</div>
                        <div className="text-[11px] opacity-70 truncate">{s.country || "Global"} · {s.bitrate} kbps</div>
                      </div>
                      <button onClick={() => void toggleFavStation(s)} className="cursor-pointer shrink-0">
                        <Icon name={fav ? "round_favorite" : "round_favorite_border"} className={`w-4 h-4 ${fav ? "text-[var(--md-sys-color-primary)]" : "opacity-60"}`} />
                      </button>
                    </div>
                    <button onClick={() => void navigator.clipboard?.writeText(s.streamUrl).then(() => showToast("Stream URL copied"))} className="h-7 px-3 rounded-full text-[11px] bg-[var(--md-sys-color-surface-container-highest)] w-fit cursor-pointer">Copy Stream URL</button>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* AI COMPANION */}
        {tab === "ai" && (
          <M3ESegmentedGroup title={`AI Integration (${prefs.aiConfig.provider})`}>
            <div className="space-y-3">
              <textarea
                value={aiPrompt}
                onChange={(e) => setAiPrompt(e.target.value)}
                rows={3}
                className="w-full rounded-[18px] p-3.5 text-[13px] bg-[var(--md-sys-color-surface-container-highest)] outline-none resize-none"
                placeholder="Ask for a mood playlist, lyric translation, or song trivia…"
              />
              <button
                onClick={() => void runAiAssistant()}
                disabled={aiBusy}
                className="h-10 px-5 rounded-full text-[13px] font-semibold bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] cursor-pointer disabled:opacity-60"
              >
                {aiBusy ? "Generating…" : "Generate"}
              </button>
              {aiResult && (
                <pre className="whitespace-pre-wrap font-sans text-[13px] p-3.5 rounded-[18px] bg-[var(--md-sys-color-surface-container-highest)]/60 leading-relaxed">
                  {aiResult}
                </pre>
              )}
            </div>
          </M3ESegmentedGroup>
        )}

        {/* SELF-HOSTED SERVERS */}
        {tab === "servers" && (
          <div className="space-y-4">
            <M3ESegmentedGroup title="Navidrome / Subsonic Server">
              <div className="space-y-2.5">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <input value={navUrl} onChange={(e) => setNavUrl(e.target.value)} placeholder="https://music.example.com" className="h-9 px-3.5 rounded-full text-[12px] bg-[var(--md-sys-color-surface-container-highest)] outline-none" />
                  <input value={navUser} onChange={(e) => setNavUser(e.target.value)} placeholder="Username" className="h-9 px-3.5 rounded-full text-[12px] bg-[var(--md-sys-color-surface-container-highest)] outline-none" />
                  <input type="password" value={navPass} onChange={(e) => setNavPass(e.target.value)} placeholder="Password" className="h-9 px-3.5 rounded-full text-[12px] bg-[var(--md-sys-color-surface-container-highest)] outline-none" />
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button onClick={() => void testNavidrome()} className="h-8 px-4 rounded-full text-[12px] font-semibold bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] cursor-pointer">Test Connection</button>
                  {navStatus && <span className="text-[12px] opacity-80">{navStatus}</span>}
                </div>
                <div className="flex gap-2 pt-1">
                  <input value={navQuery} onChange={(e) => setNavQuery(e.target.value)} placeholder="Search remote tracks…" className="flex-1 h-9 px-3.5 rounded-full text-[12px] bg-[var(--md-sys-color-surface-container-highest)] outline-none" />
                  <button onClick={() => void searchNavidrome()} className="h-9 px-4 rounded-full text-[12px] bg-[var(--md-sys-color-surface-container-high)] cursor-pointer">Search</button>
                </div>
                {navTracks.length > 0 && (
                  <div className="space-y-1 max-h-40 overflow-y-auto">
                    {navTracks.map((t) => (
                      <div key={t.id} className="flex items-center justify-between text-[12px] px-2 py-1 rounded-xl bg-[var(--md-sys-color-surface-container-highest)]/50">
                        <span className="truncate">{t.title} — {t.artist}</span>
                        <button onClick={() => void navigator.clipboard?.writeText(t.streamUrl).then(() => showToast("Copied transcode stream URL"))} className="text-[10.5px] text-[var(--md-sys-color-primary)] cursor-pointer shrink-0">URL</button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </M3ESegmentedGroup>

            <M3ESegmentedGroup title="Jellyfin Music Server">
              <div className="space-y-2.5">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input value={jfUrl} onChange={(e) => setJfUrl(e.target.value)} placeholder="https://jellyfin.example.com" className="h-9 px-3.5 rounded-full text-[12px] bg-[var(--md-sys-color-surface-container-highest)] outline-none" />
                  <input type="password" value={jfKey} onChange={(e) => setJfKey(e.target.value)} placeholder="API Key (optional)" className="h-9 px-3.5 rounded-full text-[12px] bg-[var(--md-sys-color-surface-container-highest)] outline-none" />
                </div>
                <div className="flex items-center gap-2">
                  <button onClick={() => void testJellyfin()} className="h-8 px-4 rounded-full text-[12px] font-semibold bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] cursor-pointer">Test Jellyfin</button>
                  {jfStatus && <span className="text-[12px] opacity-80">{jfStatus}</span>}
                </div>
              </div>
            </M3ESegmentedGroup>
          </div>
        )}
      </div>
    </div>
  );
};
