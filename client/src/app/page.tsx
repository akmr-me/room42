import React from "react";

export default function Room42Landing() {
  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-900 via-slate-800 to-slate-900 flex items-center justify-center p-4">
      <div className="max-w-4xl w-full text-center">
        {/* Header */}
        <div className="mb-16">
          <h1 className="text-6xl font-bold text-white mb-4 tracking-tight">
            Room<span className="text-blue-400">42</span>
          </h1>
          <p className="text-xl text-slate-300 max-w-2xl mx-auto leading-relaxed">
            Connect instantly with WebRTC. Stream between two users while others
            watch the conversation unfold.
          </p>
        </div>

        {/* Action Cards */}
        <div className="grid md:grid-cols-2 gap-8 mb-16">
          {/* Stream Card */}
          <div className="group relative">
            <div className="absolute inset-0 bg-gradient-to-r from-blue-500 to-purple-600 rounded-2xl blur opacity-20 group-hover:opacity-30 transition-opacity"></div>
            <div className="relative bg-slate-800/50 backdrop-blur-sm h-[360px] border border-slate-700 rounded-2xl p-8 hover:border-blue-500/50 transition-all duration-300 hover:transform hover:scale-105">
              <div className="flex items-center justify-center w-16 h-16 bg-blue-500/20 rounded-full mb-6 mx-auto text-white">
                👥
              </div>
              <h2 className="text-2xl font-semibold text-white mb-4">
                Start Streaming
              </h2>
              <p className="text-slate-300 mb-8 leading-relaxed">
                Create a direct connection between two users. Perfect for
                interviews, conversations, or collaborative sessions.
              </p>
              <a
                href="/stream"
                className="inline-flex items-center gap-2 bg-blue-600 hover:bg-blue-700 text-white px-8 py-3 rounded-full font-medium transition-colors group"
              >
                Go Live➡️
              </a>
            </div>
          </div>

          {/* Watch Card */}
          <div className="group relative">
            <div className="absolute inset-0 bg-gradient-to-r from-purple-500 to-pink-600 rounded-2xl blur opacity-20 group-hover:opacity-30 transition-opacity"></div>
            <div className="relative bg-slate-800/50 backdrop-blur-sm h-[360px] border border-slate-700 rounded-2xl p-8 hover:border-purple-500/50 transition-all duration-300 hover:transform hover:scale-105">
              <div className="flex items-center justify-center w-16 h-16 bg-purple-500/20 rounded-full mb-6 mx-auto">
                👁️
              </div>
              <h2 className="text-2xl font-semibold text-white mb-4">
                Watch Stream
              </h2>
              <p className="text-slate-300 mb-8 leading-relaxed">
                Join as a viewer to watch live interactions. Multiple viewers
                can observe the conversation in real-time.
              </p>
              {/* <p>another line</p> */}
              <a
                href="/watch"
                className="inline-flex items-center gap-2 bg-purple-600 hover:bg-purple-700 text-white px-8 py-3 rounded-full font-medium transition-colors group"
              >
                Watch Now ➡️
              </a>
            </div>
          </div>
        </div>

        {/* Features */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 text-slate-400 text-sm">
          <div className="flex items-center justify-center gap-2">
            <div className="w-2 h-2 bg-green-400 rounded-full"></div>
            WebRTC Direct Connection
          </div>
          <div className="flex items-center justify-center gap-2">
            <div className="w-2 h-2 bg-blue-400 rounded-full"></div>
            Real-time Streaming
          </div>
          <div className="flex items-center justify-center gap-2">
            <div className="w-2 h-2 bg-purple-400 rounded-full"></div>
            Multi-viewer Support
          </div>
        </div>

        {/* Footer */}
        <div className="mt-16 pt-8 border-t border-slate-700">
          <p className="text-slate-500 text-sm">
            Built for seamless peer-to-peer communication
          </p>
        </div>
      </div>
    </div>
  );
}
