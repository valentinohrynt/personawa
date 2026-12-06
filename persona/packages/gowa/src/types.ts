import { z } from 'zod';

export const GowaWebhookPayloadSchema = z.object({
  event: z.string(),
  device_id: z.string().optional().default('default'),
  session_id: z.string().optional(),
  payload: z.record(z.unknown()).default({}),
});

export type GowaWebhookEvent = z.infer<typeof GowaWebhookPayloadSchema>;

export const GowaMessagePayloadSchema = z.object({
  id: z.string(),
  chat_id: z.string(),
  from: z.string().optional().default(''),
  from_lid: z.string().optional(),
  sender_display_name: z.string().optional(),
  from_name: z.string().optional(),
  timestamp: z.string(),
  is_from_me: z.boolean().optional().default(false),
  body: z.string().optional().default(''),
  replied_to_id: z.string().optional(),
  quoted_body: z.string().optional(),
  replied_to_sender: z.string().optional(),
  is_forwarded: z.boolean().optional().default(false),
  // Media-bearing fields (shape varies by WHATSAPP_AUTO_DOWNLOAD_MEDIA):
  image: z.unknown().optional(),
  video: z.unknown().optional(),
  audio: z.unknown().optional(),
  document: z.unknown().optional(),
  sticker: z.unknown().optional(),
  video_note: z.unknown().optional(),
  location: z.unknown().optional(),
  contact: z.unknown().optional(),
  poll: z.unknown().optional(),
  media: z.unknown().optional(),
});

export type GowaMessagePayload = z.infer<typeof GowaMessagePayloadSchema>;

export interface GowaChatItem {
  jid: string;
  name?: string;
  last_message_time?: string;
  unread_count?: number;
}

export interface GowaHistoryMessage {
  id: string;
  chat_jid: string;
  sender_jid: string;
  sender_name?: string;
  content?: string;
  timestamp: string;
  is_from_me?: boolean;
  media_type?: string;
  filename?: string;
  url?: string;
}

export interface GowaSendMessageResponse {
  message_id: string;
  status: string;
}

export interface GowaDeviceStatus {
  is_connected: boolean;
  is_logged_in: boolean;
  device_id?: string;
  jid?: string;
}

export interface GowaLoginQrResponse {
  qr_duration: number;
  qr_link: string;
}
