import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { and, eq, gt } from 'drizzle-orm';
import { sessions, users, type Database } from '@persona/database';

export const SESSION_COOKIE = 'persona_session';

export interface AuthedRequest extends Request {
  user?: { id: string; username: string; displayName: string; role: string };
  csrfToken?: string;
}

export function hashSessionToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

export function createAuthMiddleware(db: Database) {
  return async (req: AuthedRequest, res: Response, next: NextFunction): Promise<void> => {
    const token = req.cookies?.[SESSION_COOKIE] as string | undefined;
    if (!token) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }

    const tokenHash = hashSessionToken(token);
    const rows = await db
      .select({
        userId: users.id,
        username: users.username,
        displayName: users.displayName,
        role: users.role,
        csrfToken: sessions.csrfToken,
      })
      .from(sessions)
      .innerJoin(users, eq(sessions.userId, users.id))
      .where(and(eq(sessions.tokenHash, tokenHash), gt(sessions.expiresAt, new Date())))
      .limit(1);

    const session = rows[0];
    if (!session) {
      res.status(401).json({ error: 'Invalid or expired session' });
      return;
    }

    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
      const headerCsrf = req.header('x-csrf-token');
      if (!headerCsrf || headerCsrf !== session.csrfToken) {
        res.status(403).json({ error: 'Invalid CSRF token' });
        return;
      }
    }

    req.user = {
      id: session.userId,
      username: session.username,
      displayName: session.displayName,
      role: session.role,
    };
    req.csrfToken = session.csrfToken;
    next();
  };
}
