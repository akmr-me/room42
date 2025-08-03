import ffmpeg from "fluent-ffmpeg";
import fs from "fs";
import { Router } from "mediasoup/node/lib/RouterTypes";
import path from "path";
import { spawn } from "child_process";

const activeProcesses = new Map<string, any>();

interface PeerStreamInfo {
  index?: number;
  id: string;
  userId: string;
  videoConsumer?: {
    rtpParameters: {
      codecs: Array<{
        payloadType: number;
        mimeType: string;
        clockRate?: number;
        parameters?: any;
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
        parameters?: any;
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
  let mediaIndex = 0;
  // let defafultSDP = sdp;
  let sdpPathArray: string[] = [];
  const dirPath = path.join(process.cwd(), "public", "hls", "combination");
  if (fs.existsSync(dirPath)) {
    fs.rmSync(dirPath, { recursive: true, force: true });
  }

  peerStreams.forEach((peer, index) => {
    let videoSDP = `v=0\r\n`;
    videoSDP += `o=mediasoup 0 0 IN IP4 ${localIp}\r\n`;
    // @ts-ignore
    videoSDP += `s=Video Stream ${peer.index + 1}\r\n`;
    videoSDP += `c=IN IP4 ${localIp}\r\n`;
    videoSDP += `t=0 0\r\n`;
    // sdp += `a=tool:mediasoup\r\n`;
    // Add Video Media Description
    if (peer.videoConsumer && peer.videoPort) {
      const videoCodec = peer.videoConsumer.rtpParameters.codecs[0];
      const videoSSRC = peer.videoConsumer.rtpParameters.encodings[0]?.ssrc;

      if (videoCodec && videoSSRC) {
        let sdp = videoSDP;
        const payloadType = videoCodec.payloadType;
        const codecName = videoCodec.mimeType.split("/")[1]?.toUpperCase();
        const clockRate = videoCodec.clockRate || 90000;

        sdp += `m=video ${peer.videoPort} RTP/AVP ${payloadType}\r\n`;
        // sdp += `c=IN IP4 ${localIp}\r\n`;
        sdp += `a=rtpmap:${payloadType} ${codecName}/${clockRate}\r\n`;

        // Add codec-specific parameters
        if (codecName === "VP8") {
          sdp += `a=fmtp:${payloadType} max-fr=30;max-fs=12288\r\n`;
        } else if (codecName === "H264") {
          // sdp += `a=fmtp:${payloadType} packetization-mode=1;profile-level-id=42e01f\r\n`;
          sdp += `a=rtpmap:${payloadType} H264/90000 \r\n`;

          let fmtpParams: string[] = [];
          console.log("videoCodec.parameters", videoCodec.parameters);
          if (videoCodec.parameters) {
            const profileLevelId =
              videoCodec.parameters["profile-level-id"] || "42e01e";
            fmtpParams.push(`profile-level-id=${profileLevelId}`);

            const packetizationMode =
              videoCodec.parameters["packetization-mode"] || "1";
            fmtpParams.push(`packetization-mode=${packetizationMode}`);

            if (videoCodec.parameters["level-asymmetry-allowed"]) {
              fmtpParams.push(
                `level-asymmetry-allowed=${videoCodec.parameters["level-asymmetry-allowed"]}`
              );
            }
          } else {
            fmtpParams.push("profile-level-id=42e01e");
            fmtpParams.push("packetization-mode=1");
          }

          sdp += `a=fmtp:${payloadType} ${fmtpParams.join(";")}\r\n`;
        }

        sdp += `a=sendonly\r\n`;
        sdp += `a=rtcp:${peer.videoPort + 1} IN IP4 127.0.0.1\r\n`;
        // sdp += `a=ssrc:${videoSSRC} cname:video${mediaIndex}\r\n`;

        // create sdp file here

        const sdpFilePath = path.join(dirPath, `video_${mediaIndex}.sdp`);

        fs.mkdirSync(dirPath, { recursive: true });
        fs.writeFileSync(sdpFilePath, sdp);
        sdpPathArray.push(sdpFilePath);

        mediaIndex++;
      }
    }

    let defafaultAudioSDP = `v=0\r\n`;
    defafaultAudioSDP += `o=mediasoup 0 0 IN IP4 ${localIp}\r\n`;
    // defafaultAudioSDP += `s=MediasoupRTPInput\r\n`;
    // @ts-ignore
    defafaultAudioSDP += `s=Audio Stream ${peer.index + 1}\r\n`;
    defafaultAudioSDP += `c=IN IP4 127.0.0.1\r\n`;
    defafaultAudioSDP += `t=0 0\r\n`;
    // defafaultAudioSDP += `a=tool:mediasoup\r\n`;
    // Add Audio Media Description
    if (peer.audioConsumer && peer.audioPort) {
      const audioCodec = peer.audioConsumer.rtpParameters.codecs[0];
      const audioSSRC = peer.audioConsumer.rtpParameters.encodings[0]?.ssrc;

      if (audioCodec && audioSSRC) {
        let sdp = defafaultAudioSDP;
        const payloadType = audioCodec.payloadType;
        const codecName = audioCodec.mimeType.split("/")[1]?.toUpperCase();
        const clockRate = audioCodec.clockRate || 48000;

        sdp += `m=audio ${peer.audioPort} RTP/AVP ${payloadType}\r\n`;
        // sdp += `c=IN IP4 ${localIp}\r\n`;

        if (codecName === "OPUS") {
          sdp += `a=rtpmap:${payloadType} ${codecName}/${clockRate}/2\r\n`;
          sdp += `a=fmtp:${payloadType} minptime=10;useinbandfec=1;stereo=1;sprop-stereo=1;maxplaybackrate=48000;cbr=1\r\n`;
        } else if (codecName === "PCMU") {
          sdp += `a=rtpmap:${payloadType} PCMU/8000\r\n`;
        } else if (codecName === "PCMA") {
          sdp += `a=rtpmap:${payloadType} PCMA/8000\r\n`;
        } else {
          sdp += `a=rtpmap:${payloadType} ${codecName}/${clockRate}\r\n`;
        }

        // sdp += `a=recvonly\r\n`;
        // sdp += `a=ssrc:${audioSSRC} cname:audio${mediaIndex}\r\n`;

        // RTCP and direction
        sdp += `a=rtcp:${peer.audioPort + 1} IN IP4 127.0.0.1\r\n`;
        sdp += `a=sendonly\r\n`;

        // Add control attributes for better synchronization
        sdp += `a=control:streamid=${peer.index}\r\n`;
        sdp += `a=ts-refclk:local\r\n`;

        // Add ptime for consistent packet timing - increased for stability
        sdp += `a=ptime:20\r\n`;

        // Add receiver buffer size hint - increased for better buffering
        sdp += `a=x-receivebuffer:4096\r\n`;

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
  userId: string
) {
  const { audioTransportA, videoTransportA, audioTransportB, videoTransportB } =
    transports;

  // Connect transports to specific ports for FFmpeg
  // await audioTransportA.connect({
  //   ip: "127.0.0.1",
  //   port: 5004,
  //   rtcpPort: 5005,
  // });
  // await videoTransportA.connect({
  //   ip: "127.0.0.1",
  //   port: 5006,
  //   rtcpPort: 5007,
  // });
  // await audioTransportB.connect({
  //   ip: "127.0.0.1",
  //   port: 5008,
  //   rtcpPort: 5009,
  // });
  // await videoTransportB.connect({
  //   ip: "127.0.0.1",
  //   port: 5010,
  //   rtcpPort: 5011,
  // });

  await Promise.all([
    audioTransportA.connect({
      ip: "127.0.0.1",
      port: 5004,
      rtcpPort: 5005,
    }),
    videoTransportA.connect({
      ip: "127.0.0.1",
      port: 5006,
      rtcpPort: 5007,
    }),
    audioTransportB.connect({
      ip: "127.0.0.1",
      port: 5008,
      rtcpPort: 5009,
    }),
    videoTransportB.connect({
      ip: "127.0.0.1",
      port: 5010,
      rtcpPort: 5011,
    }),
  ]);

  // Create consumers for each producer
  const rtpCapabilities = router.rtpCapabilities;
  let peers: PeerStreamInfo[] = [];

  const audioConsumerA = await audioTransportA.consume({
    producerId: producers.audioProducerA.id,
    rtpCapabilities,
    paused: true,
  });

  // ----------------------------------------------------------------------------

  if (
    audioConsumerA.rtpParameters.encodings &&
    audioConsumerA.rtpParameters.encodings.length > 0
  ) {
    try {
      await audioConsumerA.setPreferredLayers({
        spatialLayer: 0,
        temporalLayer: 2,
      });
      console.log(
        `Set preferred layers for audio consumer A ${audioConsumerA.id}`
      );
    } catch (e: any) {
      console.log(`Could not set preferred layers for audio A: ${e.message}`);
    }
  }

  // ----------------------------------------------------------------------------

  const peerA: PeerStreamInfo = {
    userId,
    audioConsumer: audioConsumerA,
    audioPort: 5004,
    videoConsumer: undefined,
    id: userId,
    index: 0,
  };
  peers.push(peerA);
  const videoConsumerA = await videoTransportA.consume({
    producerId: producers.videoProducerA.id,
    rtpCapabilities,
    paused: true,
  });
  videoConsumerA.requestKeyFrame();
  setTimeout(() => videoConsumerA.requestKeyFrame(), 500);
  setTimeout(() => videoConsumerA.requestKeyFrame(), 1000);

  const peerVA: PeerStreamInfo = {
    userId,
    id: userId,
    audioConsumer: undefined,
    videoPort: 5006,
    videoConsumer: videoConsumerA,
    index: 1,
  };
  peers.push(peerVA);

  const audioConsumerB = await audioTransportB.consume({
    producerId: producers.audioProducerB.id,
    rtpCapabilities,
    paused: true,
  });
  if (
    audioConsumerB.rtpParameters.encodings &&
    audioConsumerB.rtpParameters.encodings.length > 0
  ) {
    try {
      await audioConsumerB.setPreferredLayers({
        spatialLayer: 0,
        temporalLayer: 2,
      });
      console.log(
        `Set preferred layers for audio consumer A ${audioConsumerB.id}`
      );
    } catch (e: any) {
      console.log(`Could not set preferred layers for audio A: ${e.message}`);
    }
  }

  const peerB: PeerStreamInfo = {
    userId,
    id: userId,
    audioConsumer: audioConsumerB,
    audioPort: 5008,
    videoConsumer: undefined,
    index: 2,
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
    index: 3,
  };
  videoConsumerB.requestKeyFrame();
  setTimeout(() => videoConsumerB.requestKeyFrame(), 500);
  setTimeout(() => videoConsumerB.requestKeyFrame(), 1000);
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
  const audioConsumers = [audioConsumerA, audioConsumerB];
  const videoConsumers = [videoConsumerA, videoConsumerB];

  console.log("----------------------------------------");

  console.log("----------------------------------------");

  const sdpFilePathArr = generateSdpContent(peers);
  console.log(sdpFilePathArr);
  let ffmpegSDPConfig = [];

  sdpFilePathArr.forEach((sdpFilePath, i) => {
    if (sdpFilePath.includes("audio")) {
      console.log(`Adding audio input ${i + 1} to FFmpeg command`);
      ffmpegSDPConfig.push(
        "-protocol_whitelist",
        "file,udp,rtp,rtcp,crypto,data"
      );
      ffmpegSDPConfig.push("-f", "sdp");
      ffmpegSDPConfig.push("-c:a", "libopus");
      ffmpegSDPConfig.push("-thread_queue_size", "1024");
      // ffmpegSDPConfig.push("-reorder_queue_size", "512");
      ffmpegSDPConfig.push("-i", sdpFilePath);
    }
    // });
    // sdpFilePathArr.forEach((sdpFilePath) => {
    if (sdpFilePath.includes("video")) {
      ffmpegSDPConfig.push(
        "-protocol_whitelist",
        "file,udp,rtp,rtcp,crypto,data"
      );
      // ffmpegSDPConfig.push("-thread_queue_size", "1024");
      ffmpegSDPConfig.push("-f", "sdp");
      // ffmpegSDPConfig.push("-reorder_queue_size", "512");

      ffmpegSDPConfig.push("-i", sdpFilePath);
    }
  });

  // let audioMixString = '';

  let audioMixString = "";
  let filterComplexString = "";

  // Ultra-simplified audio handling for maximum reliability
  if (audioConsumers.length > 0) {
    // For each audio stream, apply more robust processing for better sync
    for (let i = 0; i < audioConsumers.length; i++) {
      let j = i == 0 ? 0 : 2;
      // Enhanced audio processing: resampling with precise timing, volume normalization, and sync correction
      audioMixString += `[${j}:a]aresample=48000:first_pts=0,asetpts=PTS-STARTPTS,asetnsamples=n=1024:p=1,volume=1.0[a${j}];`;
    }

    // Handle mixing based on number of streams
    if (audioConsumers.length > 1) {
      let mixInputs = "";
      for (let i = 0; i < audioConsumers.length; i++) {
        let j = i == 0 ? 0 : 2;
        mixInputs += `[a${j}]`;
      }
      // Enhanced mixing with better parameters for sync
      filterComplexString =
        audioMixString +
        `${mixInputs}amix=inputs=${audioConsumers.length}:dropout_transition=0:normalize=0[amixed];` +
        `[amixed]aresample=48000:async=1000,asetrate=48000,aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo[audio_out];`;
    } else {
      // For single stream, apply sync correction
      filterComplexString =
        audioMixString +
        `[a0]aresample=48000:async=1000,asetrate=48000,aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo[audio_out];`;
    }
  } else {
    // Generate silent audio if no audio producers
    filterComplexString +=
      "anullsrc=channel_layout=stereo:sample_rate=48000[audio_out];";
  }

  // filtercomplexstring
  const videoIndexs = sdpFilePathArr.flatMap((sdpFilePath, index) => {
    if (sdpFilePath.includes("video")) {
      return [index];
    }
    return [];
  });
  let filtercomplexconfig = "" + filterComplexString;
  videoIndexs.forEach((index, i) => {
    filtercomplexconfig += `[${index}:v]setpts=PTS-STARTPTS,scale=640:480,fps=24,format=yuv420p[${
      index == 1 ? "left" : "right"
    }];`;
  });
  filtercomplexconfig += `[left][right]hstack=inputs=2[video_out]`;
  ffmpegSDPConfig.push("-filter_complex", filtercomplexconfig);
  ffmpegSDPConfig.push("-map", "[audio_out]", "-map", "[video_out]");

  // for (const consumer of allConsumers) {
  //   await consumer.resume();
  //   if (consumer.kind === "video") {
  //     await consumer.requestKeyFrame();
  //   }
  // }

  const ffmpegOptions = [
    // Input streams from Plain Transports
    "-report",
    "-y",

    "-fflags",
    "+genpts+discardcorrupt",
    // "+genpts+discardcorrupt+nobuffer",
    "-avoid_negative_ts",
    "make_zero",
    "-thread_queue_size",
    "1024",
    // "-protocol_whitelist",
    // "file,udp,rtp,rtcp,crypto,data",
    "-rtbufsize",
    "100M",
    "-analyzeduration",
    "5000000",
    "-probesize",
    "2000000",
    // "-reorder_queue_size",
    // "512",
    // "-use_wallclock_as_timestamps",
    // "1",
    "-max_delay",
    "5000000",
    // "-copytb",
    // "1",
    // "-buffer_size ",
    // "26214400",
    ...ffmpegSDPConfig,
    //     "-filter_complex",
    //     `[0:a][2:a]amix=inputs=2:duration=first:dropout_transition=2[audio_out];
    //   [1:v]scale=640:480[left];
    //   [3:v]scale=640:480[right];
    //   [left][right]hstack=inputs=2[video_out]
    // `,

    // "-map",
    // "[video_out]",
    // "-map",
    // "[audio_out]",
    "-c:a",
    "aac",
    "-b:a",
    "192k", // Higher bitrate for better quality
    "-ar",
    "48000", // Standard audio sample rate
    "-ac",
    "2",

    // Enhanced sync options
    // "-fps_mode",
    // "cfr", // Constant framerate mode (modern replacement for vsync)
    // "-fps_mode",
    // "passthrough",
    "-vsync",
    "cfr",

    // "-async",
    // "1000", // Allow more audio timestamp adjustment
    "-shortest", // End encoding when shortest input stream ends
    "-max_interleave_delta",
    "0",

    // Video encoding for HLS
    "-c:v",
    "libx264",
    "-preset",
    "ultrafast", // Good balance between quality and encoding speed
    "-tune",
    "zerolatency", // Optimize for low latency
    "-profile:v",
    "main",
    "-level",
    "4.0",
    "-b:v",
    "1500k",
    "-maxrate",
    "1800k",
    "-bufsize",
    "3000k",
    "-g",
    "48", // GOP size aligned with 2-second segments (24fps × 2s)
    "-keyint_min",
    "48", // Match GOP size for consistency
    "-sc_threshold",
    "0", // Disable scene change detection
    "-r",
    "24", // 24fps for stability
    "-x264opts",
    "no-scenecut:vbv-maxrate=1800:vbv-bufsize=3000:nal-hrd=cbr", // CBR mode for better sync
    "-force_key_frames",
    "expr:gte(t,n_forced*2)",
    "-max_muxing_queue_size",
    "9999", // Prevent muxing queue errors
    "-muxdelay",
    "0", // Minimize muxing delay
    "-muxpreload",
    "0",

    // "-threads",
    // "1",

    // HLS output settings
    "-f",
    "hls",
    "-hls_time",
    "2", // 2-second segments
    "-hls_list_size",
    "5",
    "-hls_flags",
    "delete_segments+append_list+discont_start+omit_endlist", // Ensure segments are deleted
    "-hls_delete_threshold",
    "1", // Delete segments as soon as they're not needed
    "-hls_segment_type",
    "mpegts", // Use MPEG-TS container for segments
    "-hls_allow_cache",
    "0", // Disable caching to prevent stale segments
    "-start_number",
    "0",
    "-hls_segment_filename",
    path.join(process.cwd(), "public/hls/combination/segment_%03d.ts"),
    path.join(process.cwd(), "public/hls/combination/stream.m3u8"),
  ];

  console.log("ffmpeg options", ffmpegOptions.join(" "));
  // Start FFmpeg process for HLS streaming
  // const ffmpegpaht = "C:\ffmpeg\ffmpeg-7.1.1-essentials_build\bin";
  const ffmpegpaht =
    "C:\\ffmpeg\\ffmpeg-7.1.1-essentials_build\\bin\\ffmpeg.exe";
  let hlsProcess = spawn("ffmpeg", ffmpegOptions);
  //  {
  //   cwd: path.join(process.cwd(), "public/hls/combination/test"),
  //   detached: false,
  //   stdio: ["pipe", "pipe", "pipe"],
  // }

  hlsProcess.stdout.on("data", (data) => {
    console.log(`FFmpeg stdout: ${data}`);
  });

  hlsProcess.stderr.on("data", (data) => {
    const message = data.toString();

    // Filter out common non-critical messages
    if (
      message.includes("dropping old packet") ||
      message.includes("Non-monotonous DTS") ||
      message.includes("PTS < DTS")
    ) {
      // These are usually harmless timing warnings
      console.log(`FFmpeg timing warning: ${message}`);
    } else if (
      message.includes("Invalid NAL unit") &&
      message.includes("skipping")
    ) {
      // H264 parsing warnings - usually harmless
      console.log(`FFmpeg H264 warning: ${message}`);
    } else {
      console.log(`FFmpeg stderr: ${message}`);
    }
  });

  hlsProcess.on("close", (code) => {
    console.log(`FFmpeg process exited with code ${code}`);
  });

  console.log("HLS streaming started", JSON.stringify(ffmpegOptions));

  // --- 7. Wait for FFmpeg to initialize, then resume consumers sequentially ---
  setTimeout(async () => {
    try {
      // Resume consumers one by one with improved keyframe handling
      for (const consumer of allConsumers) {
        if (consumer.kind === "video") {
          // Request multiple keyframes with increasing delays
          await consumer.requestKeyFrame();
          console.log(
            `Initial keyframe requested for video consumer ${consumer.id}`
          );

          // Wait longer before resuming video consumers
          await new Promise((resolve) => setTimeout(resolve, 500));

          // Request another keyframe
          await consumer.requestKeyFrame();
          console.log(
            `Second keyframe requested for video consumer ${consumer.id}`
          );

          await new Promise((resolve) => setTimeout(resolve, 500));
        }

        // Resume the consumer
        await consumer.resume();
        console.log(`Resumed consumer ${consumer.id}`);

        // Request one more keyframe after resuming video consumers
        if (consumer.kind === "video") {
          await new Promise((resolve) => setTimeout(resolve, 200));
          await consumer.requestKeyFrame();
          console.log(
            `Post-resume keyframe requested for video consumer ${consumer.id}`
          );
        }

        await new Promise((resolve) => setTimeout(resolve, 200)); // Increased delay between consumers
      }
      console.log(`All consumers resumed for room ${"some id"}`);

      // Set up periodic keyframe requests for video consumers
      const keyframeInterval = setInterval(() => {
        videoConsumers.forEach((consumer) => {
          consumer.requestKeyFrame();
          console.log(
            `Periodic keyframe requested for video consumer ${consumer.id}`
          );
        });
      }, 5000); // Request keyframes every 5 seconds

      // Store the interval for cleanup
      // if (hlsProcesses.has(roomId)) {
      //   const hlsProcess = hlsProcesses.get(roomId);
      //   if (hlsProcess) {
      //     hlsProcess.keyframeInterval = keyframeInterval;
      //   }
      // }
    } catch (error) {
      console.error(`Error resuming consumers for room ${"someerror"}:`, error);
    }
  }, 3000);
  return hlsProcess;
}

export {
  stopFFmpeg,
  activeProcesses,
  // startMultiRTPToHLS,
  setupHLSTransports,
  startHLSStreaming,
};
