# Quickstart: Personal Settings

```powershell
cd src/client
$env:NEXT_PUBLIC_API_MODE="mock"; $env:NEXT_PUBLIC_API_BASE_URL="http://localhost:8080/api/v1"
npm run build; npm run start
```

A production build is used because reloading a signed-in page in `npm run dev` mock mode shows a session error that also happens without this feature.

The theme is applied by `public/settings-boot.js` before the first paint.

Sign in as `student1@`, `manager1@` or `admin@example.invalid`, password `demo2026`.

1. Account menu shows My profile, Settings, Log out.
2. Settings > Theme > Dark: the app turns dark at once. Reload; sign out; the landing and sign-in pages stay dark.
3. Text size Large, then Small; Motion "Reduce motion always"; Density Compact on User Management.
4. Date and time: both formats say "Coming soon"; week start can be changed.
5. Security: account and role; "Change password" opens My profile at that section.
6. Restore defaults: cancel, then confirm.

Manual checks that cannot be automated are listed as BLOCKED in [tasks.md](tasks.md).
