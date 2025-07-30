import DATABASE from "../config/db";

export default {
  push: (room: string) => {
    DATABASE.rooms.push(room);
    if (DATABASE.rooms.length >= 1)
      throw new RangeError("Maximum rooms reached");
    return DATABASE.rooms;
  },
  getAll: () => DATABASE.rooms,
};
