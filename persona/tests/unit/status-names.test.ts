import { describe, expect, it } from 'vitest';
import { buildStatusContactNameMap, resolveStatusSenderName } from '../../apps/api/src/services/status-names.js';

describe('status sender names', () => {
  const contacts = [
    {
      jid: '628986387989@s.whatsapp.net',
      lid: '70703852322905@lid',
      displayName: 'Keyshia Angelyn',
      pushName: 'Keyshia',
    },
    {
      jid: '628111111111@s.whatsapp.net',
      lid: null,
      displayName: null,
      pushName: 'Dina',
    },
  ];

  it('resolves status LIDs using the saved contact name', () => {
    const names = buildStatusContactNameMap(contacts);

    expect(resolveStatusSenderName('70703852322905@lid', '70703852322905@lid', names))
      .toBe('Keyshia Angelyn');
  });

  it('resolves phone JIDs and device-qualified JIDs to the contact name', () => {
    const names = buildStatusContactNameMap(contacts);

    expect(resolveStatusSenderName('628986387989@s.whatsapp.net', null, names))
      .toBe('Keyshia Angelyn');
  });

  it('uses available contact names in the documented preference order', () => {
    const names = buildStatusContactNameMap([
      { jid: '6281@s.whatsapp.net', lid: null, displayName: '  Ayu  ', pushName: 'Ayu WA' },
      { jid: '6282@s.whatsapp.net', lid: null, displayName: null, pushName: 'Budi WA' },
    ]);

    expect(names.get('6281@s.whatsapp.net')).toBe('Ayu');
    expect(names.get('6282@s.whatsapp.net')).toBe('Budi WA');
  });

  it('does not treat a JID-derived placeholder as the contact name', () => {
    const names = buildStatusContactNameMap([{
      jid: '6283@s.whatsapp.net',
      lid: '7073@lid',
      displayName: '6283',
      pushName: 'Citra',
    }]);

    expect(names.get('7073@lid')).toBe('Citra');
  });

  it('keeps a useful history label and avoids exposing a raw JID when unmapped', () => {
    const names = buildStatusContactNameMap([]);

    expect(resolveStatusSenderName('628333333333@s.whatsapp.net', 'Budi', names)).toBe('Budi');
    expect(resolveStatusSenderName('70703852322905@lid', '70703852322905@lid', names))
      .toBe('70703852322905');
  });

  it('uses Persona contact mappings for a LID even when GOWA history has no name', () => {
    const names = buildStatusContactNameMap([{
      jid: '628986387989@s.whatsapp.net',
      lid: '70703852322905@lid',
      displayName: 'Keyshia Angelyn',
      pushName: 'Keyshia',
    }]);

    expect(resolveStatusSenderName('70703852322905@lid', null, names)).toBe('Keyshia Angelyn');
  });
});