/**
 * Workspace theme presets. Tokens map to the existing approved --gp-* design
 * variables so no module-level CSS needs to be rewritten. Semantic status
 * colours (success/danger/warn) are intentionally not themed.
 */
export type ThemeTokens = Record<string, string>;

export type ThemePreset = {
  key: string;
  name: string;
  description: string;
  tone: "light" | "dark";
  swatches: string[];
  tokens: ThemeTokens;
};

const BASE: ThemeTokens = {
  "--gp-primary": "#0EA5E9",
  "--gp-primary-ink": "#0284C7",
  "--gp-primary-2": "#0284C7",
  "--gp-primary-light": "#38BDF8",
  "--gp-primary-soft": "#F0F9FF",
  "--gp-primary-glow": "rgba(14, 165, 233, 0.22)",
  "--gp-secondary": "#0B0F19",
  "--gp-secondary-2": "#1E293B",
  "--gp-secondary-brown": "#334155",
  "--gp-secondary-soft": "#E0F2FE",
  "--gp-text": "#0F172A",
  "--gp-text-2": "#334155",
  "--gp-text-muted": "#64748B",
  "--gp-bg": "#F8FAFC",
  "--gp-surface": "#FFFFFF",
  "--gp-surface-2": "#F0F9FF",
  "--gp-line": "#E2E8F0",
  "--gp-line-strong": "#CBD5E1",
  "--gp-accent": "#0EA5E9",
  "--gp-accent-soft": "#F0F9FF",
  "--gp-info": "#0284C7",
  "--gp-info-soft": "#F0F9FF",
  "--gp-sidebar": "#111827",
  "--gp-sidebar-elevated": "#1E293B",
  "--gp-sidebar-ink": "#FFFFFF",
  "--gp-sidebar-muted": "#CBD5E1",
  "--gp-sidebar-active": "#0EA5E9",
};

function theme(key: string, name: string, description: string, tone: "light" | "dark", swatches: string[], overrides: ThemeTokens): ThemePreset {
  return { key, name, description, tone, swatches, tokens: { ...BASE, ...overrides } };
}

export const THEME_PRESETS: ThemePreset[] = [
  theme("shukran", "Shukran Signature", "The approved Black, Sky Blue and White workspace.", "light", ["#0B1120", "#0EA5E9", "#F8FAFC", "#FFFFFF"], {}),
  theme("royal-gold", "Royal Gold", "Black, warm gold and a soft ivory workspace.", "light", ["#0B0F19", "#B45309", "#FBF7EF", "#FFFFFF"], {
    "--gp-primary": "#B45309",
    "--gp-primary-ink": "#92400E",
    "--gp-primary-2": "#92400E",
    "--gp-primary-light": "#F59E0B",
    "--gp-primary-soft": "#FFFBEB",
    "--gp-primary-glow": "rgba(180, 83, 9, 0.22)",
    "--gp-bg": "#FBF7EF",
    "--gp-surface": "#FFFFFF",
    "--gp-surface-2": "#FDF8EE",
    "--gp-line": "#EEE3CF",
    "--gp-line-strong": "#DDCDB0",
    "--gp-text": "#1C1917",
    "--gp-text-2": "#44403C",
    "--gp-text-muted": "#78716C",
    "--gp-accent": "#B45309",
    "--gp-accent-soft": "#FFFBEB",
    "--gp-info": "#B45309",
    "--gp-info-soft": "#FFFBEB",
    "--gp-secondary-soft": "#FEF3C7",
    "--gp-sidebar": "#0B0F19",
    "--gp-sidebar-elevated": "#1C1917",
    "--gp-sidebar-active": "#B45309",
  }),
  theme("midnight-blue", "Midnight Blue", "Premium dark-navy workspace with sky-blue accents.", "dark", ["#050A15", "#38BDF8", "#0B1220", "#0F1B2F"], {
    "--gp-bg": "#0B1220",
    "--gp-surface": "#0F1B2F",
    "--gp-surface-2": "#13243D",
    "--gp-line": "#1E2C44",
    "--gp-line-strong": "#2B3E5C",
    "--gp-text": "#E5EDF8",
    "--gp-text-2": "#CBD5E1",
    "--gp-text-muted": "#94A3B8",
    "--gp-primary": "#38BDF8",
    "--gp-primary-ink": "#0EA5E9",
    "--gp-primary-2": "#0EA5E9",
    "--gp-primary-light": "#7DD3FC",
    "--gp-primary-soft": "#0E2946",
    "--gp-primary-glow": "rgba(56, 189, 248, 0.28)",
    "--gp-accent": "#38BDF8",
    "--gp-accent-soft": "#0E2946",
    "--gp-info": "#38BDF8",
    "--gp-info-soft": "#0B1E33",
    "--gp-secondary": "#050A15",
    "--gp-secondary-2": "#0B1220",
    "--gp-secondary-brown": "#1E293B",
    "--gp-secondary-soft": "#0B1E33",
    "--gp-sidebar": "#050A15",
    "--gp-sidebar-elevated": "#0D1626",
    "--gp-sidebar-ink": "#FFFFFF",
    "--gp-sidebar-muted": "#94A3B8",
    "--gp-sidebar-active": "#0EA5E9",
  }),
  theme("emerald-journey", "Emerald Journey", "Emerald and teal, inspired by pilgrimage journeys.", "light", ["#04221E", "#047857", "#F3FBF8", "#FFFFFF"], {
    "--gp-primary": "#047857",
    "--gp-primary-ink": "#065F46",
    "--gp-primary-2": "#0F766E",
    "--gp-primary-light": "#34D399",
    "--gp-primary-soft": "#ECFDF5",
    "--gp-primary-glow": "rgba(4, 120, 87, 0.22)",
    "--gp-bg": "#F3FBF8",
    "--gp-surface": "#FFFFFF",
    "--gp-surface-2": "#ECFDF5",
    "--gp-line": "#D1FAE5",
    "--gp-line-strong": "#A7F3D0",
    "--gp-text": "#052E2B",
    "--gp-text-2": "#115E59",
    "--gp-text-muted": "#4B7A72",
    "--gp-accent": "#047857",
    "--gp-accent-soft": "#ECFDF5",
    "--gp-info": "#0F766E",
    "--gp-info-soft": "#CCFBF1",
    "--gp-secondary": "#04221E",
    "--gp-secondary-2": "#0B3530",
    "--gp-secondary-brown": "#14532D",
    "--gp-secondary-soft": "#D1FAE5",
    "--gp-sidebar": "#04221E",
    "--gp-sidebar-elevated": "#0B3530",
    "--gp-sidebar-active": "#10B981",
  }),
  theme("soft-sky-mesh", "Soft Sky Mesh", "Soft blue and white gradients with a calm sky accent.", "light", ["#0B2B45", "#0EA5E9", "#EEF6FF", "#FFFFFF"], {
    "--gp-bg": "#EEF6FF",
    "--gp-surface": "#FFFFFF",
    "--gp-surface-2": "#F4F9FF",
    "--gp-line": "#D6E6F8",
    "--gp-line-strong": "#BBD6F2",
    "--gp-primary-soft": "#E0F2FE",
    "--gp-secondary-soft": "#E0F2FE",
    "--gp-info-soft": "#E0F2FE",
    "--gp-accent-soft": "#E0F2FE",
    "--gp-sidebar": "#0B2B45",
    "--gp-sidebar-elevated": "#123C5C",
    "--gp-sidebar-active": "#0EA5E9",
  }),
  theme("slate-professional", "Slate Professional", "Corporate slate and neutral surfaces.", "light", ["#0F172A", "#475569", "#F1F5F9", "#FFFFFF"], {
    "--gp-primary": "#475569",
    "--gp-primary-ink": "#334155",
    "--gp-primary-2": "#334155",
    "--gp-primary-light": "#94A3B8",
    "--gp-primary-soft": "#F1F5F9",
    "--gp-primary-glow": "rgba(71, 85, 105, 0.2)",
    "--gp-bg": "#F1F5F9",
    "--gp-surface": "#FFFFFF",
    "--gp-surface-2": "#F8FAFC",
    "--gp-line": "#E2E8F0",
    "--gp-line-strong": "#CBD5E1",
    "--gp-accent": "#475569",
    "--gp-accent-soft": "#F1F5F9",
    "--gp-info": "#334155",
    "--gp-info-soft": "#F1F5F9",
    "--gp-secondary-soft": "#E2E8F0",
    "--gp-sidebar": "#0F172A",
    "--gp-sidebar-elevated": "#1E293B",
    "--gp-sidebar-active": "#64748B",
  }),
  theme("clean-minimal", "Clean Minimal", "A simple, bright white workspace.", "light", ["#111827", "#0F172A", "#FFFFFF", "#F9FAFB"], {
    "--gp-primary": "#0F172A",
    "--gp-primary-ink": "#111827",
    "--gp-primary-2": "#111827",
    "--gp-primary-light": "#6B7280",
    "--gp-primary-soft": "#F9FAFB",
    "--gp-primary-glow": "rgba(15, 23, 42, 0.18)",
    "--gp-bg": "#FFFFFF",
    "--gp-surface": "#FFFFFF",
    "--gp-surface-2": "#FAFAFA",
    "--gp-line": "#E5E7EB",
    "--gp-line-strong": "#D1D5DB",
    "--gp-text": "#111827",
    "--gp-text-2": "#374151",
    "--gp-text-muted": "#6B7280",
    "--gp-accent": "#0F172A",
    "--gp-accent-soft": "#F9FAFB",
    "--gp-info": "#111827",
    "--gp-info-soft": "#F3F4F6",
    "--gp-secondary-soft": "#F3F4F6",
    "--gp-sidebar": "#111827",
    "--gp-sidebar-elevated": "#1F2937",
    "--gp-sidebar-active": "#374151",
  }),
];

export const DEFAULT_THEME_KEY = "shukran";

export type AppearanceState = { theme: string; motion: boolean; glass: boolean };

export const DEFAULT_APPEARANCE: AppearanceState = { theme: DEFAULT_THEME_KEY, motion: false, glass: false };

export function themeByKey(key: string | null | undefined): ThemePreset {
  return THEME_PRESETS.find((t) => t.key === key) || THEME_PRESETS[0];
}

export function appearanceCssVars(appearance: AppearanceState): Record<string, string> {
  const preset = themeByKey(appearance.theme);
  return { ...preset.tokens };
}
