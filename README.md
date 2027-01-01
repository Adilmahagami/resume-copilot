# Personal AI Resume Builder & Apply Copilot

Local, single-user personal workspace built with **React + TypeScript + Vite + Tailwind CSS**, **Node.js + Fastify + `node:sqlite`**, **`@google/genai`**, **Playwright**, and **Nodemailer**.

## Features
- **One-Time Personal Profile**: Save your personal info, skills, projects, experience, education, and screening Q&A once inside `./data/personal.db`.
- **Dynamic Multi-Key API Pool (`API Keys` Tab)**: Add, test, toggle, and remove Google AI Studio keys dynamically without hardcoding keys in code. Concurrent tasks split across healthy keys with automatic `429` cooldown failover.
- **JD-Tailored Resume Studio**: Supports **Strict Profile Only** and **AI-Suggested Additions** (with explicit `[AI-Added]` approval badges) + live ATS keyword match score.
- **ATS-Friendly PDF Export**: Generates clean selectable-text A4/Letter PDFs saved to `./exports/`.
- **Apply on Your Behalf**:
  - **My Chrome Extension (`./extension`)**: Load unpacked once in `chrome://extensions` to autofill Google Forms and any job portal directly inside your signed-in Chrome browser (watch it live + Next/Submit controls).
  - **Direct Email Apply (`Nodemailer`)**: Extracts recruiter emails from JDs, drafts personalized email context, attaches your tailored PDF, and sends via your SMTP/Gmail App Password after your review.
  - **Browser Apply Copilot (`Playwright`)**: Opens a persistent browser window, shows a live viewport preview + filled fields in the UI, autofills universal forms, attaches your PDF, and lets you continue/submit safely.
- **Mobile-Friendly UI**: Responsive navigation and stacked editor/preview layout, accessible on desktop or your phone over local Wi-Fi (`npm run dev`).

## Quick Start
1. Copy `.env.example` to `.env` (or add keys directly inside the **API Keys** tab in the UI).
2. Install dependencies:
   ```powershell
   npm.cmd run install:all
   ```
3. Run locally:
   ```powershell
   npm.cmd run dev
   ```
4. Open `http://localhost:5173` on your PC (or `http://<your-PC-LAN-IP>:5173` on your phone).
