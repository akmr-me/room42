"use client";

import { usePeer } from "@/context/Peer";
import { useSocket } from "@/context/Socket";
import { useEffect, useRef, useState, useCallback } from "react";

export default function Page() {
  const { socket } = useSocket();
  const {
    createDevice,
    createRecvTransport,
    createSendTransport,
    recvTransport,
    sendTransport,
    device,
    cleanup: cleanupPeer,
    roomId,
  } = usePeer();
  console.log("device", device);
  console.log("recvTransport", recvTransport);
  const [isVideoOn, setIsVideoOn] = useState(true);
  const [isAudioOn, setIsAudioOn] = useState(true);
  const [isConnected, setIsConnected] = useState(false);
  const [isConnecting, setIsConnecting] = useState(false);
  const [connectionStatus, setConnectionStatus] = useState(
    "Waiting for connection..."
  );
  const [isLive, setIsLive] = useState(false);
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [hasMediaPermissions, setHasMediaPermissions] = useState(false);
  const [permissionRequested, setPermissionRequested] = useState(false);
  const [existingProducers, setExistingProducers] = useState([]);

  const localVideoRef = useRef<HTMLVideoElement>(null);
  const remoteVideoRef = useRef<HTMLVideoElement>(null);
  const videoProducerRef = useRef(null);
  const audioProducerRef = useRef(null);
  const consumersRef = useRef(new Map());
  const cleanupCallbacksRef = useRef([]);

  type ProducerType = {
    producerId: string;
    peerId: string;
    kind: "audio" | "video" | string;
  };

  // Cleanup function
  const cleanup = useCallback(() => {
    console.log("Starting cleanup...");

    // Stop local stream
    if (localStream) {
      localStream.getTracks().forEach((track) => {
        try {
          track.stop();
          console.log(`Stopped ${track.kind} track`);
        } catch (err) {
          console.warn(`Error stopping ${track.kind} track:`, err);
        }
      });
      setLocalStream(null);
    }

    // Clear video elements
    if (localVideoRef.current) {
      localVideoRef.current.srcObject = null;
    }
    if (remoteVideoRef.current) {
      remoteVideoRef.current.srcObject = null;
    }

    // Close producers
    if (videoProducerRef.current) {
      try {
        videoProducerRef.current.close();
        console.log("Video producer closed");
      } catch (err) {
        console.warn("Error closing video producer:", err);
      }
      videoProducerRef.current = null;
    }

    if (audioProducerRef.current) {
      try {
        audioProducerRef.current.close();
        console.log("Audio producer closed");
      } catch (err) {
        console.warn("Error closing audio producer:", err);
      }
      audioProducerRef.current = null;
    }

    // Close consumers
    consumersRef.current.forEach((consumer, id) => {
      try {
        consumer.close();
        console.log(`Consumer ${id} closed`);
      } catch (err) {
        console.warn(`Error closing consumer ${id}:`, err);
      }
    });
    consumersRef.current.clear();

    // Run cleanup callbacks
    cleanupCallbacksRef.current.forEach((callback) => {
      try {
        callback();
      } catch (err) {
        console.warn("Error in cleanup callback:", err);
      }
    });
    cleanupCallbacksRef.current = [];

    // Cleanup peer context
    if (cleanupPeer) {
      cleanupPeer();
    }

    // Remove socket listeners
    if (socket) {
      socket.off("stream", handleNewProducer);
      socket.off("disconnect", handleSocketDisconnect);
      socket.off("connect_error", handleSocketError);
    }

    setRemoteStream(null);
    setError(null);
  }, [localStream, socket, cleanupPeer]);

  // Request media permissions
  const requestMediaPermissions = async () => {
    if (permissionRequested) return hasMediaPermissions;

    setPermissionRequested(true);
    setError(null);

    try {
      // Request permissions by trying to get user media
      const stream = await navigator.mediaDevices.getUserMedia({
        video: true,
        audio: true,
      });

      // Stop the test stream immediately
      stream.getTracks().forEach((track) => track.stop());

      setHasMediaPermissions(true);
      setConnectionStatus("Media permissions granted");
      return true;
    } catch (err) {
      console.error("Media permission error:", err);
      let errorMessage = "Media access denied. ";

      if (err.name === "NotAllowedError") {
        errorMessage +=
          "Please allow camera and microphone access in your browser settings.";
      } else if (err.name === "NotFoundError") {
        errorMessage += "No camera or microphone found.";
      } else if (err.name === "NotReadableError") {
        errorMessage += "Camera or microphone is already in use.";
      } else {
        errorMessage += err.message || "Unknown error occurred.";
      }

      setError(errorMessage);
      setHasMediaPermissions(false);
      return false;
    }
  };

  const handleSocketError = useCallback((error: Error) => {
    console.error("Socket connection error:", error);
    setError("Connection failed. Please check your internet connection.");
    setIsConnecting(false);
    setIsLive(false);
    setConnectionStatus("Connection failed");
  }, []);

  const handleSocketDisconnect = useCallback((reason: string) => {
    console.log("Socket disconnected:", reason);
    setIsConnected(false);
    setIsConnecting(false);
    setIsLive(false);
    setConnectionStatus("Disconnected");
    setError("Connection lost. Attempting to reconnect...");
  }, []);

  // Setup socket listeners
  useEffect(() => {
    if (!socket) return;

    socket.on("connect_error", handleSocketError);
    socket.on("disconnect", handleSocketDisconnect);

    return () => {
      socket.off("connect_error", handleSocketError);
      socket.off("disconnect", handleSocketDisconnect);
    };
  }, [socket, handleSocketError, handleSocketDisconnect]);

  const handleNewProducer = async ({
    producerId,
    peerId,
    kind,
  }: ProducerType) => {
    console.log("new producer is loaded", recvTransport, device);
    try {
      await consume({ producerId, peerId, kind });
    } catch (err) {
      console.error("Error handling new producer:", err);
      setError(`Failed to receive ${kind} stream from peer`);
    }
  };

  const consume = async ({ producerId, peerId, kind }: ProducerType) => {
    console.log(
      "consume called",
      producerId,
      peerId,
      kind,
      device,
      recvTransport
    );
    if (!device || !recvTransport) {
      console.log("Device and transport not found");
      setError("Not ready to receive streams. Please try reconnecting.");
      return;
    }

    try {
      // Consumer
      socket.emit(
        "consume",
        {
          transportId: recvTransport.id,
          producerId: producerId,
          peerId: socket.id,
          rtpCapabilities: device.rtpCapabilities,
        },
        async (response) => {
          try {
            console.log("consume response", response);
            if (response.error) {
              console.error("Error consuming:", response.error);
              setError(`Failed to consume ${kind} stream: ${response.error}`);
              return;
            }

            const { consumerData } = response;
            console.log("consumerData", consumerData);

            const consumer = await recvTransport.consume({
              id: consumerData.id,
              producerId: consumerData.producerId,
              kind: consumerData.kind,
              rtpParameters: consumerData.rtpParameters,
            });

            // Store consumer for cleanup
            consumersRef.current.set(consumer.id, consumer);
            console.log("consumer created", consumer);

            // await consumer.resume();
            console.log("after consumer resume");
            const { track } = consumer;
            const remoteStream = new MediaStream([track]);
            if (remoteStream && remoteStream.getVideoTracks().length > 0) {
              console.log("✅ Stream contains video.");
            } else {
              console.log("❌ No video track in stream.");
            }
            // remoteStream.addTrack(consumer.track);
            console.log("track", consumer.track, track);
            console.log({ remoteStream, remoteVideoRef });

            if (kind === "video") {
              setRemoteStream(remoteStream);
              if (remoteVideoRef.current) {
                remoteVideoRef.current.srcObject = remoteStream;
              }
            } else if (kind === "audio") {
              // For audio, we need to add it to existing stream or create new one
              if (remoteVideoRef.current && remoteVideoRef.current.srcObject) {
                remoteVideoRef.current.srcObject.addTrack(consumer.track);
              } else {
                setRemoteStream(remoteStream);
                if (remoteVideoRef.current) {
                  remoteVideoRef.current.srcObject = remoteStream;
                }
              }
            }
            socket.emit("consumer-resume", { consumerId: consumerData.id });
          } catch (err) {
            console.error("Error in consume callback:", err);
            setError(`Failed to process ${kind} stream`);
          }
        }
      );
    } catch (err) {
      console.error("Error in consume function:", err);
      setError(`Failed to request ${kind} stream`);
    }
  };
  console.log({ remoteStream, remoteVideoRef });

  useEffect(() => {
    if (sendTransport && (isVideoOn || isAudioOn)) {
      startMedia(sendTransport);
    }
  }, [sendTransport, isVideoOn, isAudioOn]);
  const startMedia = async (sendTransport) => {
    if (!sendTransport) {
      setError("Not ready to send media. Please try reconnecting.");
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: true,
        audio: true,
      });

      if (localVideoRef.current) {
        localVideoRef.current.srcObject = stream;
      }
      setLocalStream(stream);

      if (isVideoOn) {
        const videoTrack = stream.getVideoTracks()[0];
        if (videoTrack) {
          const videoProducer = await sendTransport.produce({
            track: videoTrack,
          });
          videoProducerRef.current = videoProducer;
        }
      }

      if (isAudioOn) {
        const audioTrack = stream.getAudioTracks()[0];
        if (audioTrack) {
          const audioProducer = await sendTransport.produce({
            track: audioTrack,
          });
          audioProducerRef.current = audioProducer;
        }
      }
    } catch (err) {
      console.error("Error starting media:", err);
      setError("Failed to access camera/microphone. Please check permissions.");
    }
  };

  const getLocalAudioStreamAndTrack = async () => {
    try {
      const audioStream = await navigator.mediaDevices.getUserMedia({
        audio: true,
      });
      const audioTrack = audioStream.getAudioTracks()[0];
      return audioTrack;
    } catch (err) {
      console.error("Error getting audio track:", err);
      throw new Error("Failed to access microphone");
    }
  };

  const leaveRoom = () => {
    if (!socket) return;

    socket.emit("leave-stream", (response) => {
      if (response && response.error) {
        console.error("Error leaving room:", response.error);
        setError("Failed to leave room properly");
        return;
      }

      // Reset state
      setIsConnected(false);
      setIsConnecting(false);
      setConnectionStatus("Left room");

      // Cleanup will be handled by the cleanup function
      cleanup();
    });
  };

  const stopMedia = () => {
    cleanup();
  };

  const startCall = async () => {
    if (!hasMediaPermissions) {
      const granted = await requestMediaPermissions();
      if (!granted) return;
    }

    console.log("Starting call...");
    setIsConnecting(true);
    setError(null);
    setConnectionStatus("Connecting...");

    const userId = localStorage.getItem("user_id");

    try {
      socket.emit(
        "stream",
        {
          peerId: userId,
        },
        async (response) => {
          console.log("Received stream response:", response);
          try {
            if (response.error) {
              console.log("Error while starting stream:", response.error);
              setError(`Failed to start stream: ${response.error}`);
              setIsConnecting(false);
              setConnectionStatus("Connection failed");
              return;
            }

            const {
              sendTransportOptions,
              recvTransportOptions,
              rtpCapabilities,
              peerIds,
              existingProducers,
            } = response;

            console.log("Received stream response:", response);

            const newDevice = await createDevice(rtpCapabilities);
            console.log(newDevice, rtpCapabilities);
            const newSentTransport = createSendTransport(
              newDevice,
              sendTransportOptions
            );
            const newRecvTransport = createRecvTransport(
              newDevice,
              recvTransportOptions
            );

            console.log({ newDevice, newSentTransport, newRecvTransport });

            // Add cleanup callback for transports
            cleanupCallbacksRef.current.push(() => {
              try {
                if (newSentTransport && !newSentTransport.closed)
                  newSentTransport.close();
                if (newRecvTransport && !newRecvTransport.closed)
                  newRecvTransport.close();
              } catch (err) {
                console.warn("Error closing transports:", err);
              }
            });

            // socket.on("stream", handleNewProducer);
            // socket.on("new-produce", handleNewProducer);

            // Get audio track and produce
            const audioTrack = await getLocalAudioStreamAndTrack();
            const newAudioProducer = await newSentTransport.produce({
              track: audioTrack,
            });
            audioProducerRef.current = newAudioProducer;

            // Consume existing producers
            console.log({ existingProducers });
            setExistingProducers(existingProducers);
            // for (const producerInfo of existingProducers) {
            //   await consume(producerInfo);
            // }

            setIsConnected(true);
            setIsConnecting(false);
            setConnectionStatus("Connected");

            // Start media after successful connection
            // await startMedia(newSentTransport);
          } catch (err) {
            console.error("Error in stream callback:", err);
            setError("Failed to establish connection");
            setIsConnecting(false);
            setConnectionStatus("Connection failed");
          }
        }
      );
    } catch (err) {
      console.error("Error starting call:", err);
      setError("Failed to start call");
      setIsConnecting(false);
      setConnectionStatus("Failed to start");
    }
  };
  useEffect(() => {
    return () => {
      localStream?.getTracks().forEach((track) => track.stop());
    };
  }, []);
  useEffect(() => {
    if (existingProducers.length && device && recvTransport) {
      for (const producerInfo of existingProducers) {
        consume(producerInfo);
      }
    }
  }, [existingProducers]);

  useEffect(() => {
    socket.on("new-producer", handleNewProducer);
    return () => {
      socket.off("new-producer", handleNewProducer);
    };
  }, [device, recvTransport]);

  const toggleVideo = async () => {
    if (!localStream) return;

    const videoTrack = localStream.getVideoTracks()[0];

    if (isVideoOn) {
      // Turn off video
      if (videoTrack) {
        videoTrack.stop();
      }
      if (videoProducerRef.current) {
        try {
          await videoProducerRef.current.close();
          videoProducerRef.current = null;
        } catch (err) {
          console.warn("Error closing video producer:", err);
        }
      }
    } else {
      // Turn on video
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: true,
        });
        const newVideoTrack = stream.getVideoTracks()[0];

        if (localVideoRef.current && localVideoRef.current.srcObject) {
          localVideoRef.current.srcObject.addTrack(newVideoTrack);
        }

        if (sendTransport) {
          const videoProducer = await sendTransport.produce({
            track: newVideoTrack,
          });
          videoProducerRef.current = videoProducer;
        }
      } catch (err) {
        console.error("Error turning on video:", err);
        setError("Failed to turn on camera");
        return;
      }
    }

    setIsVideoOn(!isVideoOn);
  };
  console.log({ isVideoOn });
  const toggleAudio = () => {
    if (!localStream) return;

    const audioTrack = localStream.getAudioTracks()[0];
    if (audioTrack) {
      audioTrack.enabled = !isAudioOn;
    }

    setIsAudioOn(!isAudioOn);
  };

  const endCall = () => {
    console.log("Ending call...");
    leaveRoom();
    stopMedia();
    cleanup();
  };

  const handleGoLive = () => {
    const userId = localStorage.getItem("user_id");
    socket.emit("go-live", { peerId: userId }, (response) => {
      if (response && response.error) {
        console.error("Error going live:", response.error);
        setError("Failed to go live " + response.error);
        return;
      }

      console.log("Successfully went live");
      setIsLive(true);
      setConnectionStatus("Broadcasting...");
    });
  };

  return (
    <div className="min-h-screen bg-gray-900 text-white">
      {/* Header */}
      <div className="bg-gray-800 px-6 py-4 border-b border-gray-700">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <h1 className="text-xl font-semibold">Room42 Stream</h1>
            <div className="flex items-center gap-2 text-sm text-gray-400">
              <div
                className={`w-2 h-2 rounded-full ${
                  isConnected
                    ? "bg-green-400"
                    : isConnecting
                    ? "bg-yellow-400"
                    : "bg-gray-400"
                }`}
              ></div>
              {connectionStatus}
            </div>
          </div>
          <div className="flex items-center gap-2 text-sm text-gray-400">
            🧑‍🤝‍🧑
            {isConnected ? "2" : "1"} participant{isConnected ? "s" : ""}
          </div>
        </div>
      </div>

      {/* Error Display */}
      {error && (
        <div className="bg-red-900/50 border border-red-700 px-6 py-3 mx-6 mt-4 rounded-lg">
          <div className="flex items-center gap-2">
            <span className="text-red-400">⚠️</span>
            <p className="text-red-200">{error}</p>
            <button
              onClick={() => setError(null)}
              className="ml-auto text-red-400 hover:text-red-300"
            >
              ✕
            </button>
          </div>
        </div>
      )}

      {/* Permissions Request */}
      {!hasMediaPermissions && !permissionRequested && (
        <div className="bg-blue-900/50 border border-blue-700 px-6 py-4 mx-6 mt-4 rounded-lg">
          <div className="text-center">
            <p className="text-blue-200 mb-3">
              Camera and microphone access required for video calling
            </p>
            <button
              onClick={requestMediaPermissions}
              className="px-4 py-2 bg-blue-600 hover:bg-blue-700 rounded-full text-white transition-colors"
            >
              Grant Permissions
            </button>
          </div>
        </div>
      )}

      {/* Video Grid */}
      <div className="flex-1 p-6">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 h-[calc(100vh-200px)]">
          {/* Local Video */}
          <div className="relative bg-gray-800 rounded-lg overflow-hidden">
            <video
              ref={localVideoRef}
              autoPlay
              muted
              playsInline
              className="w-full h-full object-cover"
            />
            {!isVideoOn && (
              <div className="absolute inset-0 bg-gray-700 flex items-center justify-center">
                <div className="text-center">
                  <p className="text-6xl mb-2">📴</p>
                  <p className="text-gray-400">Camera Off</p>
                </div>
              </div>
            )}
            <div className="absolute bottom-4 left-4 bg-black/50 px-3 py-1 rounded-full text-sm">
              You
            </div>
          </div>

          {/* Remote Video */}
          <div className="relative bg-gray-800 rounded-lg overflow-hidden">
            {isConnected ? (
              <video
                ref={remoteVideoRef}
                autoPlay
                playsInline
                // className="w-full h-full object-cover"
              />
            ) : (
              <div className="w-full h-full flex items-center justify-center">
                <div className="text-center">
                  <p className="text-6xl mb-4">🧑‍🤝‍🧑</p>
                  <p className="text-gray-400 text-lg mb-2">Waiting for peer</p>
                  <p className="text-gray-500 text-sm">
                    Share this room with someone to start streaming
                  </p>
                </div>
              </div>
            )}
            {isConnected && (
              <div className="absolute bottom-4 left-4 bg-black/50 px-3 py-1 rounded-full text-sm">
                Peer
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Controls */}
      <div className="bg-gray-800 px-6 py-4 border-t border-gray-700">
        <div className="flex items-center justify-center gap-4">
          {/* Audio Toggle */}
          <button
            onClick={toggleAudio}
            disabled={!hasMediaPermissions}
            className={`p-3 rounded-full transition-colors ${
              !hasMediaPermissions
                ? "bg-gray-600 text-gray-400 cursor-not-allowed"
                : isAudioOn
                ? "bg-gray-700 hover:bg-gray-600 text-white"
                : "bg-red-600 hover:bg-red-700 text-white"
            }`}
          >
            {isAudioOn ? <p>🎙️</p> : <p>🔇</p>}
          </button>

          {/* Video Toggle */}
          <button
            onClick={toggleVideo}
            disabled={!hasMediaPermissions}
            className={`p-3 rounded-full transition-colors ${
              !hasMediaPermissions
                ? "bg-gray-600 text-gray-400 cursor-not-allowed"
                : isVideoOn
                ? "bg-gray-700 hover:bg-gray-600 text-white"
                : "bg-red-600 hover:bg-red-700 text-white"
            }`}
          >
            {isVideoOn ? <p>📹</p> : <p>📵</p>}
          </button>

          {/* Call Controls */}
          {!isConnected && !isConnecting ? (
            <button
              onClick={startCall}
              disabled={!hasMediaPermissions}
              className={`px-6 py-3 rounded-full flex items-center gap-2 font-medium transition-colors ${
                !hasMediaPermissions
                  ? "bg-gray-600 text-gray-400 cursor-not-allowed"
                  : "bg-green-600 hover:bg-green-700 text-white"
              }`}
            >
              <p>☎️</p>
              Start Call
            </button>
          ) : (
            <button
              onClick={endCall}
              className="px-6 py-3 bg-red-600 hover:bg-red-700 rounded-full flex items-center gap-2 text-white font-medium transition-colors"
            >
              <p>📵</p>
              End Call
            </button>
          )}

          {/* Permissions Button */}
          {!hasMediaPermissions && (
            <button
              onClick={requestMediaPermissions}
              className="px-4 py-3 bg-blue-600 hover:bg-blue-700 rounded-full text-white font-medium transition-colors"
            >
              🎭 Grant Access
            </button>
          )}

          {/* Go Live */}
          {!isLive && hasMediaPermissions && isConnected && (
            <button
              onClick={handleGoLive}
              className="px-4 py-3 bg-gray-600 hover:bg-gray-700 rounded-full text-white font-medium transition-colors cursor-pointer"
            >
              📺 Go Live
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
