import type { NextFunction, Request, Response } from 'express';

export interface AuthenticatedUserRequest extends Request {
  userEmail?: string;
  userUid?: string;
  userName?: string;
  userToken?: string;
}

type Verify = (token: string) => Promise<{
  uid: string;
  email?: string;
  email_verified?: boolean;
  name?: unknown;
}>;

export function createVerifiedUser(verify: Verify | null) {
  return async function requireVerifiedUser(
    req: AuthenticatedUserRequest,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    if (!verify) {
      res.status(503).json({
        error: 'Configuration Firebase serveur indisponible.',
      });
      return;
    }

    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      res.status(401).json({
        error: 'Authentification requise.',
      });
      return;
    }

    const idToken = authHeader.slice('Bearer '.length).trim();
    if (!idToken) {
      res.status(401).json({
        error: 'Jeton d’authentification manquant.',
      });
      return;
    }

    try {
      const decoded = await verify(idToken);
      const email = typeof decoded.email === 'string' ? decoded.email.trim().toLowerCase() : '';
      if (typeof decoded.uid !== 'string' || !decoded.uid.trim() || decoded.email_verified !== true || !email) {
        res.status(403).json({
          error: 'Un compte Google avec adresse e-mail vérifiée est requis.',
        });
        return;
      }
      req.userEmail = email;
      req.userUid = decoded.uid;
      req.userName = typeof decoded.name === 'string' ? decoded.name.trim() : undefined;
      req.userToken = idToken;
      next();
    } catch {
      res.status(401).json({
        error: 'Session expirée ou jeton invalide. Reconnectez-vous avec Google.',
      });
    }
  };
}
