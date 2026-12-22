"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Pause, Play } from "lucide-react";

type VoiceMessagePlayerProps = {
  src: string;
  duration?: number;
  seed?: string;
  compact?: boolean;
};

const PLAY_EVENT = "nexora-audio-play";
const SPEEDS = [1, 1.5, 2] as const;

function formatDuration(seconds: number) {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const total = Math.floor(seconds);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${secs.toString().padStart(2, "0")}`;
}

function buildWaveform(seed: string, count: number) {
  let hash = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const bars: number[] = [];
  for (let i = 0; i < count; i++) {
    hash ^= i * 31 + 17;
    hash = Math.imul(hash, 16777619);
    const normalized = ((hash >>> 0) % 100) / 100;
    bars.push(Math.round(24 + normalized * 76));
  }
  return bars;
}

export default function VoiceMessagePlayer({
  src,
  duration,
  seed,
  compact = false,
}: VoiceMessagePlayerProps) {
  const audioRef = useRef<HTMLAudioElement>(null);
  const waveRef = useRef<HTMLDivElement>(null);
  const instanceIdRef = useRef(
    `voice-${seed || ""}-${Math.random().toString(36).slice(2)}`
  );

  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [totalDuration, setTotalDuration] = useState(
    duration && Number.isFinite(duration) ? duration : 0
  );
  const [speedIndex, setSpeedIndex] = useState(0);
  const [failed, setFailed] = useState(false);

  const barCount = compact ? 22 : 28;
  const bars = useMemo(
    () => buildWaveform(seed || src, barCount),
    [seed, src, barCount]
  );

  useEffect(() => {
    setPlaying(false);
    setCurrentTime(0);
    setFailed(false);
    setTotalDuration(duration && Number.isFinite(duration) ? duration : 0);
  }, [src, duration]);

  useEffect(() => {
    const onOtherPlay = (event: Event) => {
      const custom = event as CustomEvent<string>;
      if (custom.detail !== instanceIdRef.current && audioRef.current && !audioRef.current.paused) {
        audioRef.current.pause();
      }
    };
    window.addEventListener(PLAY_EVENT, onOtherPlay);
    return () => {
      window.removeEventListener(PLAY_EVENT, onOtherPlay);
    };
  }, []);

  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.playbackRate = SPEEDS[speedIndex];
    }
  }, [speedIndex]);

  const togglePlay = async () => {
    const audio = audioRef.current;
    if (!audio || failed) return;

    if (audio.paused) {
      window.dispatchEvent(
        new CustomEvent(PLAY_EVENT, { detail: instanceIdRef.current })
      );
      try {
        await audio.play();
      } catch {
        setFailed(true);
      }
    } else {
      audio.pause();
    }
  };

  const handleSeek = (e: React.MouseEvent<HTMLDivElement>) => {
    const audio = audioRef.current;
    const wave = waveRef.current;
    if (!audio || !wave || !totalDuration) return;

    const rect = wave.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    const targetTime = ratio * totalDuration;
    audio.currentTime = targetTime;
    setCurrentTime(targetTime);
  };

  const cycleSpeed = () => {
    setSpeedIndex((i) => (i + 1) % SPEEDS.length);
  };

  const progress =
    totalDuration > 0 ? Math.min(1, Math.max(0, currentTime / totalDuration)) : 0;
  const activeBars = Math.round(progress * bars.length);

  return (
    <div className={`voice-player ${compact ? "voice-player-compact" : ""}`}>
      <audio
        ref={audioRef}
        src={src}
        preload="metadata"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => {
          setPlaying(false);
          setCurrentTime(0);
        }}
        onLoadedMetadata={(e) => {
          const d = e.currentTarget.duration;
          if (Number.isFinite(d) && d > 0) {
            setTotalDuration(d);
          }
        }}
        onDurationChange={(e) => {
          const d = e.currentTarget.duration;
          if (Number.isFinite(d) && d > 0) {
            setTotalDuration(d);
          }
        }}
        onTimeUpdate={(e) => {
          setCurrentTime(e.currentTarget.currentTime);
        }}
        onError={() => {
          setFailed(true);
          setPlaying(false);
        }}
      />

      <button
        type="button"
        className="voice-play-btn"
        onClick={togglePlay}
        aria-label={playing ? "To‘xtatish" : "Tinglash"}
        disabled={failed}
      >
        {playing ? <Pause size={15} /> : <Play size={15} className="voice-play-icon" />}
      </button>

      <div className="voice-body">
        <div
          ref={waveRef}
          className="voice-wave"
          onClick={handleSeek}
          role="slider"
          aria-label="Ovozli xabar jarayoni"
          aria-valuemin={0}
          aria-valuemax={Math.floor(totalDuration)}
          aria-valuenow={Math.floor(currentTime)}
          tabIndex={0}
          onKeyDown={(e) => {
            const audio = audioRef.current;
            if (!audio || !totalDuration) return;
            if (e.key === "ArrowRight") {
              audio.currentTime = Math.min(totalDuration, audio.currentTime + 2);
            } else if (e.key === "ArrowLeft") {
              audio.currentTime = Math.max(0, audio.currentTime - 2);
            }
          }}
        >
          {bars.map((height, idx) => (
            <span
              key={idx}
              className={`voice-bar ${idx < activeBars ? "active" : ""}`}
              style={{ height: `${height}%` }}
            />
          ))}
        </div>

        <div className="voice-meta">
          <span>
            {failed
              ? "Audio yuklab bo‘lmadi"
              : formatDuration(playing || currentTime > 0 ? currentTime : totalDuration)}
          </span>
          {!compact && !failed && (
            <button
              type="button"
              className="voice-speed"
              onClick={cycleSpeed}
              title="Tezlikni o‘zgartirish"
            >
              {SPEEDS[speedIndex]}x
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
