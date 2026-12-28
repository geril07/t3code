# Custom Frontend Rules (`apps/web/src/custom/`)

Read `/CUSTOM.md` before making changes.

- Keep all new custom code inside `apps/web/src/custom/`. Do not edit upstream files outside the allowlist checked by `node .custom/check-boundary.mjs`.
- Put each experiment in its own file under `apps/web/src/custom/features/<slug>.tsx` and register it in `apps/web/src/custom/features.ts` so it automatically gets a toggle in **Settings → Custom**.
- Scope CSS overrides in `apps/web/src/custom/custom.css` under `:root[data-custom-frontend="on"]` so Stock mode disables them immediately.
- Use plain English strings with `/* oxlint-disable t3code/no-untranslated-copy */` at the top of custom JSX files (do not call `msg(...)` or `<T>`) so `i18n:check` never churns `apps/web/src/i18n/translations/`.
- Follow T3 web rules: no `useMemo`/`useCallback` (React Compiler handles memoization), no static inline `style={{}}`, guard terminal key listeners with `target?.closest("[data-terminal-owner]")`, and mount portals with `usePortalContainer()`.
- Before finishing, run `node .custom/check-boundary.mjs` and `vp run check:changed`.
