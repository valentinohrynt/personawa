# Deployment

- **Local**: `.\scripts\start.ps1` binds `http://127.0.0.1:8080`.
- **Optional Remote Access (Cloudflare Tunnel)**:
  1. Set `CLOUDFLARE_TUNNEL_TOKEN` in `.env`.
  2. Protect the tunnel hostname with **Cloudflare Access** in Zero Trust.
  3. Start with `docker compose --profile tunnel up -d`.
