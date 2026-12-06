# Historical Conversation Import

Persona supports two history import paths:
1. **GOWA History Sync**: Dashboard -> **WhatsApp** -> **Sync History from GOWA**. Uses checkpointed pagination (`import_checkpoints`) so interrupted imports resume cleanly without duplicating messages.
2. **WhatsApp `.txt` Export**: Dashboard -> **WhatsApp** -> **Import .txt** for older chats not returned by WhatsApp Web history sync. Supports Indonesian (`15/10/23 10.30 - ...`) and English (`[10/15/23, 10:30:00 AM] ...`) formats.

Historical imports **never** trigger automatic outgoing AI replies.
