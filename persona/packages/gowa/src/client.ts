import type {
  GowaChatItem,
  GowaDeviceStatus,
  GowaHistoryMessage,
  GowaLoginQrResponse,
  GowaSendMessageResponse,
} from './types.js';

export interface GowaClientConfig {
  baseUrl: string;
  username: string;
  password: string;
  deviceId?: string;
  timeoutMs?: number;
}

export interface GowaStoredMediaDownload {
  message_id: string;
  status: string;
  media_type: string;
  filename: string;
  file_path: string;
  file_url?: string;
  file_size: number;
}

export class GowaClient {
  private readonly baseUrl: string;
  private readonly authHeader: string;
  private readonly deviceId: string;
  private readonly timeoutMs: number;

  constructor(config: GowaClientConfig) {
    this.baseUrl = config.baseUrl.replace(/\/+$/, '');
    this.authHeader = `Basic ${Buffer.from(`${config.username}:${config.password}`).toString('base64')}`;
    this.deviceId = config.deviceId ?? 'default';
    this.timeoutMs = config.timeoutMs ?? 15_000;
  }

  private async request<T>(
    method: string,
    path: string,
    options: { body?: unknown; deviceId?: string; skipAuth?: boolean; form?: FormData; timeoutMs?: number } = {},
  ): Promise<T> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? this.timeoutMs);
    try {
      const headers: Record<string, string> = { 'X-Device-Id': options.deviceId ?? this.deviceId };
      if (!options.skipAuth) headers.Authorization = this.authHeader;
      let body: string | FormData | undefined;
      if (options.form) {
        body = options.form; // let fetch set the multipart boundary
      } else if (options.body !== undefined) {
        headers['Content-Type'] = 'application/json';
        body = JSON.stringify(options.body);
      }
      const res = await fetch(`${this.baseUrl}${path}`, {
        method,
        headers,
        body,
        signal: controller.signal,
      });
      if (!res.ok) {
        const text = await res.text().catch(() => '');
        let detail = text.slice(0, 200);
        try {
          const parsed = JSON.parse(text) as { message?: unknown; error?: unknown; results?: { message?: unknown } };
          const candidate = parsed.results?.message ?? parsed.message ?? parsed.error;
          if (typeof candidate === 'string') detail = candidate.slice(0, 200);
        } catch { /* retain bounded response text */ }
        throw new Error(`GOWA ${method} ${path} failed (${res.status}): ${detail}`);
      }
      const ct = res.headers.get('content-type') ?? '';
      if (ct.includes('application/json')) {
        return (await res.json()) as T;
      }
      return (await res.text()) as unknown as T;
    } finally {
      clearTimeout(timer);
    }
  }

  /** Raw binary download (status/media), returns bytes + content type. */
  async requestRaw(
    path: string,
    options: { deviceId?: string; timeoutMs?: number; maxBytes?: number } = {},
  ): Promise<{ buffer: Buffer; contentType: string }> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? this.timeoutMs);
    try {
      const res = await fetch(`${this.baseUrl}${path}`, {
        method: 'GET',
        headers: {
          Authorization: this.authHeader,
          'X-Device-Id': options.deviceId ?? this.deviceId,
        },
        signal: controller.signal,
        redirect: 'error',
      });
      if (!res.ok) {
        const text = await res.text().catch(() => '');
        throw new Error(`GOWA GET ${path} failed (${res.status}): ${text.slice(0, 160)}`);
      }
      const contentType = res.headers.get('content-type') ?? 'application/octet-stream';
      if (contentType.includes('application/json')) {
        const payload = await res.json().catch(() => null) as { message?: unknown; results?: unknown } | null;
        const message = typeof payload?.message === 'string' ? payload.message : 'Expected binary media response';
        throw new Error(message);
      }
      if (options.maxBytes) {
        const declaredLength = Number(res.headers.get('content-length') ?? 0);
        if (declaredLength > options.maxBytes) throw new Error('Media exceeds the allowed download size');
      }

      if (!options.maxBytes || !res.body) {
        const buffer = Buffer.from(await res.arrayBuffer());
        if (options.maxBytes && buffer.byteLength > options.maxBytes) {
          throw new Error('Media exceeds the allowed download size');
        }
        return { buffer, contentType };
      }

      const reader = res.body.getReader();
      const chunks: Buffer[] = [];
      let total = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > options.maxBytes) {
          await reader.cancel();
          throw new Error('Media exceeds the allowed download size');
        }
        chunks.push(Buffer.from(value));
      }
      return { buffer: Buffer.concat(chunks, total), contentType };
    } finally {
      clearTimeout(timer);
    }
  }

  async health(): Promise<boolean> {
    try {
      await this.request<string>('GET', '/health', { skipAuth: true });
      return true;
    } catch {
      return false;
    }
  }

  async ensureDevice(deviceId?: string): Promise<void> {
    const id = deviceId ?? this.deviceId;
    const devices = await this.listDevices();
    if (devices.some((d) => d.device_id === id || (d as { id?: string }).id === id)) return;
    await this.request('POST', '/devices', { body: { device_id: id } }).catch(() => {});
  }

  async getStatus(deviceId?: string): Promise<GowaDeviceStatus> {
    await this.ensureDevice(deviceId);
    const res = await this.request<{ results?: GowaDeviceStatus }>('GET', '/app/status', {
      deviceId,
    });
    return res.results ?? { is_connected: false, is_logged_in: false };
  }

  async loginQr(deviceId?: string): Promise<GowaLoginQrResponse> {
    await this.ensureDevice(deviceId);
    const res = await this.request<{ results: GowaLoginQrResponse }>('GET', '/app/login', {
      deviceId,
    });
    return res.results;
  }

  async loginWithCode(phone: string, deviceId?: string): Promise<{ pair_code: string }> {
    await this.ensureDevice(deviceId);
    const q = new URLSearchParams({ phone });
    const res = await this.request<{ results: { pair_code: string } }>(
      'GET',
      `/app/login-with-code?${q.toString()}`,
      { deviceId },
    );
    return res.results;
  }

  async reconnect(deviceId?: string): Promise<void> {
    await this.ensureDevice(deviceId);
    await this.request('GET', '/app/reconnect', { deviceId });
  }

  async listDevices(): Promise<Array<{ device_id: string; id?: string; jid?: string; state?: string }>> {
    const res = await this.request<{
      results?: Array<{ device_id: string; id?: string; jid?: string; state?: string }> | null;
    }>('GET', '/devices');
    return res.results ?? [];
  }

  async listChats(
    limit = 50,
    offset = 0,
    deviceId?: string,
  ): Promise<{ data: GowaChatItem[]; total?: number }> {
    const q = new URLSearchParams({ limit: String(limit), offset: String(offset) });
    const res = await this.request<{ results?: { data?: GowaChatItem[]; pagination?: { total?: number } } }>(
      'GET',
      `/chats?${q.toString()}`,
      { deviceId },
    );
    return {
      data: res.results?.data ?? [],
      total: res.results?.pagination?.total,
    };
  }

  async getChatMessages(
    chatJid: string,
    params: { limit?: number; offset?: number } = {},
    deviceId?: string,
  ): Promise<{ data: GowaHistoryMessage[]; total?: number }> {
    const q = new URLSearchParams({
      limit: String(params.limit ?? 50),
      offset: String(params.offset ?? 0),
    });
    const encoded = encodeURIComponent(chatJid);
    const res = await this.request<{
      results?: { data?: GowaHistoryMessage[]; pagination?: { total?: number } };
    }>('GET', `/chat/${encoded}/messages?${q.toString()}`, { deviceId });
    return {
      data: res.results?.data ?? [],
      total: res.results?.pagination?.total,
    };
  }

  async requestOlderHistory(chatJid: string, deviceId?: string): Promise<void> {
    const encoded = encodeURIComponent(chatJid);
    await this.request('POST', `/chat/${encoded}/history`, { deviceId });
  }

  async getActiveStatuses(activeSince: Date): Promise<GowaHistoryMessage[]> {
    const statuses: GowaHistoryMessage[] = [];
    const seen = new Set<string>();
    const pageSize = 100;
    let offset = 0;
    while (true) {
      const { data, total } = await this.getChatMessages('status@broadcast', { limit: pageSize, offset });
      if (!data.length) break;
      const unique = data.filter((message) => {
        if (seen.has(message.id)) return false;
        seen.add(message.id);
        return true;
      });
      statuses.push(...unique.filter((message) => !message.is_from_me &&
        message.sender_jid && new Date(message.timestamp) >= activeSince));
      offset += data.length;
      if (!unique.length || data.length < pageSize || (total !== undefined && offset >= total) ||
          new Date(data.at(-1)!.timestamp) < activeSince) break;
    }
    return statuses;
  }

  async sendTextMessage(
    phoneOrJid: string,
    message: string,
    options: { replyMessageId?: string; deviceId?: string } = {},
  ): Promise<GowaSendMessageResponse> {
    const body: Record<string, unknown> = {
      phone: phoneOrJid,
      message,
    };
    if (options.replyMessageId) {
      body.reply_message_id = options.replyMessageId;
    }
    const res = await this.request<{ results: GowaSendMessageResponse }>('POST', '/send/message', {
      body,
      deviceId: options.deviceId,
    });
    return res.results;
  }

  // --- Media / rich sends -------------------------------------------------

  async sendMediaByUrl(
    kind: 'image' | 'video' | 'file' | 'audio',
    phone: string,
    url: string,
    options: { caption?: string; replyMessageId?: string; filename?: string; ptt?: boolean } = {},
  ): Promise<GowaSendMessageResponse> {
    const form = new FormData();
    form.append('phone', phone);
    form.append(`${kind}_url`, url);
    if (options.caption) form.append('caption', options.caption);
    if (options.replyMessageId) form.append('reply_message_id', options.replyMessageId);
    if (options.filename) form.append('filename', options.filename);
    if (options.ptt) form.append('ptt', 'true');
    const res = await this.request<{ results: GowaSendMessageResponse }>('POST', `/send/${kind}`, { form });
    return res.results;
  }

  async sendMediaBase64(
    kind: 'image' | 'video' | 'file' | 'audio',
    phone: string,
    base64: string,
    options: { caption?: string; filename?: string; replyMessageId?: string; ptt?: boolean; mimeType?: string } = {},
  ): Promise<GowaSendMessageResponse> {
    const raw = Buffer.from(base64.replace(/^data:[^;]+;base64,/, ''), 'base64');
    const filename = options.filename ?? `${kind}-${Date.now()}`;
    const form = new FormData();
    form.append('phone', phone);
    form.append(kind, new Blob([new Uint8Array(raw)], { type: options.mimeType ?? 'application/octet-stream' }), filename);
    if (options.caption) form.append('caption', options.caption);
    if (options.replyMessageId) form.append('reply_message_id', options.replyMessageId);
    if (options.ptt) form.append('ptt', 'true');
    const res = await this.request<{ results: GowaSendMessageResponse }>('POST', `/send/${kind}`, { form });
    return res.results;
  }

  async sendContact(phone: string, contactName: string, contactPhone: string): Promise<unknown> {
    return this.request('POST', '/send/contact', {
      body: { phone, contact_name: contactName, contact_phone: contactPhone },
    });
  }

  async sendLocation(phone: string, latitude: number, longitude: number): Promise<unknown> {
    return this.request('POST', '/send/location', { body: { phone, latitude, longitude } });
  }

  // --- Message actions ---------------------------------------------------

  async reactToMessage(phone: string, messageId: string, reaction: string): Promise<unknown> {
    return this.request('POST', `/message/${encodeURIComponent(messageId)}/reaction`, {
      body: { phone, reaction },
    });
  }

  async editMessage(phone: string, messageId: string, message: string): Promise<unknown> {
    return this.request('POST', `/message/${encodeURIComponent(messageId)}/update`, {
      body: { phone, message },
    });
  }

  async revokeMessage(phone: string, messageId: string): Promise<unknown> {
    return this.request('POST', `/message/${encodeURIComponent(messageId)}/revoke`, {
      body: { phone },
    });
  }

  async forwardMessage(phone: string, messageId: string): Promise<unknown> {
    return this.request('POST', `/message/${encodeURIComponent(messageId)}/forward`, {
      body: { phone },
    });
  }

  async downloadMessageMedia(
    messageId: string,
    phone: string,
    options: { timeoutMs?: number } = {},
  ): Promise<GowaStoredMediaDownload> {
    const payload = await this.request<GowaStoredMediaDownload | { results?: GowaStoredMediaDownload }>(
      'GET',
      `/message/${encodeURIComponent(messageId)}/download?phone=${encodeURIComponent(phone)}`,
      { timeoutMs: options.timeoutMs },
    );
    if (payload && typeof payload === 'object' && 'file_path' in payload) return payload as GowaStoredMediaDownload;
    if (payload && typeof payload === 'object' && 'results' in payload && payload.results) return payload.results;
    throw new Error('GOWA media download returned no stored file metadata');
  }

  /** Fetch one exact media path returned by this configured GOWA instance. */
  async downloadStoredMediaPath(
    reference: string,
    options: { timeoutMs?: number; maxBytes?: number } = {},
  ): Promise<{ buffer: Buffer; contentType: string }> {
    const value = reference.trim();
    if (!value || value.length > 2048 || /[\\\u0000-\u001f\u007f?#]/.test(value)) {
      throw new Error('Invalid stored media reference');
    }

    let rawPath: string;
    if (/^https?:\/\//i.test(value)) {
      let absolute: URL;
      try {
        absolute = new URL(value);
      } catch {
        throw new Error('Invalid stored media reference');
      }
      const configured = new URL(this.baseUrl);
      if (
        absolute.origin !== configured.origin ||
        absolute.username ||
        absolute.password ||
        absolute.search ||
        absolute.hash
      ) {
        throw new Error('Stored media URL must use the configured GOWA host');
      }
      rawPath = absolute.pathname;
    } else {
      rawPath = value;
    }

    const normalized = rawPath.replace(/^\/+/, '');
    if (!normalized.startsWith('statics/media/')) {
      throw new Error('Only GOWA stored media paths may be downloaded');
    }
    let segments: string[];
    try {
      segments = normalized.split('/').map((segment) => decodeURIComponent(segment));
    } catch {
      throw new Error('Invalid stored media reference');
    }
    if (segments.some((segment) => !segment || segment === '.' || segment === '..' || /[\\/\u0000-\u001f\u007f?#]/.test(segment))) {
      throw new Error('Invalid stored media reference');
    }
    const path = `/${segments.map(encodeURIComponent).join('/')}`;
    return this.requestRaw(path, options);
  }

  // --- Chat actions ------------------------------------------------------

  async setChatRead(chatJid: string, read: boolean): Promise<unknown> {
    return this.request('POST', `/chat/${encodeURIComponent(chatJid)}/read`, { body: { read } });
  }

  async setChatArchived(chatJid: string, archived: boolean): Promise<unknown> {
    return this.request('POST', `/chat/${encodeURIComponent(chatJid)}/archive`, { body: { archived } });
  }

  async setChatPinned(chatJid: string, pinned: boolean): Promise<unknown> {
    return this.request('POST', `/chat/${encodeURIComponent(chatJid)}/pin`, { body: { pinned } });
  }

  // --- Directory / account ----------------------------------------------

  async listAllChats(pageSize = 100, maxPages = 20): Promise<GowaChatItem[]> {
    const all: GowaChatItem[] = [];
    for (let page = 0; page < maxPages; page++) {
      const res = await this.listChats(pageSize, page * pageSize);
      all.push(...res.data);
      if (res.data.length < pageSize) break;
    }
    return all;
  }

  async getMyContacts(): Promise<Array<Record<string, unknown>>> {
    const res = await this.request<{
      results?: { data?: Array<Record<string, unknown>> } | Array<Record<string, unknown>> | null;
    }>('GET', '/user/my/contacts');
    const results = res.results;
    if (Array.isArray(results)) return results;
    return results?.data ?? [];
  }

  async checkUser(phone: string): Promise<Record<string, unknown>> {
    return this.request<Record<string, unknown>>(
      'GET',
      `/user/check?phone=${encodeURIComponent(phone)}`,
    );
  }

  async getUserInfo(): Promise<Record<string, unknown>> {
    return this.request<Record<string, unknown>>('GET', '/user/info');
  }

  async getUserAvatar(phone: string): Promise<{ buffer: Buffer; contentType: string }> {
    return this.requestRaw(`/user/avatar?phone=${encodeURIComponent(phone)}`);
  }

  async getAppInfo(): Promise<Record<string, unknown>> {
    return this.request<Record<string, unknown>>('GET', '/app/info');
  }

  async getAppMetrics(): Promise<Record<string, unknown>> {
    return this.request<Record<string, unknown>>('GET', '/app/metrics');
  }

  async logout(deviceId?: string): Promise<void> {
    await this.request('GET', '/app/logout', { deviceId });
  }

  // --- Groups ------------------------------------------------------------

  async createGroup(title: string, participants: string[]): Promise<Record<string, unknown>> {
    return this.request<Record<string, unknown>>('POST', '/group', { body: { title, participants } });
  }

  async getGroupInfo(groupJid: string): Promise<Record<string, unknown>> {
    return this.request<Record<string, unknown>>(
      'GET',
      `/group/info?group_id=${encodeURIComponent(groupJid)}`,
    );
  }

  async addGroupParticipants(groupJid: string, participants: string[]): Promise<unknown> {
    return this.request('POST', '/group/participants', { body: { group_id: groupJid, participants } });
  }

  async removeGroupParticipants(groupJid: string, participants: string[]): Promise<unknown> {
    return this.request('POST', '/group/participants/remove', {
      body: { group_id: groupJid, participants },
    });
  }

  async leaveGroup(groupJid: string): Promise<unknown> {
    return this.request('POST', '/group/leave', { body: { group_id: groupJid } });
  }

  async getGroupInviteLink(groupJid: string): Promise<Record<string, unknown>> {
    return this.request<Record<string, unknown>>(
      'GET',
      `/group/invite-link?group_id=${encodeURIComponent(groupJid)}`,
    );
  }

  /** Posts a WhatsApp status (story). Text statuses go to status@broadcast. */
  async postTextStatus(text: string): Promise<GowaSendMessageResponse> {
    return this.sendTextMessage('status@broadcast', text);
  }

  async postImageStatus(imageUrl: string, caption?: string): Promise<GowaSendMessageResponse> {
    return this.sendMediaByUrl('image', 'status@broadcast', imageUrl, { caption });
  }

  async sendChatPresence(
    phoneOrJid: string,
    action: 'start' | 'stop',
    deviceId?: string,
  ): Promise<void> {
    await this.request('POST', '/send/chat-presence', {
      body: { phone: phoneOrJid, action },
      deviceId,
    });
  }
}
