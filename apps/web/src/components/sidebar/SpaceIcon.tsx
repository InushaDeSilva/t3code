import type { ProjectIconColor, ProjectIconOverride } from "@t3tools/contracts";
import { LayersIcon } from "lucide-react";

import { cn } from "~/lib/utils";
import { PROJECT_ICON_COLORS } from "~/projectIconColors";
import { ThreadGroupIcon } from "../ProjectFavicon";

const SWATCH_CLASS_BY_COLOR = Object.fromEntries(
  PROJECT_ICON_COLORS.map(({ value, swatchClassName }) => [value, swatchClassName]),
) as Record<ProjectIconColor, string>;

function spaceColorSwatchClassName(color: ProjectIconColor | null | undefined): string {
  return color ? SWATCH_CLASS_BY_COLOR[color] : "bg-muted-foreground/60";
}

export function SpaceIcon({
  icon,
  color,
  className,
}: {
  readonly icon?: ProjectIconOverride | null;
  readonly color?: ProjectIconColor | null;
  readonly className?: string;
}) {
  if (icon) {
    return <ThreadGroupIcon icon={icon} className={cn("size-4 shrink-0", className)} />;
  }
  if (color) {
    return (
      <span
        aria-hidden
        className={cn("inline-flex size-4 shrink-0 items-center justify-center", className)}
      >
        <span className={cn("size-2.5 rounded-full", spaceColorSwatchClassName(color))} />
      </span>
    );
  }
  return (
    <LayersIcon
      aria-hidden
      className={cn("size-4 shrink-0 text-(--sidebar-icon-color)", className)}
    />
  );
}
