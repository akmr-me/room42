import express from "express";
import http from "http";
import { Server } from "socket.io";
import { registerSocketEvents } from "./sockets/signaling";
import path from "path";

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

// Routes
app.use("/api", require("./routes").default);
app.use("/hls", express.static(path.join(__dirname, "public", "hls")));

// Socker
io.on("connection", (socket) => {
  console.log(`socket connected on ${socket.id}`);
  registerSocketEvents(io, socket);
});

export default server;
