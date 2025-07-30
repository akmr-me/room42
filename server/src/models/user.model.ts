import DATABASE from "../config/db";
import { User } from "../types";

const User = {
  push: (user: User): User[] => {
    DATABASE.users.push(user);
    return DATABASE.users;
  },
  getAll: (): User[] => DATABASE.users,
  removeUser: (socketId: string): User | null => {
    const index = DATABASE.users.findIndex((u) => u.socketId === socketId);
    if (index !== -1) {
      const userToBeRemoved = DATABASE.users[index];
      DATABASE.users.splice(index, 1);
      return userToBeRemoved;
    }
    return null;
  },
};

export default User;
