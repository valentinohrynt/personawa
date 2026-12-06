import { expect, test, type Page } from '@playwright/test';

const chat = {
  id: 'sample-chat', title: 'Rani', chatJid: '628000000000@s.whatsapp.net', isGroup: false,
  contactId: 'sample-contact', contactMode: 'inherit', effectiveMode: 'automatic', takeoverActive: false,
  lastMessageAt: '2026-12-05T12:50:00Z', lastMessageText: 'Masih jadi besok?', lastMessageDirection: 'inbound',
};

async function mockChats(page: Page) {
  const messageState = { firstText: 'Di tempat biasa aja ya' };
  await page.route('**/api/auth/me', (route) => route.fulfill({ json: {
    user: { id: 'owner', username: 'owner', displayName: 'Owner', role: 'owner' }, csrfToken: 'csrf-test',
  } }));
  await page.route('**/api/conversations', (route) => route.fulfill({ json: { conversations: [chat] } }));
  await page.route('**/api/conversations/sample-chat/messages', (route) => route.fulfill({ json: { drafts: [], messages: [
    { id: 'message-1', externalMessageId: 'wa1', direction: 'outbound', authorship: 'owner_human',
      messageType: 'text', originalText: messageState.firstText, normalizedText: messageState.firstText, sentAt: '2026-12-05T12:42:00Z' },
    { id: 'message-2', externalMessageId: 'wa2', direction: 'inbound', authorship: 'incoming_contact',
      originalText: 'Masih jadi besok?', normalizedText: 'Masih jadi besok?', isEdited: true, sentAt: '2026-12-05T12:50:00Z' },
    { id: 'message-3', externalMessageId: 'wa3', direction: 'inbound', authorship: 'incoming_contact',
      messageType: 'sticker', originalText: '', normalizedText: '[mengirim stiker]', sentAt: '2026-12-05T12:50:01Z' },
  ] } }));
  await page.route('**/api/gowa/messages/wa3/download?*', (route) => route.fulfill({
    contentType: 'image/png',
    body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aRZQAAAAASUVORK5CYII=', 'base64'),
  }));
  return messageState;
}

test('mobile switches between the chat list and a touch-friendly conversation', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockChats(page);
  await page.goto('/conversations');
  await page.getByRole('button', { name: /Rani/ }).click();
  await expect(page.getByRole('heading', { name: 'Rani' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Daftar percakapan' })).toBeHidden();
  await expect(page.getByText('Diedit')).toBeVisible();
  await expect(page.getByRole('img', { name: 'Stiker WhatsApp' })).toHaveJSProperty('naturalWidth', 1);
  await expect(page.getByRole('textbox', { name: 'Tulis pesan' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Kirim pesan' })).toBeInViewport();
  await page.getByLabel('Opsi percakapan').click();
  await expect(page.getByLabel('Mode AI kontak')).toBeVisible();
  await page.getByRole('button', { name: 'Kembali ke daftar chat' }).click();
  await expect(page.getByRole('button', { name: /Rani/ })).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Tulis pesan' })).toBeHidden();
});

test('desktop keeps the chat list and the active conversation side by side', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await mockChats(page);
  await page.goto('/conversations');
  await page.getByRole('button', { name: /Rani/ }).click();
  await expect(page.getByRole('region', { name: 'Daftar percakapan' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Rani' })).toBeVisible();
  await expect(page.getByText('Di tempat biasa aja ya')).toBeVisible();
});

test('outgoing text can be edited and revoked; local attachments use the media proxy', async ({ page }) => {
  const messageState = await mockChats(page);
  const actions: Array<{ path: string; body: Record<string, unknown> }> = [];
  let dialogsToAccept = 0;
  page.on('dialog', async (dialog) => {
    dialogsToAccept++;
    await dialog.accept();
  });
  await page.route('**/api/gowa/messages/**', async (route) => {
    const request = route.request();
    if (request.method() === 'POST') {
      const path = new URL(request.url()).pathname;
      const body = request.postDataJSON() as Record<string, unknown>;
      actions.push({ path, body });
      if (path.endsWith('/edit') && typeof body.message === 'string') messageState.firstText = body.message;
      await route.fulfill({ json: { ok: true } });
      return;
    }
    await route.continue();
  });
  await page.route('**/api/gowa/send-media', async (route) => {
    actions.push({ path: '/api/gowa/send-media', body: route.request().postDataJSON() as Record<string, unknown> });
    await route.fulfill({ json: { ok: true } });
  });

  await page.goto('/conversations?chat=sample-chat');
  const options = page.getByLabel('Opsi pesan').first();
  await options.click();
  await page.getByRole('button', { name: 'Edit pesan' }).click();
  await page.getByRole('textbox', { name: 'Edit pesan' }).fill('Teks yang sudah diedit');
  await page.getByRole('button', { name: 'Simpan edit' }).click();
  await expect.poll(() => actions.some((action) => action.path.endsWith('/wa1/edit') && action.body.message === 'Teks yang sudah diedit')).toBe(true);

  await expect(page.getByText('Teks yang sudah diedit')).toBeVisible();
  const revokeButton = page.getByRole('button', { name: 'Tarik pesan' });
  if (!(await revokeButton.isVisible())) {
    await options.click();
  }
  await revokeButton.click();
  await expect.poll(() => actions.some((action) => action.path.endsWith('/wa1/revoke'))).toBe(true);
  expect(dialogsToAccept).toBe(1);

  await page.getByLabel('Lampirkan media').click();
  await page.getByLabel('Pilih file dari perangkat').setInputFiles({
    name: 'hello.txt', mimeType: 'text/plain', buffer: Buffer.from('hello attachment'),
  });
  await page.getByRole('button', { name: 'Kirim pesan' }).click();
  await expect.poll(() => actions.some((action) => action.path === '/api/gowa/send-media' && action.body.kind === 'file' && action.body.filename === 'hello.txt')).toBe(true);

  await page.getByLabel('Lampirkan media').click();
  await page.getByLabel('Pilih file dari perangkat').setInputFiles({
    name: 'note.wav', mimeType: 'audio/wav', buffer: Buffer.from('wav audio'),
  });
  await page.getByLabel('Kirim sebagai voice note').check();
  await page.getByRole('button', { name: 'Kirim pesan' }).click();
  await expect.poll(() => actions.some((action) =>
    action.path === '/api/gowa/send-media' && action.body.kind === 'audio' &&
    action.body.ptt === true && action.body.mimeType === 'audio/wav',
  )).toBe(true);
});
