# Custom Frontend Playground

This fork builds a **desktop Custom Frontend** (`apps/web` only) on top of stock T3 Code release tags. The stock desktop app continues to supply the Electron shell, local server, running agents, and T3 Connect sign-in.

## Golden rule: stay inside `apps/web/src/custom/`

Never edit upstream T3 Code files in place unless explicitly approved by the user. The boundary is enforced mechanically by:

```sh
node .custom/check-boundary.mjs
```

### Implementation ladder (try in order)

1. **CSS only:** add rules to `apps/web/src/custom/custom.css` scoped under `:root[data-custom-frontend="on"]` so **Settings → Custom → Stock mode** disables them immediately.
2. **Self-contained feature module:** create `apps/web/src/custom/features/<slug>.tsx`, register it in `apps/web/src/custom/features.ts` (it automatically appears in **Settings → Custom**), and talk to T3's existing Zustand stores / router directly:
   - Right panel: `apps/web/src/rightPanelStore.ts` (`useRightPanelStore`)
   - Terminals: `apps/web/src/terminalUiStateStore.ts` (`useTerminalUiStateStore`)
   - Sidebar: `apps/web/src/components/ui/sidebar.tsx` (`useSidebar`), `apps/web/src/uiStateStore.ts` (`useUiStateStore`)
   - Navigation / active thread: `@tanstack/react-router` (`useRouter`, `useNavigate`), `apps/web/src/threadRoutes.ts`, `apps/web/src/hooks/useActiveThreadRef.ts`
   - Command palette / shortcuts: `apps/web/src/commandPaletteBus.ts`, `apps/web/src/shortcuts/dispatcher.ts` (`registerCommands`)
   - Settings / theme: `apps/web/src/hooks/useSettings.ts`, `apps/web/src/hooks/useTheme.ts`
3. **DOM / capture-phase hook:** when upstream has no React slot, use a capture-phase listener or `MutationObserver` inside `apps/web/src/custom/` with clean teardown in `useEffect`.
4. **Upstream file edit (blocked by default):** stop, explain why levels 1–3 cannot achieve the goal, and ask the user before modifying any upstream file or expanding `.custom/check-boundary.mjs`.

### Hard constraints & T3 gotchas

- **No backend / desktop / mobile / package changes:** never touch `apps/server/`, `apps/desktop/`, `apps/mobile*`, `packages/`, `package.json`, or `pnpm-lock.yaml` without explicit approval.
- **No i18n churn:** use plain English strings inside `apps/web/src/custom/` with `/* oxlint-disable t3code/no-untranslated-copy -- custom fork UI stays English-only to avoid i18n catalog churn */` at the top of JSX files (do **not** wrap strings in `msg(...)` or `<T>`), otherwise `i18n:check` requires regenerating all 11 translation catalogs.
- **React Compiler & lint rules:** never use `useMemo` or `useCallback` (`t3code/no-manual-memo`), avoid static inline `style={{}}`, and keep `components/ui` styles untouched (`shadcn/no-restyle`).
- **Terminal focus guard:** inside custom `keydown` listeners, detect focused terminals with `target?.closest("[data-terminal-owner]")` (T3 uses Ghostty, not `.xterm`).
- **Portals:** use `usePortalContainer()` from `apps/web/src/components/ui/portal-container.ts` rather than `document.body` so pop-out windows work properly.
- **Cleanup:** every custom feature must unregister its listeners/observers on unmount so toggling it off in **Settings → Custom** or HMR leaves zero leaks.

## Toolchain & workflow

`mise.toml` pins the exact `node`, `pnpm`, and `viteplus` (`vp`) versions required by this tag. Run commands with `mise` active (or `mise exec -- ...`).

### Live HMR while experimenting

```sh
vp run dev:web
```

Starts only Vite (no backend) and prints `Local: http://127.0.0.1:<port>/` plus a fingerprint. In desktop T3 Code, choose **View → Use Custom Frontend…**, paste the Local URL, and click **Trust and Use**. Never set `VITE_HTTP_URL` or `VITE_WS_URL`.

### Built bundle for daily driving

```sh
cd apps/web && vp build
# or watch mode while iterating:
cd apps/web && vp build --watch
```

Choose **View → Use Custom Frontend…** and point it at `/home/geril/code/my/t3code-custom/apps/web/dist`. T3 watches `index.html` and reloads automatically when a build completes.

Recovery at any time: **View → Restore Bundled Frontend**.

### Verification

```sh
node .custom/check-boundary.mjs
vp run check:changed
# targeted test:
vp test run apps/web/src/custom/<file>.test.tsx
```

Never run plain `vp check` or `vp lint` directly — they fail on T3's `effecttsgo` plugin; always use `vp run check:changed` or `vp run check <paths>`.

## Updating when T3 Code releases a new version

Check the installed desktop version (`t3 --version` or **About T3 Code**), then rebase onto the matching Stable tag (shallow clone compatible):

```sh
# Replace v0.1.18 with the current base tag and v0.1.19 with the installed version:
git fetch --depth=1 upstream tag v0.1.19
git rebase --onto v0.1.19 v0.1.18 custom
vp i
node .custom/check-boundary.mjs
vp run check:changed
cd apps/web && vp build
```

If `apps/web/src/routeTree.gen.ts` conflicts during rebase, accept upstream's version and regenerate it by running `cd apps/web && vp build`.
