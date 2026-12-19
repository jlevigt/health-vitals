import type React from "react";
import { cn } from "@/utils/cn";

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  error?: boolean;
  endAdornment?: React.ReactNode;
  ref?: React.Ref<HTMLInputElement>;
}

export const Input: React.FC<InputProps> = ({
  error = false,
  endAdornment,
  className,
  ref,
  ...props
}) => {
  const inputElement = (
    <input
      ref={ref}
      aria-invalid={error || undefined}
      className={cn(
        "w-full px-3.5 py-2.5 rounded-xl border bg-surface-elevated text-sm text-on-surface placeholder:text-on-surface-variant/60 outline-none transition-all disabled:opacity-60 disabled:cursor-not-allowed disabled:bg-surface-variant/60",
        error
          ? "border-error focus:border-error focus:ring-2 focus:ring-error/20"
          : "border-outline focus:border-primary focus:ring-2 focus:ring-primary/20",
        endAdornment && "pr-11",
        className,
      )}
      {...props}
    />
  );

  if (!endAdornment) {
    return inputElement;
  }

  return (
    <div className="relative">
      {inputElement}
      <div className="absolute right-2.5 top-1/2 -translate-y-1/2 flex items-center">
        {endAdornment}
      </div>
    </div>
  );
};
