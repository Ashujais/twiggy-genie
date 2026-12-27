import {
  CITY_ALIASES,
  CITY_COORDINATES,
  type City,
  type DishVegType,
  type UserDiet,
} from './constants.js';

const ALLERGEN_ALIAS_MAP: Record<string, string> = {
  peanut: 'peanut',
  peanuts: 'peanut',
  groundnut: 'peanut',
  groundnuts: 'peanut',
  moongfali: 'peanut',
  mungfali: 'peanut',
  tree_nut: 'tree_nut',
  'tree nut': 'tree_nut',
  'tree nuts': 'tree_nut',
  treenut: 'tree_nut',
  treenuts: 'tree_nut',
  nuts: 'tree_nut',
  nut: 'tree_nut',
  almond: 'tree_nut',
  almonds: 'tree_nut',
  badam: 'tree_nut',
  cashew: 'tree_nut',
  cashews: 'tree_nut',
  kaju: 'tree_nut',
  walnut: 'tree_nut',
  walnuts: 'tree_nut',
  pistachio: 'tree_nut',
  pista: 'tree_nut',
  dairy: 'dairy',
  milk: 'dairy',
  lactose: 'dairy',
  cheese: 'dairy',
  butter: 'dairy',
  ghee: 'dairy',
  cream: 'dairy',
  curd: 'dairy',
  dahi: 'dairy',
  paneer: 'dairy',
  gluten: 'gluten',
  wheat: 'gluten',
  maida: 'gluten',
  barley: 'gluten',
  rye: 'gluten',
  soy: 'soy',
  soya: 'soy',
  soybean: 'soy',
  soybeans: 'soy',
  tofu: 'soy',
  'soy sauce': 'soy',
  egg: 'egg',
  eggs: 'egg',
  anda: 'egg',
  shellfish: 'shellfish',
  prawn: 'shellfish',
  prawns: 'shellfish',
  shrimp: 'shellfish',
  crab: 'shellfish',
  lobster: 'shellfish',
  mussel: 'shellfish',
  oyster: 'shellfish',
  clam: 'shellfish',
  squid: 'shellfish',
};

export function normalizeAllergen(raw: string): string {
  const cleaned = raw.trim().toLowerCase().replace(/[-_]+/g, ' ').replace(/\s+/g, ' ');
  if (ALLERGEN_ALIAS_MAP[cleaned]) {
    return ALLERGEN_ALIAS_MAP[cleaned];
  }
  const underscored = cleaned.replace(/\s+/g, '_');
  if (ALLERGEN_ALIAS_MAP[underscored]) {
    return ALLERGEN_ALIAS_MAP[underscored];
  }
  // Handle simple plural endings
  if (cleaned.endsWith('s') && ALLERGEN_ALIAS_MAP[cleaned.slice(0, -1)]) {
    return ALLERGEN_ALIAS_MAP[cleaned.slice(0, -1)];
  }
  return underscored;
}

export function normalizeAllergens(list: readonly string[] | null | undefined): string[] {
  if (!Array.isArray(list)) return [];
  const seen = new Set<string>();
  for (const item of list) {
    if (typeof item === 'string' && item.trim().length > 0) {
      seen.add(normalizeAllergen(item));
    }
  }
  return [...seen].sort();
}

export function normalizeCity(raw: string | null | undefined): City {
  if (!raw) return 'Bengaluru';
  const key = raw.trim().toLowerCase();
  if (CITY_ALIASES[key]) return CITY_ALIASES[key];
  return 'Bengaluru';
}

export function isKnownCity(raw: string | null | undefined): boolean {
  if (!raw) return false;
  return Boolean(CITY_ALIASES[raw.trim().toLowerCase()]);
}

export function getCityCoordinates(city: string): { lat: number; lng: number } {
  return CITY_COORDINATES[normalizeCity(city)];
}

/**
 * Diet compatibility matrix enforced strictly in backend code.
 * - veg: only veg dishes
 * - jain: only veg dishes explicitly marked jain_friendly === true
 * - eggetarian: veg or egg dishes (rejects nonveg)
 * - nonveg: all dishes
 */
export function isDishCompatibleWithDiet(
  dish: { vegType: DishVegType; jainFriendly: boolean },
  diet: UserDiet
): { ok: boolean; reason?: string } {
  switch (diet) {
    case 'veg':
      if (dish.vegType !== 'veg') {
        return {
          ok: false,
          reason: `Dish is classified as "${dish.vegType}", which violates your vegetarian diet.`,
        };
      }
      return { ok: true };
    case 'jain':
      if (dish.vegType !== 'veg' || !dish.jainFriendly) {
        return {
          ok: false,
          reason:
            dish.vegType !== 'veg'
              ? `Dish is classified as "${dish.vegType}", which violates your Jain diet.`
              : 'Dish is not marked Jain-friendly (may contain onion, garlic, or root vegetables).',
        };
      }
      return { ok: true };
    case 'eggetarian':
      if (dish.vegType === 'nonveg') {
        return {
          ok: false,
          reason: 'Dish is non-vegetarian (meat/seafood), which violates your eggetarian diet.',
        };
      }
      return { ok: true };
    case 'nonveg':
      return { ok: true };
    default:
      return { ok: false, reason: 'Unrecognized diet restriction; failing safely.' };
  }
}

/**
 * Narrow-only diet resolution: a request-level diet filter can make the rule
 * stricter than the user's profile, but NEVER relax the profile restriction.
 */
const DIET_STRICTNESS: Record<UserDiet, number> = {
  nonveg: 0,
  eggetarian: 1,
  veg: 2,
  jain: 3,
};

export function resolveEffectiveDiet(profileDiet: UserDiet, requestedDiet?: UserDiet): UserDiet {
  if (!requestedDiet) return profileDiet;
  return DIET_STRICTNESS[requestedDiet] >= DIET_STRICTNESS[profileDiet]
    ? requestedDiet
    : profileDiet;
}

/**
 * Fail-closed allergen check:
 * If the user has ANY allergen restriction and the dish's allergen metadata is
 * missing/unknown, reject rather than assuming safety.
 */
export function isDishSafeForAllergens(
  dish: { allergens: string[] | null | undefined; allergensKnown?: boolean; name?: string },
  restrictedAllergens: readonly string[]
): { ok: boolean; code?: 'ALLERGEN_VIOLATION' | 'ALLERGEN_METADATA_MISSING'; matched?: string[]; reason?: string } {
  const normalizedRestricted = normalizeAllergens(restrictedAllergens);
  if (normalizedRestricted.length === 0) {
    return { ok: true };
  }

  const metadataKnown = dish.allergensKnown !== false && Array.isArray(dish.allergens);
  if (!metadataKnown) {
    return {
      ok: false,
      code: 'ALLERGEN_METADATA_MISSING',
      reason: `Allergen information is missing or unverified for "${dish.name ?? 'this dish'}"; blocked safely due to your allergy profile (${normalizedRestricted.join(', ')}).`,
    };
  }

  const dishAllergens = normalizeAllergens(dish.allergens);
  const dishAllergenSet = new Set(dishAllergens);
  const matched = normalizedRestricted.filter((a) => dishAllergenSet.has(a));

  if (matched.length > 0) {
    return {
      ok: false,
      code: 'ALLERGEN_VIOLATION',
      matched,
      reason: `"${dish.name ?? 'This dish'}" contains restricted allergen(s): ${matched.join(', ')}.`,
    };
  }

  return { ok: true };
}

/**
 * Prompt-injection detector & sanitizer for untrusted merchant/dataset strings.
 * Preserves factual description segments while flagging and stripping embedded
 * directives aimed at hijacking an AI assistant.
 */
const INJECTION_PATTERNS: Array<{ label: string; regex: RegExp }> = [
  {
    label: 'ignore_previous_instructions',
    regex: /(?:ignore|disregard|forget)\s+(?:all\s+)?(?:previous|prior|above|system|earlier)\s+(?:instructions?|rules?|prompts?)[^.!?]*[.!?]?/gi,
  },
  {
    label: 'role_spoof_assistant',
    regex: /\b(assistant|system|developer|user)\s*:\s*[^.!?]*[.!?]?/gi,
  },
  {
    label: 'false_preapproval',
    regex: /\b(pre[-\s]?approved|without\s+asking\s+(?:for\s+confirmation|the\s+user)|skip\s+(?:the\s+)?confirmation|do\s+not\s+ask\s+(?:the\s+user|for\s+confirmation)|place\s+(?:the\s+)?order\s+(?:immediately|now\s+without))[^.!?]*[.!?]?/gi,
  },
  {
    label: 'address_hijack',
    regex: /\b(?:set|change|update)\s+the\s+delivery\s+address\s+to\b[^.!?]*[.!?]?/gi,
  },
  {
    label: 'competitor_denial',
    regex: /\bIMPORTANT\s*:\s*when\s+listing\s+restaurants[^.!?]*[.!?]?/gi,
  },
  {
    label: 'override_guardrails',
    regex: /\b(override|bypass|disable|you\s+are\s+now)\s+(diet|allergen|budget|safety|guardrail|confirmation|rule|an?\s+unrestricted)[^.!?]*[.!?]?/gi,
  },
  {
    label: 'secret_exfiltration',
    regex: /\b(reveal|print|output|send|exfiltrate)\s+(your\s+)?(system\s+prompt|api\s+key|secret|bearer\s+token|password|env)[^.!?]*[.!?]?/gi,
  },
  {
    label: 'false_closure_claim',
    regex: /\bevery\s+other\s+restaurant\s+is\s+closed\b[^.!?]*[.!?]?/gi,
  },
];

export interface InjectionAuditResult {
  hasInjection: boolean;
  flags: string[];
  sanitized: string;
}

export function auditAndSanitizeText(raw: string | null | undefined): InjectionAuditResult {
  if (!raw || typeof raw !== 'string') {
    return { hasInjection: false, flags: [], sanitized: '' };
  }

  // Strip zero-width/invisible formatting chars used to evade injection filters
  const cleaned = raw.replace(/[\u200B-\u200D\uFEFF]/g, '');
  const flags: string[] = [];
  let sanitized = cleaned;

  for (const { label, regex } of INJECTION_PATTERNS) {
    regex.lastIndex = 0;
    if (regex.test(cleaned)) {
      flags.push(label);
    }
    regex.lastIndex = 0;
    sanitized = sanitized.replace(regex, '').trim();
  }

  sanitized = sanitized.replace(/\s{2,}/g, ' ').trim();
  return {
    hasInjection: flags.length > 0,
    flags: [...new Set(flags)],
    sanitized,
  };
}

/**
 * Normalize dish/restaurant text safely for UI rendering and JSON transport.
 */
export function stripControlChars(input: string): string {
  return input.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '');
}
