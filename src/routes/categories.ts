import { Router } from "express";
import { db } from "../db/index.js";
import { categories } from "../db/schema.js";
import { asc } from "drizzle-orm";

export const categoriesRouter = Router();

categoriesRouter.get("/", async (_req, res) => {
  const all = await db.select().from(categories).orderBy(asc(categories.name));
  res.json(all);
});