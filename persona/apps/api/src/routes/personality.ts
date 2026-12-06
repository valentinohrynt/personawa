import { Router } from 'express';
import { desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import {
  contacts, personalityProfiles,
  personalityProfileVersions, relationshipProfiles, type Database,
} from '@persona/database';
import { analyzeOwnerWritingStyle, loadOwnerStyleSamples } from '@persona/memory';
import { RELATIONSHIP_TYPES } from '@persona/shared';

export function createPersonalityRouter(db: Database): Router {
  const router = Router();

  router.get('/personality', async (_req, res) => {
    const [profile] = await db.select().from(personalityProfiles).limit(1);
    const versions = profile
      ? await db.select().from(personalityProfileVersions).where(eq(personalityProfileVersions.profileId, profile.id)).orderBy(desc(personalityProfileVersions.versionNumber))
      : [];
    res.json({ profile: profile ?? null, versions });
  });

  router.post('/personality/analyze', async (req, res) => {
    const body = z.object({ customInstructions: z.string().optional() }).safeParse(req.body ?? {});
    const ownerMsgs = await loadOwnerStyleSamples(db, 2000);
    const stats = analyzeOwnerWritingStyle(ownerMsgs);
    const [profile] = await db.select().from(personalityProfiles).limit(1);
    if (!profile) return void res.status(404).json({ error: 'Profile not found' });

    const existing = await db.select().from(personalityProfileVersions).where(eq(personalityProfileVersions.profileId, profile.id)).orderBy(desc(personalityProfileVersions.versionNumber)).limit(1);
    const nextVersion = (existing[0]?.versionNumber ?? 0) + 1;
    const [created] = await db.insert(personalityProfileVersions).values({
      profileId: profile.id,
      versionNumber: nextVersion,
      styleStats: stats as unknown as Record<string, unknown>,
      behavioralStats: { avgMessagesPerTurn: stats.avgMessagesPerTurn, questionRatio: stats.questionRatio },
      communicationTraits: { preferredLanguages: stats.preferredLanguages, lowercaseRatio: stats.lowercaseRatio },
      customInstructions: (body.success ? body.data.customInstructions : undefined) ?? existing[0]?.customInstructions ?? '',
      confidence: Math.min(0.95, 0.4 + ownerMsgs.length / 500),
      evidenceRefs: [],
    }).returning();

    await db.update(personalityProfiles).set({ activeVersionId: created!.id, updatedAt: new Date() }).where(eq(personalityProfiles.id, profile.id));
    res.json({ version: created });
  });

  router.post('/personality/rollback/:versionId', async (req, res) => {
    const [ver] = await db.select().from(personalityProfileVersions).where(eq(personalityProfileVersions.id, req.params.versionId)).limit(1);
    if (!ver) return void res.status(404).json({ error: 'Version not found' });
    await db.update(personalityProfiles).set({ activeVersionId: ver.id, updatedAt: new Date() }).where(eq(personalityProfiles.id, ver.profileId));
    res.json({ ok: true, activeVersionId: ver.id });
  });

  router.get('/relationships', async (_req, res) => {
    const rows = await db
      .select({
        contactId: contacts.id,
        jid: contacts.jid,
        displayName: contacts.displayName,
        aiMode: contacts.aiMode,
        learningEligible: contacts.learningEligible,
        relationshipType: relationshipProfiles.relationshipType,
        tonePreference: relationshipProfiles.tonePreference,
        behavioralNotes: relationshipProfiles.behavioralNotes,
        ownerApproved: relationshipProfiles.ownerApproved,
        enabled: relationshipProfiles.enabled,
      })
      .from(contacts)
      .leftJoin(relationshipProfiles, eq(contacts.id, relationshipProfiles.contactId))
      .limit(200);
    res.json({ relationships: rows });
  });

  router.put('/relationships/:contactId', async (req, res) => {
    const parsed = z.object({
      relationshipType: z.enum(RELATIONSHIP_TYPES).default('unknown'),
      tonePreference: z.string().default('natural'),
      behavioralNotes: z.string().default(''),
      ownerApproved: z.boolean().default(true),
      enabled: z.boolean().default(true),
    }).safeParse(req.body);
    if (!parsed.success) return void res.status(400).json({ error: 'Invalid relationship payload' });

    const [row] = await db.insert(relationshipProfiles).values({
      contactId: req.params.contactId,
      ...parsed.data,
    }).onConflictDoUpdate({
      target: relationshipProfiles.contactId,
      set: { ...parsed.data, updatedAt: new Date() },
    }).returning();
    res.json({ relationship: row });
  });

  return router;
}
