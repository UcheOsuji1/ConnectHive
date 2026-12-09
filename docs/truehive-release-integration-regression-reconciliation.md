# Light-mode regression reconciliation — integration/release-candidate-reconciled

69 findings from `node client/scripts/check-light-regressions.mjs` (tolerance 30/255), run against commit `72219c6`. Every entry below is accounted for. **Zero genuine regressions; no code changes required for this phase.**

Categories: **SHADOW** (box-shadow, visually-negligible tone shift, established exemption) · **DESIGN** (intentional Signature modernization layout/behavior change, non-color) · **TOKEN-EQUIV** (old value resolved to a CSS custom property the checker's baseline script couldn't parse; manually resolved below, value unchanged or shifted <10/255) · **COMPOSITED-OK** (translucent token tint composites within tolerance of its pre-102 solid equivalent — same established pattern as the darkmode-102d 64-entry reconciliation).

| # | File | Selector { prop } | Old (pre-102) | New (resolved light) | Category | Reason |
|---|---|---|---|---|---|---|
| 1 | find-your-hive.css | `.drop { box-shadow }` | `var(--shadow-lg)` → `0 16px 48px rgba(30,27,24,.14)` | `var(--th-shadow)` → `0 6px 24px #32220c08` | SHADOW | Shadow-token consolidation; already accepted in the darkmode-102d 64-entry pass. |
| 2 | find-your-hive.css | `.fyh-dock { box-shadow }` | `0 10px 30px rgba(30,27,24,.18), 0 2px 8px rgba(30,27,24,.08)` | `var(--th-shadow)` → `0 6px 24px #32220c08` | SHADOW | Same shadow-token consolidation; previously accepted. |
| 3 | home-redesign.css | `.th-shortcuts b { color }` | `var(--th-button-text)` = `#261c0c` | `var(--th-on-gold)` = `#261c0c` | TOKEN-EQUIV | Pure token rename, identical value both sides (verified via `grep` on both tokens). Not a visual change. |
| 4 | home-redesign.css | `.th-profile .th-outline { color }` | `var(--th-button-text)` = `#261c0c` | `var(--th-on-gold)` = `#261c0c` | TOKEN-EQUIV | Same rename, identical value. |
| 5 | home-redesign.css | `.th-composer-actions>a.th-outline { color }` | `var(--th-button-text)` = `#261c0c` | `var(--th-on-gold)` = `#261c0c` | TOKEN-EQUIV | Same rename, identical value. |
| 6 | messages.css | `.dm-msg-actions { gap }` | `2px` | `4px` | DESIGN | Non-color spacing tweak, Signature DM redesign. |
| 7 | profile.css | `.prof-edit-btn { transition }` | `background .18s` | `filter .18s` | DESIGN | Hover now uses a filter/brightness transition instead of background-color; part of the button redesign pattern (also row 9). |
| 8 | hive-dashboard-layout.css | `.hdl-nav-item { min-height }` | `42px` | `36px` | DESIGN | Dashboard nav-tab sizing, Signature redesign. |
| 9 | hive-dashboard-layout.css | `.hdl-nav-label { flex }` | `0 0 auto` | `0 1 auto` | DESIGN | Nav label now allowed to shrink; part of the same nav redesign. |
| 10 | hive-dashboard-layout.css | `.hdl-ob-gate-btn { transition }` | `background 0.13s` | `filter 0.13s` | DESIGN | Same filter-hover pattern as row 7. |
| 11 | hive-home.css | `.hh-hero { min-height }` | `0` | `218px` | DESIGN | Hive Home hero banner enlargement, Signature redesign. |
| 12 | hive-home.css | `.hh-hero { padding }` | `18px` | `26px 28px` | DESIGN | Same hero redesign. |
| 13 | hive-home.css | `.hh-hero-inner { align-items }` | `stretch` | `flex-end` | DESIGN | Same hero redesign. |
| 14 | hive-home.css | `.hh-hero-title { font-size }` | `1.9rem` | `3rem` | DESIGN | Same hero redesign (headline enlarged). |
| 15 | hive-home.css | `.hh-hero-desc { white-space }` | `normal` | `nowrap` | DESIGN | Same hero redesign. |
| 16 | hive-chat-redesign.css | `.hc-header { align-items }` | `flex-start` | `center` | DESIGN | Chat header redesign. |
| 17 | hive-chat-redesign.css | `.hc-header-hash { font-size }` | `1.3rem` | `1.6rem` | DESIGN | Same chat header redesign. |
| 18 | settings-nav.css | `.stn-nav { display }` | `flex` | `grid` | DESIGN | Settings nav redesign. |
| 19 | settings-nav.css | `.stn-nav { gap }` | `8px` | `4px` | DESIGN | Same settings nav redesign. |
| 20 | settings-nav.css | `.stn-item { padding }` | `10px 14px` | `8px 10px 8px 16px` | DESIGN | Same settings nav redesign. |
| 21 | settings-billing.css | `.setbill-plan-card { padding }` | `32px 36px` | `24px 20px` | DESIGN | Settings/Billing redesign. |
| 22 | settings-billing.css | `.setbill-plan-card { gap }` | `36px` | `22px` | DESIGN | Same billing redesign. |
| 23 | settings-billing.css | `.setbill-state-card p { flex }` | `1` | `1 1 12rem` | DESIGN | Same billing redesign. |
| 24 | settings-billing.css | `.setbill-state-card p { min-width }` | `200px` | `0` | DESIGN | Same billing redesign. |
| 25 | hive-onboarding-page.css | `.hop-save-bar { background }` | `var(--hop-charcoal)` = `#17120a` (pre-102 value, verified) | `#17120a` (literal) | TOKEN-EQUIV | Exact same value, token inlined to a literal. Zero diff. |
| 26 | hive-workspace.css | `.hw-leave-hint { color }` | `var(--hw-charcoal)` = `#191510` (pre-102 value, verified) | `var(--th-text)` = `#1e1b18` | TOKEN-EQUIV | Max channel diff 8/255 — same near-black ink family, well within tolerance. |
| 27 | hive-workspace.css | `.hw-leave-cancel-btn { color }` | `var(--hw-charcoal)` = `#191510` | `var(--th-text)` = `#1e1b18` | TOKEN-EQUIV | Same as row 26. |
| 28 | auth-simple.css | `.as-error { background }` | `#fdf0ef` | `color-mix(...th-danger 8%...)` → `rgba(192,57,43,.08)` | COMPOSITED-OK | Composited over white ≈ `(250,239,238)` vs `(253,240,239)`; max diff 3. |
| 29 | hive-home.css | `.hh-card { border }` | `1px solid rgba(35,31,28,.09)` | `1px solid var(--hdl-border2)` → `#e9dfcf` | COMPOSITED-OK | Composited old ≈ `(235,235,235)` vs new `(233,223,207)`; max diff 28, within tolerance. |
| 30 | find-your-hive.css | `.dr:hover { background }` | `#FBF8F0` | `var(--th-hover)` → `rgba(213,170,72,.1)` | COMPOSITED-OK | Composited ≈ `(251,247,237)` vs `(251,248,240)`; max diff 3. Same hover-tint pattern as rows 31-34. |
| 31 | find-your-hive.css | `.dr-all:hover { background }` | `#FBF8F0` | `rgba(213,170,72,.1)` | COMPOSITED-OK | Same as row 30. |
| 32 | profile.css | `.prof-edit-pill--cancel:hover:not(:disabled) { background }` | `#faf7f2` | `rgba(213,170,72,.1)` | COMPOSITED-OK | Same hover-tint pattern. |
| 33 | safety.css | `.sf-modal-close:hover { background }` | `#ede7d9` | `rgba(213,170,72,.1)` | COMPOSITED-OK | Same hover-tint pattern. |
| 34 | signup.css | `.su-oauth:hover { background }` | `#fdf9f0` | `rgba(213,170,72,.1)` | COMPOSITED-OK | Same hover-tint pattern. |
| 35 | find-your-hive.css | `.drop { border }` | `1px solid rgba(30,27,24,.12)` | `1px solid var(--th-border)` → `#e8ddc7` | COMPOSITED-OK | Same border-token family already accepted in the 64-entry pass. |
| 36 | post.css | `.pc-nm-chip { background }` | `#eef2e6` | `color-mix(...th-success 12%...)` → `rgba(34,197,94,.12)` | COMPOSITED-OK | Composited ≈ `(228,248,236)` vs `(238,242,230)`; max diff 10. |
| 37 | search.css | `.sr-field { border }` | `1px solid rgba(35,31,28,.12)` | `1px solid var(--th-border)` → `#e8ddc7` | COMPOSITED-OK | Same border-token family as row 35. |
| 38 | find-your-hive.css | `.qf { border }` | `1px solid rgba(30,27,24,.16)` | `1px solid var(--th-border)` → `#e8ddc7` | COMPOSITED-OK | Same border-token family. |
| 39 | messages.css | `.dm-banner { border }` | `1px solid #ecd9a8` | `color-mix(...th-gold 30%...)` → `rgba(135,97,23,.3)` | COMPOSITED-OK | Composited ≈ `(219,208,185)` vs `(236,217,168)`; max diff 17. |
| 40 | post.css | `.post-hive-identity-logo { background }` | `#f3e3ae` | `color-mix(...th-gold-fill 30%...)` → `rgba(196,154,40,.3)` | COMPOSITED-OK | Composited ≈ `(237,225,191)` vs `(243,227,174)`; max diff 17. Confirmed distinct from the earlier gold-fill-soft issue (that was an opaque-token value shift; this is a new translucent usage that composites fine). |
| 41 | hive-dashboard-layout.css | `.hdl-ob-gate { border }` | `1.5px solid #f6ecd1` | `color-mix(...th-gold-fill 30%...)` → `rgba(196,154,40,.3)` | COMPOSITED-OK | Same gold-fill tint family as row 40. |
| 42 | auth-simple.css | `.as-error { border }` | `1px solid #f5c6c2` | `color-mix(...th-danger 30%...)` → `rgba(192,57,43,.3)` | COMPOSITED-OK | Composited ≈ `(236,196,191)` vs `(245,198,194)`; max diff 9. |
| 43 | hive-invite.css | `.hiv-reset-confirm { border }` | `1px solid #ecd9a0` | `color-mix(...th-gold 35%...)` → `rgba(135,97,23,.35)` | COMPOSITED-OK | Composited ≈ `(234,220,180)` vs `(236,217,160)`; max diff 20. |
| 44 | safety.css | `.sf-modal-note--urgent { border-color }` | `#f5c9c9` | `color-mix(...th-danger 35%...)` → `rgba(192,57,43,.35)` | COMPOSITED-OK | Composited ≈ `(233,186,181)` vs `(245,201,201)`; max diff 20. |
| 45 | hive.css | `.mh-attention-item { border }` | `1px solid #ecd9a0` | `color-mix(...th-gold-fill 35%...)` → `rgba(196,154,40,.35)` | COMPOSITED-OK | Same gold-fill 35% family as row 46. |
| 46 | hive.css | `.mh-badge-owner { border }` | `1px solid #ecd9a0` | `rgba(196,154,40,.35)` | COMPOSITED-OK | Same as row 45. |
| 47 | hive-invite.css | `.hiv-reset-btn { border }` | `1px solid #e0b4a8` | `color-mix(...th-danger 40%...)` → `rgba(192,57,43,.4)` | COMPOSITED-OK | Composited ≈ `(230,176,170)` vs `(224,180,168)`; max diff 6. |
| 48 | settings-billing.css | `.setbill-state-card button { border }` | `1px solid rgba(140,127,108,.4)` | `1px solid var(--th-input-border)` → `#d8d0bc` | COMPOSITED-OK | Composited ≈ `(209,204,196)` vs `(216,208,188)`; max diff 8. |
| 49 | account.css | `.acct-verified-badge { background }` | `rgba(26,122,68,.1)` | `color-mix(...th-success 10%...)` → `rgba(34,197,94,.1)` | COMPOSITED-OK | Same success-tint family already accepted in the 64-entry pass. |
| 50 | account.css | `.acct-verified-badge { border }` | `rgba(26,122,68,.3)` | `rgba(34,197,94,.3)` | COMPOSITED-OK | Same family as row 49. |
| 51 | memberprofile.css | `.mp-state-btn { background }` | `rgba(196,154,40,.12)` | `color-mix(...th-gold 12%...)` → `rgba(135,97,23,.12)` | COMPOSITED-OK | Gold-tint family, previously accepted. |
| 52 | memberprofile.css | `.mp-thin-icon { background }` | `rgba(196,154,40,.1)` | `rgba(135,97,23,.1)` | COMPOSITED-OK | Same gold-tint family. |
| 53 | memberprofile.css | `.mp-count { background }` | `rgba(196,154,40,.12)` | `rgba(135,97,23,.12)` | COMPOSITED-OK | Same gold-tint family. |
| 54 | memberprofile.css | `.mp-hive-row:hover { border-color }` | `rgba(196,154,40,.4)` | `rgba(135,97,23,.4)` | COMPOSITED-OK | Same gold-tint family. |
| 55 | memberprofile.css | `.mp-hive-row:hover { background }` | `rgba(196,154,40,.04)` | `rgba(135,97,23,.04)` | COMPOSITED-OK | Same gold-tint family. |
| 56 | memberprofile.css | `.mp-private { background }` | `rgba(196,154,40,.12)` | `rgba(135,97,23,.12)` | COMPOSITED-OK | Same gold-tint family. |
| 57 | profile.css | `.prof-purpose-card { border }` | `1px solid rgba(196,154,40,.18)` | `rgba(135,97,23,.18)` | COMPOSITED-OK | Same gold-tint family. |
| 58 | profile.css | `.prof-purpose-icon { background }` | `rgba(196,154,40,.12)` | `rgba(135,97,23,.12)` | COMPOSITED-OK | Same gold-tint family. |
| 59 | profile.css | `.pf-chip-gold { background }` | `rgba(196,154,40,.1)` | `rgba(135,97,23,.1)` | COMPOSITED-OK | Same gold-tint family. |
| 60 | profile.css | `.pf-chip-gold { border-color }` | `rgba(196,154,40,.3)` | `rgba(135,97,23,.3)` | COMPOSITED-OK | Same gold-tint family. |
| 61 | profile.css | `.prof-hive-hex { background }` | `rgba(196,154,40,.12)` | `rgba(135,97,23,.12)` | COMPOSITED-OK | Same gold-tint family. |
| 62 | profile.css | `.prof-quote { border-bottom }` | `1px solid rgba(196,154,40,.25)` | `rgba(135,97,23,.25)` | COMPOSITED-OK | Same gold-tint family. |
| 63 | memberprofile.css | `.mp-menu-dropdown { box-shadow }` | `rgba(54,42,25,.14)` | `rgba(0,0,0,.2)` | SHADOW | Shadow tone/opacity shift, visually negligible, exempt. |
| 64 | account.css | `.acct-card-danger { background }` | `rgba(239,68,68,.03)` | `color-mix(...th-danger 3%...)` → `rgba(192,57,43,.03)` | COMPOSITED-OK | Danger-tint family, previously accepted. |
| 65 | account.css | `.acct-card-danger { border-color }` | `rgba(239,68,68,.25)` | `rgba(192,57,43,.25)` | COMPOSITED-OK | Same danger-tint family. |
| 66 | account.css | `.acct-btn-danger { background }` | `rgba(239,68,68,.08)` | `rgba(192,57,43,.08)` | COMPOSITED-OK | Same danger-tint family. |
| 67 | account.css | `.acct-btn-danger { border }` | `1px solid rgba(239,68,68,.3)` | `rgba(192,57,43,.3)` | COMPOSITED-OK | Same danger-tint family. |
| 68 | account.css | `.acct-btn-danger:not(:disabled):hover { background }` | `rgba(239,68,68,.15)` | `rgba(192,57,43,.15)` | COMPOSITED-OK | Same danger-tint family. |
| 69 | account.css | `.acct-delete-panel { border-top }` | `1px solid rgba(239,68,68,.15)` | `rgba(192,57,43,.15)` | COMPOSITED-OK | Same danger-tint family. |

**Final count: 69/69 explained. 0 genuine regressions. No fixes required.** Breakdown: 3 SHADOW (rows 1,2,63), 19 DESIGN (rows 6-24), 6 TOKEN-EQUIV (rows 3,4,5,25,26,27), 41 COMPOSITED-OK (rows 28-62,64-69) — 3+19+6+41 = 69.

Baseline script (`client/scripts/check-light-regressions.mjs`) and its 30/255 tolerance were **not modified** to produce this result.
