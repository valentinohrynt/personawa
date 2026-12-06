import crypto from 'node:crypto';
import { Router } from 'express';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { sessions, users, type Database } from '@persona/database';
import { verifyPassword } from '@persona/shared';
import {
  createAuthMiddleware,
  hashSessionToken,
  SESSION_COOKIE,
  type AuthedRequest,
} from '../middleware/auth.js';

const LoginSchema = z.object({
  username: z.string().min(1),
  password: z.string().min(1),
});

export function createAuthRouter(db: Database, isProd: boolean): Router {
  const router = Router();
  const requireAuth = createAuthMiddleware(db);

  router.post('/login', async (req, res) => {
    const parsed = LoginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Username and password required' });
      return;
    }

    const [user] = await db
      .select()
      .from(users)
      .where(eq(users.username, parsed.data.username))
      .limit(1);

    if (!user || !(await verifyPassword(parsed.data.password, user.passwordHash))) {
      res.status(401).json({ error: 'Invalid credentials' });
      return;
    }

    const rawToken = crypto.randomBytes(32).toString('hex');
    const csrfToken = crypto.randomBytes(24).toString('hex');
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60_000);

    await db.insert(sessions).values({
      userId: user.id,
      tokenHash: hashSessionToken(rawToken),
      csrfToken,
      expiresAt,
    });

    res.cookie(SESSION_COOKIE, rawToken, {
      httpOnly: true,
      sameSite: 'lax',
      secure: req.secure || req.header('x-forwarded-proto') === 'https',
      expires: expiresAt,
      path: '/',
    });

    res.json({
      user: { id: user.id, username: user.username, displayName: user.displayName, role: user.role },
      csrfToken,
    });
  });

  router.post('/logout', requireAuth, async (req: AuthedRequest, res) => {
    const token = req.cookies?.[SESSION_COOKIE] as string | undefined;
    if (token) {
      await db.delete(sessions).where(eq(sessions.tokenHash, hashSessionToken(token)));
    }
    res.clearCookie(SESSION_COOKIE, { path: '/' });
    res.json({ ok: true });
  });

  router.get('/me', requireAuth, (req: AuthedRequest, res) => {
    res.json({ user: req.user, csrfToken: req.csrfToken });
  });

  return router;
}
