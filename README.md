# Medical Records Agent — POC

A chat-based web app where a user signs in, asks the agent to request medical
records for a patient, reviews & approves the drafted email, and the system
sends it. If the recipient doesn't reply within a configurable window
(default 30 days), the agent automatically sends a soft reminder.

## Stack

- **Backend:** Node.js + Express (ESM), SQLite (`better-sqlite3`), JWT auth, node-cron, SendGrid, OpenAI
- **Frontend:** React 18 + Vite
- **Repo layout:** single repo, two packages (`/server`, `/client`)

## Flow

1. User signs up / signs in.
2. Greeting: *"Hi! I'm your medical-records assistant. How can I help you?"*
3. User: `Request medical record for Adil Rana`
4. Agent: *"Which email address would you like me to send the request from?"*
5. User: `me@gmail.com`
6. Agent: *"What is Dr. Yashar's email address?"*
7. User: `dr.yashar@clinic.com`
8. Agent drafts the email and renders an inline approval card with **Approve & send** / **Reject** / `edit`.
9. On approve, email is sent and chat shows: *"Email sent to Dr. Yashar at dr.yashar@clinic.com."*
10. A scheduler watches the request. After `REMINDER_DAYS` (or `REMINDER_MINUTES` for demos), if it hasn't been marked replied, it sends a softly-worded reminder and posts a system message in the chat.

## Quick start

```bash
# from the repo root
cp .env.example .env          # optional — defaults work
npm run install:all           # installs root, server, and client deps
npm run dev                   # runs server on :4000 and client on :5173
```

Open <http://localhost:5173>. Sign up, then chat.

## How to demo the reminder in <2 minutes

Set in `.env`:

```
REMINDER_MINUTES=1
REMINDER_CRON=*/1 * * * *
```

Then send an email through the flow. About 60 seconds later the reminder
fires automatically and a system message appears in the chat (refresh / send
any message to see it, or click **Check reminders** in the header).

## Without API keys

- **No OpenAI key** → agent uses a high-quality deterministic template for the
  email draft and reminder (still fully functional).
- **No SendGrid key** (or `EMAIL_SIMULATE=1`) → sends are *simulated*: logged
  to the server console and clearly marked in chat. Reminders still fire on
  schedule. Perfect for local demos.

## Real email sending (SendGrid)

1. Create a SendGrid account, generate an API key with **Mail Send** permission.
2. Verify the **from** address (Single Sender Verification) — SendGrid won't
   accept arbitrary `from` addresses.
3. Set `SENDGRID_API_KEY=...` and `EMAIL_SIMULATE=0` in `.env`.
4. The `from` address used in the chat must match a SendGrid-verified sender.

## Deploying to a single URL

In production (e.g. Render, Railway, Fly), run:

```bash
npm run install:all
npm run build         # builds the React client to client/dist
npm start             # the Express server serves /api AND the SPA
```

The Express server auto-serves `client/dist` at `/` when present, so you only
need to expose port `4000`.

## Endpoints (for reference)

| Method | Path                         | Notes                              |
| ------ | ---------------------------- | ---------------------------------- |
| POST   | `/api/auth/signup`           | `{email, password, name?}`         |
| POST   | `/api/auth/login`            | `{email, password}`                |
| GET    | `/api/chat/state`            | Current conversation + messages    |
| POST   | `/api/chat/message`          | `{content}`                        |
| POST   | `/api/chat/approve/:id`      | Approve & send a draft             |
| POST   | `/api/chat/reject/:id`       | Discard a draft                    |
| POST   | `/api/chat/mark-replied/:id` | Mark sent request as replied       |
| POST   | `/api/chat/run-reminders`    | Manually fire the reminder pass    |
| GET    | `/api/chat/requests`         | List your email requests           |
| GET    | `/api/health`                | Health + which keys are configured |

All `/api/chat/*` endpoints require `Authorization: Bearer <token>`.

## File map

```
n8n-agent/
├── package.json              # root scripts (install:all, dev, build, start)
├── .env.example
├── README.md
├── server/
│   ├── package.json
│   ├── index.js              # Express app + SPA serving
│   ├── db.js                 # SQLite schema (users, conversations, messages, email_requests)
│   ├── auth.js               # JWT auth helpers
│   ├── routes/
│   │   ├── auth.js           # signup / login
│   │   └── chat.js           # message, approve, reject, requests, etc.
│   └── services/
│       ├── agent.js          # Conversation state machine
│       ├── openai.js         # Email + reminder drafting (with fallback)
│       ├── email.js          # SendGrid send (with simulation mode)
│       └── scheduler.js      # node-cron reminder loop
└── client/
    ├── package.json
    ├── vite.config.js        # /api proxied to :4000
    ├── index.html
    └── src/
        ├── main.jsx
        ├── App.jsx
        ├── api.js
        ├── styles.css
        └── components/
            ├── Login.jsx
            ├── Chat.jsx
            ├── Message.jsx
            └── EmailDraft.jsx
```

## Notes / extension ideas

- Swap simple JWT auth for Google OAuth — drop-in if `passport-google-oauth20` is added.
- Add IMAP polling to auto-detect Dr. Yashar's reply (cancels reminder).
- Replace the regex-driven state machine with an actual LLM tool-calling loop.
- Wrap the whole flow in n8n by exposing the existing endpoints as webhook nodes.
