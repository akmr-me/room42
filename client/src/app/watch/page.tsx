"use client";
import React, { useState, useEffect, useRef, useCallback } from "react";
import Hls from "hls.js";

const HLS_STREAM_URL = `${
  process.env.NEXT_PUBLIC_HLS_BASE_URL || "http://localhost:8000"
}/hls/combination/stream.m3u8`;

interface HLSVideoPlayerProps {
  streamUrl: string;
  peerId: string;
}

const HLSVideoPlayer: React.FC<HLSVideoPlayerProps> = ({
  streamUrl,
  peerId,
}) => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const hlsRef = useRef<Hls | null>(null);

  useEffect(() => {
    const videoElement = videoRef.current;
    if (!videoElement) return;

    const initializeHLS = () => {
      if (Hls.isSupported()) {
        const hls = new Hls({
          enableWorker: true,
          lowLatencyMode: true,
          liveSyncDuration: 1.0,
          maxBufferLength: 2,
        });

        hlsRef.current = hls;
        hls.loadSource(streamUrl);
        hls.attachMedia(videoElement);

        hls.on(Hls.Events.MANIFEST_PARSED, () => {
          console.log(`HLS stream loaded for peer ${peerId}`);
          videoElement.play().catch(console.error);
        });

        hls.on(Hls.Events.ERROR, (event, data) => {
          console.error(`HLS error for peer ${peerId}:`, data);

          if (data.fatal) {
            switch (data.type) {
              case Hls.ErrorTypes.NETWORK_ERROR:
                hls.startLoad();
                break;
              case Hls.ErrorTypes.MEDIA_ERROR:
                hls.recoverMediaError();
                break;
              default:
                hls.destroy();
                break;
            }
          }
        });
      } else if (videoElement.canPlayType("application/vnd.apple.mpegurl")) {
        // Safari native HLS support
        videoElement.src = streamUrl;
        videoElement.play().catch(console.error);
      } else {
        console.error(`HLS not supported for peer ${peerId}`);
      }
    };

    initializeHLS();

    return () => {
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
    };
  }, [streamUrl, peerId]);

  return (
    <div className="w-full max-w-4xl mx-auto p-4">
      <div className="mb-4">
        <h3 className="text-lg md:text-xl font-semibold text-white">
          Live Stream for Peer: {peerId}
        </h3>
      </div>
      <div className="relative w-full aspect-video bg-black rounded-lg overflow-hidden shadow-lg">
        <video
          ref={videoRef}
          controls
          autoPlay
          muted
          playsInline
          className="w-full h-full object-contain"
        />
      </div>
    </div>
  );
};

type StreamStatus = "connecting" | "live" | "offline" | "error";

export default function WatchPage() {
  const [viewerCount] = useState(1);
  const [streamStatus] = useState<StreamStatus>("connecting");

  const getStreamStatusConfig = useCallback((status: StreamStatus) => {
    const configs = {
      live: { color: "bg-red-500", text: "LIVE" },
      connecting: { color: "bg-yellow-500", text: "CONNECTING" },
      offline: { color: "bg-gray-500", text: "OFFLINE" },
      error: { color: "bg-red-600", text: "ERROR" },
    };
    return configs[status];
  }, []);

  const statusConfig = getStreamStatusConfig(streamStatus);

  return (
    <div className="min-h-screen bg-gray-900 text-white">
      <header className="bg-gray-800 px-4 sm:px-6 py-4 border-b border-gray-700">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="flex flex-col sm:flex-row sm:items-center gap-3 sm:gap-4">
            <h1 className="text-lg sm:text-xl font-semibold">
              Room42 Live Stream
            </h1>
            <div className="flex items-center gap-3">
              <span
                className={`px-3 py-1 rounded-full text-xs font-bold text-white ${statusConfig.color}`}
              >
                {statusConfig.text}
              </span>
              <div className="flex items-center gap-1 text-sm text-gray-400">
                <span>👁️</span>
                <span className="hidden xs:inline">{viewerCount} watching</span>
                <span className="xs:hidden">{viewerCount}</span>
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2 sm:gap-3 self-end sm:self-auto">
            <button
              className="p-2 hover:bg-gray-700 rounded-lg transition-colors"
              aria-label="More options"
            >
              ⋮
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1">
        <HLSVideoPlayer streamUrl={HLS_STREAM_URL} peerId="xyz" />
      </main>
    </div>
  );
}
