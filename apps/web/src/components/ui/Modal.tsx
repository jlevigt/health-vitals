import type React from "react";
import { type RefObject, useEffect, useRef } from "react";
import { cn } from "@/utils/cn";

export type ModalSize = "md" | "lg" | "4xl";

const MODAL_SIZE_CLASSES: Record<ModalSize, string> = {
  md: "max-w-md",
  lg: "max-w-lg",
  "4xl": "max-w-4xl",
};

const FOCUSABLE_SELECTOR = [
  "a[href]",
  "button:not([disabled]):not([tabindex='-1'])",
  "input:not([disabled]):not([type='hidden'])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  "[tabindex]:not([tabindex='-1'])",
].join(", ");

export interface ModalProps {
  isOpen: boolean;
  onClose: () => void;
  titleId: string;
  closeLabel: string;
  size?: ModalSize;
  closeDisabled?: boolean;
  className?: string;
  children: React.ReactNode;
}

function getFocusableElements(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    (el) => el.offsetParent !== null,
  );
}

function handleFocusTrap(event: KeyboardEvent, container: HTMLElement): void {
  const items = getFocusableElements(container);
  if (items.length === 0) {
    event.preventDefault();
    container.focus();
    return;
  }

  const first = items[0];
  const last = items[items.length - 1];
  const active = document.activeElement as HTMLElement | null;
  const isOutside = !active || !container.contains(active);

  if (event.shiftKey && (isOutside || active === first)) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && (isOutside || active === last)) {
    event.preventDefault();
    first.focus();
  }
}

export interface UseDialogFocusTrapOptions {
  isOpen: boolean;
  containerRef: RefObject<HTMLElement | null>;
  onClose: () => void;
  closeDisabled?: boolean;
}

export function useDialogFocusTrap({
  isOpen,
  containerRef,
  onClose,
  closeDisabled = false,
}: UseDialogFocusTrapOptions): void {
  const onCloseRef = useRef(onClose);
  const closeDisabledRef = useRef(closeDisabled);

  onCloseRef.current = onClose;
  closeDisabledRef.current = closeDisabled;

  useEffect(() => {
    if (!isOpen) {
      return;
    }

    const previousActive = document.activeElement as HTMLElement | null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const container = containerRef.current;
    const focusable = container ? getFocusableElements(container) : [];
    if (focusable.length > 0) {
      focusable[0].focus();
    } else {
      container?.focus();
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        if (!closeDisabledRef.current) {
          event.preventDefault();
          onCloseRef.current();
        }
        return;
      }

      if (event.key === "Tab" && containerRef.current) {
        handleFocusTrap(event, containerRef.current);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      document.body.style.overflow = previousOverflow;
      previousActive?.focus?.();
    };
  }, [isOpen, containerRef]);
}

export const Modal: React.FC<ModalProps> = ({
  isOpen,
  onClose,
  titleId,
  closeLabel,
  size = "lg",
  closeDisabled = false,
  className,
  children,
}) => {
  const dialogRef = useRef<HTMLDivElement>(null);

  useDialogFocusTrap({
    isOpen,
    containerRef: dialogRef,
    onClose,
    closeDisabled,
  });

  if (!isOpen) {
    return null;
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6">
      <button
        type="button"
        tabIndex={-1}
        aria-label={closeLabel}
        disabled={closeDisabled}
        onClick={() => {
          if (!closeDisabled) {
            onClose();
          }
        }}
        className="fixed inset-0 w-full h-full bg-on-surface/50 backdrop-blur-xs cursor-default"
      />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className={cn(
          "relative z-10 w-full max-h-[92dvh] overflow-y-auto bg-surface-elevated rounded-lg border border-outline-variant shadow-2xl outline-none",
          MODAL_SIZE_CLASSES[size],
          className,
        )}
      >
        {children}
      </div>
    </div>
  );
};
