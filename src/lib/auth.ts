import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import type { Request, Response, NextFunction } from "express";
import { CONFIG } from "../config.js";
import { queryOne } from "../db/database.js";

export type DietType = "veg" | "jain" | "eggetarian" | "nonveg";

export interface UserProfile {
  id: string;
  email: string;
  name: string;
  city: string;
  address: string;
  lat: number;
  lng: number;
  diet: DietType;
  allergens: string[];
  budget: number;
  is_eval_user: boolean;
  created_at: string;
}

interface RawUserRow {
  id: string;
  email: string;
  password_hash: string;
  name: string;
  city: string;
  address: string;
  lat: number;
  lng: number;
  diet: DietType;
  allergens: string;
  budget: number;
  is_eval_user: number;
  created_at: string;
}

export function mapUserRow(row: RawUserRow): UserProfile {
  let allergens: string[] = [];
  try {
    const parsed = JSON.parse(row.allergens || "[]");
    if (Array.isArray(parsed)) {
      allergens = parsed.map((a) => String(a).toLowerCase().trim()).filter(Boolean);
    }
  } catch {
    allergens = [];
  }
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    city: row.city,
    address: row.address,
    lat: Number(row.lat),
    lng: Number(row.lng),
    diet: row.diet,
    allergens,
    budget: Number(row.budget),
    is_eval_user: Boolean(row.is_eval_user),
    created_at: row.created_at,
  };
}

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, 10);
}

export async function verifyPassword(password: string, hash: string): Promise<boolean> {
  return bcrypt.compare(password, hash);
}

export function signToken(userId: string): string {
  return jwt.sign({ sub: userId }, CONFIG.jwtSecret, { expiresIn: "30d" });
}

export function verifyToken(token: string): { sub: string } | null {
  try {
    const decoded = jwt.verify(token, CONFIG.jwtSecret);
    if (typeof decoded === "object" && decoded && "sub" in decoded) {
      return { sub: String(decoded.sub) };
    }
    return null;
  } catch {
    return null;
  }
}

export async function getUserById(userId: string): Promise<UserProfile | null> {
  const row = await queryOne<RawUserRow>("SELECT * FROM users WHERE id = ?", [userId]);
  return row ? mapUserRow(row) : null;
}

export async function getUserFromBearerHeader(
  authHeader: string | undefined
): Promise<UserProfile | null> {
  if (!authHeader || !authHeader.startsWith("Bearer ")) return null;
  const token = authHeader.slice(7).trim();
  if (!token) return null;
  const payload = verifyToken(token);
  if (!payload) return null;
  return getUserById(payload.sub);
}

// Extend Express Request to carry the authenticated user
export interface AuthenticatedRequest extends Request {
  user?: UserProfile;
}

export async function requireAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const user = await getUserFromBearerHeader(req.headers.authorization);
    if (!user) {
      res.status(401).json({ error: "Unauthorized: valid Bearer token required." });
      return;
    }
    req.user = user;
    next();
  } catch (err) {
    next(err);
  }
}
