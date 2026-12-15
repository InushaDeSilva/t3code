import { useEffect } from "react";
import { useActiveSpace } from "../hooks/useSpaces";
import { setSpaceThemeOverride } from "../hooks/useTheme";

/**
 * Isolated per-Space theme coordinator. Applies the active Space's optional theme override
 * without modifying global theme preferences, and restores global appearance when leaving.
 */
export function SpaceThemeCoordinator() {
  const { activeSpace } = useActiveSpace();
  const themeOverride = activeSpace?.theme ?? null;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- syncs the active Space's optional theme override to the external DOM theme store
  useEffect(() => {
    setSpaceThemeOverride(themeOverride);
    return () => {
      setSpaceThemeOverride(null);
    };
  }, [themeOverride]);

  return null;
}
