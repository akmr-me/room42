import { Server, Socket } from "socket.io";
import User from "../models/user.model";
import {
  createRouter,
  createWebRtcTransport,
} from "../services/mediasoupHandler";
import { createPlainConsumer } from "../streaming/mediasoupFFmpeg";
import startFFmpeg from "../services/ffmpeg-stream";

const DEFAULT_ROOM = "default";
const rooms = new Map(); // roomId -> roomState
let port = 5006;

function getOrCreateRoom(roomId: string) {
  if (!rooms.has(roomId)) {
    rooms.set(roomId, {
      router: null,
      peers: new Map(),
    });
  }
  return rooms.get(roomId);
}
export function registerSocketEvents(io: Server, socket: Socket) {
  console.log(
    `⚡ Connected: ${socket.id} from ${socket.handshake.headers["user-agent"]}`
  );

  // Handle disconnection
  socket.on("disconnect", () => {
    const room = rooms.get(DEFAULT_ROOM);
    const user = room?.peers?.get(socket.id);
    if (room) {
      room.peers.delete(socket.id);
    }

    if (user) {
      console.log(`Socket disconnected: ${socket.id} (${user.role})`);
    } else {
      console.log(`Unknown socket disconnected: ${socket.id}`);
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
      // Peer id is socket id
      const { transportId, kind, rtpParameters, roomId, peerId } = data;
      // console.log("produce", data, rooms);
      // Validate peer and transport exist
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
      // @ts-ignore
      producer.on("trace", (trace) => {
        console.log("📶 Producer trace", trace);
      });

      // Save the producer to this peer
      peer.producers = peer.producers || {};
      peer.producers[kind] = producer;

      if (kind === "video") {
        startFFmpeg(port);
        const { consumer } = await createPlainConsumer(
          room.router,
          producer,
          port
        );
        console.log(consumer);
        console.log("🔁 Forwarding video to FFmpeg via port" + port);
        port += 2;
      }

      socket.to(`${DEFAULT_ROOM}`).emit("new-producer", {
        producerId: producer.id,
        socketId: socket.id,
        kind,
      });
      socket.emit("stream", { peerId, producerId: producer.id, kind });

      // ✅ Return the producer ID to client
      callback({ id: producer.id });

      console.log(`✅ Producer created [${kind}]: ${producer.id}`);
    } catch (error) {
      console.error("❌ Failed to produce:", error);
      if (error instanceof Error) {
        callback({ error: error.message });
      } else {
        callback({ error: String(error) });
      }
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
