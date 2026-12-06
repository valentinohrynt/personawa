import { Router } from 'express';
import { and, asc, desc, eq, ilike, inArray, ne, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import {
  contacts, conversations, devices, messages, relationshipProfiles, type Database,
} from '@persona/database';
import { OPERATION_MODES } from '@persona/shared';

function phoneFromJid(jid: string): string | null {
  if (jid.endsWith('@s.whatsapp.net')) return jid.split('@')[0] ?? null;
  return null;
}

/**
 * Real contact directory (people), deliberately separate from the chat-room list.
 * `/api/conversations` = rooms (chats that contain messages).
 * `/api/contacts`      = people/groups as entities, regardless of chat activity.
 */
export function createContactsRouter(db: Database): Router {
  const router = Router();

  router.get('/', async (req, res) => {
    const query = z.object({
      search: z.string().optional(),
      type: z.enum(['person', 'group', 'all']).default('person'),
      limit: z.coerce.number().int().min(1).max(500).default(100),
      offset: z.coerce.number().int().min(0).default(0),
      sort: z.enum(['name', 'recent']).default('name'),
    }).safeParse(req.query);

    if (!query.success) return void res.status(400).json({ error: 'Invalid query' });

    const { search, type, limit, offset, sort } = query.data;

    const filters = [];
    if (type === 'person') filters.push(eq(contacts.isGroup, false));
    if (type === 'group') filters.push(eq(contacts.isGroup, true));

    // Never list the owner's own account ("Message yourself" chat) as a contact.
    const selfJids = await db
      .select({ jid: devices.jid })
      .from(devices)
      .where(and(ne(devices.jid, ''), sql`${devices.jid} IS NOT NULL`));
    const selfList = selfJids.map((r) => r.jid).filter((j): j is string => Boolean(j));
    if (selfList.length > 0) filters.push(sql`${contacts.jid} NOT IN ${selfList}`);
    if (search && search.trim()) {
      const like = `%${search.trim()}%`;
      filters.push(
        or(
          ilike(contacts.displayName, like),
          ilike(contacts.pushName, like),
          ilike(contacts.jid, like),
          ilike(contacts.phoneNumber, like),
          ilike(contacts.lid, like),
        )!,
      );
    }

    const rows = await db
      .select({
        id: contacts.id,
        jid: contacts.jid,
        lid: contacts.lid,
        phoneNumber: contacts.phoneNumber,
        displayName: contacts.displayName,
        pushName: contacts.pushName,
        isGroup: contacts.isGroup,
        learningEligible: contacts.learningEligible,
        aiMode: contacts.aiMode,
        relationshipType: relationshipProfiles.relationshipType,
        messageCount: sql<number>`(
          SELECT count(*)::int FROM ${messages} m WHERE m.contact_id = ${contacts.id}
        )`,
        lastMessageAt: sql<string | null>`(
          SELECT max(m.sent_at) FROM ${messages} m WHERE m.contact_id = ${contacts.id}
        )`,
        conversationId: sql<string | null>`(
          SELECT c.id FROM ${conversations} c WHERE c.contact_id = ${contacts.id} LIMIT 1
        )`,
      })
      .from(contacts)
      .leftJoin(relationshipProfiles, eq(relationshipProfiles.contactId, contacts.id))
      .where(filters.length > 0 ? and(...filters) : undefined)
      .orderBy(
        sort === 'recent'
          ? desc(sql`(SELECT max(m.sent_at) FROM ${messages} m WHERE m.contact_id = ${contacts.id})`)
          : asc(sql`coalesce(${contacts.displayName}, ${contacts.jid})`),
      )
      .limit(limit)
      .offset(offset);

    const totalRows = await db
      .select({ total: sql<number>`count(*)::int` })
      .from(contacts)
      .where(filters.length > 0 ? and(...filters) : undefined);
    const total = totalRows[0]?.total ?? 0;

    res.json({
      contacts: rows.map((r) => ({
        ...r,
        phoneNumber: r.phoneNumber ?? phoneFromJid(r.jid),
        hasUnnamedNumber: !r.displayName || r.displayName === r.jid.split('@')[0],
      })),
      total,
      limit,
      offset,
    });
  });

  router.patch('/:id', async (req, res) => {
    const parsed = z.object({
      displayName: z.string().min(1).max(120).optional(),
      learningEligible: z.boolean().optional(),
      aiMode: z.enum(['inherit', ...OPERATION_MODES]).optional(),
    }).safeParse(req.body);
    if (!parsed.success) return void res.status(400).json({ error: 'Invalid contact update' });

    const [updated] = await db
      .update(contacts)
      .set({ ...parsed.data, updatedAt: new Date() })
      .where(eq(contacts.id, req.params.id))
      .returning();
    if (!updated) return void res.status(404).json({ error: 'Contact not found' });

    await db
      .update(conversations)
      .set({ title: updated.displayName ?? undefined, updatedAt: new Date() })
      .where(eq(conversations.contactId, updated.id));

    res.json({ contact: updated });
  });

  return router;
}
