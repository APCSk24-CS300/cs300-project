# Quickstart

1. `cd src/client`, copy `.env.example` to `.env.local` (mock mode), `npm install`, `npm run dev`.
2. On `/` use the header switcher: the page turns Vietnamese; reload keeps it; view source shows `<html lang="vi">`.
3. Sign in as `student1@`, `manager1@`, `admin@example.invalid` (password `demo2026`); walk each side-navigation entry in both languages.
4. Settings → Language: switch back and forth; type in a form first and check the text stays.
5. Gates: `npm run lint`, `npm test`, `npm run build`.
