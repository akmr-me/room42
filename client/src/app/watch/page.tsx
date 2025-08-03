"use client";
import React, { useState, useEffect, useRef } from "react";
// components/HLSVideoPlayer.tsx
// import React, { useRef, useEffect } from "react";
import Hls from "hls.js";

interface HLSVideoPlayerProps {
  streamUrl: string; // The URL to your .m3u8 playlist (e.g., /hls/5008/stream.m3u8)
  peerId: string; // To uniquely identify the stream/player
}

const HLSVideoPlayer: React.FC<HLSVideoPlayerProps> = ({
  streamUrl,
  peerId,
}) => {
  const videoRef = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    const videoElement = videoRef.current;
    if (!videoElement) return;

    // Check if HLS is supported
    if (Hls.isSupported()) {
      const hls = new Hls({
        enableWorker: true,
        // lowLatencyMode: true, // 👈 Try enabling this
        // // liveSyncDuration: 1.0, // Target to stay ~1s behind live edge
        // // liveMaxLatencyDuration: 1.5, // Max tolerated latency
        // maxBufferLength: 2, // Reduce buffer to stay closer to live
        // maxLiveSyncPlaybackRate: 1.5, // Allows speeding up if player is behind
      });
      // const hls = new Hls();
      hls.loadSource(streamUrl);
      hls.attachMedia(videoElement);
      hls.on(Hls.Events.MANIFEST_PARSED, () => {
        console.log(`HLS stream loaded for peer ${peerId}: ${streamUrl}`);
        videoElement.play().catch((error) => {
          console.error(`Error playing HLS stream for peer ${peerId}:`, error);
        });
      });

      // Handle HLS errors
      hls.on(Hls.Events.ERROR, (event, data) => {
        console.error(
          `HLS.js error for peer ${peerId}: ${event} - ${data.details}`,
          data
        );
        if (data.fatal) {
          switch (data.type) {
            case Hls.ErrorTypes.NETWORK_ERROR:
              console.error("Fatal network error, trying to recover...");
              hls.startLoad();
              break;
            case Hls.ErrorTypes.MEDIA_ERROR:
              console.error("Fatal media error, trying to recover...");
              hls.recoverMediaError();
              break;
            default:
              hls.destroy();
              break;
          }
        }
      });

      return () => {
        if (hls) {
          hls.destroy();
        }
      };
    } else if (videoElement.canPlayType("application/vnd.apple.mpegurl")) {
      // Native HLS support (Safari)
      videoElement.src = streamUrl;
      console.log(`Native HLS stream loaded for peer ${peerId}: ${streamUrl}`);
      videoElement.play().catch((error) => {
        console.error(
          `Error playing native HLS stream for peer ${peerId}:`,
          error
        );
      });
    } else {
      console.error(`HLS is not supported in this browser for peer ${peerId}.`);
    }
  }, [streamUrl, peerId]); // Re-run effect if streamUrl or peerId changes

  return (
    <div>
      <h3>Live Stream for Peer: {peerId}</h3>
      <video
        ref={videoRef}
        controls // Show video controls (play, pause, volume)
        autoPlay // Attempt to autoplay
        muted // Mute by default to allow autoplay in most browsers
        playsInline // Important for mobile devices
        style={{ width: "100%", maxWidth: "640px", backgroundColor: "black" }}
      />
    </div>
  );
};

// export default HLSVideoPlayer;

export default function WatchPage() {
  const [isPlaying, setIsPlaying] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [volume, setVolume] = useState(100);
  const [isLive, setIsLive] = useState(true);
  const [viewerCount, setViewerCount] = useState(1);
  const [streamStatus, setStreamStatus] = useState("connecting");
  const [quality, setQuality] = useState("auto");
  const [showControls, setShowControls] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(false);

  const videoRef = useRef(null);
  const playerContainerRef = useRef(null);
  const controlsTimeoutRef = useRef(null);

  // HLS stream URL (in production, this would be your actual HLS endpoint)
  const hlsStreamUrl = "https://demo-streams.jwplayer.com/bipbop/master.m3u8";

  useEffect(() => {
    initializeHLSPlayer();

    // Simulate viewer count updates
    const viewerInterval = setInterval(() => {
      setViewerCount((prev) => prev + Math.floor(Math.random() * 3) - 1);
    }, 5000);

    return () => {
      clearInterval(viewerInterval);
      if (controlsTimeoutRef.current) {
        clearTimeout(controlsTimeoutRef.current);
      }
    };
  }, []);

  const initializeHLSPlayer = async () => {
    try {
      setStreamStatus("connecting");

      // In a real implementation, you'd use hls.js library:
      // if (Hls.isSupported()) {
      //   const hls = new Hls();
      //   hls.loadSource(hlsStreamUrl);
      //   hls.attachMedia(videoRef.current);
      // }

      // For demo purposes, we'll simulate HLS loading
      setTimeout(() => {
        setStreamStatus("live");
        setIsLive(true);
      }, 2000);
    } catch (error) {
      console.error("Error initializing HLS player:", error);
      setStreamStatus("error");
    }
  };

  const togglePlay = () => {
    if (videoRef.current) {
      if (isPlaying) {
        videoRef.current.pause();
      } else {
        videoRef.current.play();
      }
      setIsPlaying(!isPlaying);
    }
  };

  const toggleMute = () => {
    if (videoRef.current) {
      videoRef.current.muted = !isMuted;
      setIsMuted(!isMuted);
    }
  };

  const handleVolumeChange = (e) => {
    const newVolume = parseInt(e.target.value);
    setVolume(newVolume);
    if (videoRef.current) {
      videoRef.current.volume = newVolume / 100;
    }
  };

  const toggleFullscreen = () => {
    if (!isFullscreen) {
      if (playerContainerRef.current.requestFullscreen) {
        playerContainerRef.current.requestFullscreen();
      }
    } else {
      if (document.exitFullscreen) {
        document.exitFullscreen();
      }
    }
    setIsFullscreen(!isFullscreen);
  };

  const handleMouseMove = () => {
    setShowControls(true);
    if (controlsTimeoutRef.current) {
      clearTimeout(controlsTimeoutRef.current);
    }
    controlsTimeoutRef.current = setTimeout(() => {
      setShowControls(false);
    }, 3000);
  };

  const getStreamStatusColor = () => {
    switch (streamStatus) {
      case "live":
        return "bg-red-500";
      case "connecting":
        return "bg-yellow-500";
      case "offline":
        return "bg-gray-500";
      case "error":
        return "bg-red-600";
      default:
        return "bg-gray-500";
    }
  };

  const getStreamStatusText = () => {
    switch (streamStatus) {
      case "live":
        return "LIVE";
      case "connecting":
        return "CONNECTING";
      case "offline":
        return "OFFLINE";
      case "error":
        return "ERROR";
      default:
        return "LOADING";
    }
  };

  return (
    <div className="min-h-screen bg-gray-900 text-white">
      {/* Header */}
      <div className="bg-gray-800 px-6 py-4 border-b border-gray-700">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-4">
            <h1 className="text-xl font-semibold">Room42 Live Stream</h1>
            <div className="flex items-center gap-2">
              <div
                className={`px-2 py-1 rounded text-xs font-bold text-white ${getStreamStatusColor()}`}
              >
                {getStreamStatusText()}
              </div>
              <div className="flex items-center gap-1 text-sm text-gray-400">
                <p>👁️</p> {viewerCount} watching
              </div>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <button className="p-2 hover:bg-gray-700 rounded-lg transition-colors">
              <p>🔁</p>
            </button>
            <button className="p-2 hover:bg-gray-700 rounded-lg transition-colors">
              ⋮
            </button>
          </div>
        </div>
      </div>
      <HLSVideoPlayer
        streamUrl="http://localhost:8000/hls/combination/stream.m3u8"
        peerId="xyz"
      />

      <div className="flex flex-col lg:flex-row flex-1">
        {/* Video Player */}
        <div className="flex-1 bg-black">
          <div
            ref={playerContainerRef}
            className="relative w-full aspect-video bg-black group"
            onMouseMove={handleMouseMove}
            onMouseLeave={() => setShowControls(false)}
          >
            {/* Video Element */}
            <video
              ref={videoRef}
              className="w-full h-full object-contain"
              playsInline
              onPlay={() => setIsPlaying(true)}
              onPause={() => setIsPlaying(false)}
            />

            {/* Stream Overlay */}
            {streamStatus === "connecting" && (
              <div className="absolute inset-0 flex items-center justify-center bg-black/50">
                <div className="text-center">
                  <div className="animate-spin w-8 h-8 border-2 border-white border-t-transparent rounded-full mx-auto mb-4"></div>
                  <p className="text-white">Connecting to live stream...</p>
                </div>
              </div>
            )}

            {streamStatus === "offline" && (
              <div className="absolute inset-0 flex items-center justify-center bg-black">
                <div className="text-center">
                  <p>🧑‍🤝‍🧑</p>
                  <p className="text-white text-lg mb-2">Stream is offline</p>
                  <p className="text-gray-400">
                    The streamers are not currently live
                  </p>
                </div>
              </div>
            )}

            {/* Live Indicator */}
            {isLive && streamStatus === "live" && (
              <div className="absolute top-4 left-4 bg-red-500 text-white px-3 py-1 rounded-full text-sm font-semibold animate-pulse">
                🔴 LIVE
              </div>
            )}

            {/* Video Controls */}
            <div
              className={`absolute bottom-0 left-0 right-0 bg-gradient-to-t from-black/80 to-transparent p-4 transition-opacity duration-300 ${
                showControls ? "opacity-100" : "opacity-0"
              }`}
            >
              <div className="flex items-center gap-4">
                {/* Play/Pause */}
                <button
                  onClick={togglePlay}
                  className="p-2 hover:bg-white/20 rounded-full transition-colors"
                >
                  {isPlaying ? <p>⏸️</p> : <p>▶️</p>}
                </button>

                {/* Volume */}
                <div className="flex items-center gap-2">
                  <button
                    onClick={toggleMute}
                    className="p-2 hover:bg-white/20 rounded-full transition-colors"
                  >
                    {isMuted ? <p> 🔇</p> : <p>🔊</p>}
                  </button>
                  <input
                    type="range"
                    min="0"
                    max="100"
                    value={volume}
                    onChange={handleVolumeChange}
                    className="w-20 h-1 bg-gray-600 rounded-lg appearance-none slider"
                  />
                </div>

                <div className="flex-1"></div>

                {/* Quality */}
                <select
                  value={quality}
                  onChange={(e) => setQuality(e.target.value)}
                  className="bg-black/50 text-white px-2 py-1 rounded text-sm border border-gray-600"
                >
                  <option value="auto">Auto</option>
                  <option value="1080p">1080p</option>
                  <option value="720p">720p</option>
                  <option value="480p">480p</option>
                  <option value="360p">360p</option>
                </select>

                {/* Settings */}
                <button className="p-2 hover:bg-white/20 rounded-full transition-colors">
                  <p>⚙️</p>
                </button>

                {/* Fullscreen */}
                <button
                  onClick={toggleFullscreen}
                  className="p-2 hover:bg-white/20 rounded-full transition-colors"
                >
                  <p>🗖</p>
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Chat/Info Panel */}
        <div className="w-full lg:w-96 bg-gray-800 border-l border-gray-700">
          {/* Stream Info */}
          <div className="p-4 border-b border-gray-700">
            <h2 className="font-semibold mb-2">Room42 Live Session</h2>
            <p className="text-sm text-gray-400">
              Watch two users interact in real-time
            </p>
            <div className="flex items-center gap-4 mt-3 text-sm text-gray-400">
              <div className="flex items-center gap-1">
                <p>👁️</p>
                {viewerCount} viewers
              </div>
              <div className="flex items-center gap-1">🧑‍🤝‍🧑 2 streamers</div>
            </div>
          </div>

          {/* Interaction Buttons */}
          <div className="p-4 border-b border-gray-700">
            <div className="flex gap-2">
              <button className="flex-1 bg-red-600 hover:bg-red-700 text-white py-2 px-4 rounded-lg flex items-center justify-center gap-2 transition-colors">
                <p>💓</p>
                Like
              </button>
              <button className="flex-1 bg-blue-600 hover:bg-blue-700 text-white py-2 px-4 rounded-lg flex items-center justify-center gap-2 transition-colors">
                <p>🔁</p>
                Share
              </button>
            </div>
          </div>

          {/* Live Chat */}
          <div className="flex-1 flex flex-col">
            <div className="p-4 border-b border-gray-700">
              <h3 className="font-medium flex items-center gap-2">
                💬 Live Chat
              </h3>
            </div>

            <div className="flex-1 p-4 text-sm text-gray-400">
              <p>Chat is currently disabled for viewers</p>
              <p className="mt-2">
                Watch the live interaction between streamers!
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
