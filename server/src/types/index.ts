export type DB = {
  rooms: string[];
  users: User[];
  messages: string[];
};

export type User = { socketId: string; role: string };
