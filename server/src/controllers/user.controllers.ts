import { Request, Response } from "express";

export const getUser = (_req: Request, res: Response) => {
  res.json({ message: "get user" });
};
