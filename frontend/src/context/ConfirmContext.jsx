/* eslint-disable react-refresh/only-export-components */
import { createContext, useCallback, useContext, useMemo, useState } from "react";
import { AlertTriangle, Info } from "lucide-react";
import { Button, Modal } from "../components/ui";

const ConfirmContext = createContext(null);

export const ConfirmProvider = ({ children }) => {
  const [prompt, setPrompt] = useState(null);

  const confirm = useCallback(
    (options) =>
      new Promise((resolve) => {
        setPrompt({
          title: options.title || "Confirm action",
          message: options.message || "Do you want to continue?",
          confirmText: options.confirmText || "Continue",
          cancelText: options.cancelText || "Cancel",
          danger: options.danger ?? true,
          resolve,
        });
      }),
    []
  );

  const closePrompt = useCallback(
    (value) => {
      prompt?.resolve(value);
      setPrompt(null);
    },
    [prompt]
  );

  const value = useMemo(() => ({ confirm }), [confirm]);

  return (
    <ConfirmContext.Provider value={value}>
      {children}
      <Modal
        open={Boolean(prompt)}
        onClose={() => closePrompt(false)}
        size="sm"
        zIndex="z-[150]"
        footer={
          prompt && (
            <>
              <Button variant="secondary" onClick={() => closePrompt(false)}>
                {prompt.cancelText}
              </Button>
              <Button
                variant={prompt.danger ? "danger" : "success"}
                onClick={() => closePrompt(true)}
              >
                {prompt.confirmText}
              </Button>
            </>
          )
        }
      >
        {prompt && (
          <div className="flex gap-3.5 items-start">
            <div
              className={`w-10 h-10 rounded-[var(--sv-radius-md)] border flex items-center justify-center shrink-0 ${
                prompt.danger
                  ? "bg-[var(--sv-danger-soft)] border-[var(--sv-danger-border)] text-[var(--sv-danger-text)]"
                  : "bg-[var(--sv-accent-soft)] border-[var(--sv-accent-border)] text-[var(--sv-accent)]"
              }`}
            >
              {prompt.danger ? (
                <AlertTriangle className="w-5 h-5" aria-hidden="true" />
              ) : (
                <Info className="w-5 h-5" aria-hidden="true" />
              )}
            </div>
            <div className="min-w-0">
              <h3 className="text-[16px] font-semibold text-[var(--sv-text)] leading-snug">
                {prompt.title}
              </h3>
              <p className="text-[13.5px] text-[var(--sv-text-secondary)] leading-relaxed mt-1">
                {prompt.message}
              </p>
            </div>
          </div>
        )}
      </Modal>
    </ConfirmContext.Provider>
  );
};

export const useConfirm = () => {
  const context = useContext(ConfirmContext);
  if (!context) throw new Error("useConfirm must be used inside ConfirmProvider");
  return context.confirm;
};
