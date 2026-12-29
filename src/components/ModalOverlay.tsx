import React, { useEffect, useRef } from 'react';
import { useBackButton } from '../lib/backButton';

interface ModalOverlayProps {
  onClose: () => void;
  className: string;
  labelledBy?: string;
  label?: string;
  children: React.ReactNode;
}

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex="0"]';

/** Dialog backdrop: closes on Escape, the phone's back button or a click outside, and keeps keyboard focus inside. */
export const ModalOverlay: React.FC<ModalOverlayProps> = ({ onClose, className, labelledBy, label, children }) => {
  const ref = useRef<HTMLDivElement | null>(null);
  // Only a press that starts on the backdrop closes it, not a text selection dragged out of the dialog.
  const pressedBackdropRef = useRef(false);
  useBackButton(onClose);

  useEffect(() => {
    const previous = document.activeElement;
    ref.current?.focus();
    return () => {
      if (previous instanceof HTMLElement) previous.focus();
    };
  }, []);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      onClose();
      return;
    }
    if (e.key !== 'Tab' || !ref.current) return;
    const focusable = Array.from(ref.current.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
      (el) => el.getClientRects().length > 0
    );
    if (focusable.length === 0) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    const active = document.activeElement;
    if (e.shiftKey && (active === first || active === ref.current)) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && active === last) {
      e.preventDefault();
      first.focus();
    }
  };

  return (
    <div
      ref={ref}
      tabIndex={-1}
      role="dialog"
      aria-modal="true"
      aria-labelledby={labelledBy}
      aria-label={label}
      className={`${className} focus:outline-none`}
      onKeyDown={handleKeyDown}
      onPointerDown={(e) => {
        pressedBackdropRef.current = e.target === e.currentTarget;
      }}
      onClick={(e) => {
        if (pressedBackdropRef.current && e.target === e.currentTarget) onClose();
      }}
    >
      {children}
    </div>
  );
};
