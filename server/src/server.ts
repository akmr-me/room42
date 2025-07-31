import express from "express";
import http from "http";
import { Server } from "socket.io";
import { registerSocketEvents } from "./sockets/signaling";
import path from "path";
import cors from "cors";

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    // origin: "http://localhost:3000",
    origin: "*",
    methods: ["GET", "POST"],
  },
});

// middleware
app.use(express.json());
app.use(cors());
// Routes
app.use("/api", require("./routes").default);
// --- ADD THIS LINE ---
// This serves all files directly from the 'public' directory
app.use(express.static(path.join(process.cwd(), "public")));

// Your existing HLS specific route (keep this if you want the /hls prefix for HLS)
// app.use("/hls", express.static(path.join(process.cwd(), "public", "hls")));

// Socker
io.on("connection", (socket) => {
  console.log(`socket connected on ${socket.id}`);
  registerSocketEvents(io, socket);
});

export default server;
