import ffmpeg from "fluent-ffmpeg";
import fs from "fs";
import { Router } from "mediasoup/node/lib/RouterTypes";
import path from "path";
import { spawn } from "child_process";

const activeProcesses = new Map<string, any>();

interface PeerStreamInfo {
  id: string;
  userId: string;
  videoConsumer?: {
    rtpParameters: {
      codecs: Array<{
        payloadType: number;
        mimeType: string;
        clockRate?: number;
      }>;
      encodings: Array<{ ssrc: number }>;
    };
  };
  audioConsumer?: {
    rtpParameters: {
      codecs: Array<{
        payloadType: number;
        mimeType: string;
        clockRate?: number;
      }>;
      encodings: Array<{ ssrc: number }>;
    };
  };
  videoPort?: number;
  audioPort?: number;
}

function generateSdpContent(
  peerStreams: PeerStreamInfo[],
  localIp: string = "127.0.0.1"
): string[] {
  let sdp = `v=0\r\n`;
  sdp += `o=- 0 0 IN IP4 ${localIp}\r\n`;
  sdp += `s=MediasoupRTPInput\r\n`;
  sdp += `c=IN IP4 ${localIp}\r\n`;
  sdp += `t=0 0\r\n`;
  sdp += `a=tool:mediasoup\r\n`;

  let mediaIndex = 0;
  let defafultSDP = sdp;
  let sdpPathArray: string[] = [];
  const dirPath = path.join(process.cwd(), "public", "hls", "combination");
  if (fs.existsSync(dirPath)) {
    fs.rmSync(dirPath, { recursive: true, force: true });
  }

  peerStreams.forEach((peer, index) => {
    // Add Video Media Description
    if (peer.videoConsumer && peer.videoPort) {
      const videoCodec = peer.videoConsumer.rtpParameters.codecs[0];
      const videoSSRC = peer.videoConsumer.rtpParameters.encodings[0]?.ssrc;

      if (videoCodec && videoSSRC) {
        let sdp = defafultSDP;
        const payloadType = videoCodec.payloadType;
        const codecName = videoCodec.mimeType.split("/")[1]?.toUpperCase();
        const clockRate = videoCodec.clockRate || 90000;

        sdp += `m=video ${peer.videoPort} RTP/AVP ${payloadType}\r\n`;
        sdp += `c=IN IP4 ${localIp}\r\n`;
        sdp += `a=rtpmap:${payloadType} ${codecName}/${clockRate}\r\n`;

        // Add codec-specific parameters
        if (codecName === "VP8") {
          sdp += `a=fmtp:${payloadType} max-fr=30;max-fs=12288\r\n`;
        } else if (codecName === "H264") {
          sdp += `a=fmtp:${payloadType} packetization-mode=1;profile-level-id=42e01f\r\n`;
        }

        sdp += `a=recvonly\r\n`;
        sdp += `a=ssrc:${videoSSRC} cname:video${mediaIndex}\r\n`;

        // create sdp file here

        const sdpFilePath = path.join(dirPath, `video_${mediaIndex}.sdp`);

        fs.mkdirSync(dirPath, { recursive: true });
        fs.writeFileSync(sdpFilePath, sdp);
        sdpPathArray.push(sdpFilePath);

        mediaIndex++;
      }
    }

    // Add Audio Media Description
    if (peer.audioConsumer && peer.audioPort) {
      const audioCodec = peer.audioConsumer.rtpParameters.codecs[0];
      const audioSSRC = peer.audioConsumer.rtpParameters.encodings[0]?.ssrc;

      if (audioCodec && audioSSRC) {
        let sdp = defafultSDP;
        const payloadType = audioCodec.payloadType;
        const codecName = audioCodec.mimeType.split("/")[1]?.toUpperCase();
        const clockRate = audioCodec.clockRate || 48000;

        sdp += `m=audio ${peer.audioPort} RTP/AVP ${payloadType}\r\n`;
        sdp += `c=IN IP4 ${localIp}\r\n`;

        if (codecName === "OPUS") {
          sdp += `a=rtpmap:${payloadType} ${codecName}/${clockRate}/2\r\n`;
          sdp += `a=fmtp:${payloadType} sprop-stereo=1\r\n`;
        } else if (codecName === "PCMU") {
          sdp += `a=rtpmap:${payloadType} PCMU/8000\r\n`;
        } else if (codecName === "PCMA") {
          sdp += `a=rtpmap:${payloadType} PCMA/8000\r\n`;
        } else {
          sdp += `a=rtpmap:${payloadType} ${codecName}/${clockRate}\r\n`;
        }

        sdp += `a=recvonly\r\n`;
        sdp += `a=ssrc:${audioSSRC} cname:audio${mediaIndex}\r\n`;

        const sdpFilePath = path.join(dirPath, `audio_${mediaIndex}.sdp`);

        fs.mkdirSync(dirPath, { recursive: true });
        fs.writeFileSync(sdpFilePath, sdp);
        sdpPathArray.push(sdpFilePath);

        mediaIndex++;
      }
    }
  });

  return sdpPathArray;
}

// async function startMultiRTPToHLS(
//   peers: PeerStreamInfo[],
//   streamId: string,
//   onReady: () => void
// ) {
//   if (peers.length === 0) {
//     console.error("❌ No peers provided for multi-RTP HLS streaming.");
//     return;
//   }

//   const outputDir = path.join(process.cwd(), "public", "hls", streamId);
//   const sdpFilePath = path.join(outputDir, `input_${streamId}.sdp`);

//   // Clean up and prepare directory
//   try {
//     if (fs.existsSync(outputDir)) {
//       fs.rmSync(outputDir, { recursive: true, force: true });
//     }
//     fs.mkdirSync(outputDir, { recursive: true });
//     console.log(`Prepared HLS directory: ${outputDir}`);
//   } catch (error) {
//     console.error(`Error preparing HLS directory:`, error);
//     return;
//   }

//   // Filter active streams
//   const activeVideoStreams = peers.filter(
//     (p) =>
//       p.videoConsumer &&
//       p.videoPort &&
//       p.videoConsumer.rtpParameters.encodings[0]?.ssrc
//   );
//   const activeAudioStreams = peers.filter(
//     (p) =>
//       p.audioConsumer &&
//       p.audioPort &&
//       p.audioConsumer.rtpParameters.encodings[0]?.ssrc
//   );

//   console.log(`Active video streams: ${activeVideoStreams.length}`);
//   console.log(`Active audio streams: ${activeAudioStreams.length}`);

//   if (activeVideoStreams.length === 0 && activeAudioStreams.length === 0) {
//     console.error("❌ No active streams found");
//     return;
//   }

//   // Generate and write SDP
//   const sdpContent = generateSdpContent(peers) as string;
//   console.log("Generated SDP Content:\n", sdpContent);

//   try {
//     fs.writeFileSync(sdpFilePath, sdpContent);
//     console.log(`SDP file written to: ${sdpFilePath}`);

//     // Verify SDP file was written correctly
//     const writtenContent = fs.readFileSync(sdpFilePath, "utf8");
//     console.log(
//       `SDP file verification - length: ${writtenContent.length} bytes`
//     );

//     if (writtenContent !== sdpContent) {
//       console.warn("⚠️ SDP file content mismatch!");
//     }
//   } catch (error) {
//     console.error(`❌ Error writing SDP file:`, error);
//     return;
//   }

//   // Wait a moment for MediaSoup to stabilize
//   await new Promise((resolve) => setTimeout(resolve, 2000));

//   // Test if SDP file is readable by FFmpeg
//   console.log("🔍 Testing SDP file readability...");

//   // Create a simple test command first
//   const testCommand = ffmpeg()
//     .input(sdpFilePath)
//     .inputOptions([
//       "-protocol_whitelist",
//       "file,udp,rtp",
//       "-loglevel",
//       "info",
//       "-t",
//       "1", // Only analyze for 1 second
//     ])
//     .output("NUL") // Windows null output, use "/dev/null" on Linux/Mac
//     .outputOptions(["-f", "null"]);

//   try {
//     await new Promise((resolve, reject) => {
//       testCommand
//         .on("start", () => console.log("📋 SDP test started"))
//         .on("error", (err) => {
//           console.error("❌ SDP test failed:", err.message);
//           reject(err);
//         })
//         .on("end", () => {
//           console.log("✅ SDP test passed - file is readable by FFmpeg");
//           resolve(true);
//         })
//         .run();
//     });
//   } catch (error) {
//     console.error("❌ SDP file test failed, aborting HLS creation");
//     return;
//   }

//   const ffmpegCommand = ffmpeg();

//   // Input configuration
//   ffmpegCommand
//     .input(sdpFilePath)
//     .inputOptions([
//       "-protocol_whitelist",
//       "file,udp,rtp",
//       "-fflags",
//       "+genpts+discardcorrupt",
//       "-avoid_negative_ts",
//       "make_zero",
//       "-analyzeduration",
//       "5000000",
//       "-probesize",
//       "5000000",
//       "-loglevel",
//       "info",
//       "-buffer_size",
//       "65536",
//       "-max_delay",
//       "500000",
//     ]);

//   // Build filter complex and output mapping
//   let complexFilters: string[] = [];
//   let outputOptions: string[] = [];

//   // Video processing
//   if (activeVideoStreams.length > 1) {
//     // Multiple video streams - create grid
//     const videoInputs = activeVideoStreams
//       .map((_, idx) => `[0:v:${idx}]`)
//       .join("");
//     if (activeVideoStreams.length === 2) {
//       complexFilters.push(`${videoInputs}hstack=inputs=2[vout]`);
//     } else if (activeVideoStreams.length === 4) {
//       complexFilters.push(
//         `[0:v:0][0:v:1]hstack=inputs=2[top];` +
//           `[0:v:2][0:v:3]hstack=inputs=2[bottom];` +
//           `[top][bottom]vstack=inputs=2[vout]`
//       );
//     } else {
//       // For other counts, use simple hstack
//       complexFilters.push(
//         `${videoInputs}hstack=inputs=${activeVideoStreams.length}[vout]`
//       );
//     }
//     outputOptions.push("-map", "[vout]");
//   } else if (activeVideoStreams.length === 1) {
//     outputOptions.push("-map", "0:v:0");
//   }

//   // Audio processing
//   if (activeAudioStreams.length > 1) {
//     const audioInputs = activeAudioStreams
//       .map((_, idx) => `[0:a:${idx}]`)
//       .join("");
//     complexFilters.push(
//       `${audioInputs}amerge=inputs=${activeAudioStreams.length}[aout]`
//     );
//     outputOptions.push("-map", "[aout]");
//   } else if (activeAudioStreams.length === 1) {
//     outputOptions.push("-map", "0:a:0");
//   }

//   // Apply complex filter if needed
//   if (complexFilters.length > 0) {
//     ffmpegCommand.complexFilter(complexFilters);
//   }

//   // Output configuration
//   ffmpegCommand
//     .outputOptions([
//       ...outputOptions,
//       "-c:v",
//       "libx264",
//       "-preset",
//       "veryfast",
//       "-tune",
//       "zerolatency",
//       "-profile:v",
//       "baseline",
//       "-level",
//       "3.1",
//       "-pix_fmt",
//       "yuv420p",
//       "-g",
//       "60",
//       "-keyint_min",
//       "60",
//       "-sc_threshold",
//       "0",
//       "-b:v",
//       "1000k",
//       "-maxrate",
//       "1200k",
//       "-bufsize",
//       "2000k",
//       ...(activeAudioStreams.length > 0
//         ? ["-c:a", "aac", "-b:a", "128k", "-ar", "48000", "-ac", "2"]
//         : []),
//       "-f",
//       "hls",
//       "-hls_time",
//       "2",
//       "-hls_list_size",
//       "6",
//       "-hls_flags",
//       "delete_segments+append_list",
//       "-hls_segment_type",
//       "mpegts",
//       "-hls_playlist_type",
//       "event",
//       "-hls_segment_filename",
//       path.join(outputDir, "segment_%03d.ts"),
//       "-y", // Overwrite output files
//     ])
//     .output(path.join(outputDir, "index.m3u8"));

//   // Event handlers
//   ffmpegCommand
//     .on("start", (commandLine) => {
//       console.log("🎬 FFmpeg started with command:\n", commandLine);
//       activeProcesses.set(streamId, ffmpegCommand);
//     })
//     .on("stderr", (line) => {
//       console.log("FFmpeg stderr:", line);
//     })
//     .on("error", (err, stdout, stderr) => {
//       console.error("❌ FFmpeg error:", err.message);
//       console.error("FFmpeg stderr:", stderr);
//       activeProcesses.delete(streamId);

//       // Clean up SDP file
//       try {
//         fs.unlinkSync(sdpFilePath);
//       } catch (e) {
//         // Ignore cleanup errors
//       }
//     })
//     .on("end", () => {
//       console.log("✅ FFmpeg stream ended");
//       activeProcesses.delete(streamId);

//       // Clean up SDP file
//       try {
//         fs.unlinkSync(sdpFilePath);
//       } catch (e) {
//         // Ignore cleanup errors
//       }
//     });

//   // Start FFmpeg
//   ffmpegCommand.run();

//   // Check for output readiness
//   setTimeout(() => {
//     const playlist = path.join(outputDir, "index.m3u8");
//     if (fs.existsSync(playlist)) {
//       console.log("📺 HLS ready:", playlist);
//       onReady();
//     } else {
//       console.warn(
//         "⚠️ HLS output not ready yet, checking again in 3 seconds..."
//       );
//       setTimeout(() => {
//         if (fs.existsSync(playlist)) {
//           console.log("📺 HLS ready (delayed):", playlist);
//           onReady();
//         } else {
//           console.error("❌ HLS output failed to generate");
//         }
//       }, 3000);
//     }
//   }, 8000);
// }

function stopFFmpeg(port: string) {
  const process = activeProcesses.get(port);
  if (process) {
    process.kill("SIGINT");
    activeProcesses.delete(port);
  }
}
async function setupHLSTransports(router: Router) {
  // Create Plain Transport for User A's audio
  const audioTransportA = await router.createPlainTransport({
    listenIp: { ip: "127.0.0.1", announcedIp: undefined },
    enableSctp: false,
    comedia: false, // Changed to true for better compatibility
    rtcpMux: false,
  });
  // Create Plain Transport for User A's video
  const videoTransportA = await router.createPlainTransport({
    listenIp: { ip: "127.0.0.1", announcedIp: undefined },
    enableSctp: false,
    comedia: false, // Changed to true for better compatibility
    rtcpMux: false,
  });

  // Create Plain Transport for User B's audio
  const audioTransportB = await router.createPlainTransport({
    listenIp: { ip: "127.0.0.1", announcedIp: undefined },
    enableSctp: false,
    comedia: false, // Changed to true for better compatibility
    rtcpMux: false,
  });

  // Create Plain Transport for User B's video
  const videoTransportB = await router.createPlainTransport({
    listenIp: { ip: "127.0.0.1", announcedIp: undefined },
    enableSctp: false,
    comedia: false, // Changed to true for better compatibility
    rtcpMux: false,
  });
  console.log("Audio A RTP port:", audioTransportA.tuple.localPort);
  console.log("Audio A RTCP port:", audioTransportA.rtcpTuple?.localPort);
  console.log("Video A RTP port:", videoTransportA.tuple.localPort);
  console.log("Video A RTCP port:", videoTransportA.rtcpTuple?.localPort);
  console.log("Audio B RTP port:", audioTransportB.tuple.localPort);
  console.log("Audio B RTCP port:", audioTransportB.rtcpTuple?.localPort);
  console.log("Video B RTP port:", videoTransportB.tuple.localPort);
  console.log("Video B RTCP port:", videoTransportB.rtcpTuple?.localPort);

  return {
    audioTransportA,
    videoTransportA,
    audioTransportB,
    videoTransportB,
  };
}
async function startHLSStreaming(
  transports: any,
  producers: any,
  router: Router,
  // peers: PeerStreamInfo[]
  userId: string
) {
  const { audioTransportA, videoTransportA, audioTransportB, videoTransportB } =
    transports;

  // Connect transports to specific ports for FFmpeg
  await audioTransportA.connect({
    ip: "127.0.0.1",
    port: 5004,
    rtcpPort: 5005,
  });
  await videoTransportA.connect({
    ip: "127.0.0.1",
    port: 5006,
    rtcpPort: 5007,
  });
  await audioTransportB.connect({
    ip: "127.0.0.1",
    port: 5008,
    rtcpPort: 5009,
  });
  await videoTransportB.connect({
    ip: "127.0.0.1",
    port: 5010,
    rtcpPort: 5011,
  });

  // Create consumers for each producer
  const rtpCapabilities = router.rtpCapabilities;
  let peers: PeerStreamInfo[] = [];

  const audioConsumerA = await audioTransportA.consume({
    producerId: producers.audioProducerA.id,
    rtpCapabilities,
    paused: true,
  });
  const peerA: PeerStreamInfo = {
    userId,
    audioConsumer: audioConsumerA,
    audioPort: 5004,
    videoConsumer: undefined,
    id: userId,
  };
  peers.push(peerA);
  const videoConsumerA = await videoTransportA.consume({
    producerId: producers.videoProducerA.id,
    rtpCapabilities,
    paused: true,
  });

  const peerVA: PeerStreamInfo = {
    userId,
    id: userId,
    audioConsumer: undefined,
    videoPort: 5006,
    videoConsumer: videoConsumerA,
  };
  peers.push(peerVA);

  const audioConsumerB = await audioTransportB.consume({
    producerId: producers.audioProducerB.id,
    rtpCapabilities,
    paused: true,
  });

  const peerB: PeerStreamInfo = {
    userId,
    id: userId,
    audioConsumer: audioConsumerB,
    audioPort: 5008,
    videoConsumer: undefined,
  };
  peers.push(peerB);

  const videoConsumerB = await videoTransportB.consume({
    producerId: producers.videoProducerB.id,
    rtpCapabilities,
    paused: true,
  });
  const peerVB: PeerStreamInfo = {
    userId,
    id: userId,
    audioConsumer: undefined,
    videoPort: 5010,
    videoConsumer: videoConsumerB,
  };
  peers.push(peerVB);
  // Resume consumers
  // await audioConsumerA.resume();
  // await videoConsumerA.resume();
  // await audioConsumerB.resume();
  // await videoConsumerB.resume();
  const allConsumers = [
    audioConsumerA,
    videoConsumerA,
    audioConsumerB,
    videoConsumerB,
  ];

  console.log("----------------------------------------");

  console.log("----------------------------------------");

  const sdpFilePathArr = generateSdpContent(peers);
  console.log(sdpFilePathArr);
  let ffmpegSDPConfig = [];
  sdpFilePathArr.forEach((sdpFilePath) => {
    ffmpegSDPConfig.push(
      "-protocol_whitelist",
      "file,udp,rtp,rtcp,crypto,data"
    );
    ffmpegSDPConfig.push("-f", "sdp");
    ffmpegSDPConfig.push("-i", sdpFilePath);
    if (sdpFilePath.includes("audio")) {
      ffmpegSDPConfig.push("-c:a", "libopus");
      ffmpegSDPConfig.push("-thread_queue_size", "1024");
    }
  });

  // filtercomplexstring
  const videoIndexs = sdpFilePathArr.flatMap((sdpFilePath, index) => {
    if (sdpFilePath.includes("video")) {
      return [index];
    }
    return [];
  });
  let filtercomplexconfig = "";
  videoIndexs.forEach((index) => {
    filtercomplexconfig += `[${index}:v]scale=640:480,fps=24,format=yuv420p[${
      index == 1 ? "left" : "right"
    }];`;
  });
  filtercomplexconfig += `[left][right]hstack=inputs=2[video_out]`;
  ffmpegSDPConfig.push("-filter_complex", filtercomplexconfig);

  // Start FFmpeg process for HLS streaming
  let hlsProcess = spawn("ffmpeg", [
    // Input streams from Plain Transports
    ...ffmpegSDPConfig,

    "-map",
    "[video_out]",
    // "-map",
    // "[audio_out]",
    "-fflags",
    "+genpts+discardcorrupt+nobuffer",
    "-analyzeduration",
    "5000000",
    "-probesize",
    "2000000",

    // Video encoding for HLS
    "-c:v",
    "libx264",
    "-preset",
    "veryfast",
    "-tune",
    "zerolatency",
    "-b:v",
    "2000k",
    "-maxrate",
    "2000k",
    "-bufsize",
    "4000k",
    "-keyint_min",
    "30",
    "-g",
    "30",
    "-sc_threshold",
    "0",

    // Audio encoding
    "-c:a",
    "aac",
    "-b:a",
    "128k",
    "-ar",
    "48000",

    // HLS output settings
    "-loglevel",
    "debug",
    "-f",
    "hls",
    "-hls_time",
    "2",
    "-hls_list_size",
    "10",
    "-hls_flags",
    "delete_segments+append_list+discont_start+omit_endlist",
    "-hls_segment_filename",
    path.join(process.cwd(), "public/hls/combination/segment_%03d.ts"),
    path.join(process.cwd(), "public/hls/combination/stream.m3u8"),
  ]);

  hlsProcess.stdout.on("data", (data) => {
    console.log(`FFmpeg stdout: ${data}`);
  });

  hlsProcess.stderr.on("data", (data) => {
    console.log(`FFmpeg stderr: ${data}`);
  });

  hlsProcess.on("close", (code) => {
    console.log(`FFmpeg process exited with code ${code}`);
  });

  console.log("HLS streaming started");
  setTimeout(async () => {
    for await (const consumer of allConsumers) {
      console.log("all consume");
      if (consumer.kind == "video") {
        console.log("rewequwessing");
        await consumer.requestKeyFrame();
        await new Promise((resolve) => setTimeout(resolve, 1000));
        setTimeout(async () => {
          await consumer.requestKeyFrame();
        }, 2000);
      }
      await consumer.resume();
      console.log("resuming2222222222222222222");

      if (consumer.kind == "video") {
        await consumer.requestKeyFrame();
        await new Promise((resolve) => setTimeout(resolve, 1000));
      }
      await consumer.resume();
    }
  }, 40000);
  return hlsProcess;
}

export {
  stopFFmpeg,
  activeProcesses,
  // startMultiRTPToHLS,
  setupHLSTransports,
  startHLSStreaming,
};
