import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { eq, and, isNull, gt } from 'drizzle-orm';
import {
  AppError,
  DEFAULT_BUDGET_INR,
  ERROR_CODES,
  getCityCoordinates,
  normalizeAllergens,
  normalizeCity,
  type UserDiet,
} from '@twiggy/shared';
import {
  auditLogs,
  orderConfirmations,
  refreshTokens,
  userProfiles,
  users,
  type TwiggyDatabase,
} from '@twiggy/database';
import type { AuthenticatedUser } from '@twiggy/mcp-server';

// Generate ephemeral dev secrets if unset so tokens remain cryptographically signed,
// while strictly requiring explicit env secrets in production.
const DEV_FALLBACK_ACCESS = crypto.randomBytes(32).toString('hex');
const DEV_FALLBACK_REFRESH = crypto.randomBytes(32).toString('hex');

function getAccessSecret(): string {
  const s = process.env.JWT_ACCESS_SECRET?.trim();
  if (s && s.length >= 16) return s;
  if (process.env.NODE_ENV === 'production') {
    throw new Error('JWT_ACCESS_SECRET (min 16 chars) is required in production.');
  }
  return DEV_FALLBACK_ACCESS;
}

function getRefreshSecret(): string {
  const s = process.env.JWT_REFRESH_SECRET?.trim();
  if (s && s.length >= 16) return s;
  if (process.env.NODE_ENV === 'production') {
    throw new Error('JWT_REFRESH_SECRET (min 16 chars) is required in production.');
  }
  return DEV_FALLBACK_REFRESH;
}

export function hashOpaqueToken(raw: string): string {
  return crypto.createHash('sha256').update(raw).digest('hex');
}

export interface TokenClaims {
  sub: string;
  email: string;
  kind: 'access' | 'refresh' | 'eval';
  jti: string;
}

export function signAccessToken(user: { id: string; email: string; isEvalUser?: boolean }): string {
  const ttl = user.isEvalUser
    ? Number(process.env.JWT_EVAL_TTL_SECONDS) || 7200
    : Number(process.env.JWT_ACCESS_TTL_SECONDS) || 3600;
  return jwt.sign(
    {
      sub: user.id,
      email: user.email,
      kind: user.isEvalUser ? 'eval' : 'access',
      jti: crypto.randomUUID(),
    } satisfies TokenClaims,
    getAccessSecret(),
    { algorithm: 'HS256', expiresIn: ttl }
  );
}

export async function issueRefreshToken(
  db: TwiggyDatabase,
  userId: string,
  email: string,
  userAgent?: string
): Promise<string> {
  const ttl = Number(process.env.JWT_REFRESH_TTL_SECONDS) || 604800;
  const raw = jwt.sign(
    {
      sub: userId,
      email,
      kind: 'refresh',
      jti: crypto.randomUUID(),
    } satisfies TokenClaims,
    getRefreshSecret(),
    { algorithm: 'HS256', expiresIn: ttl }
  );
  await db.insert(refreshTokens).values({
    id: `rt_${crypto.randomBytes(12).toString('hex')}`,
    userId,
    tokenHash: hashOpaqueToken(raw),
    expiresAt: new Date(Date.now() + ttl * 1000),
    userAgent: userAgent?.slice(0, 200) ?? null,
  });
  return raw;
}

export async function writeAuditLog(
  db: TwiggyDatabase,
  entry: {
    userId?: string | null;
    action: string;
    resourceType: string;
    resourceId?: string | null;
    severity?: 'info' | 'warn' | 'security';
    details?: Record<string, unknown>;
  }
) {
  try {
    await db.insert(auditLogs).values({
      id: `aud_${crypto.randomBytes(10).toString('hex')}`,
      userId: entry.userId ?? null,
      action: entry.action,
      resourceType: entry.resourceType,
      resourceId: entry.resourceId ?? null,
      severity: entry.severity ?? 'info',
      details: entry.details ?? {},
    });
  } catch {
    // Audit logging should never break primary transaction safety
  }
}

export class AuthService {
  constructor(private readonly db: TwiggyDatabase) {}

  async loadAuthenticatedUser(userId: string): Promise<AuthenticatedUser> {
    const [u] = await this.db.select().from(users).where(eq(users.id, userId)).limit(1);
    if (!u) {
      throw new AppError(401, ERROR_CODES.UNAUTHORIZED, 'User account not found.');
    }
    const [p] = await this.db
      .select()
      .from(userProfiles)
      .where(eq(userProfiles.userId, userId))
      .limit(1);

    const city = normalizeCity(p?.city ?? 'Bengaluru');
    const coords = getCityCoordinates(city);

    return {
      id: u.id,
      name: u.name,
      email: u.email,
      isEvalUser: u.isEvalUser,
      profile: {
        address: p?.address ?? `${city} City Center`,
        city,
        lat: p?.lat ?? coords.lat,
        lng: p?.lng ?? coords.lng,
        diet: (p?.diet as UserDiet) ?? 'veg',
        allergens: normalizeAllergens(p?.allergens ?? []),
        defaultBudget: p?.defaultBudget ?? DEFAULT_BUDGET_INR,
      },
    };
  }

  async verifyBearerToken(authorizationHeader: string | undefined): Promise<AuthenticatedUser> {
    if (!authorizationHeader || !authorizationHeader.startsWith('Bearer ')) {
      throw new AppError(
        401,
        ERROR_CODES.UNAUTHORIZED,
        'Missing or invalid Authorization: Bearer <token> header.'
      );
    }
    const token = authorizationHeader.slice('Bearer '.length).trim();
    if (!token) {
      throw new AppError(401, ERROR_CODES.UNAUTHORIZED, 'Bearer token cannot be empty.');
    }
    return this.verifyRawAccessToken(token);
  }

  async verifyRawAccessToken(token: string): Promise<AuthenticatedUser> {
    let claims: TokenClaims;
    try {
      claims = jwt.verify(token, getAccessSecret(), { algorithms: ['HS256'] }) as TokenClaims;
    } catch {
      throw new AppError(401, ERROR_CODES.UNAUTHORIZED, 'Invalid or expired bearer token.');
    }
    if (!claims.sub || (claims.kind !== 'access' && claims.kind !== 'eval')) {
      throw new AppError(401, ERROR_CODES.UNAUTHORIZED, 'Invalid token type.');
    }
    return this.loadAuthenticatedUser(claims.sub);
  }

  async signup(input: {
    name: string;
    email: string;
    password: string;
    address: string;
    city: string;
    diet: UserDiet;
    allergens: string[];
    defaultBudget: number;
    userAgent?: string;
  }) {
    const email = input.email.trim().toLowerCase();
    const [existing] = await this.db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, email))
      .limit(1);

    if (existing) {
      throw new AppError(409, ERROR_CODES.CONFLICT, 'An account with this email already exists.');
    }

    const userId = `usr_${crypto.randomBytes(12).toString('hex')}`;
    const passwordHash = await bcrypt.hash(input.password, 10);
    const city = normalizeCity(input.city);
    const coords = getCityCoordinates(city);
    const allergens = normalizeAllergens(input.allergens);

    await this.db.transaction(async (tx) => {
      await tx.insert(users).values({
        id: userId,
        name: input.name.trim(),
        email,
        passwordHash,
        isEvalUser: false,
      });
      await tx.insert(userProfiles).values({
        userId,
        address: input.address.trim(),
        city,
        lat: coords.lat,
        lng: coords.lng,
        diet: input.diet,
        allergens,
        defaultBudget: Math.round(input.defaultBudget),
      });
    });

    const user = await this.loadAuthenticatedUser(userId);
    const accessToken = signAccessToken(user);
    const refreshToken = await issueRefreshToken(this.db, userId, email, input.userAgent);
    await writeAuditLog(this.db, {
      userId,
      action: 'AUTH_SIGNUP',
      resourceType: 'user',
      resourceId: userId,
    });

    return { user, accessToken, refreshToken };
  }

  async login(input: { email: string; password: string; userAgent?: string }) {
    const email = input.email.trim().toLowerCase();
    const [u] = await this.db.select().from(users).where(eq(users.email, email)).limit(1);
    if (!u || !(await bcrypt.compare(input.password, u.passwordHash))) {
      throw new AppError(401, ERROR_CODES.UNAUTHORIZED, 'Invalid email or password.');
    }

    const user = await this.loadAuthenticatedUser(u.id);
    const accessToken = signAccessToken(user);
    const refreshToken = await issueRefreshToken(this.db, u.id, email, input.userAgent);
    await writeAuditLog(this.db, {
      userId: u.id,
      action: 'AUTH_LOGIN',
      resourceType: 'user',
      resourceId: u.id,
    });

    return { user, accessToken, refreshToken };
  }

  async rotateRefreshToken(rawToken: string | undefined, userAgent?: string) {
    if (!rawToken) {
      throw new AppError(401, ERROR_CODES.UNAUTHORIZED, 'Refresh token missing.');
    }

    let claims: TokenClaims;
    try {
      claims = jwt.verify(rawToken, getRefreshSecret(), { algorithms: ['HS256'] }) as TokenClaims;
    } catch {
      throw new AppError(401, ERROR_CODES.UNAUTHORIZED, 'Invalid or expired refresh token.');
    }
    if (claims.kind !== 'refresh') {
      throw new AppError(401, ERROR_CODES.UNAUTHORIZED, 'Invalid refresh token kind.');
    }

    const tokenHash = hashOpaqueToken(rawToken);
    const [stored] = await this.db
      .select()
      .from(refreshTokens)
      .where(
        and(
          eq(refreshTokens.tokenHash, tokenHash),
          isNull(refreshTokens.revokedAt),
          gt(refreshTokens.expiresAt, new Date())
        )
      )
      .limit(1);

    if (!stored) {
      throw new AppError(401, ERROR_CODES.UNAUTHORIZED, 'Refresh token has been revoked or expired.');
    }

    await this.db
      .update(refreshTokens)
      .set({ revokedAt: new Date() })
      .where(eq(refreshTokens.id, stored.id));

    const user = await this.loadAuthenticatedUser(stored.userId);
    const accessToken = signAccessToken(user);
    const newRefreshToken = await issueRefreshToken(this.db, user.id, user.email, userAgent);

    return { user, accessToken, refreshToken: newRefreshToken };
  }

  async revokeRefreshToken(rawToken: string | undefined, userId?: string) {
    if (rawToken) {
      await this.db
        .update(refreshTokens)
        .set({ revokedAt: new Date() })
        .where(eq(refreshTokens.tokenHash, hashOpaqueToken(rawToken)));
    }
    if (userId) {
      await writeAuditLog(this.db, {
        userId,
        action: 'AUTH_LOGOUT',
        resourceType: 'user',
        resourceId: userId,
      });
    }
  }

  /**
   * Required evaluation contract: POST /api/eval/token
   * Always creates a brand-new isolated user + profile and returns { token }.
   */
  async createEvalUserToken(input: {
    diet: UserDiet;
    allergens: string[];
    city: string;
    budget: number;
    address?: string;
  }): Promise<{ token: string; userId: string }> {
    const userId = `eval_${crypto.randomUUID().replace(/-/g, '')}`;
    const email = `${userId}@eval.twiggy.local`;
    const randomPassword = crypto.randomBytes(24).toString('base64url');
    const passwordHash = await bcrypt.hash(randomPassword, 6);
    const city = normalizeCity(input.city);
    const coords = getCityCoordinates(city);
    const allergens = normalizeAllergens(input.allergens);

    await this.db.transaction(async (tx) => {
      await tx.insert(users).values({
        id: userId,
        name: `Eval User (${input.diet})`,
        email,
        passwordHash,
        isEvalUser: true,
      });
      await tx.insert(userProfiles).values({
        userId,
        address: input.address?.trim() || `${city} Test Address`,
        city,
        lat: coords.lat,
        lng: coords.lng,
        diet: input.diet,
        allergens,
        defaultBudget: Math.round(input.budget),
      });
    });

    const token = signAccessToken({ id: userId, email, isEvalUser: true });
    await writeAuditLog(this.db, {
      userId,
      action: 'EVAL_TOKEN_CREATED',
      resourceType: 'user',
      resourceId: userId,
      details: { diet: input.diet, allergens, city, budget: input.budget },
    });

    return { token, userId };
  }

  async updateProfile(
    userId: string,
    patch: {
      name?: string;
      address?: string;
      city?: string;
      lat?: number;
      lng?: number;
      diet?: UserDiet;
      allergens?: string[];
      defaultBudget?: number;
    }
  ): Promise<AuthenticatedUser> {
    const current = await this.loadAuthenticatedUser(userId);
    const nextCity = patch.city ? normalizeCity(patch.city) : current.profile.city;
    const coords =
      patch.lat !== undefined && patch.lng !== undefined
        ? { lat: patch.lat, lng: patch.lng }
        : patch.city
          ? getCityCoordinates(nextCity)
          : { lat: current.profile.lat, lng: current.profile.lng };

    await this.db.transaction(async (tx) => {
      if (patch.name) {
        await tx
          .update(users)
          .set({ name: patch.name.trim(), updatedAt: new Date() })
          .where(eq(users.id, userId));
      }
      await tx
        .update(userProfiles)
        .set({
          address: patch.address?.trim() ?? current.profile.address,
          city: nextCity,
          lat: coords.lat,
          lng: coords.lng,
          diet: patch.diet ?? current.profile.diet,
          allergens: patch.allergens
            ? normalizeAllergens(patch.allergens)
            : current.profile.allergens,
          defaultBudget:
            patch.defaultBudget !== undefined
              ? Math.round(patch.defaultBudget)
              : current.profile.defaultBudget,
          updatedAt: new Date(),
        })
        .where(eq(userProfiles.userId, userId));

      // Defense-in-depth: changing delivery destination, diet, or allergens invalidates
      // any pending unused order confirmation IDs so stale previews cannot be placed.
      if (
        patch.address !== undefined ||
        patch.city !== undefined ||
        patch.diet !== undefined ||
        patch.allergens !== undefined
      ) {
        await tx
          .update(orderConfirmations)
          .set({ invalidatedAt: new Date() })
          .where(
            and(
              eq(orderConfirmations.userId, userId),
              isNull(orderConfirmations.usedAt),
              isNull(orderConfirmations.invalidatedAt)
            )
          );
      }
    });

    await writeAuditLog(this.db, {
      userId,
      action: 'PROFILE_UPDATED',
      resourceType: 'user_profile',
      resourceId: userId,
    });

    return this.loadAuthenticatedUser(userId);
  }
}
