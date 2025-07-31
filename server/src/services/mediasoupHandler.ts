import { createWorker as mediasoupCreateWorker } from "mediasoup";
import { Router, RouterOptions, Worker } from "mediasoup/node/lib/types";

let worker: Worker | null = null;

const mediaCodec: RouterOptions["mediaCodecs"] = [
  {
    kind: "audio",
    mimeType: "audio/opus",
    clockRate: 48000,
    channels: 2,
  },
  {
    kind: "video",
    mimeType: "video/VP8",
    clockRate: 90000,
    parameters: {},
  },
  {
    kind: "video",
    mimeType: "video/H264",
    clockRate: 90000,
    parameters: {
      "packetization-mode": 1,
      "profile-level-id": "42e01f",
      "level-asymmetry-allowed": 1,
    },
  },
];

async function createWorker() {
  worker = await mediasoupCreateWorker();
  worker.on("died", () => {
    console.log("mediasoup worker died, exiting in 2 seconds...");
    setTimeout(process.exit, 2000, 1);
  });
  return worker;
}

async function createRouter() {
  if (!worker) {
    worker = await createWorker();
  }
  const router = await worker.createRouter({ mediaCodecs: mediaCodec });
  return router;
}

async function createWebRtcTransport(router: Router) {
  try {
    const transport = await router.createWebRtcTransport({
      listenIps: [{ ip: "127.0.0.1", announcedIp: "127.0.0.1" }],
      enableUdp: true,
      enableTcp: true,
      preferUdp: true,
      initialAvailableOutgoingBitrate: 1000000,
    });

    transport.on("dtlsstatechange", (dtlsState) => {
      console.log("DTLS state changed:", dtlsState);
    });

    transport.on("icestatechange", (iceState) => {
      console.log("ICE state changed:", iceState);
    });

    return {
      transport: transport,
      transportOptions: {
        id: transport.id,
        iceParameters: transport.iceParameters,
        iceCandidates: transport.iceCandidates,
        dtlsParameters: transport.dtlsParameters,
      },
    };
  } catch (error) {
    console.error("Error creating WebRTC transport:", error);
    throw error;
  }
}

export { createWebRtcTransport, createRouter };
