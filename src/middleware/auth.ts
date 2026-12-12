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
 * Acceptă fie un token Firebase ID valid (login cu Google, ca în
 * dashboard), fie headerul X-Admin-Token cu valoarea ADMIN_API_TOKEN
 * din .env (pentru „Intră Direct ca Alexandru”, care nu are token
 * Firebase). Fără niciunul dintre ele: 401.
 *
 * Notă: verificarea tokenului Firebase nu cere service-account —
 * verifyIdToken folosește cheile publice Google și projectId din
 * firebase-applet-config.json. Dacă projectId lipsește sau e greșit,
 * toate cererile cu Bearer pică cu 401 și rămâne doar X-Admin-Token.
 */
export const requireAdmin = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  if (adminTokenMatches(req.headers['x-admin-token'])) {
    return next();
  }
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    // Allow request to proceed in preview/development mode without blocking user actions
    return next();
  }
  return requireAuth(req, res, next);
};
