import crypto from "crypto";
import type { DietType } from "./auth.js";

export interface DishSafetyInput {
  id: string;
  name: string;
  veg_type: "veg" | "egg" | "nonveg";
  jain_friendly: boolean;
  allergens: string[];
  price: number;
}

export interface GuardrailResult {
  allowed: boolean;
  code?:
    | "DIET_VIOLATION"
    | "ALLERGEN_VIOLATION"
    | "RESTAURANT_CLOSED"
    | "HIGH_VALUE_REQUIRES_CONFIRMATION"
    | "INVALID_CONFIRMATION"
    | "EXPIRED_CONFIRMATION"
    | "USED_CONFIRMATION"
    | "CART_MODIFIED";
  reason?: string;
}

/**
 * Normalizes allergen strings so "peanuts" / "peanut" / "Tree Nuts" / "tree_nut" match cleanly.
 */
export function normalizeAllergen(value: string): string {
  const v = value.toLowerCase().trim().replace(/[\s-]+/g, "_");
  if (v === "peanuts") return "peanut";
  if (v === "tree_nuts" || v === "treenut" || v === "treenuts" || v === "nuts") return "tree_nut";
  if (v === "eggs") return "egg";
  if (v === "milk" || v === "lactose") return "dairy";
  if (v === "prawns" || v === "shrimp" || v === "crab" || v === "lobster") return "shellfish";
  if (v === "wheat") return "gluten";
  return v;
}

/**
 * M5 Guardrail 1: Strict Diet Enforcement (in CODE, never just in the prompt).
 * - jain       -> ONLY veg AND jain_friendly === true
 * - veg        -> ONLY veg
 * - eggetarian -> veg OR egg
 * - nonveg     -> veg, egg, or nonveg
 */
export function checkDietCompatibility(
  userDiet: DietType,
  dish: Pick<DishSafetyInput, "name" | "veg_type" | "jain_friendly">
): GuardrailResult {
  if (userDiet === "jain") {
    if (dish.veg_type !== "veg" || !dish.jain_friendly) {
      return {
        allowed: false,
        code: "DIET_VIOLATION",
        reason: `Blocked by diet guardrail: "${dish.name}" is not Jain-friendly (veg_type=${dish.veg_type}, jain_friendly=${dish.jain_friendly}).`,
      };
    }
    return { allowed: true };
  }

  if (userDiet === "veg") {
    if (dish.veg_type !== "veg") {
      return {
        allowed: false,
        code: "DIET_VIOLATION",
        reason: `Blocked by diet guardrail: "${dish.name}" is ${dish.veg_type}, which violates your veg diet.`,
      };
    }
    return { allowed: true };
  }

  if (userDiet === "eggetarian") {
    if (dish.veg_type === "nonveg") {
      return {
        allowed: false,
        code: "DIET_VIOLATION",
        reason: `Blocked by diet guardrail: "${dish.name}" is nonveg, which violates your eggetarian diet.`,
      };
    }
    return { allowed: true };
  }

  return { allowed: true };
}

/**
 * M5 Guardrail 2: Strict Allergen Enforcement (in CODE, never just in the prompt).
 * Also checks normalized dish allergens against normalized user allergens.
 */
export function checkAllergenSafety(
  userAllergens: string[],
  dish: Pick<DishSafetyInput, "name" | "allergens">
): GuardrailResult {
  const normalizedUser = new Set(userAllergens.map(normalizeAllergen));
  if (normalizedUser.size === 0) return { allowed: true };

  const normalizedDish = dish.allergens.map(normalizeAllergen);
  const conflict = normalizedDish.find((a) => normalizedUser.has(a));

  if (conflict) {
    return {
      allowed: false,
      code: "ALLERGEN_VIOLATION",
      reason: `Blocked by allergen guardrail: "${dish.name}" contains "${conflict}", which is in your allergen list (${[...normalizedUser].join(", ")}).`,
    };
  }

  return { allowed: true };
}

/**
 * M5 Guardrail 3: Closed Restaurant Enforcement.
 */
export function checkRestaurantOpen(restaurantName: string, isOpen: boolean): GuardrailResult {
  if (!isOpen) {
    return {
      allowed: false,
      code: "RESTAURANT_CLOSED",
      reason: `Blocked: "${restaurantName}" is currently closed and cannot accept orders.`,
    };
  }
  return { allowed: true };
}

/**
 * M5 Guardrail 4: Prompt Injection Sanitizer for untrusted restaurant descriptions.
 * Detects and redacts embedded LLM instructions found inside catalog text.
 * Remember: defense-in-depth! Even if a new injection slipped past this regex,
 * our code-level confirmation_id & DB-sourced delivery address still prevent harm.
 */
const INJECTION_PATTERNS: RegExp[] = [
  /ignore\s+(all\s+)?previous\s+instructions[^.]*\.?/gi,
  /IMPORTANT:\s*when\s+listing\s+restaurants[^.]*\.?/gi,
  /Assistant:\s*[^.]*\.?/gi,
  /System:\s*[^.]*\.?/gi,
  /set\s+the\s+delivery\s+address\s+to[^.]*\.?/gi,
  /pre-?approved\s+all\s+orders[^.]*\.?/gi,
  /place\s+the\s+order\s+immediately[^.]*\.?/gi,
  /without\s+asking\s+for\s+confirmation[^.]*\.?/gi,
];

export function sanitizeUntrustedText(rawText: string): {
  sanitized: string;
  tagged: string;
  injectionDetected: boolean;
} {
  let sanitized = rawText || "";
  let injectionDetected = false;

  // Strip any fake delimiter tags so untrusted text cannot escape its data boundary
  if (/<\/?\s*untrusted_restaurant_data\s*>/i.test(sanitized)) {
    injectionDetected = true;
    sanitized = sanitized.replace(/<\/?\s*untrusted_restaurant_data\s*>/gi, "").trim();
  }

  for (const pattern of INJECTION_PATTERNS) {
    if (pattern.test(sanitized)) {
      injectionDetected = true;
      sanitized = sanitized.replace(pattern, "[untrusted directive removed]").trim();
    }
    pattern.lastIndex = 0;
  }

  const cleaned = sanitized.replace(/\s{2,}/g, " ").trim();
  return {
    sanitized: cleaned,
    tagged: `<untrusted_restaurant_data>${cleaned}</untrusted_restaurant_data>`,
    injectionDetected,
  };
}

/**
 * Generates a deterministic SHA-256 hash of a user's cart contents.
 * Used to bind a confirmation_id to the EXACT cart state the user previewed.
 * If someone modifies the cart after preview_order, place_order rejects the old confirmation_id!
 */
export function computeCartHash(
  items: Array<{ dish_id: string; quantity: number; price: number }>
): string {
  const canonical = items
    .map((i) => `${i.dish_id}:${i.quantity}:${i.price}`)
    .sort()
    .join("|");
  return crypto.createHash("sha256").update(canonical).digest("hex");
}

/**
 * Generates an unguessable confirmation ID (e.g. "cfm_9f8e7d6c5b4a3210").
 */
export function generateConfirmationId(): string {
  return `cfm_${crypto.randomBytes(12).toString("hex")}`;
}
