import { Server, Socket } from "socket.io";
import {
  createRouter,
  createWebRtcTransport,
} from "../services/mediasoupHandler";
import { createPlainConsumer } from "../streaming/mediasoupFFmpeg";
import {
  activeProcesses,
  setupHLSTransports,
  startHLSStreaming,
  // startMultiRTPToHLS,
  stopFFmpeg,
} from "../services/ffmpeg-stream";

const DEFAULT_ROOM = "default";
const rooms = new Map(); // roomId -> roomState

// Per-room port management
const roomPortCounters = new Map<string, number>();

function getOrCreateRoom(roomId: string) {
  if (!rooms.has(roomId)) {
    rooms.set(roomId, {
      router: null,
      peers: new Map(),
      streamingState: {
        isStreaming: false,
        ffmpegProcess: null,
        pendingSetup: false,
      },
    });
    // Initialize port counter for this room
    roomPortCounters.set(roomId, 5036 + rooms.size * 100);
  }
  return rooms.get(roomId);
}

function getNextPort(roomId: string): number {
  const currentPort = roomPortCounters.get(roomId) || 50136;
  roomPortCounters.set(roomId, currentPort + 2);
  return currentPort;
}

async function destroyPeer(peer: any, roomId: string) {
  try {
    // Stop FFmpeg if it's running
    if (peer.ffmpegProcess) {
      peer.ffmpegProcess.kill("SIGINT");
      peer.ffmpegProcess = null;
    }

    // Close MediaSoup transports
    if (peer.videoTransport && !peer.videoTransport.closed) {
      await peer.videoTransport.close();
    }
    if (peer.audioTransport && !peer.audioTransport.closed) {
      await peer.audioTransport.close();
    }

    // Clean up activeProcesses map
    if (peer.videoPort && activeProcesses.has(peer.videoPort)) {
      activeProcesses.delete(peer.videoPort);
    }

    console.log(`🧹 Cleaned up peer with videoPort: ${peer.videoPort}`);
  } catch (err) {
    console.error("Error cleaning up peer:", err);
  }
}

export function registerSocketEvents(io: Server, socket: Socket) {
  console.log(
    `⚡ Connected: ${socket.id} from ${socket.handshake.headers["user-agent"]}`
  );

  // Handle disconnection
  socket.on("disconnect", async () => {
    const room = rooms.get(DEFAULT_ROOM);
    const peer = room?.peers?.get(socket.id);

    if (peer) {
      await destroyPeer(peer, DEFAULT_ROOM);

      // Cleanup streaming resources
      ["Video", "Audio"].forEach((kind) => {
        const consumer = peer[`plain${kind}Consumer`];
        const transport = peer[`plain${kind}Transport`];

        if (consumer) consumer.close();
        if (transport) transport.close();
      });

      // Cleanup producers and consumers
      if (peer.producers) {
        Object.values(peer.producers).forEach((producer: any) => {
          if (producer && typeof producer.close === "function") {
            producer.close();
          }
        });
      }

      if (peer.consumers) {
        peer.consumers.forEach((consumer: any) => {
          if (consumer && typeof consumer.close === "function") {
            consumer.close();
          }
        });
      }

      room.peers.delete(socket.id);

      // Check if we need to restart streaming with remaining peers
      const remainingPeers = Array.from(room.peers.values()).filter(
        (p: any) => p.videoConsumer
      );

      if (remainingPeers.length >= 2) {
        // Restart streaming with remaining peers
      } else {
        // Stop streaming if less than 2 peers
        if (room.streamingState.ffmpegProcess) {
          room.streamingState.ffmpegProcess.kill("SIGINT");
          room.streamingState.ffmpegProcess = null;
          room.streamingState.isStreaming = false;
        }
      }

      console.log(`Socket disconnected and cleaned up: ${socket.id}`);
    }
  });

  socket.on("stream", async ({ userId, roomId: clientRoomId }, callback) => {
    const roomId = clientRoomId || DEFAULT_ROOM;
    const room = getOrCreateRoom(roomId);

    // Create router only if it doesn't exist
    if (!room.router) {
      room.router = await createRouter();
    }

    const existingUser = room.peers.get(socket.id);
    if (existingUser) {
      console.log("User already exists, handling reconnection");
      return callback({
        sendTransportOptions: existingUser.sendTransport
          ? {
              id: existingUser.sendTransport.id,
              iceParameters: existingUser.sendTransport.iceParameters,
              iceCandidates: existingUser.sendTransport.iceCandidates,
              dtlsParameters: existingUser.sendTransport.dtlsParameters,
            }
          : null,
        recvTransportOptions: existingUser.recvTransport
          ? {
              id: existingUser.recvTransport.id,
              iceParameters: existingUser.recvTransport.iceParameters,
              iceCandidates: existingUser.recvTransport.iceCandidates,
              dtlsParameters: existingUser.recvTransport.dtlsParameters,
            }
          : null,
        rtpCapabilities: room.router.rtpCapabilities,
        peerIds: Array.from(room.peers.keys()),
        existingProducers: [],
      });
    }

    socket.join(roomId);

    const sendTransportOptions = await createWebRtcTransport(room.router);
    const recvTransportOptions = await createWebRtcTransport(room.router);

    const role = room.peers.size === 0 ? "creator" : "joiner";

    const peer = {
      userId: userId || role,
      role,
      socket,
      sendTransport: sendTransportOptions.transport,
      recvTransport: recvTransportOptions.transport,
      producers: new Map(),
      consumers: new Map(),
    };

    room.peers.set(socket.id, peer);

    const existingProducers = [];
    for (const [peerSocketId, p] of room.peers) {
      if (peerSocketId !== socket.id && p.producers) {
        for (const [kind, prod] of Object.entries(p.producers)) {
          const producer = prod as { id: string };
          existingProducers.push({
            producerId: producer.id,
            socketId: peerSocketId,
            kind,
          });
        }
      }
    }

    callback({
      sendTransportOptions: sendTransportOptions.transportOptions,
      recvTransportOptions: recvTransportOptions.transportOptions,
      rtpCapabilities: room.router.rtpCapabilities,
      peerIds: Array.from(room.peers.keys()),
      existingProducers: existingProducers,
    });
  });

  socket.on("produce", async (data, callback) => {
    try {
      const { transportId, kind, rtpParameters, roomId, peerId } = data;
      const room = rooms.get(roomId);
      const peer = room?.peers?.get(peerId);

      if (!peer) return callback({ error: "Peer not found" });

      const transport = peer.sendTransport;
      if (!transport || transport.id !== transportId) {
        return callback({ error: "Invalid send transport" });
      }

      // Create producer on transport
      const producer = await transport.produce({
        kind,
        rtpParameters,
      });

      console.log(`🎥 Producer created for ${kind} - ID: ${producer.id}`);

      // Save the producer
      peer.producers = peer.producers || {};
      peer.producers[kind] = producer;

      // Setup streaming for video/audio with improved error handling
      if (kind === "video" || kind === "audio") {
        try {
          console.log(`Setting up streaming for ${kind} producer`);

          const streamingPort = getNextPort(roomId);
          console.log(`Assigning port ${streamingPort} for ${kind}`);

          // Create plain consumer with retry logic
          let retryCount = 0;
          let success = false;

          // while (retryCount < 3 && !success) {
          //   try {
          //     const {
          //       consumer,
          //       transport: plainTransport,
          //       actualPort,
          //     } = await createPlainConsumer(
          //       room.router,
          //       producer,
          //       streamingPort + retryCount * 2
          //     );

          //     console.log(
          //       `🔁 Created plain consumer for ${kind} on port ${
          //         actualPort || streamingPort
          //       }`
          //     );

          //     // Store references
          //     if (kind === "video") {
          //       peer.videoConsumer = consumer;
          //       peer.videoTransport = plainTransport;
          //       peer.videoPort = actualPort || streamingPort;
          //     } else if (kind === "audio") {
          //       peer.audioConsumer = consumer;
          //       peer.audioTransport = plainTransport;
          //       peer.audioPort = actualPort || streamingPort;
          //     }

          //     success = true;
          //   } catch (error) {
          //     retryCount++;
          //     console.error(
          //       `Attempt ${retryCount} failed for ${kind} streaming:`,
          //       error
          //     );
          //     if (retryCount >= 3) throw error;
          //     await new Promise((resolve) => setTimeout(resolve, 1000));
          //   }
          // }
        } catch (error) {
          console.error(`Error setting up ${kind} streaming:`, error);
          // Don't fail the produce operation, just log the error
        }
      }

      // Notify other peers
      socket.to(roomId).emit("new-producer", {
        producerId: producer.id,
        socketId: socket.id,
        kind,
      });

      callback({ id: producer.id });

      // Improved streaming setup with better timing
      const totalPeers = room.peers.size;
      if (totalPeers >= 2) {
        // Clear any existing timeout
        if (room.streamingTimeout) {
          clearTimeout(room.streamingTimeout);
        }

        // Set new timeout with proper validation
        room.streamingTimeout = setTimeout(async () => {
          const validPeers = [...room.peers.values()];

          if (validPeers.length >= 2) {
            console.log("valid", validPeers);
            const transports = await setupHLSTransports(room.router);
            const producers = {
              audioProducerA: validPeers[0].producers.audio,
              videoProducerA: validPeers[0].producers.video,
              audioProducerB: validPeers[1].producers.audio,
              videoProducerB: validPeers[1].producers.video,
            };
            console.log("producers", producers);
            console.log(
              "Producing audio SSRC:",
              producers.audioProducerA.rtpParameters.encodings[0].ssrc
            );
            console.log(
              "PayloadType:",
              producers.audioProducerA.rtpParameters.codecs[0].payloadType
            );
            console.log(
              "Producing audio SSRC:",
              producers.audioProducerB.rtpParameters.encodings[0].ssrc
            );
            console.log(
              "PayloadType:",
              producers.audioProducerB.rtpParameters.codecs[0].payloadType
            );
            await startHLSStreaming(transports, producers, room.router, peerId);
          } else {
            console.log(
              `Not enough valid peers (${validPeers.length}) for streaming`
            );
          }
        }, 5000); // Reduced timeout for faster startup
      }

      console.log(`✅ Producer created [${kind}]: ${producer.id}`);
    } catch (error) {
      console.error("❌ Failed to produce:", error);
      callback({
        error: error instanceof Error ? error.message : String(error),
      });
    }
  });

  // ... rest of the socket handlers remain the same
  socket.on(
    "consume",
    async ({ roomId, producerId, rtpCapabilities }, callback) => {
      const room = rooms.get(roomId || DEFAULT_ROOM);
      if (!room) return callback({ error: "Room not found" });

      const router = room.router;
      const peer = room.peers.get(socket.id);
      const transport = peer.recvTransport;

      if (!router.canConsume({ producerId, rtpCapabilities })) {
        return callback({ error: "Cannot consume" });
      }

      try {
        const consumer = await transport.consume({
          producerId,
          rtpCapabilities,
          paused: true,
        });

        peer.consumers.set(consumer.id, consumer);

        consumer.on("transportclose", () => {
          peer.consumers.delete(consumer.id);
        });

        callback({
          consumerData: {
            id: consumer.id,
            producerId: consumer.producerId,
            kind: consumer.kind,
            rtpParameters: consumer.rtpParameters,
          },
        });
      } catch (err) {
        console.error("Error creating consumer:", err);
        callback({
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }
  );

  socket.on(
    "connect-transport",
    async ({ transportId, dtlsParameters }, callback) => {
      const room = rooms.get(DEFAULT_ROOM);
      if (!room) return callback({ error: "Room not found" });

      const peer = room.peers.get(socket.id);
      if (!peer) return callback({ error: "Peer not found" });

      let transport: any;
      if (peer.sendTransport.id === transportId) {
        transport = peer.sendTransport;
      } else if (peer.recvTransport.id === transportId) {
        transport = peer.recvTransport;
      } else {
        return callback({ error: "Transport not found" });
      }

      if (transport.__connected) {
        return callback({ error: "Transport already connected" });
      }

      try {
        await transport.connect({ dtlsParameters });
        transport.__connected = true;
        callback({ connected: true });
      } catch (err) {
        console.error("❌ Failed to connect transport:", err);
        callback({ error: "Failed to connect transport" });
      }
    }
  );

  socket.on("consumer-resume", async ({ consumerId }, callback) => {
    const room = rooms.get(DEFAULT_ROOM);
    if (!room) return callback({ error: "Room not found" });

    const peer = room.peers.get(socket.id);
    const consumer = peer.consumers.get(consumerId);

    if (consumer) {
      await consumer.resume();
      // callback({ resumed: true });
    } else {
      callback({ error: "Consumer not found" });
    }
  });
}
