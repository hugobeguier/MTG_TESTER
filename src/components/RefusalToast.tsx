"use client";
import { useEffect, useState } from "react";

/** A short-lived message saying why the last action (a drag from the hand, Play Selected, a click) was refused, so it never fails silently. */
export function RefusalToast({ refusal }: { refusal: { id: number; message: string } | undefined }) {
  const [shownId, setShownId] = useState<number | undefined>();
  const id = refusal?.id;
  useEffect(() => {
    if (id === undefined) return;
    setShownId(id);
    const t = window.setTimeout(() => setShownId((cur) => (cur === id ? undefined : cur)), 5000);
    return () => window.clearTimeout(t);
  }, [id]);
  if (!refusal || shownId !== refusal.id) return null;
  return (
    <div className="refusal-toast" role="status" aria-live="polite" data-testid="refusal-toast">
      {refusal.message.replace(/^Can't do that: /, "Can't: ")}
    </div>
  );
}
