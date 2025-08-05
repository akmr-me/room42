import { Server, Socket } from "socket.io";
import {
  createRouter,
  createWebRtcTransport,
} from "../services/mediasoupHandler";
import {
  setupHLSTransports,
  startHLSStreaming,
  stopFFmpeg,
} from "../services/ffmpeg-stream";
import { extractTransportOptions } from "../utils";

export const DEFAULT_ROOM = "default";
export const rooms = new Map(); // roomId -> roomState

function getOrCreateRoom(roomId: string) {
  if (!rooms.has(roomId)) {
    rooms.set(roomId, {
      router: null,
      peers: new Map(),
      ffmpegProcess: null,
    });
  }
  return rooms.get(roomId);
}

export function registerSocketEvents(io: Server, socket: Socket) {
  console.log(
    `⚡ Connected: ${socket.id} from ${socket.handshake.headers["user-agent"]}`
  );
  console.log(`Total connected clients: ${io.engine.clientsCount}`);

  // Handle disconnection
  socket.on("disconnect", async () => {
    const room = rooms.get(DEFAULT_ROOM);
    const peer = room?.peers?.get(socket.id);

    if (peer) {
      // Cleanup streaming resources
      if (room.ffmpegProcess && !room.ffmpegProcess.killed) {
        await stopFFmpeg(DEFAULT_ROOM);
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

    const existingUser = room.peers.get(socket.id);
    if (existingUser) {
      console.log("User already exists, handling reconnection");
      return callback({
        sendTransportOptions: extractTransportOptions(
          existingUser.sendTransport
        ),
        recvTransportOptions: extractTransportOptions(
          existingUser.recvTransport
        ),
        rtpCapabilities: room.router.rtpCapabilities,
        peerIds: Array.from(room.peers.keys()),
        existingProducers: existingProducers,
      });
    }

    // Join room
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

    callback({
      sendTransportOptions: sendTransportOptions.transportOptions,
      recvTransportOptions: recvTransportOptions.transportOptions,
      rtpCapabilities: room.router.rtpCapabilities,
      peerIds: Array.from(room.peers.keys()),
      existingProducers: existingProducers,
    });
  });

  socket.on(
    "connect-transport",
    async (
      { transportId, dtlsParameters, roomId = DEFAULT_ROOM },
      callback
    ) => {
      const room = rooms.get(roomId);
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
        // appData: { userId: "userId" },
        keyFrameRequestDelay: 1000,
      });

      console.log(`🎥 Producer created for ${kind} - ID: ${producer.id}`);

      // Save the producer
      peer.producers = peer.producers || {};
      peer.producers[kind] = producer;

      // Notify other peers
      socket.to(roomId).emit("new-producer", {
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

  socket.on("go-live", async (data, callback) => {
    const { roomId = DEFAULT_ROOM, peerId } = data;
    const room = rooms.get(roomId);
    if (!room) return callback({ error: "Room not found" });
    if (room.peers.size < 2) return callback({ error: "Not enough peers" });

    if (room.peers.size == 2) {
      const transports = await setupHLSTransports(room.router);
      console.log(room.peers);

      const validPeers = [...room.peers.values()];
      console.log(validPeers);
      console.log(validPeers[0]);
      const producers = {
        audioProducerA: validPeers[0].producers.audio,
        videoProducerA: validPeers[0].producers.video,
        audioProducerB: validPeers[1].producers.audio,
        videoProducerB: validPeers[1].producers.video,
      };

      const ffmpegProcess = await startHLSStreaming(
        transports,
        producers,
        room.router,
        peerId
      );

      room.ffmpegProcess = ffmpegProcess;
      io.to(roomId).emit("live-started");
    } else {
      callback({ error: "More than enough peers" });
    }
  });

  socket.on("leave-stream", async () => {
    const room = rooms.get(DEFAULT_ROOM);
    if (!room) return;
    const peer = room.peers.get(socket.id);
    if (!peer) return;

    peer.sendTransport.close();
    peer.recvTransport.close();
    if (room.ffmpegProcess && !room.ffmpegProcess.killed) {
      await stopFFmpeg(DEFAULT_ROOM);
    }

    for (const consumer of peer.consumers.values()) {
      await consumer.close();
    }
    peer.consumers.clear();

    for (const producer of peer.producers.values()) {
      await producer.close();
    }
    peer.producers.clear();

    room.peers.delete(socket.id);
  });
}
