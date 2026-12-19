import type React from "react";
import { BADGE_DOT_CLASSES, type BadgeSize, type BadgeTone, badgeVariants } from "./variants";

export interface BadgeProps {
  tone?: BadgeTone;
  size?: BadgeSize;
  dot?: boolean;
  icon?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}

export const Badge: React.FC<BadgeProps> = ({
  tone = "neutral",
  size = "sm",
  dot = false,
  icon,
  className,
  children,
}) => {
  return (
    <span className={badgeVariants({ tone, size, className })}>
      {dot && (
        <span
          className={`w-1.5 h-1.5 rounded-full shrink-0 ${BADGE_DOT_CLASSES[tone]}`}
          aria-hidden="true"
        />
      )}
      {icon}
      {children}
    </span>
  );
};
