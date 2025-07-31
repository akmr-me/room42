import { Server, Socket } from "socket.io";
import User from "../models/user.model";
import {
  createRouter,
  createWebRtcTransport,
} from "../services/mediasoupHandler";
import { createPlainConsumer } from "../streaming/mediasoupFFmpeg";
import {
  activeProcesses,
  startFFmpegForPeer,
  stopFFmpeg,
} from "../services/ffmpeg-stream";

const DEFAULT_ROOM = "default";
const rooms = new Map(); // roomId -> roomState
let port = 5006;
import net from "net";

function getOrCreateRoom(roomId: string) {
  if (!rooms.has(roomId)) {
    rooms.set(roomId, {
      router: null,
      peers: new Map(),
    });
  }
  return rooms.get(roomId);
}
async function destroyPeer(peer: any) {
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
      await destroyPeer(peer);
      // Cleanup streaming resources for both video and audio
      ["Video", "Audio"].forEach((kind) => {
        const consumer = peer[`plain${kind}Consumer`];
        const transport = peer[`plain${kind}Transport`];

        if (consumer) consumer.close();
        if (transport) transport.close();
      });

      if (peer.ffmpegProcess) {
        peer.ffmpegProcess.kill("SIGINT");
      }
      if (peer.streamingPort) {
        stopFFmpeg(peer.streamingPort);
      }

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

    const existingUser = rooms.get(roomId).peers.get(socket.id);
    if (existingUser) {
      // same reconnect logic...
      return;
    }
    socket.join(DEFAULT_ROOM);

    const sendTransportOptions = await createWebRtcTransport(room.router);
    const recvTransportOptions = await createWebRtcTransport(room.router);

    const role = room.peers.size === 0 ? "creator" : "joiner";

    const peer = {
      userId: role,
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
      if (peerSocketId !== socket.id) {
        for (const [kind, prod] of Object.entries(p.producers || {})) {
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
      existingProducers: existingProducers, // add later
    });
  });

  socket.on("produce", async (data, callback) => {
    try {
      const { transportId, kind, rtpParameters, roomId, peerId } = data;

      const room = rooms.get(roomId);
      const peer = rooms.get(roomId).peers.get(peerId);
      if (!peer) return callback({ error: "Peer not found" });

      const transport = peer.sendTransport;
      if (!transport || transport.id !== transportId) {
        return callback({ error: "Invalid send transport" });
      }

      // Create producer on transport
      const producer = await transport.produce({
        kind,
        rtpParameters,
        trace: ["rtp", "keyframe", "pli"],
      });

      console.log(`🎥 Producer created for ${kind} - ID: ${producer.id}`);

      // Save the producer to this peer
      peer.producers = peer.producers || {};
      peer.producers[kind] = producer;

      // Handle streaming setup
      if (kind === "video" || kind === "audio") {
        try {
          console.log(`Setting up streaming for ${kind} producer`);

          // Assign ports properly
          const streamingPort = port;
          console.log(`Assigning port ${streamingPort} for ${kind}`);

          // Create plain consumer
          const { consumer, transport: plainTransport } =
            await createPlainConsumer(room.router, producer, streamingPort);

          console.log(
            `🔁 Created plain consumer for ${kind} on port ${streamingPort}`
          );

          // Store references with the actual port used
          if (kind === "video") {
            peer.videoConsumer = consumer;
            peer.videoTransport = plainTransport;
            peer.videoPort = streamingPort;
          } else if (kind === "audio") {
            peer.audioConsumer = consumer;
            peer.audioTransport = plainTransport;
            peer.audioPort = streamingPort;
          }

          port += 2; // Increment by 2 for RTP/RTCP pair

          // Start FFmpeg when we have video (and optionally audio)
          if (kind === "video") {
            setTimeout(async () => {
              await startFFmpegForPeer(peer);
            }, 5000);
          } else if (kind === "audio" && peer.videoPort) {
            // If audio comes after video, restart FFmpeg with both streams
            setTimeout(async () => {
              console.log(
                "Audio producer added, restarting FFmpeg with both streams"
              );
              // Stop existing FFmpeg if running
              if (peer.ffmpegProcess) {
                console.log("Killing existing FFmpeg process");
                peer.ffmpegProcess.kill("SIGINT");
                activeProcesses.delete(peer.videoPort);
                // Wait for process to fully stop
                await new Promise((resolve) => setTimeout(resolve, 1000));
              }
              await startFFmpegForPeer(peer);
            }, 5000);
          }
        } catch (error) {
          console.error(`Error setting up ${kind} streaming:`, error);
        }
      }

      socket.to(`${DEFAULT_ROOM}`).emit("new-producer", {
        producerId: producer.id,
        socketId: socket.id,
        kind,
      });

      callback({ id: producer.id });
      console.log(`✅ Producer created [${kind}]: ${producer.id}`);
    } catch (error) {
      console.error("❌ Failed to produce:", error);
      callback({
        error: error instanceof Error ? error.message : String(error),
      });
    }
  });

  socket.on(
    "consume",
    async ({ roomId, producerId, rtpCapabilities }, callback) => {
      const room = rooms.get(DEFAULT_ROOM);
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
        if (err instanceof Error) {
          callback({ error: err.message });
        } else {
          callback({ error: String(err) });
        }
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

      // Determine which transport to connect
      let transport: any;
      if (peer.sendTransport.id === transportId) {
        transport = peer.sendTransport;
      } else if (peer.recvTransport.id === transportId) {
        transport = peer.recvTransport;
      } else {
        return callback({ error: "Transport not found" });
      }

      // Check if already connected
      if (transport.__connected) {
        return callback({ error: "Transport already connected" });
      }

      try {
        await transport.connect({ dtlsParameters });
        transport.__connected = true; // Custom flag
        // callback({ connected: true });
      } catch (err) {
        console.error("❌ Failed to connect transport:", err);
        callback({ error: "Failed to connect transport" });
      }
    }
  );

  socket.on("consumer-resume", async ({ consumerId }, callback) => {
    console.log("consumer resume");
    const room = rooms.get(DEFAULT_ROOM);
    if (!room) return callback({ error: "Room not found" });

    const router = room.router;
    const peer = room.peers.get(socket.id);
    const consumer = peer.consumers.get(consumerId);
    await consumer.resume();
  });
}
