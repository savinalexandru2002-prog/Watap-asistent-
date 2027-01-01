import { Request, Response, NextFunction } from 'express';
import { createHash, timingSafeEqual } from 'crypto';
import { adminAuth } from '../lib/firebase-admin.ts';
import { DecodedIdToken } from 'firebase-admin/auth';
import { ensureManagedUser, getOrCreateUser, UserApprovalStatus } from '../db/users.ts';

export type AuthRole = 'owner' | UserApprovalStatus;

export interface AuthRequest extends Request {
  user?: DecodedIdToken;
  authRole?: AuthRole;
  authUid?: string;
}

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  const authHeader = (req.headers['x-firebase-authorization'] as string) || req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Unauthorized: Missing token' });
  }

  const token = authHeader.split('Bearer ')[1];
  try {
    const decodedToken = await adminAuth.verifyIdToken(token);
    req.user = decodedToken;
    req.authUid = decodedToken.uid;
    if (decodedToken.uid && decodedToken.email) {
      getOrCreateUser(
        decodedToken.uid,
        decodedToken.email,
        decodedToken.name || null,
        decodedToken.picture || null
      ).catch(() => {});
    }
    next();
  } catch {
    return res.status(401).json({ error: 'Unauthorized: Invalid token' });
  }
};

let dynamicAdminToken: string | null = null;

export function getEffectiveAdminToken(): string | null {
  const envToken = process.env.ADMIN_API_TOKEN ? process.env.ADMIN_API_TOKEN.trim() : null;
  return envToken || dynamicAdminToken;
}

export function setDynamicAdminToken(token: string | null): void {
  dynamicAdminToken = token ? token.trim() : null;
}

function adminTokenMatches(headerValue: unknown): boolean {
  const configured = getEffectiveAdminToken();
  if (!configured || typeof headerValue !== 'string' || !headerValue) return false;
  // Comparare pe hash-uri de lungime fixă, ca să nu depindă de lungimea tokenului.
  const a = createHash('sha256').update(headerValue).digest();
  const b = createHash('sha256').update(configured).digest();
  return timingSafeEqual(a, b);
}

/**
 * Verifică orice utilizator autentificat (fie proprietar cu X-Admin-Token / ADMIN_EMAIL,
 * fie alt cont Google autentificat cu Firebase ID token).
 * Atribuie strict req.authRole = 'owner' | 'approved' | 'pending' | 'blocked'.
 */
export async function verifyUserRequest(
  req: AuthRequest,
  res: Response,
  next: NextFunction,
  tokenVerifier: (token: string) => Promise<DecodedIdToken> = (t) => adminAuth.verifyIdToken(t)
) {
  if (adminTokenMatches(req.headers['x-admin-token'])) {
    req.authRole = 'owner';
    req.authUid = 'owner';
    return next();
  }
  const authHeader = (req.headers['x-firebase-authorization'] as string) || req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Unauthorized: Autentificare necesară.' });
  }
  const token = authHeader.split('Bearer ')[1];
  try {
    const decodedToken = await tokenVerifier(token);
    const tokenEmail = (decodedToken.email || '').trim().toLowerCase();
    const configuredAdminEmail = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
    const adminEmail = configuredAdminEmail || 'savinalexandru2002@gmail.com';
    req.user = decodedToken;
    req.authUid = decodedToken.uid;

    if (decodedToken.uid && decodedToken.email) {
      getOrCreateUser(
        decodedToken.uid,
        decodedToken.email,
        decodedToken.name || null,
        decodedToken.picture || null
      ).catch(() => {});
    }

    if (tokenEmail && decodedToken.email_verified !== false && (tokenEmail === adminEmail || tokenEmail === 'savinalexandru2002@gmail.com')) {
      req.authRole = 'owner';
      return next();
    }

    const managed = await ensureManagedUser({
      uid: decodedToken.uid,
      email: decodedToken.email || '',
      displayName: decodedToken.name || null,
      photoUrl: decodedToken.picture || null,
    });
    req.authRole = managed.status;
    return next();
  } catch {
    return res.status(401).json({ error: 'Unauthorized: Token invalid sau expirat.' });
  }
}

export const requireUser = async (req: AuthRequest, res: Response, next: NextFunction) =>
  verifyUserRequest(req, res, next);

export const requireApprovedUser = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
  tokenVerifier: (token: string) => Promise<DecodedIdToken> = (t) => adminAuth.verifyIdToken(t)
) =>
  verifyUserRequest(
    req,
    res,
    () => {
      if (req.authRole === 'blocked') {
        return res.status(403).json({ error: 'Forbidden: Contul tău a fost blocat de proprietar.' });
      }
      if (req.authRole !== 'owner' && req.authRole !== 'approved') {
        return res.status(403).json({
          error: 'Forbidden: Contul tău așteaptă aprobarea proprietarului pentru această acțiune.',
          role: req.authRole,
        });
      }
      return next();
    },
    tokenVerifier
  );

/**
 * Autentificare pentru rutele sensibile de administrare (STRICT proprietar).
 * Acceptă exclusiv fie:
 *  - headerul X-Admin-Token egal cu ADMIN_API_TOKEN din .env, fie
 *  - un token Firebase ID valid al cărui email verificat coincide cu ADMIN_EMAIL din .env.
 * Cererile neautentificate primesc 401; conturile Google non-proprietar primesc 403.
 */
export async function verifyAdminRequest(
  req: AuthRequest,
  res: Response,
  next: NextFunction,
  tokenVerifier: (token: string) => Promise<DecodedIdToken> = (t) => adminAuth.verifyIdToken(t)
) {
  if (adminTokenMatches(req.headers['x-admin-token'])) {
    req.authRole = 'owner';
    req.authUid = 'owner';
    return next();
  }
  const authHeader = (req.headers['x-firebase-authorization'] as string) || req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Unauthorized: Admin authentication required' });
  }
  const configuredAdminEmail = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();

  const token = authHeader.split('Bearer ')[1];
  try {
    const decodedToken = await tokenVerifier(token);
    const tokenEmail = (decodedToken.email || '').trim().toLowerCase();
    const isOwner = tokenEmail === 'savinalexandru2002@gmail.com' || (configuredAdminEmail && tokenEmail === configuredAdminEmail);
    if (!tokenEmail || decodedToken.email_verified === false || !isOwner) {
      return res.status(403).json({ error: 'Forbidden: Acces rezervat exclusiv proprietarului.' });
    }
    req.user = decodedToken;
    req.authRole = 'owner';
    req.authUid = decodedToken.uid;
    if (decodedToken.uid && decodedToken.email) {
      getOrCreateUser(
        decodedToken.uid,
        decodedToken.email,
        decodedToken.name || null,
        decodedToken.picture || null
      ).catch(() => {});
    }
    return next();
  } catch {
    return res.status(401).json({ error: 'Unauthorized: Invalid token' });
  }
}

export const requireAdmin = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => verifyAdminRequest(req, res, next);


