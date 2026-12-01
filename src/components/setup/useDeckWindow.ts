"use client";
// Owns the host's deck window: the selected deck, the draft being written (Create New / Edit list), the cache of deck views fetched for the library decks,
// and the actions behind Create New / Save / Delete / Validate / Build AI deck. Returns ready-made props for <DeckWindow> and <DeckDraftForm>.
import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import { canDeleteSelection, canSaveDraft, deckWindowReducer, draftCommander, draftNeedsConfirm, initialDeckWindowState, setCommanderLine } from "@/lib/deckWindowState";
import type { DeckViewModel } from "@/lib/deckView";
import { addCardToList, buildAiDraft, deleteDeck, fetchDeckView, saveDeck, searchCards, validateDraft, type DraftValidation, type LibraryDeck } from "./deckLibraryApi";

export function useDeckWindow(args: { library: LibraryDeck[]; kernelReady: (deck: { label: string; commander: string }) => boolean; builderName: string }) {
  const { library, kernelReady, builderName } = args;
  const [state, dispatch] = useReducer(deckWindowReducer, undefined, () => initialDeckWindowState());
  const cache = useRef(new Map<string, DeckViewModel>());
  const [, bump] = useState(0);
  const [loadError, setLoadError] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | undefined>();
  const [validation, setValidation] = useState<DraftValidation | undefined>();
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<{ name: string; typeLine: string; manaCost?: string }[]>([]);
  const searchSeq = useRef(0);

  const selected = library.find((deck) => deck.id === state.selectedId);
  const view = state.selectedId ? cache.current.get(state.selectedId) : undefined;

  // Fetch the selected deck's cards (catalog-enriched) once; a changed deck list text refetches.
  const selectedText = selected?.deckList;
  useEffect(() => {
    if (!selected || state.draft) return;
    const key = selected.id;
    if (cache.current.has(key)) return;
    let cancelled = false;
    setLoadError(undefined);
    fetchDeckView(selected)
      .then((model) => {
        if (cancelled) return;
        cache.current.set(key, model);
        bump((n) => n + 1);
      })
      .catch((error: unknown) => {
        if (!cancelled) setLoadError(`Could not load this deck: ${error instanceof Error ? error.message : "unknown error"}`);
      });
    return () => {
      cancelled = true;
    };
  }, [selected?.id, selectedText, state.draft]); // eslint-disable-line react-hooks/exhaustive-deps

  // Card name search for the draft's "Add a card" box.
  useEffect(() => {
    const seq = ++searchSeq.current;
    if (query.trim().length < 2) {
      setHits([]);
      return;
    }
    const timer = setTimeout(() => {
      searchCards(query)
        .then((found) => {
          if (seq === searchSeq.current) setHits(found);
        })
        .catch(() => {});
    }, 200);
    return () => clearTimeout(timer);
  }, [query]);

  const resetDraftExtras = () => {
    setValidation(undefined);
    setQuery("");
    setHits([]);
  };
  const confirmDiscard = () => !draftNeedsConfirm(state) || window.confirm("You have unsaved changes. Discard them?");

  const select = useCallback(
    (id: string) => {
      if (!confirmDiscard()) return;
      resetDraftExtras();
      setMessage(undefined);
      dispatch({ type: "select", id });
    },
    [state] // eslint-disable-line react-hooks/exhaustive-deps
  );

  async function save() {
    const draft = state.draft;
    if (!draft || !canSaveDraft(draft)) return;
    setBusy(true);
    try {
      const result = await saveDeck({ id: draft.originalId, name: draft.name, deckList: draft.text });
      if (!result.id) return setMessage(result.error ?? "Save failed.");
      cache.current.delete(result.id);
      if (draft.originalId) cache.current.delete(draft.originalId);
      resetDraftExtras();
      dispatch({ type: "saved", id: result.id });
      setMessage(`Saved to ${result.id}. It now appears in every seat's "Load saved deck" list.`);
    } catch (error) {
      setMessage(`Save failed: ${error instanceof Error ? error.message : "unknown error"}`);
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    const id = state.selectedId;
    if (!id || !window.confirm(`Delete ${id}? This removes the file.`)) return;
    setBusy(true);
    try {
      await deleteDeck(id);
      cache.current.delete(id);
      resetDraftExtras();
      dispatch({ type: "deleted" });
      setMessage("Deck deleted.");
    } finally {
      setBusy(false);
    }
  }

  async function validate() {
    const draft = state.draft;
    if (!draft) return;
    setBusy(true);
    setMessage("Validating...");
    try {
      const result = await validateDraft(draftCommander(draft), draft.text);
      setValidation(result.validation);
      setMessage(result.message);
    } catch (error) {
      setMessage(`Could not validate: ${error instanceof Error ? error.message : "unknown error"}`);
    } finally {
      setBusy(false);
    }
  }

  async function buildAi() {
    const draft = state.draft;
    const commander = draft ? draftCommander(draft).trim() : "";
    if (!draft || !commander) return setMessage("Type a commander first, then the AI can build the deck around it.");
    setBusy(true);
    setMessage("Asking Ollama to build this deck...");
    try {
      const result = await buildAiDraft(builderName, commander);
      if (result.deckList) dispatch({ type: "change", patch: { text: result.deckList } });
      setValidation(result.validation);
      setMessage(result.message);
    } catch (error) {
      setMessage(`The AI could not build the deck: ${error instanceof Error ? error.message : "unknown error"}`);
    } finally {
      setBusy(false);
    }
  }

  const entries = library.map((deck) => ({ id: deck.id, label: deck.label, commander: deck.commander, kernelReady: kernelReady(deck) }));

  return {
    windowProps: {
      entries,
      selectedId: state.selectedId,
      view,
      loading: Boolean(selected) && !view && !loadError && !state.draft,
      error: loadError,
      saveEnabled: canSaveDraft(state.draft),
      deleteEnabled: canDeleteSelection(state) && !(state.draft && !state.draft.originalId),
      busy,
      message,
      onSelect: select,
      onCreate: () => {
        if (!confirmDiscard()) return;
        resetDraftExtras();
        setMessage(undefined);
        dispatch({ type: "create" });
      },
      onSave: () => void save(),
      onDelete: () => void remove(),
      onEditList: selected
        ? () => {
            resetDraftExtras();
            setMessage(undefined);
            dispatch({ type: "edit", id: selected.id, name: selected.label, text: selected.deckList });
          }
        : undefined
    },
    draft: state.draft,
    draftForm: {
      draft: state.draft,
      busy,
      validation,
      query,
      hits,
      onName: (name: string) => dispatch({ type: "change", patch: { name } }),
      onText: (text: string) => dispatch({ type: "change", patch: { text } }),
      onCommander: (commander: string) => state.draft && dispatch({ type: "change", patch: { text: setCommanderLine(state.draft.text, commander) } }),
      onQuery: setQuery,
      onAddCard: (name: string) => {
        if (state.draft) dispatch({ type: "change", patch: { text: addCardToList(state.draft.text, name) } });
        setQuery("");
        setHits([]);
      },
      onValidate: () => void validate(),
      onBuildAi: () => void buildAi(),
      onCancel: () => {
        if (!confirmDiscard()) return;
        resetDraftExtras();
        dispatch({ type: "cancel" });
      }
    }
  };
}
