# Windows 11 Setup Guide

## Prerequisites
1. Enable WSL 2: `wsl --install` (reboot if prompted).
2. Install **Docker Desktop for Windows** with the **WSL 2 backend** enabled.
3. Install **Git for Windows** and **Node.js 22+ LTS**.

## Installation
```powershell
cd e:\Valentino\persona
.\scripts\setup.ps1
# Edit .env with strong passwords
.\scripts\start.ps1
```

## Power, Sleep & Auto-Recovery
- Set Windows Power Plan to **Never sleep when plugged in**, and configure lid-close action to **Do nothing** if running as a dedicated home server.
- Enable **Start Docker Desktop when you sign in to your computer** in Docker Desktop Settings.
- Run `.\scripts\configure-autostart.ps1` to register a logon task that runs `.\scripts\start.ps1`.
- Note: Unattended cold-boot recovery without Windows user sign-in is not supported by Docker Desktop; configure Windows Auto-Logon only if physically secured.

## Opening the dashboard from your phone

Use the same trusted Wi-Fi network as the computer running Persona. To enable the optional LAN listener while keeping localhost available, set these values in the local `.env` file with the computer's Wi-Fi IPv4 address.

```dotenv
COMPOSE_FILE=docker-compose.yml;docker-compose.lan.yml
PERSONA_LAN_IP=192.168.1.11
```

Run `docker compose up -d web`, then visit `http://<computer-ip>:8080/conversations` on your phone and sign in. The listener uses HTTP on that local address. Update the IP in `.env` if the router assigns the computer a different address. If access is blocked by Windows Firewall, limit the inbound rule to the Wi-Fi subnet and the dashboard port.

