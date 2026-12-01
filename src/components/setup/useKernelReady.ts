"use client";
// "Is this deck playable on the kernel engine?": reads public/kernel-packs/index.json once (module cache) and returns a matcher for the seat / deck badges.
import { useEffect, useState } from "react";
import { kernelReadyMatcher } from "@/lib/deckView";

type PackIndex = { packs?: { deck: string; ready: boolean }[] };
let cached: Promise<PackIndex | undefined> | undefined;

function loadIndex(): Promise<PackIndex | undefined> {
  cached ??= fetch("/kernel-packs/index.json")
    .then((response) => (response.ok ? (response.json() as Promise<PackIndex>) : undefined))
    .catch(() => undefined);
  return cached;
}

export function useKernelReady(): (deck: { label: string; commander: string }) => boolean {
  const [matcher, setMatcher] = useState(() => kernelReadyMatcher(undefined));
  useEffect(() => {
    let live = true;
    void loadIndex().then((index) => {
      if (live && index) setMatcher(() => kernelReadyMatcher(index));
    });
    return () => {
      live = false;
    };
  }, []);
  return matcher;
}
