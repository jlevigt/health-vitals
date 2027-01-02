import { ArrowDown, ArrowUp, CheckCircle2, HelpCircle, type LucideIcon } from "lucide-react";
import type React from "react";
import { Badge, type BadgeSize, type BadgeTone } from "@/components/ui";

export type UnifiedClinicalStatus = "normal" | "high" | "low" | "unknown" | "neutral";

const STATUS_META: Record<
  UnifiedClinicalStatus,
  { tone: BadgeTone; Icon: LucideIcon; iconClass: string }
> = {
  normal: { tone: "success", Icon: CheckCircle2, iconClass: "text-success" },
  high: { tone: "error", Icon: ArrowUp, iconClass: "text-error" },
  low: { tone: "error", Icon: ArrowDown, iconClass: "text-error" },
  unknown: { tone: "neutral", Icon: HelpCircle, iconClass: "text-on-surface-variant" },
  neutral: { tone: "neutral", Icon: HelpCircle, iconClass: "text-on-surface-variant" },
};

export interface ClinicalStatusBadgeProps {
  status: UnifiedClinicalStatus;
  label: string;
  size?: BadgeSize;
  className?: string;
}

export const ClinicalStatusBadge: React.FC<ClinicalStatusBadgeProps> = ({
  status,
  label,
  size = "sm",
  className,
}) => {
  const { tone, Icon, iconClass } = STATUS_META[status];
  return (
    <Badge
      tone={tone}
      size={size}
      className={className}
      icon={<Icon className={`w-3 h-3 shrink-0 ${iconClass}`} />}
    >
      {label}
    </Badge>
  );
};
