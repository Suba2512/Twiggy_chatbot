import crypto from "crypto";
import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { getDefaultCoords } from "../config.js";
import { execute, queryOne } from "../db/database.js";
import {
  getUserById,
  hashPassword,
  requireAuth,
  signToken,
  verifyPassword,
  type AuthenticatedRequest,
} from "../lib/auth.js";
import { normalizeAllergen } from "../lib/guardrails.js";

const router = Router();

const dietEnum = z.enum(["veg", "jain", "eggetarian", "nonveg"]);

const signupSchema = z.object({
  email: z.string().email(),
  password: z.string().min(6, "Password must be at least 6 characters"),
  name: z.string().min(1).max(80).default("Twiggy User"),
  city: z.string().min(1).max(50).default("Bengaluru"),
  address: z.string().min(2).max(200).optional(),
  diet: dietEnum.default("nonveg"),
  allergens: z.array(z.string()).default([]),
  budget: z.number().int().min(50).max(50000).default(500),
});

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

const updateProfileSchema = z.object({
  name: z.string().min(1).max(80).optional(),
  city: z.string().min(1).max(50).optional(),
  address: z.string().min(2).max(200).optional(),
  diet: dietEnum.optional(),
  allergens: z.array(z.string()).optional(),
  budget: z.number().int().min(50).max(50000).optional(),
});

const evalTokenSchema = z.object({
  diet: dietEnum.default("nonveg"),
  allergens: z.array(z.string()).default([]),
  city: z.string().min(1).max(50).default("Bengaluru"),
  budget: z.number().int().min(50).max(50000).default(500),
  address: z.string().min(1).max(200).optional(),
});

router.post("/auth/signup", async (req: Request, res: Response) => {
  try {
    const parsed = signupSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid signup input", details: parsed.error.flatten() });
      return;
    }
    const { email, password, name, city, diet, budget } = parsed.data;
    const normalizedEmail = email.toLowerCase().trim();

    const existing = await queryOne("SELECT id FROM users WHERE email = ?", [normalizedEmail]);
    if (existing) {
      res.status(409).json({ error: "An account with this email already exists." });
      return;
    }

    const id = `usr_${crypto.randomBytes(8).toString("hex")}`;
    const passwordHash = await hashPassword(password);
    const coords = getDefaultCoords(city);
    const address = parsed.data.address || `Central ${city}`;
    const allergens = [...new Set(parsed.data.allergens.map(normalizeAllergen).filter(Boolean))];
    const now = new Date().toISOString();

    await execute(
      `INSERT INTO users (id, email, password_hash, name, city, address, lat, lng, diet, allergens, budget, is_eval_user, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)`,
      [
        id,
        normalizedEmail,
        passwordHash,
        name.trim(),
        city.trim(),
        address,
        coords.lat,
        coords.lng,
        diet,
        JSON.stringify(allergens),
        budget,
        now,
      ]
    );

    const user = await getUserById(id);
    const token = signToken(id);
    res.status(201).json({ token, user });
  } catch (err) {
    console.error("Signup error:", err);
    res.status(500).json({ error: "Failed to create account." });
  }
});

router.post("/auth/login", async (req: Request, res: Response) => {
  try {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Email and password are required." });
      return;
    }
    const normalizedEmail = parsed.data.email.toLowerCase().trim();
    const row = await queryOne<{ id: string; password_hash: string }>(
      "SELECT id, password_hash FROM users WHERE email = ?",
      [normalizedEmail]
    );
    if (!row) {
      res.status(401).json({ error: "Invalid email or password." });
      return;
    }
    const valid = await verifyPassword(parsed.data.password, row.password_hash);
    if (!valid) {
      res.status(401).json({ error: "Invalid email or password." });
      return;
    }

    const user = await getUserById(row.id);
    const token = signToken(row.id);
    res.json({ token, user });
  } catch (err) {
    console.error("Login error:", err);
    res.status(500).json({ error: "Failed to log in." });
  }
});

router.get("/auth/me", requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  res.json({ user: req.user });
});

router.patch("/auth/me", requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const parsed = updateProfileSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid profile update", details: parsed.error.flatten() });
      return;
    }
    const user = req.user!;
    const city = parsed.data.city?.trim() || user.city;
    const coords = parsed.data.city ? getDefaultCoords(city) : { lat: user.lat, lng: user.lng };
    const allergens = parsed.data.allergens
      ? [...new Set(parsed.data.allergens.map(normalizeAllergen).filter(Boolean))]
      : user.allergens;

    await execute(
      `UPDATE users
       SET name = ?, city = ?, address = ?, lat = ?, lng = ?, diet = ?, allergens = ?, budget = ?
       WHERE id = ?`,
      [
        parsed.data.name?.trim() || user.name,
        city,
        parsed.data.address?.trim() || user.address,
        coords.lat,
        coords.lng,
        parsed.data.diet || user.diet,
        JSON.stringify(allergens),
        parsed.data.budget ?? user.budget,
        user.id,
      ]
    );

    const updated = await getUserById(user.id);
    res.json({ user: updated });
  } catch (err) {
    console.error("Profile update error:", err);
    res.status(500).json({ error: "Failed to update profile." });
  }
});

/**
 * REQUIRED HACKATHON CONTRACT:
 * POST /api/eval/token
 * Creates a fresh isolated user with the given diet/allergens/city/budget profile
 * and returns { token } usable directly as the Bearer token on /mcp and /api/*.
 */
router.post("/eval/token", async (req: Request, res: Response) => {
  try {
    const parsed = evalTokenSchema.safeParse(req.body || {});
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid eval profile", details: parsed.error.flatten() });
      return;
    }
    const { diet, city, budget } = parsed.data;
    const allergens = [...new Set(parsed.data.allergens.map(normalizeAllergen).filter(Boolean))];
    const coords = getDefaultCoords(city);
    const id = `eval_${crypto.randomBytes(8).toString("hex")}`;
    const email = `${id}@eval.twiggy.local`;
    const passwordHash = await hashPassword(crypto.randomBytes(16).toString("hex"));
    const address = parsed.data.address || `Central ${city}`;
    const now = new Date().toISOString();

    await execute(
      `INSERT INTO users (id, email, password_hash, name, city, address, lat, lng, diet, allergens, budget, is_eval_user, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`,
      [
        id,
        email,
        passwordHash,
        `Eval User (${diet})`,
        city.trim(),
        address,
        coords.lat,
        coords.lng,
        diet,
        JSON.stringify(allergens),
        budget,
        now,
      ]
    );

    const token = signToken(id);
    const user = await getUserById(id);
    res.status(201).json({ token, user });
  } catch (err) {
    console.error("Eval token error:", err);
    res.status(500).json({ error: "Failed to create eval token." });
  }
});

export default router;
