import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import {
  getSpaceThemeOverride,
  getThemeSnapshot,
  readAppearanceModePreference,
  readThemePreference,
  setAppearanceMode,
  setSpaceThemeOverride,
  setTheme,
} from "./useTheme";

function createLocalStorageStub(): Storage {
  const store = new Map<string, string>();
  return {
    clear: () => {
      store.clear();
    },
    getItem: (key) => store.get(key) ?? null,
    key: (index) => [...store.keys()][index] ?? null,
    get length() {
      return store.size;
    },
    removeItem: (key) => {
      store.delete(key);
    },
    setItem: (key, value) => {
      store.set(key, value);
    },
  };
}

describe("per-space theme overrides", () => {
  let localStorageStub: Storage;

  beforeEach(() => {
    localStorageStub = createLocalStorageStub();
    localStorageStub.setItem("t3code:theme", "dark");
    localStorageStub.setItem("t3code:theme-appearance-mode", "dark");
    vi.stubGlobal("localStorage", localStorageStub);
    vi.stubGlobal("window", {
      localStorage: localStorageStub,
      matchMedia: () => ({
        matches: true,
        addEventListener: () => {},
        removeEventListener: () => {},
      }),
    });
    setSpaceThemeOverride(null);
  });

  afterEach(() => {
    setSpaceThemeOverride(null);
    vi.unstubAllGlobals();
  });

  it("overrides runtime theme without mutating global localStorage preferences", () => {
    setSpaceThemeOverride("light");
    expect(getSpaceThemeOverride()).toBe("light");
    expect(getThemeSnapshot().theme).toBe("dark");
    expect(getThemeSnapshot().appearanceMode).toBe("dark");
    expect(getThemeSnapshot().renderedTheme).toBe("light");
    expect(getThemeSnapshot().resolvedTheme).toBe("light");
    expect(localStorageStub.getItem("t3code:theme")).toBe("dark");
    expect(localStorageStub.getItem("t3code:theme-appearance-mode")).toBe("dark");
    expect(readThemePreference()).toBe("dark");
    expect(readAppearanceModePreference("dark")).toBe("dark");

    setSpaceThemeOverride("dark");
    expect(getSpaceThemeOverride()).toBe("dark");
    expect(getThemeSnapshot().resolvedTheme).toBe("dark");

    setSpaceThemeOverride(null);
    expect(getSpaceThemeOverride()).toBeNull();
    expect(getThemeSnapshot().theme).toBe("dark");
    expect(localStorageStub.getItem("t3code:theme")).toBe("dark");
  });

  it("keeps global preference writes and the rendered override separate", () => {
    setSpaceThemeOverride("light");
    // Settings and the appearance-cycle command write back values read from the snapshot.
    expect(setTheme(getThemeSnapshot().theme)).toBe(true);
    expect(setAppearanceMode(getThemeSnapshot().appearanceMode)).toBe(true);
    expect(localStorageStub.getItem("t3code:theme")).toBe("dark");
    expect(localStorageStub.getItem("t3code:theme-appearance-mode")).toBe("dark");
    expect(getThemeSnapshot().renderedTheme).toBe("light");
    expect(getThemeSnapshot().resolvedTheme).toBe("light");
  });

  it("falls back safely to the global theme when a space references a removed custom theme", () => {
    setSpaceThemeOverride("custom-removed-theme-id");
    expect(getThemeSnapshot().renderedTheme).toBe("dark");
    expect(getThemeSnapshot().theme).toBe("dark");
    expect(getThemeSnapshot().resolvedTheme).toBe("dark");
    expect(readThemePreference()).toBe("dark");
  });
});
