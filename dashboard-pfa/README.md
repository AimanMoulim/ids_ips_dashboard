# React + Vite

This template provides a minimal setup to get React working in Vite with HMR and some ESLint rules.

Currently, two official plugins are available:

- [@vitejs/plugin-react](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react) uses [Oxc](https://oxc.rs)
- [@vitejs/plugin-react-swc](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react-swc) uses [SWC](https://swc.rs/)

## React Compiler

The React Compiler is not enabled on this template because of its impact on dev & build performances. To add it, see [this documentation](https://react.dev/learn/react-compiler/installation).

## Expanding the ESLint configuration

If you are developing a production application, we recommend using TypeScript with type-aware lint rules enabled. Check out the [TS template](https://github.com/vitejs/vite/tree/main/packages/create-vite/template-react-ts) for information on how to integrate TypeScript and [`typescript-eslint`](https://typescript-eslint.io) in your project.

---

## FCM Notification Dashboard

This project was extended with a simple FCM notification dashboard and a Node server.

- Frontend: compose title/body and preview in `src/App.jsx`.
- Server: see `server/` — small Express app using `firebase-admin` to send messages.

Quick start:

```bash
# Server
cd dashboard-pfa/server
npm install
# set SERVICE_ACCOUNT_PATH or GOOGLE_APPLICATION_CREDENTIALS for Firebase Admin
npm start

# Frontend
cd ..
npm install
npm run dev
```

The dashboard now automatically retrieves the device token from your backend. Leave the token field enabled if you want to override it manually.
