import { useState } from "react";

/**
 * The control under a batch of identical triggers on the stack ("x200"): "Respond after trigger #__". The player holding priority picks how many of the batch's triggers
 * resolve before they get priority again (0 = respond before the batch, the normal window). Sent as a response marker (kernel action setBatchMarker); the same control
 * runs for the host and for a friend (intent onSetBatchMarker).
 */
export function BatchMarkerControl(props: { itemId: string; count: number; current: number[]; onSet: (itemId: string, positions: number[]) => void }) {
  const [draft, setDraft] = useState(props.current[0] ?? 0);
  const max = props.count - 1;
  const apply = (n: number) => {
    const k = Math.max(0, Math.min(max, Math.floor(Number.isFinite(n) ? n : 0)));
    setDraft(k);
    props.onSet(props.itemId, k > 0 ? [k] : []);
  };
  return (
    <label className="stack-batch-marker" title={`Let this many of the ${props.count} triggers resolve, then you get priority before the next one. 0 = respond before the batch.`}>
      <small>Respond after trigger #</small>
      <input type="number" min={0} max={max} value={draft} onChange={(e) => apply(Number(e.target.value))} aria-label="Respond after trigger number" style={{ width: "4.5em" }} />
      <input type="range" min={0} max={max} value={draft} onChange={(e) => apply(Number(e.target.value))} aria-label="Respond after trigger slider" />
      <small>{props.current.length ? `of ${props.count}: you will get priority after #${props.current.join(", #")}` : `of ${props.count}`}</small>
    </label>
  );
}
