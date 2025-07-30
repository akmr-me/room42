import { DB } from "../types";

const DATABASE: Readonly<DB> = Object.freeze({
  rooms: [],
  users: [],
  messages: [],
});

export default DATABASE;
