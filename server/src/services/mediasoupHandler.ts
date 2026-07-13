import { createWorker as mediasoupCreateWorker } from "mediasoup";
import {
  Router,
  RouterOptions,
  RtpCodecCapability,
  Worker,
} from "mediasoup/node/lib/types";

let worker: Worker | null = null;

const mediaCodec: RtpCodecCapability[] = [
  {
    kind: "audio",
    mimeType: "audio/opus",
    preferredPayloadType: 111,
    clockRate: 48000,
    channels: 2,
  },
  {
    kind: "video",
    mimeType: "video/VP8",
    preferredPayloadType: 96,
    clockRate: 90000,
    parameters: {
      "x-google-start-bitrate": 1000,
    },
  },
  {
    kind: "video",
    mimeType: "video/H264",
    preferredPayloadType: 97,
    clockRate: 90000,
    parameters: {
      "packetization-mode": 1,
      "profile-level-id": "4d0032",
      "level-asymmetry-allowed": 1,
    },
  },
];

async function createWorker() {
  worker = await mediasoupCreateWorker({
    logLevel: "warn",
    logTags: ["info", "ice", "dtls", "rtp", "srtp", "rtcp"],
    rtcMinPort: Number(process.env.RTC_MIN_PORT) || 40000,
    rtcMaxPort: Number(process.env.RTC_MAX_PORT) || 49999,
  });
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
      listenIps: [
        { ip: "0.0.0.0", announcedIp: process.env.ANNOUNCED_IP || "127.0.0.1" },
      ],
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
