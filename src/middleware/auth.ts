import { Request, Response, NextFunction } from 'express';
import { createHash, timingSafeEqual } from 'crypto';
import { adminAuth } from '../lib/firebase-admin.ts';
import { DecodedIdToken } from 'firebase-admin/auth';
import { getOrCreateUser } from '../db/users.ts';

export interface AuthRequest extends Request {
  user?: DecodedIdToken;
}

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Unauthorized: Missing token' });
  }

  const token = authHeader.split('Bearer ')[1];
  try {
    const decodedToken = await adminAuth.verifyIdToken(token);
    req.user = decodedToken;
    // Auto sync user to Cloud SQL database
    if (decodedToken.uid && decodedToken.email) {
      getOrCreateUser(
        decodedToken.uid,
        decodedToken.email,
        decodedToken.name || null,
        decodedToken.picture || null
      ).catch((err) => console.error("Error auto-syncing user to DB:", err));
    }
    next();
  } catch (error) {
    console.error('Error verifying Firebase ID token:', error);
    return res.status(401).json({ error: 'Unauthorized: Invalid token' });
  }
};

function adminTokenMatches(headerValue: unknown): boolean {
  const configured = process.env.ADMIN_API_TOKEN;
  if (!configured || typeof headerValue !== 'string' || !headerValue) return false;
  // Comparare pe hash-uri de lungime fixă, ca să nu depindă de lungimea tokenului.
  const a = createHash('sha256').update(headerValue).digest();
  const b = createHash('sha256').update(configured).digest();
  return timingSafeEqual(a, b);
}

/**
 * Autentificare pentru rutele sensibile de administrare.
 * Acceptă exclusiv fie:
 *  - headerul X-Admin-Token egal cu ADMIN_API_TOKEN din .env, fie
 *  - un token Firebase ID valid al cărui email verificat coincide cu ADMIN_EMAIL din .env.
 * Orice alt cont Google sau cerere fără acreditări valide primește 401.
 */
export async function verifyAdminRequest(
  req: AuthRequest,
  res: Response,
  next: NextFunction,
  tokenVerifier: (token: string) => Promise<DecodedIdToken> = (t) => adminAuth.verifyIdToken(t)
) {
  if (adminTokenMatches(req.headers['x-admin-token'])) {
    return next();
  }
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Unauthorized: Admin authentication required' });
  }
  const adminEmail = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
  if (!adminEmail) {
    return res.status(401).json({ error: 'Unauthorized: Owner email not configured' });
  }

  const token = authHeader.split('Bearer ')[1];
  try {
    const decodedToken = await tokenVerifier(token);
    const tokenEmail = (decodedToken.email || '').trim().toLowerCase();
    if (!tokenEmail || decodedToken.email_verified === false || tokenEmail !== adminEmail) {
      return res.status(401).json({ error: 'Unauthorized: Owner email required' });
    }
    req.user = decodedToken;
    if (decodedToken.uid && decodedToken.email) {
      getOrCreateUser(
        decodedToken.uid,
        decodedToken.email,
        decodedToken.name || null,
        decodedToken.picture || null
      ).catch((err) => console.error('Error auto-syncing user to DB:', err));
    }
    return next();
  } catch (error) {
    console.error('Error verifying Firebase admin ID token:', error);
    return res.status(401).json({ error: 'Unauthorized: Invalid token' });
  }
}

export const requireAdmin = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => verifyAdminRequest(req, res, next);

